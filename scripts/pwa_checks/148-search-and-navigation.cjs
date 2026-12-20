'use strict';

// Adversarial #148. Real menu routes, touch and keyboard. The fixture owns
// all search replies, including those released out of order. No live actions.
module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, sleep }) {
    const previous = [srv.mockStatePayload, srv.mockThreadHandler];
    const send = (method, params = {}) => cdp.send(method, params, sessionId);
    const page = (fn, ...args) => evalJs('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const wait = async (expr, label) => {
      for (let n = 0; n < 100; n++) {
        if (await evalJs(expr)) return;
        await sleep(45);
      }
      const details = await evalJs('[location.pathname, history.state?.overlay, document.activeElement.id, document.querySelector(".view-pane.active")?.id, document.querySelector("#cmd-results")?.innerText.slice(0, 350)]');
      throw Error('#148 timeout ' + label + ' ' + JSON.stringify(details));
    };
    const now = Date.now();
    const pc = { id: 'pc148', name: 'Studio', local: true, online: true, lastSeen: now };
    function row(id, title, age, extra = {}) {
      const at = now - age * 60000;
      return { id, title, at, updatedAt: at, lastWorkedAt: at, provider: 'claude', folder: 'Atlas',
        model: 'Claude Opus 5.5', deviceId: pc.id, deviceName: pc.name, status: 'idle', dot: 'idle',
        stepCount: 4, open: false, unread: false, ...extra };
    }
    // Latest is deliberately outside the first 20, an older frequent item
    // is first, and two conversations have the same explicit title.
    const rows = [
      row('old148', 'Review the layout', 510),
      ...Array.from({ length: 40 }, (_, n) => row('past' + n, 'Roadmap review ' + n, 200 + n)),
      row('second148', 'Budget review', 12, { folder: 'Cedar' }),
      row('exact148', 'Budget', 50),
      row('twin148', 'Budget review', 9),
      row('archive148', 'Archived accounts', 1, { archived: true }),
      row('latest148', 'Prepare browser plan', 4)
    ];
    const account = { email: 'fixture148@example.com', available: true };
    const snap = {
      ok: true, generatedAt: now, device: { ...pc, role: 'host' }, devices: [pc],
      groups: [], approvals: [], rows, workspaces: [{ id: 'Atlas', name: 'Atlas', deviceId: pc.id, path: 'C:/fixture/Atlas' }],
      providers: { claude: { signedIn: true, account, models: ['Claude Opus 5.5'],
        accounts: [{ id: 'claude:' + account.email, provider: 'claude', active: true, available: true,
          account, usage: { at: now, limits: [{ key: 'weekly', label: 'Weekly', pct: 10 }] } }] } }
    };
    function install() {
      window.q148 = selector => document.querySelector(selector);
      window.visible148 = el => !!el?.getClientRects().length && el.checkVisibility({ visibilityProperty: true });
      window.all148 = selector => Array.from(document.querySelectorAll(selector)).filter(visible148);
      window.actions148 = [];
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.__THEO_TEST_QUARANTINE_RES = async cmd => {
        actions148.push([cmd.type, cmd.action]);
        return { ok: false, noRetry: true, error: 'Unexpected fixture action' };
      };
      window.confirmations148 = [];
      window.confirm = message => { confirmations148.push(message); return false; };
      window.open = () => { actions148.push('external'); return null; };
      // Hold complete HTTP responses in this page. Releasing an older one
      // after a newer one exercises the production request sequence guard.
      const fetchLocal = window.fetch.bind(window);
      window.pending148 = new Map();
      window.queries148 = [];
      window.fetch = async (url, init) => {
        const req = new URL(url.url || url, location.href);
        const method = init?.method || url.method || 'GET';
        // Opening a thread requests an automatic prompt suggestion. Serve
        // the empty fixture result here without posting a message anywhere.
        if (req.origin === location.origin && method === 'POST' && req.pathname === '/api/suggest-prompt')
          return Response.json({ ok: true, prompt: '' });
        if (req.origin !== location.origin || !['GET', 'HEAD'].includes(method)) {
          actions148.push([method, req.pathname]);
          return new Response('{"ok":false}', { status: 403 });
        }
        if (req.pathname !== '/api/search-sessions') return fetchLocal(url, init);
        const query = req.searchParams.get('q').toLowerCase();
        queries148.push(query);
        const result = await new Promise(resolve => pending148.set(query, resolve));
        pending148.delete(query);
        if (result === 'offline') throw new TypeError('Offline fixture');
        return new Response(JSON.stringify(result), {
          status: result.ok ? 200 : 503, headers: { 'Content-Type': 'application/json' }
        });
      };
      window.results148 = () => all148('#cmd-results .cmd-item').map(el => {
        const box = el.getBoundingClientRect();
        const list = q148('#cmd-results').getBoundingClientRect();
        return {
          id: el.dataset.cmdThread || el.dataset.openSearchHit || '', act: el.dataset.cmdAct || el.dataset.cmdLocal || '',
          title: el.querySelector('strong')?.innerText || '', text: (el.closest('.cmd-row') || el).innerText,
          complete: box.top >= Math.max(list.top, visualViewport.offsetTop) - 1 &&
            box.bottom <= Math.min(list.bottom, visualViewport.offsetTop + visualViewport.height) + 1
        };
      });
    }
    const boot = async (state = snap, width = 390) => {
      const mobile = width < 700;
      srv.mockStatePayload = state;
      const threads = Object.fromEntries(state.rows.map(r => [r.id, { ...r, messages: [
        { role: 'user', id: r.id + '-u', text: r.title.startsWith('Read-only link check') ? r.title : 'Discuss the budget today' },
        { role: 'assistant', id: r.id + '-a', text: r.lastAssistantText ?? 'Budget is ready for review.' }
      ] }]));
      srv.mockThreadHandler = params => threads[params.get('id')];
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile });
      await send('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page((state, threads) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        for (const key of ['theo_composer_drafts_v1', 'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1'])
          localStorage.removeItem(key);
        if (state.approvals.length) {
          const a = state.approvals[0];
          const tag = 'theo-app-' + a.sessionId;
          localStorage.setItem('theo_remote_notifications_v1', JSON.stringify([{
            id: tag, tag, title: 'Approval Needed · Prepare report', body: a.detail,
            threadId: a.sessionId, provider: a.provider, tab: 'chat', ts: Date.now(), checked: false
          }]));
        }
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions', themeUserSet: true, theme: 'light', customBridgeUrl: location.origin,
          openEditorTabs: state.rows.filter(r => r.open).map(r => r.id),
          freqUsage: { threads: { old148: 999 }, commands: { 'tab-analytics': 999 } }
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state, snapshot: state, threads, updatedAt: Date.now() }));
      }, state, threads);
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'boot');
      await page(install);
      await sleep(320);
    };
    const tap = async (selector, scroll = false) => {
      const p = await page((selector, scroll) => {
        const el = all148(selector)[0];
        if (!el || el.disabled) return null;
        if (scroll) el.scrollIntoView({ block: 'center', behavior: 'instant' });
        const box = el.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        return { x, y, hit: el.contains(hit), target: hit?.id || hit?.tagName, w: box.width, h: box.height };
      }, selector, scroll);
      assert.ok(p?.hit, '#148 reachable ' + selector + ' ' + JSON.stringify(p));
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(220);
    };
    const menu = async () => {
      await tap('.phone-menu-trigger');
      await wait('q148("#phone-menu").open', 'app menu');
    };
    const search = async () => {
      await menu();
      await tap('#phone-menu [data-phone-action="mobile-cmd-btn"]');
      await wait('visible148(q148("#cmd-modal")) && document.activeElement === q148("#cmd-input")', 'Search THEO');
      assert.ok(!await evalJs('q148("#phone-menu").open'), '#148 search replaces Menu');
    };
    const keyboard = (height, offset = 0) => page(async (height, offset) => {
      // Preserve listeners installed by the app before this resize.
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: offset });
      visualViewport.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, height, offset);
    async function recents() {
      await search();
      await keyboard(458);
      await sleep(160);
      const items = await evalJs('results148()');
      const counts = {
        first: items[0]?.id || items[0]?.act,
        forced: items.filter(r => r.act.startsWith('tab-')).length,
        views: items.filter(r => /\bView$/.test(r.text)).length,
        complete: items.filter(r => r.id && r.complete).length,
        esc: /\besc\b/i.test(await text('#cmd-close'))
      };
      console.log('#148 empty query 390x844 with 458px visible', JSON.stringify(counts));
      assert.strictEqual(counts.first, 'latest148', '#148 most recent eligible conversation first ' + JSON.stringify(counts));
      assert.deepStrictEqual([counts.forced, counts.views, counts.esc], [0, 0, false]);
      assert.ok(counts.complete >= 2, '#148 two complete sessions above keyboard');
      assert.deepStrictEqual(items.slice(0, 3).map(r => r.id), ['latest148', 'twin148', 'second148']);
      for (const [index, project] of [[1, 'Atlas'], [2, 'Cedar']]) {
        assert.strictEqual(items[index].title, 'Budget review');
        assert.ok(items[index].text.includes(project), '#148 differentiate duplicate titles by project');
        assert.match(items[index].text, /\b\d+\s*m(?:in(?:utes?)?)?\b/i, '#148 show age');
      }
      assert.match(items.at(-1).text, /all commands/i);
      assert.ok(items.slice(0, -1).every(item => item.id && item.id !== 'archive148'));
      const pinned = await page(() => {
        const list = q148('#cmd-results');
        const controls = () => ['#cmd-input', '#cmd-close'].map(selector => {
          const el = q148(selector);
          const b = el.getBoundingClientRect();
          return { top: b.top, bottom: b.bottom, size: Math.min(b.width, b.height),
            hit: el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) };
        });
        const start = controls();
        list.scrollTop = list.scrollHeight;
        return { start, end: controls(), last: results148().at(-1).complete };
      });
      assert.deepStrictEqual(pinned.end, pinned.start);
      assert.ok(await evalJs('Math.abs(q148("#cmd-modal .cmd-dialog").getBoundingClientRect().bottom - 458) <= 1'),
        '#148 sheet ends at the keyboard');
      await keyboard(390, 54);
      await evalJs('q148("#cmd-results").scrollTop = q148("#cmd-results").scrollHeight');
      assert.ok(await page(() => {
        const box = q148('#cmd-modal .cmd-dialog').getBoundingClientRect();
        return box.top >= 54 && Math.abs(box.bottom - 444) <= 1 && results148().at(-1).complete;
      }), '#148 sheet tracks a panned visual viewport');
      assert.ok(pinned.last && pinned.end.every(b => b.hit && b.size >= 44 && b.top >= 0 && b.bottom <= 458),
        '#148 pinned controls and reachable last row ' + JSON.stringify(pinned));
    }

    const key = async (key, modifiers = 0) => {
      const codes = { ArrowUp: 38, ArrowDown: 40, Enter: 13, Escape: 27, Tab: 9, k: 75, a: 65, Backspace: 8 };
      const params = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, modifiers,
        windowsVirtualKeyCode: codes[key], nativeVirtualKeyCode: codes[key] };
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...params });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
      await sleep(80);
    };
    const input = async (value, selector = '#cmd-input') => {
      await page(selector => {
        const field = q148(selector);
        if (!visible148(field)) throw Error('Hidden input ' + selector);
        field.focus();
        field.select();
      }, selector);
      if (value) await send('Input.insertText', { text: value });
      else await key('Backspace');
      await wait('q148(' + JSON.stringify(selector) + ').value === ' + JSON.stringify(value), 'type ' + value);
    };
    const text = selector => page(s => q148(s).innerText.trim(), selector);
    const visible = selector => page(s => !!all148(s).length, selector);
    const back = async () => {
      await evalJs('history.back()');
      await sleep(330);
    };
    const results = () => evalJs('results148()');
    const active = () => page(() => {
      const el = document.activeElement;
      const option = document.getElementById(el.getAttribute('aria-activedescendant')) || el;
      return option.dataset.cmdThread || option.dataset.openSearchHit || option.dataset.cmdAct || option.id;
    });
    const noActions = async label => {
      assert.deepStrictEqual(await evalJs('actions148'), [], '#148 unexpected action during ' + label);
    };
    function hit(id, match, title, archived = false) {
      const hits = ['user', 'assistant'].map((role, turnOrd) => ({
        role, turnOrd, messageId: id + (turnOrd ? '-a' : '-u'), byteOffset: 0, inOutput: false,
        snippet: { before: 'Discuss the ', match, after: ' today' }
      }));
      return { sessionId: id, title, archived, provider: 'claude', folder: 'Atlas', deviceId: pc.id,
        deviceName: pc.name, matchCount: hits.length, hasUserHit: true, hasExactHit: true,
        bestScore: 95, lastActivityMs: now - 500000, bestHit: hits[0], hits };
    }
    const requested = query => wait('pending148.has(' + JSON.stringify(query) + ')', 'search request ' + query);
    const release = async (query, data) => {
      await requested(query);
      await page((query, data) => pending148.get(query)(data), query, data);
      await sleep(180);
    };
    async function delayedResults() {
      await input('bu');
      await sleep(350);
      assert.deepStrictEqual(await evalJs('queries148'), [], '#148 transcript needs three characters');
      await input('bud');
      await requested('bud');
      await input('budget');
      await requested('budget');
      assert.match(await text('#cmd-modal'), /searching/i);
      assert.strictEqual((await results())[0].id, 'exact148', '#148 exact title wins');
      await key('ArrowDown');
      assert.strictEqual(await active(), 'exact148');
      await key('ArrowDown');
      await key('ArrowUp');
      assert.strictEqual(await active(), 'exact148');
      await key('ArrowDown');
      const selected = await active();
      assert.ok(['twin148', 'second148'].includes(selected), '#148 ArrowDown selects a session ' + selected);
      await release('budget', { ok: true, results: [
        hit('exact148', 'budget', 'Obsolete transcript name'),
        hit('archive148', 'budget', 'Archived accounts', true)
      ] });
      const merged = await results();
      assert.strictEqual(await evalJs('all148(\'#cmd-results [aria-selected="true"]\').length'), 1);
      assert.strictEqual(await active(), selected, '#148 selection follows the conversation after transcript results');
      const named = merged.filter(r => r.id === 'exact148');
      assert.strictEqual(named.length, 1, '#148 one result per session');
      assert.strictEqual(named[0].title, 'Budget');
      assert.doesNotMatch(named[0].text, /Obsolete transcript name/);
      assert.strictEqual((named[0].text.match(/\b2 (?:in chat|matches|hits)/gi) || []).length, 1,
        '#148 one merged match count ' + named[0].text);
      assert.strictEqual(merged.filter(r => r.id === 'archive148').length, 1, '#148 archived content hit');
      assert.match(merged.find(r => r.id === 'archive148').text, /history|archived/i);
      await release('bud', { ok: true, results: [hit('stale148', 'bud', 'Stale response')] });
      assert.deepStrictEqual((await results()).map(r => [r.id, r.act]), merged.map(r => [r.id, r.act]),
        '#148 superseded response cannot replace current results');
      assert.strictEqual(await active(), selected);
      await key('Enter');
      await wait('q148("#phone-thread").dataset.thread === ' + JSON.stringify(selected), 'selected duplicate title opens');
      assert.ok(!await visible('#cmd-modal'));
      await back();
      assert.ok(await visible('#view-sessions.active') && !await visible('#cmd-modal') && !await visible('#phone-menu'),
        '#148 one Back after selecting a search result goes to Sessions');
      await noActions('keyboard navigation');
    }

    async function closePaths() {
      await keyboard(844);
      for (const how of ['Close', 'Escape', 'Back']) {
        if (how !== 'Close') await search();
        if (how === 'Close') {
          await key('Tab');
          assert.strictEqual(await active(), 'cmd-close');
          await key('Tab');
          assert.strictEqual(await evalJs('document.activeElement.id'), 'cmd-input', '#148 Tab stays inside Search');
          await tap('#cmd-close');
        }
        if (how === 'Escape') await key('Escape');
        if (how === 'Back') await back();
        await wait('!visible148(q148("#cmd-modal")) && !history.state?.overlay', 'dismiss with ' + how);
        assert.ok(await evalJs('document.activeElement.matches(".phone-menu-trigger") && visible148(document.activeElement)'),
          '#148 ' + how + ' returns focus to the visible Menu opener');
        assert.ok(await visible('#view-sessions.active') && !await visible('#phone-menu'), '#148 dismiss one layer');
      }
    }

    async function deepReturn() {
      await tap('#sess-search-input');
      await input('roadmap', '#sess-search-input');
      await release('roadmap', { ok: true, results: [] });
      assert.ok(!await visible('#btn-sess-new-session') && await visible('#phone-search-cancel'));
      assert.ok(!await visible('#sess-bulk-bar') && !await visible('#btn-sess-select-toggle'));
      const before = await page(async () => {
        const list = q148('#view-container');
        list.scrollTop = 830;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const card = all148('#sessions-full-list .session-card[data-session-id]').find(el => {
          const b = el.getBoundingClientRect();
          return b.top > 160 && b.bottom < 580;
        });
        return { top: list.scrollTop, id: card?.dataset.sessionId };
      });
      assert.ok(before.top > 600 && before.id, '#148 deep filtered list ' + JSON.stringify(before));
      await tap('#sessions-full-list [data-session-id="' + before.id + '"] .sess-title');
      await wait('q148("#phone-thread").dataset.thread === ' + JSON.stringify(before.id), 'selected deep result');
      await search();
      await back();
      assert.strictEqual(await active(), 'phone-chat-menu', '#148 Back closes search in the same thread');
      assert.ok(!await visible('#phone-menu') && !await visible('#cmd-modal'));
      await tap('#view-chat [data-phone-back]');
      await wait('visible148(q148("#phone-search-cancel"))', 'return to filtered list');
      const after = await evalJs('[q148("#view-container").scrollTop, q148("#sess-search-input").value]');
      assert.strictEqual(after[1], 'roadmap');
      assert.strictEqual(await evalJs('document.activeElement.closest(".session-card")?.dataset.sessionId'), before.id,
        '#148 return focus to the conversation that was opened');
      assert.ok(Math.abs(after[0] - before.top) <= 1, '#148 deep return ' + JSON.stringify({ before, after }));
      await tap('#phone-search-cancel');
      assert.ok(await visible('#btn-sess-new-session') && !await visible('#phone-search-cancel'));
      assert.strictEqual(await evalJs('q148("#sess-search-input").value'), '');
      await noActions('search return');
    }

    // Without a query, opening a closed session moves it into the open tabs
    // above the viewport. Preserve the reading position independently of focus.
    async function reorderedReturn() {
      const history = Array.from({ length: 42 }, (_, i) =>
        row('deep148-' + i, 'Review settings ' + i, 4 + i / 60000, { open: i < 3 }));
      await boot({ ...snap, rows: history });
      const position = () => {
        const top = Math.max(q148('#view-container').getBoundingClientRect().top,
          q148('#phone-scope').getBoundingClientRect().bottom);
        const bottom = q148('#phone-toolbar').getBoundingClientRect().top;
        const cards = all148('#sessions-full-list .session-card[data-session-id]').map(el => {
          const r = el.getBoundingClientRect();
          return { id: el.dataset.sessionId, y: r.top, end: r.bottom, open: el.dataset.openTab === '1' };
        });
        const anchor = cards.find(r => r.end > top && r.y < bottom);
        const chosen = cards.find(r => !r.open && r.y > top + 140 && r.end < bottom);
        const el = document.activeElement;
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        const focus = el.closest('#sessions-full-list .session-card')?.dataset.sessionId;
        return { anchor, chosen, top, focus, focusY: rect.top,
          visible: !!focus && y >= top && y < bottom && el.contains(document.elementFromPoint(x, y)) };
      };
      await evalJs('q148("#view-container").scrollTop = 1150');
      await sleep(180);
      const before = await page(position);
      assert.ok(before.anchor && before.chosen && await evalJs('q148("#view-container").scrollTop > 900'));
      const selected = '#sessions-full-list [data-session-id="' + before.chosen.id + '"]';
      await tap(selected + ' .sess-title');
      await wait('q148("#phone-thread").dataset.thread === ' + JSON.stringify(before.chosen.id), 'deep closed session');
      await tap('#btn-chat-more');
      await tap('#btn-chat-more-find');
      await input('budget', '#chat-find-input');
      await wait('all148("#chat-stream mark.chat-search-mark").length === 2', 'Find before Escape');
      assert.strictEqual(await active(), 'chat-find-input');
      const targets = await page(() => ['prev', 'next', 'close'].map(action => {
        const el = q148('#chat-search-nav-bar [data-chat-search-nav="' + action + '"]');
        const { left, top, width, height } = el.getBoundingClientRect();
        const x = Math.round(left + width / 2), y = Math.round(top + height / 2);
        const hit = (x, y) => el.contains(document.elementFromPoint(x, y));
        let reachable = innerWidth === 390 && visible148(el) && !el.disabled && width >= 44 && height >= 44;
        for (let i = -22; i < 22 && reachable; i++) reachable = hit(x + i, y) && hit(x, y + i);
        return { action, width, height, reachable };
      }));
      await key('Escape');
      assert.ok(!await visible('#chat-search-nav-bar') && !await visible('#chat-more-menu'));
      const escapeFocus = await active();

      await tap('#view-chat [data-phone-back]');
      await wait('visible148(q148("#view-sessions.active"))', 'Back to reordered Sessions');
      await sleep(220);
      const after = await page(position);
      const moved = await page(s => q148(s).getBoundingClientRect().bottom, selected);
      console.log('#148 reordered return', JSON.stringify({ before: before.anchor, after, moved, escapeFocus, targets }));
      assert.ok(moved < after.top, '#148 opened session must have moved above the visible list');
      assert.strictEqual(after.anchor?.id, before.anchor.id, '#148 first visible session survives reordering');
      assert.ok(Math.abs(after.anchor.y - before.anchor.y) <= 1, '#148 restore first visible row within 1px');
      assert.deepStrictEqual({ escapeFocus, visibleRowFocus: after.visible },
        { escapeFocus: 'btn-chat-more', visibleRowFocus: true }, '#148 Escape returns to More and Back focuses a visible row');
      assert.ok(targets.every(t => t.reachable), '#148 44px Find controls ' + JSON.stringify(targets));
      await noActions('reordered session return');
    }

    async function jumpToMatch() {
      await search();
      await input('budget');
      await release('budget', { ok: true, results: [hit('exact148', 'budget', 'Old title')] });
      await tap('#cmd-results [data-open-search-hit="exact148"]', true);
      await wait('q148("#phone-thread").dataset.thread === "exact148" && visible148(q148("#chat-search-nav-bar"))',
        'jump from merged result');
      assert.strictEqual(await text('#chat-search-nav-bar .chat-search-nav-label'), '1 / 2');
      assert.strictEqual(await evalJs('all148("#chat-stream mark.chat-search-mark.is-current").length'), 1);
      await tap('#chat-search-nav-bar [data-chat-search-nav="next"]');
      assert.strictEqual(await text('#chat-search-nav-bar .chat-search-nav-label'), '2 / 2');
      await tap('#chat-search-nav-bar [data-chat-search-nav="close"]');
      assert.ok(!await visible('#chat-search-nav-bar'));
    }

    const approval = { id: 'ask148', approvalId: 'ask148', sessionId: 'review148', provider: 'claude',
      title: 'Review Atlas report', kind: 'command', toolName: 'Read', detail: 'Atlas/summary.txt', createdAt: now - 1000 };
    const review = row('review148', 'Prepare report', 2, { status: 'waiting', dot: 'waiting' });
    async function refusedDecision(card, checkDecision) {
      const approve = '#phone-review [data-approve-act="approve"]';
      const expected = ['approve', 'approve', review.id, approval.id];
      await page(() => {
        window.decisions148 = [];
        window.retry148 = false;
        const unexpected = window.__THEO_TEST_QUARANTINE_RES;
        window.__THEO_TEST_QUARANTINE_RES = async cmd => {
          if (cmd.type !== 'approve') return unexpected(cmd);
          decisions148.push([cmd.type, cmd.decision, cmd.sessionId, cmd.approvalId]);
          if (retry148 && decisions148.length === 2) return { ok: true, mode: 'local', out: { resolved: true } };
          return { ok: false, error: 'Fixture refused this decision' };
        };
      });
      const feedback = () => page(() => ({
        visible: all148('#toast-stack .toast').map(el => el.innerText),
        history: JSON.parse(sessionStorage.getItem('theo_toast_history_v1') || '[]').map(t => t.text),
        pending: window.__theoTestWs.getState().approvals.map(a => a.approvalId)
      }));
      await tap(approve);
      await wait('decisions148.length && !q148("#phone-review").open', 'first decision');
      const refused = await feedback();
      console.log('#148 refused decision', JSON.stringify(refused));
      assert.deepStrictEqual(await evalJs('decisions148'), [expected]);
      assert.doesNotMatch([...refused.visible, ...refused.history].join('\n'), /approved|denied remote step/i,
        '#148 no success message for a refused decision');
      assert.ok(refused.visible.some(t => t.includes('Fixture refused this decision')), '#148 show the refusal');
      assert.deepStrictEqual(refused.pending, [approval.id]);
      assert.strictEqual(await text('#phone-waiting'), '1');

      await tap(card + ' [data-review-request]', true);
      await wait('q148("#phone-review").open', 'reopen refused request');
      await checkDecision('#phone-review');
      assert.match(await text('#phone-review'), /Atlas\/summary\.txt/);
      assert.deepStrictEqual(await evalJs('decisions148'), [expected], '#148 reopening never resubmits');
      await evalJs('window.retry148 = true');
      await tap(approve);
      await wait('!q148("#phone-review").open && decisions148.length === 2', 'explicit retry');
      const resolved = await feedback();
      assert.deepStrictEqual(await evalJs('decisions148'), [expected, expected]);
      assert.deepStrictEqual(resolved.pending, [], '#148 resolved request leaves the approval list');
      assert.strictEqual(resolved.visible.filter(t => /approved/i.test(t)).length, 1);
      assert.ok(!await visible(card + ' [data-review-request="a:ask148"]'));
      await noActions('approval refusal and retry');
    }

    async function approvals({ unread = false, retry = false } = {}) {
      const pending = unread ? { ...review, unread: true, needsInput: true, at: approval.createdAt } : review;
      await boot({ ...snap, rows: [pending, ...rows], approvals: [approval] });
      const card = '#sessions-full-list [data-session-id="review148"]';
      assert.ok(await visible('#phone-menu-count-top'));
      assert.strictEqual(await text('#phone-menu-count-top'), '1', '#148 one unread event for the pending request');
      assert.match(await evalJs('q148("#phone-top-menu").getAttribute("aria-label")'), /menu.*\b1\b.*alert/i);
      await tap('[data-phone-status="needs_input"]');
      await tap(card + ' [data-review-request]', true);
      await wait('q148("#phone-review").open', 'approval from Sessions');
      const checkDecision = async container => {
        const decisions = await page(container => all148(container + ' [data-approve-act]').map(el => {
          const b = el.getBoundingClientRect();
          return { action: el.dataset.approveAct, id: el.dataset.appId, session: el.dataset.sessId,
            label: el.getAttribute('aria-label') || el.innerText, usable: !el.disabled && el.tabIndex >= 0 &&
              Math.min(b.height, b.width) >= 44 && el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) };
        }), container);
        assert.deepStrictEqual(decisions.map(d => [d.action, d.session, d.id, d.usable]).sort(),
          [['approve', review.id, approval.id, true], ['reject', review.id, approval.id, true]],
          '#148 reachable named decisions ' + JSON.stringify(decisions));
        for (const d of decisions) assert.match(d.label, d.action === 'approve' ? /approve/i : /deny|reject/i);
      };
      await checkDecision('#phone-review');
      assert.match(await text('#phone-review'), /Atlas\/summary\.txt/);
      assert.ok(await evalJs('q148("#phone-review").contains(document.activeElement) && !document.activeElement.matches("[data-approve-act]")'),
        '#148 opening Review must not focus a decision');
      if (retry) return refusedDecision(card, checkDecision);
      await tap('#phone-review [data-phone-close]');
      assert.ok(!await visible('#phone-review'));
      await tap('[data-phone-status="all"]');
      assert.ok(!await visible('#phone-clear') && await visible('#sessions-full-list [data-session-id="latest148"]'));
      await menu();
      assert.strictEqual(await text('#phone-alert-count'), '1');
      await tap('#phone-menu-alerts');
      await wait('visible148(q148("#notif-modal"))', 'Alerts');
      assert.ok(!await visible('#phone-menu'));
      const alerts = await page(() => all148('#notif-modal-body [data-notif-open]').filter(el =>
        /Prepare report|Review Atlas report|approval needed/i.test(el.innerText)).map(el => el.dataset.notifOpen));
      assert.strictEqual(alerts.length, 1, '#148 one alert per approval ' + await text('#notif-modal-body'));
      if (unread) {
        const entries = () => page(() => all148('#notif-modal-body [data-notif-open]').map(row =>
          [row.dataset.notifOpen, row.classList.contains('unchecked')]));
        assert.deepStrictEqual(await entries(), [[alerts[0], true]], '#148 no synthetic reply for the request itself');
        assert.doesNotMatch(await text('#notif-modal-body'), /New reply/i);
        await tap('#notif-panel-check-all');
        assert.deepStrictEqual(await entries(), [[alerts[0], false]], '#148 Mark all read retains the alert');
        assert.ok(!await visible('#phone-menu-count-top'));
        await tap('#notif-modal-close');
        await menu();
        assert.strictEqual(await text('#phone-alert-count'), '');
        await tap('#phone-menu-alerts');
        assert.deepStrictEqual(await entries(), [[alerts[0], false]], '#148 reopening keeps the request read');
        assert.deepStrictEqual(await evalJs('window.__theoTestWs.getState().approvals.map(a => a.id)'), ['ask148']);
      }
      await tap('#notif-modal-body [data-notif-open="' + alerts[0] + '"]');
      await wait('q148("#phone-thread").dataset.thread === "review148"', 'alert opens original thread');
      assert.ok(!await visible('#notif-modal') && !await visible('#phone-menu'));
      await checkDecision('#view-chat');
      assert.deepStrictEqual(await evalJs('window.__theoTestWs.getState().approvals.map(a => a.id)'), ['ask148']);
      await back();
      assert.ok(await visible('#view-sessions.active') && !await visible('#notif-modal') && !await visible('#phone-menu'));
      assert.strictEqual(await evalJs('q148("#phone-waiting").innerText.trim()'), '1', '#148 reading leaves the request pending');
      await noActions('reading approval');
    }

    async function distinctReply() {
      // A real reply, or a newer unread turn with no preview, is a separate event.
      for (const event of [{ at: approval.createdAt, lastAssistantText: 'The summary is ready' }, { at: now }]) {
        const pending = { ...review, unread: true, needsInput: true, ...event };
        await boot({ ...snap, rows: [pending, ...rows], approvals: [approval] });
        assert.strictEqual(await text('#phone-menu-count-top'), '2', '#148 distinct unread activity counts separately');
        await menu();
        await tap('#phone-menu-alerts');
        const items = await page(() => all148('#notif-modal-body [data-notif-open].unchecked').map(el => el.innerText));
        assert.strictEqual(items.length, 2);
        assert.strictEqual(items.filter(t => /approval needed/i.test(t)).length, 1);
        assert.strictEqual(items.filter(t => /New reply/i.test(t)).length, 1);
        if (event.lastAssistantText) assert.ok(items.some(t => t.includes(event.lastAssistantText)));
        await tap('#notif-modal-close');
        await noActions('separate reply');
      }
    }

    async function feedback() {
      await search();
      await input('nothing148');
      await release('nothing148', { ok: true, results: [] });
      assert.match(await text('#cmd-modal'), /no (?:matches|results|sessions)|nothing found/i);
      assert.doesNotMatch(await text('#cmd-modal'), /clear filters/i);
      await input('partial148');
      await release('partial148', { ok: true, results: [hit('partial148', 'partial148', 'Limited history')],
        offlineHosts: [{ deviceId: 'other', deviceName: 'Office', mode: 'recent_only' }] });
      assert.match(await text('#cmd-modal'), /Limited history/);
      assert.match(await text('#cmd-status'), /partial history/i);
      await page(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); });
      await input('offline148');
      await release('offline148', 'offline');
      assert.match(await text('#cmd-status'), /offline/i);
      await evalJs('delete navigator.onLine');
      await input('failure148');
      await release('failure148', { ok: false, error: 'Search failed' });
      assert.match(await text('#cmd-status'), /failed|could not|couldn.t|unavailable/i);
      await tap('#cmd-retry');
      await release('failure148', { ok: true, results: [hit('retry148', 'failure148', 'Recovered transcript')] });
      assert.strictEqual((await results())[0]?.id, 'retry148');
      assert.ok(!await visible('#cmd-retry'));
      await tap('#cmd-close');
    }

    async function commands() {
      await search();
      await tap('#cmd-results [data-cmd-kind="more"]', true);
      assert.strictEqual(await text('#cmd-title'), 'All commands');
      assert.ok((await results()).every(r => !r.id), '#148 commands mode omits conversations');
      await input('Open Repos & Git Inspector');
      assert.strictEqual((await results()).find(r => r.act)?.act, 'tab-workspaces', '#148 old phrase finds Repositories');
      await sleep(300);
      assert.deepStrictEqual(await evalJs('queries148'), [], '#148 commands mode never searches transcripts');
      await tap('#cmd-results [data-cmd-kind="back"]', true);
      assert.strictEqual((await results())[0].id, 'latest148');
      await tap('#cmd-results [data-cmd-kind="more"]', true);
      await back();
      assert.strictEqual(await text('#cmd-title'), 'Search THEO');
      assert.strictEqual(await evalJs('document.activeElement.id'), 'cmd-input');
      assert.strictEqual(await evalJs('history.state?.overlay'), 'cmd-modal');
      // A state-changing match must not run just because it ranked first.
      await input('> Switch dark or daylight theme');
      assert.strictEqual((await results())[0]?.act, 'theme');
      const theme = await evalJs('document.documentElement.dataset.theme');
      await key('Enter');
      assert.ok(await visible('#cmd-modal'));
      assert.match(await text('#cmd-status'), /Enter again/i);
      assert.strictEqual(await evalJs('document.documentElement.dataset.theme'), theme);
      await input('> Fleet Claude Mode: Plan');
      const choice = (await results())[0];
      assert.strictEqual(choice?.act, 'claude-mode-plan', '#148 privileged command discoverable by old name');
      const prefs = () => evalJs('JSON.parse(localStorage.getItem("theo_remote_prefs_v1")).claudePermissionMode || null');
      const before = await prefs();
      await page(() => {
        const el = q148('#cmd-input');
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        for (const fields of [{ keyCode: 13, isComposing: true }, { keyCode: 229 }]) {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...fields }));
        }
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      });
      assert.strictEqual(await evalJs('confirmations148.length'), 0, '#148 IME Enter never activates');
      assert.ok(await visible('#cmd-modal') && !await visible('#cmd-confirm'));
      assert.strictEqual(await active(), 'cmd-input', '#148 IME leaves privileged result unarmed');
      await key('Enter');
      await sleep(200);
      assert.deepStrictEqual(await prefs(), before, '#148 plain Enter cannot silently change fleet permissions');
      await noActions('privileged Enter');
      assert.ok(!await visible('#cmd-confirm'));
      assert.match(await text('#cmd-status'), /Enter again/i);
      await page(() => {
        q148('#cmd-input').dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', repeat: true, bubbles: true, cancelable: true
        }));
      });
      assert.ok(!await visible('#cmd-confirm'), '#148 held Enter is one activation');
      await key('Enter');
      assert.strictEqual(await active(), 'cmd-confirm-cancel', '#148 repeat Enter cannot grant permission');
      await key('Escape');
      assert.ok(await visible('#cmd-modal') && !await visible('#cmd-confirm'));
      assert.strictEqual(await evalJs('document.activeElement.id'), 'cmd-input');
      assert.strictEqual(await active(), 'claude-mode-plan', '#148 cancelling retains the selected permission');
      await tap('#cmd-results [data-cmd-act="claude-mode-plan"]', true);
      assert.ok(await visible('#cmd-confirm') && !await visible('#phone-menu'));
      assert.match(await text('#cmd-confirm-text'), /plan/i);
      assert.match(await text('#cmd-confirm-text'), /fleet|(?:every|all) (?:your |connected )?(?:pc|device|computer)/i);
      await tap('#cmd-confirm-cancel');
      assert.ok(await visible('#cmd-modal') && !await visible('#cmd-confirm'));
      assert.deepStrictEqual(await prefs(), before, '#148 cancelling keeps the previous mode');
      assert.deepStrictEqual(await evalJs('queries148'), [], '#148 command prefix stays out of transcript search');
      await noActions('cancel permission change');
      await tap('#cmd-close');
    }

    async function desktop() {
      await boot(snap, 1440);
      await key('k', 2);
      await wait('document.activeElement === q148("#cmd-input")', 'desktop Ctrl+K');
      assert.strictEqual((await results())[0].id, 'latest148');
      assert.match(await text('#cmd-close'), /esc/i, '#148 desktop keeps the keyboard hint');
      await input('Open Settings & Fleet Pairing');
      assert.strictEqual((await results())[0]?.act, 'tab-analytics');
      await input('Attach Workspace');
      assert.strictEqual((await results())[0]?.act, 'pick-repo-file');
      await key('Enter');
      await wait('visible148(q148("#cmd-results [data-cmd-attach-repo]"))', 'dedicated repository picker');
      assert.strictEqual(await evalJs('all148("#cmd-results [data-cmd-attach-repo]").length'), 1);
      assert.match(await text('#cmd-results'), /Atlas/);
      assert.ok((await results()).every(r => !r.id && !r.act), '#148 repository mode is isolated');
      await key('Escape');
      await wait('!visible148(q148("#cmd-modal"))', 'close picker');
      await noActions('desktop search');
    }

    async function checkMenu() {
      await menu();
      const routes = await page(() => all148('#phone-menu > button').map(b => ({
        id: b.id, label: b.innerText.trim(), height: b.getBoundingClientRect().height
      })));
      assert.deepStrictEqual(routes.map(b => b.id), ['phone-menu-search', 'phone-menu-alerts', 'phone-menu-repos',
        'phone-menu-accounts', 'phone-menu-settings', 'phone-menu-vault'], '#148 app menu order ' + JSON.stringify(routes));
      assert.ok(routes.every(b => b.height >= 44));
      assert.match(routes[0].label, /^Search THEO$/i);
      assert.match(routes.at(-1).label, /Memory Vault.*(?:outside|external)/is);
      assert.strictEqual(await text('#phone-menu-resources'), 'Resources');
      assert.ok(!await visible('#phone-menu [data-phone-go="sessions"]'));
      await tap('#phone-menu [data-phone-close]');
    }

    async function sessionActions() {
      const tasks = [{ id: 'build148', state: 'running', summary: 'Fixture build', kind: 'task', startedAt: now - 12000 }];
      const busy = row('busy148', 'Review build', 1, {
        contextWindow: { usedTokens: 950000, limitTokens: 1000000 },
        bgTasks: tasks, bgRunningCount: 1, folder: 'Atlas', cwd: 'C:/fixture/Atlas', branch: 'main'
      });
      const plain = row('plain148', 'Plain conversation', 2, { folder: '', cwd: '', branch: '' });
      await boot({ ...snap, rows: [busy, plain, ...rows], workspaces: [] });
      const open = async id => {
        await tap('#sessions-full-list [data-session-id="' + id + '"] .sess-title', true);
        await wait('q148("#phone-thread").dataset.thread === ' + JSON.stringify(id), 'open ' + id);
      };
      await open(busy.id);
      await checkMenu();
      await tap('#btn-chat-more');
      const ids = await page(() => all148('#chat-more-menu [role="menuitem"]').map(b => b.id));
      assert.deepStrictEqual(ids.slice(0, 6), ['btn-chat-more-find', 'phone-index-open', 'btn-chat-more-files',
        'phone-tasks', 'btn-chat-more-rename', 'phone-git'], '#148 session menu order ' + JSON.stringify(ids));
      assert.ok(ids.includes('btn-chat-more-compact'), '#148 Compact available at 95%');
      assert.match(await text('#phone-tasks'), /\b1\b/);
      assert.match(await text('#chat-more-menu'), /Session tools/i);
      assert.ok(ids.includes('btn-chat-more-link') && ids.includes('btn-chat-more-orchestrate'));
      assert.doesNotMatch(await text('#chat-more-menu'), /Search THEO|Sync now|Memory Vault|Theme|Alerts/i);
      await tap('#btn-chat-more-find');
      assert.ok(!await visible('#chat-more-menu') && await visible('#chat-find-input'));
      await input('budget', '#chat-find-input');
      await wait('all148("#chat-stream mark.chat-search-mark").length === 2', 'Find in chat');
      await tap('[data-chat-search-nav="next"]');
      assert.strictEqual(await text('#chat-search-nav-bar .chat-search-nav-label'), '2 / 2');
      await tap('[data-chat-search-nav="close"]');
      const draft = 'Do not send this review';
      await input(draft, '#composer-input');
      await tap('#phone-thread');
      assert.ok(!await visible('#phone-index-open'), '#148 Jump belongs beside Find');
      const order = () => page(() => all148('#phone-switch-list button').map(b => b.dataset.switchSession));
      const before = await order();
      assert.ok(before.includes(plain.id) && before.length > 1);
      await page(() => {
        const test = window.__theoTestWs;
        const state = test.getState();
        const other = state.rows.find(r => r.id === 'old148');
        other.lastWorkedAt = other.at = Date.now();
        test.renderAll();
      });
      assert.deepStrictEqual(await order(), before, '#148 switcher cannot reorder during refresh');
      await tap('[data-switch-session="plain148"]', true);
      await wait('q148("#phone-thread").dataset.thread === "plain148"', 'switch title');
      await tap('#btn-chat-more');
      assert.ok(!await visible('#phone-tasks') && !await visible('#phone-git') && !await visible('#btn-chat-more-compact'), '#148 omit impossible actions');
      await tap('#phone-index-open');
      assert.ok(await visible('#phone-index') && !await visible('#chat-more-menu'));
      await tap('#phone-index [data-phone-close]');
      assert.strictEqual(await evalJs('q148("#composer-input").value'), '', '#148 other session did not inherit draft');
      await page(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); });
      await tap('#phone-thread');
      await tap('[data-switch-session="busy148"]', true);
      await wait('q148("#phone-thread").dataset.thread === "busy148"', 'offline resume');
      assert.strictEqual(await evalJs('q148("#composer-input").value'), draft, '#148 offline draft belongs to original session');
      await noActions('thread tools');
    }

    async function emptyHistory() {
      await boot({ ...snap, rows: [] });
      await search();
      const label = await text('#cmd-results');
      assert.match(label, /new session/i);
      const items = await results();
      assert.strictEqual(items[0]?.act, 'new-session');
      assert.ok(items.every(r => !r.id) && items.some(r => r.act === 'tab-workspaces'));
      await tap('#cmd-close');
      await noActions('empty history');
    }

    async function workers() {
      // A title alone is not evidence. Only an exact success reply to the
      // matching check may collapse, and a pending decision always wins.
      const token = 'THEO-OK-' + '0123456789abcdef'.repeat(2);
      const title = 'Read-only link check. Verify you can read the current workspace. If accessible reply exactly ' + token;
      const check = (id, age, extra) => row(id, title, age, { status: 'completed', lastAssistantText: token, ...extra });
      const marked = ['newestCheck148', 'otherCheck148'];
      const cases = [
        check(marked[0], 1), check(marked[1], 2),
        row('human148', 'Prepare the launch brief', 3),
        check('failed148', 5, { status: 'failed', dot: 'error' }),
        check('waiting148', 6, { status: 'waiting', dot: 'waiting' }),
        check('lookalike148', 7, { titleSource: 'user' }),
        check('unmarked148', 8, { title: 'Read-only link check. Verify the current workspace…' }),
        check('noReply148', 8, { lastAssistantText: '' }),
        check('mismatch148', 9, { lastAssistantText: token.replace(/f$/, '0') }),
        check('actionable148', 10)
      ];
      await boot({ ...snap, rows: cases, approvals: [{ ...approval, sessionId: 'actionable148' }] });
      const saved = () => page(() => window.__theoTestWs.getState().rows.map(r =>
        [r.id, r.title, r.titleSource || '', r.lastAssistantText || '', r.status, !!r.archived]));
      const before = await saved();
      await search();
      const collapsed = await results();
      const toggle = '#cmd-results [data-cmd-kind="checks"]';
      const ids = list => list.map(r => r.id).filter(Boolean).sort();
      console.log('#148 worker results', collapsed.map(r => r.id || r.title));
      assert.strictEqual(collapsed[0]?.id, 'human148', '#148 a more recent check group cannot precede a real conversation');
      assert.deepStrictEqual(ids(collapsed), cases.slice(2).map(r => r.id).sort(), '#148 keep exceptions individually visible');
      assert.strictEqual(collapsed.filter(r => /Show all/i.test(r.text)).length, 1);
      assert.match(await text(toggle), /\b2\b.*show all/is);
      await tap(toggle, true);
      assert.deepStrictEqual(ids(await results()), cases.map(r => r.id).sort());
      assert.strictEqual(await evalJs('q148(".cmd-checks").getAttribute("aria-expanded")'), 'true');
      await tap(toggle, true);
      assert.deepStrictEqual(ids(await results()), ids(collapsed));
      await input('read-only link check. verify you');
      await release('read-only link check. verify you', { ok: true, results: [] });
      assert.ok(!await visible(toggle));
      assert.deepStrictEqual(ids(await results()), cases.filter(r => r.title === title).map(r => r.id).sort());
      await tap('#cmd-close');
      assert.deepStrictEqual(await saved(), before, '#148 grouping is presentation only');
      const list = '#sessions-full-list';
      const summary = list + ' .sess-passed-checks > summary';
      const shown = () => page(() => all148('#sessions-full-list .session-card[data-session-id]').map(el => el.dataset.sessionId).sort());
      assert.ok(await visible(summary), '#148 Sessions folds verified checks in the same group');
      assert.match(await text(summary), /\b2\b.*show all/is);
      assert.deepStrictEqual(await shown(), ids(collapsed), '#148 failed, waiting, unverified and actionable stay visible');
      await tap(summary, true);
      assert.deepStrictEqual(await shown(), cases.map(r => r.id).sort());
      assert.deepStrictEqual(await page(() => all148('.sess-passed-checks[open] .session-card').map(el => el.dataset.sessionId).sort()),
        [...marked].sort(), '#148 inspect exactly the verified checks');
      await tap(summary, true);
      await tap('#sess-search-input');
      await input('read-only link check', '#sess-search-input');
      await release('read-only link check', { ok: true, results: [] });
      assert.ok(!await visible(summary));
      assert.deepStrictEqual(await shown(), cases.filter(r => r.id !== 'human148').map(r => r.id).sort());
      assert.deepStrictEqual(await saved(), before);
      await noActions('verified checks');
    }

    async function destinations() {
      const codexAccount = { email: 'studio148@example.com', available: true };
      const codex = { signedIn: true, account: codexAccount,
        accounts: [{ id: 'codex:' + codexAccount.email, provider: 'codex', active: true, available: true,
          account: codexAccount, usage: { at: now, limits: [{ key: 'weekly', label: 'Weekly', pct: 35 }] } }] };
      await boot({ ...snap, providers: { ...snap.providers, codex } });
      for (const [id, view] of [['repos', 'workspaces'], ['accounts', 'pulse'], ['settings', 'analytics']]) {
        await menu();
        await tap('#phone-menu-' + id);
        await wait('visible148(q148("#view-' + view + '.active"))', 'app destination ' + id);
        assert.ok(!await visible('#phone-menu') && !await evalJs('history.state?.overlay'));
        if (id === 'settings') {
          for (const [provider, identity, capacity] of [
            ['claude', /Claude.*fixture148/i, /90% (?:left|available|remaining)/i],
            ['codex', /Codex.*studio148/i, /65% (?:left|available|remaining)/i]
          ]) {
            const selector = '#settings-summary [data-summary-prov="' + provider + '"]';
            assert.ok(await visible(selector), '#148 Settings shows the signed-in ' + provider + ' account');
            const summary = await text(selector);
            assert.match(summary, identity);
            assert.match(summary, capacity);
          }
          assert.doesNotMatch(await text('#settings-summary'), /Antigravity/i);
          assert.match(await text('#settings-permission'), /every connected computer/i);
          assert.ok(await visible('#settings-appearance #btn-palette-picker'));
          assert.ok(await visible('#view-analytics a[href="/recovery/"]'));
          assert.ok(!await visible('#settings-diagnostics #btn-sync-now'));
          await tap('#settings-diagnostics summary', true);
          for (const selector of ['#btn-sync-now', '[data-open-pwa-speed]', '#btn-settings-connection']) {
            assert.ok(await visible('#settings-diagnostics ' + selector), '#148 Diagnostics offers ' + selector);
          }
          await tap('#settings-permission-change', true);
          assert.ok(await visible('#settings-devices[open] #settings-claude-mode-card button'));
          assert.ok(!await visible('#settings-devices [data-toggle-3p-quota]'), '#148 no unsupported provider');
        }
        await back();
        assert.ok(await visible('#view-sessions.active') && !await visible('#phone-menu'), '#148 Back from ' + id);
      }
      await noActions('navigation and diagnostics');
    }

    async function disconnected() {
      await boot({ ...snap, providers: {}, workspaces: [] });
      await page(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, value: false }); });
      await menu();
      assert.match(await text('#phone-menu-reconnect'), /reconnect/i);
      assert.ok(await visible('#phone-menu-reconnect'));
      await tap('#phone-menu-settings');
      assert.ok(await visible('#settings-accounts') && await visible('#settings-pair'));
      assert.match(await text('#settings-accounts'), /sign in/i);
      assert.ok(!await visible('#settings-permission') && !await visible('#settings-claude-mode-card'),
        '#148 hide unsupported Claude permissions while disconnected');
      assert.ok(await visible('#view-analytics a[href="/recovery/"]'));
      await tap('#settings-pair', true);
      assert.ok(await visible('#settings-devices[open] #input-pair-six-code'));
      await noActions('offline recovery');
    }

    async function filters() {
      await boot({ ...snap, rows: rows.map(r => ({ ...r, open: r.id === 'exact148' })) });
      await tap('#phone-more');
      await tap('#phone-filters [data-status-filter="open"]', true);
      if (await visible('#phone-filters')) await tap('#phone-filters [data-phone-close]', true);
      assert.match(await text('#phone-clear'), /Open tabs/i);
      assert.ok(await visible('#phone-filter-count'));
      assert.strictEqual(await text('#phone-filter-count'), '1');
      assert.match(await evalJs('q148("#phone-more").getAttribute("aria-label")'), /filters.*\b1\b/i);
      await tap('#sess-search-input');
      await input('budget', '#sess-search-input');
      await release('budget', { ok: true, results: [hit('exact148', 'budget', 'Old name')] });
      const card = '#sessions-full-list [data-session-id="exact148"]';
      assert.strictEqual(await text(card + ' .sess-title'), 'Budget');
      assert.strictEqual(await evalJs('all148("#sessions-full-list [data-open-search-hit=exact148]").length'), 1);
      assert.match(await text(card), /2 in chat/i);
      await tap('#phone-clear');
      assert.ok(!await visible('#phone-clear') && !await visible('#phone-filter-count'));
      assert.strictEqual(await evalJs('q148("#sess-search-input").value'), 'budget');
      await tap('#sess-search-clear');
      assert.strictEqual(await evalJs('q148("#sess-search-input").value'), '');
      await tap('#phone-search-cancel');
      assert.ok(await visible('#btn-sess-new-session'));
      assert.ok(!await visible('#phone-clear') && !await visible('#phone-filter-count'),
        '#148 Cancel must not resurrect explicitly cleared Open tabs');
      assert.ok(await visible('#sessions-full-list [data-session-id="second148"]'));
      await noActions('filter and clear');
    }

    async function projectFilters() {
      const matching = [row('project148', 'Budget notes', 1), row('provider148', 'Budget forecast', 2, { provider: 'antigravity' }),
        row('folder148', 'Budget totals', 3, { folder: 'Cedar' })];
      await boot({ ...snap, rows: matching });
      await tap('#phone-more');
      await page(() => {
        const project = q148('#phone-project');
        if (!visible148(project)) throw Error('Missing Project filter');
        project.value = 'Atlas';
        project.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await tap('#phone-filters [data-prov="claude"]', true);
      if (await visible('#phone-filters')) await tap('#phone-filters [data-phone-close]', true);
      const shown = () => page(() => all148('#sessions-full-list .session-card').map(el => el.dataset.sessionId).sort());
      assert.strictEqual(await text('#phone-filter-count'), '2');
      assert.deepStrictEqual(await shown(), ['project148']);
      await tap('#sess-search-input');
      await input('budget', '#sess-search-input');
      await release('budget', { ok: true, results: [] });
      await tap('#phone-clear');
      await release('budget', { ok: true, results: [] });
      assert.strictEqual(await evalJs('q148("#sess-search-input").value'), 'budget');
      const all = matching.map(r => r.id).sort();
      assert.deepStrictEqual(await shown(), all);
      await tap('#phone-search-cancel');
      assert.deepStrictEqual(await shown(), all, '#148 Cancel keeps all projects and providers after Clear');
      assert.ok(!await visible('#phone-clear') && !await visible('#phone-filter-count'));
      await tap('#phone-more');
      assert.strictEqual(await evalJs('q148("#phone-project").value'), '');
      assert.ok(await visible('#phone-filters [data-prov="all"].active'));
      await tap('#phone-filters [data-phone-close]', true);
      await noActions('provider and project clear');
    }

    async function names() {
      const generated = 'Context: [Plan: Layout review](conversation://12345678-abcd-abcd-abcd-0123456789ab)';
      const examples = [row('named148', generated, 1, { customTitle: 'Repositories migration' }),
        row('subject148', generated, 2), row('collision148', 'Settings & devices', 3)];
      await boot({ ...snap, rows: examples });
      const titles = ['Repositories migration', 'Layout review', 'Settings & devices'];
      for (const [index, r] of examples.entries()) {
        assert.strictEqual(await text('#sessions-full-list [data-session-id="' + r.id + '"] .sess-title'), titles[index]);
      }
      await search();
      assert.deepStrictEqual((await results()).filter(r => r.id).map(r => r.title), titles);
      await input('Settings & devices');
      const collision = await results();
      assert.strictEqual(collision[0].id, 'collision148', '#148 exact session title before same-named command');
      assert.ok(collision.some(r => r.act === 'tab-analytics'));
      await input('Repositories');
      const direct = await results();
      assert.strictEqual(direct[0].act, 'tab-workspaces', '#148 direct command before partial session');
      assert.ok(direct.some(r => r.id === 'named148'));
      await key('Enter');
      await wait('visible148(q148("#view-workspaces.active"))', 'keyboard opens repository list');
      assert.ok(!await visible('#phone-menu') && !await visible('#cmd-modal'));
      await back();
      assert.ok(await visible('#view-sessions.active') && !await evalJs('history.state?.overlay'),
        '#148 one Back after a command returns without a stale overlay');
      await noActions('same-named commands and sessions');
    }

    try {
      await boot();
      await recents();
      await closePaths();
      await search();
      await delayedResults();
      await names();
      await workers();
      await emptyHistory();
      await boot();
      await commands();
      await desktop();
      await boot();
      await jumpToMatch();
      await noActions('jump to transcript');
      await boot();
      await feedback();
      await noActions('search feedback');
      await boot();
      await deepReturn();
      await reorderedReturn();
      await filters();
      await projectFilters();
      await approvals();
      await approvals({ unread: true });
      await approvals({ retry: true });
      await distinctReply();
      await sessionActions();
      await destinations();
      await disconnected();
      console.log('[PASS] Adversarial #148: search ranking, keyboard, permissions and phone navigation');
    } finally {
      [srv.mockStatePayload, srv.mockThreadHandler] = previous;
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page(() => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        for (const key of ['theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_composer_drafts_v1',
          'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1']) localStorage.removeItem(key);
      });
    }
  }
};
