'use strict';

// #147. Exercise the rendered control at the tap point, including the second
// tap after Send changes state. All commands and speech stay in this page.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep, repoRoot, rootDir }) {
    const previous = [srv.mockStatePayload, srv.mockThreadHandler];
    const send = (method, params) => cdp.send(method, params, sessionId);
    const resize = width => send('Emulation.setDeviceMetricsOverride',
      { width, height: 844, deviceScaleFactor: 2, mobile: true });
    const wait = async (expr, label) => {
      for (let i = 0; i < 100; i++) {
        if (await evalJs(expr)) return;
        await sleep(40);
      }
      throw Error('#147 timeout waiting for ' + label);
    };
    const now = Date.now();
    const pc = { id: 'pc147', name: 'Studio', capabilities: ['claude'], online: true, local: true, lastSeen: now };
    const account = { email: 'writer147@example.com', available: true };
    const rows = ['Release notes', 'Review changes'].map((title, index) => ({
      id: 'chat147-' + index, title, deviceId: pc.id, deviceName: pc.name, folder: 'Atlas',
      provider: 'claude', model: 'Claude Opus 5.5', status: 'idle', dot: 'idle', open: true,
      unread: index === 1, stepCount: 7, at: now - 60000 * (index + 1)
    }));
    const state = {
      ok: true, generatedAt: now, device: { ...pc, role: 'host' }, devices: [pc],
      groups: [], approvals: [], rows, workspaces: [{ id: 'Atlas', name: 'Atlas', path: 'C:/fixture/Atlas' }],
      providers: { claude: { signedIn: true, account, models: ['Claude Opus 5.5'],
        accounts: [{ id: 'claude:' + account.email, provider: 'claude', active: true, available: true,
          account, usage: { at: now, limits: [{ key: 'weekly', label: 'Weekly', pct: 10 }] } }] } }
    };
    const threads = Object.fromEntries(rows.map((row, i) => [row.id, { ...row,
      contextWindow: { usedTokens: i ? 950000 : 200000, limitTokens: 1000000 }, messages: [
      { id: 'u147', role: 'user', text: 'Earlier question' },
      { id: 'a147', role: 'assistant', text: 'Earlier answer' }
    ] }]));
    function install() {
      window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
      window.commands147 = [];
      window.__THEO_TEST_QUARANTINE_RES = async cmd => {
        commands147.push(structuredClone(cmd));
        return { ok: true, mode: 'local_ws', out: { ok: true, threadId: cmd.threadId || 'sent147' } };
      };
      window.__THEO_MOCK_SPEECH_REC = class {
        start() { window.rec147 = this; this.onstart?.(); }
        stop() { this.onend?.(); }
        abort() { this.onend?.(); }
      };
      window.q147 = selector => document.querySelector(selector);
      window.shown147 = el => !!el?.getClientRects().length && getComputedStyle(el).visibility === 'visible';
      window.point147 = selector => {
        const el = q147(selector);
        if (!shown147(el) || el.disabled) return null;
        const { x, y, width, height } = el.getBoundingClientRect();
        const cx = x + width / 2, cy = y + height / 2;
        const hit = document.elementFromPoint(cx, cy);
        return { x: cx, y: cy, width, height, hit: el.contains(hit), target: hit?.id || hit?.tagName };
      };
      window.input147 = q147('#composer-input');
      window.type147 = (value, start = value.length, end = start) => {
        input147.focus();
        input147.value = value;
        input147.setSelectionRange(start, end);
        input147.dispatchEvent(new InputEvent('input', { bubbles: true }));
      };
    }
    const boot = async (width, prefs = {}, sessions = rows, overrides = {}) => {
      const snap = srv.mockStatePayload = { ...state, rows: sessions, ...overrides };
      srv.mockThreadHandler = sp => threads[sp.get('id')];
      await resize(width);
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await evalJs('(' + function seed(snapshot, threads, extra) {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        sessionStorage.removeItem('theo_toast_history_v1');
        for (const key of ['theo_composer_drafts_v1', 'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1'])
          localStorage.removeItem(key);
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions', lastNewSessionProvider: 'claude', ...extra
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({
          state: snapshot, snapshot, threads, updatedAt: Date.now()
        }));
      } + ')(...' + JSON.stringify([snap, sessions.length ? threads : {}, prefs]) + ')');
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && !!window.__theoTestWs', 'boot');
      await evalJs('(' + install + ')()');
      await sleep(300);
    };
    const touch = async ({ x, y }) => {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const target = async selector => {
      const p = await evalJs('point147(' + JSON.stringify(selector) + ')');
      // A translated 44px menu row can measure 43.999992px while it enters.
      // Ignore floating-point noise smaller than a single Blink layout unit (1/64px).
      const meetsMinimum = size => Math.round(size * 1000) >= 44000;
      assert.ok(p?.hit && meetsMinimum(p.width) && meetsMinimum(p.height), '#147 reachable 44px ' + selector + ' ' + JSON.stringify(p));
      return p;
    };
    const tap = async selector => touch(await target(selector));
    const startDraft = async () => {
      await tap('#btn-sess-new-session');
      await wait('document.activeElement === input147 && shown147(q147("#phone-auto"))', 'New focuses the message in one tap');
      await sleep(300);
    };

    const page = (fn, ...args) => evalJs('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const visible = selector => evalJs('shown147(q147(' + JSON.stringify(selector) + '))');
    const text = selector => page(s => q147(s).innerText.trim(), selector);
    const pick = async selector => {
      await page(s => q147(s).scrollIntoView({ block: 'center', behavior: 'instant' }), selector);
      await sleep(100);
      await tap(selector);
      await sleep(180);
    };
    const setup = async () => {
      await tap('#phone-auto');
      await wait('shown147(q147("#model-picker-popover"))', 'setup on one tap');
      await sleep(220);
      assert.ok(await evalJs('q147("#model-picker-popover").contains(document.activeElement) && q147("#phone-auto").getAttribute("aria-expanded") === "true"'),
        '#147 focus goes into setup');
    };
    const closeSetup = async () => {
      await tap('#btn-close-model-picker');
      await wait('!shown147(q147("#model-picker-popover"))', 'setup closed');
      await sleep(180);
    };
    const plus = async () => {
      await tap('#btn-composer-attach');
      await wait('shown147(q147("#composer-plus-menu"))', 'Plus on one tap');
      await sleep(180);
    };
    const attach = async () => {
      // Replace the native file chooser, keeping the real button and change handler.
      await page(() => {
        q147('#composer-file-input').onclick = e => {
          e.preventDefault();
          const d = new DataTransfer();
          d.items.add(new File(['proof'], 'proof.txt', { type: 'text/plain' }));
          e.target.files = d.files;
          e.target.dispatchEvent(new Event('change', { bubbles: true }));
        };
      });
      await plus();
      // Account/model confirmation toasts may still be fading over this row.
      await wait('point147("#btn-composer-plus-file")?.hit', 'file action clear of toasts');
      await tap('#btn-composer-plus-file');
      await wait('q147("#composer-attachments").innerText.includes("proof.txt")', 'attachment preview');
      await target('#composer-attachments .composer-attach-remove');
    };

    async function geometry() {
      assert.match(await evalJs('input147.placeholder'), /^Message\u2026$/);
      assert.strictEqual(await text('#chat-stream'), '', '#147 empty draft has no duplicate prompt');
      assert.ok(!await visible('#btn-chat-more') && !await visible('#composer-send-btn'), '#147 no draft More or empty Send');
      assert.match(await text('#phone-route-label'), /Default/i);
      assert.strictEqual(await text('#phone-auto-label'), 'Auto');
      assert.match(await text('#phone-access-label'), /^Full access$/, '#147 elevated default');
      await checkChevron(true);
      const menuName = await evalJs('q147("#phone-chat-menu").getAttribute("aria-label")');
      assert.match(menuName, /menu/i);
      assert.match(menuName, /\b1\b.*alert/i, '#147 Menu names the unread alert count');
      assert.strictEqual(await text('#phone-menu-count'), '1');
      assert.ok(!await visible('#chat-more-alert-dot'));

      // Double actual computed sizes, including px rules. Snapshot before
      // applying them so a child never gets four times its original size.
      for (const width of [320, 390, 432, 440]) {
        await resize(width);
        await sleep(180);
        for (const scale of [1, 2]) {
          const layout = await page(scale => {
            const tools = q147('#phone-tools'), setup = q147('#phone-auto');
            const fonts = Array.from(document.querySelectorAll('#phone-thread *, #phone-auto, #phone-auto *, #composer-input'),
              el => [el, parseFloat(getComputedStyle(el).fontSize)]);
            if (scale === 2) {
              for (const [el, px] of fonts) el.style.setProperty('font-size', px * 2 + 'px', 'important');
            }
            const r = setup.getBoundingClientRect(), f = input147.getBoundingClientRect();
            const route = q147('#phone-route-label'), access = q147('#phone-access-label');
            const fits = el => shown147(el) && el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1 &&
              el.scrollHeight <= el.clientHeight + 1;
            return {
              width: innerWidth, overflow: document.documentElement.scrollWidth - innerWidth,
              oneButton: Array.from(tools.querySelectorAll('button')).filter(shown147).map(b => b.id),
              full: r.width >= tools.clientWidth - 2 && r.width >= innerWidth - 40 && r.bottom <= f.top + 1,
              destination: fits(route), access: fits(access), summary: fits(setup),
              placeholder: input147.scrollWidth <= input147.clientWidth + 1,
              inView: f.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
            };
          }, scale);
          assert.deepStrictEqual(layout, { width, overflow: 0, oneButton: ['phone-auto'], full: true,
            destination: true, access: true, summary: true, placeholder: true, inView: true },
          '#147 ' + width + 'px at ' + (scale * 100) + '% ' + JSON.stringify(layout));
          for (const id of ['#phone-auto', '#btn-composer-attach', '#composer-input', '#btn-composer-voice',
            '#phone-chat-menu', '#view-chat [data-phone-back]', '#phone-thread']) await target(id);
          if (scale === 2) await page(() => {
            for (const el of document.querySelectorAll('#phone-thread *, #phone-auto, #phone-auto *, #composer-input'))
              el.style.removeProperty('font-size');
          });
        }
      }
      await resize(390);
      await sleep(200);
    }

    async function typing() {
      // Reproduce viewport shrink independently of focus. Opening setup
      // releases its fit, even before the browser reports the keyboard down.
      await page(() => {
        const vv = new EventTarget();
        Object.assign(vv, { height: 844, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1, pageTop: 0, pageLeft: 0 });
        input147.blur();
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
        window.keyboard147 = height => {
          vv.height = height;
          vv.dispatchEvent(new Event('resize'));
          window.dispatchEvent(new Event('resize'));
        };
        input147.focus();
        keyboard147(458);
      });
      await wait('document.documentElement.classList.contains("composer-kb-open")', 'keyboard fit');
      const voice = await target('#btn-composer-voice');
      await evalJs('type147("left right", 5, 8)');
      const action = await target('#composer-send-btn');
      assert.ok(!await visible('#btn-composer-voice') && Math.abs(action.x - voice.x) <= 1 &&
        Math.abs(action.y - voice.y) <= 1, '#147 Send replaces voice in place');
      await setup();
      assert.ok(await evalJs('!document.documentElement.classList.contains("composer-kb-open")'), '#147 setup releases keyboard fit');
      await evalJs('keyboard147(844)');
      assert.ok(await visible('#composer-device-select') && await visible('#composer-repo-select'));
      assert.ok(await visible('#phone-setup-link') && await visible('#phone-setup-orchestrate') &&
        await visible('#phone-setup-context'), '#147 new draft actions in setup');
      await closeSetup();
      assert.deepStrictEqual(await evalJs('[input147 === q147("#composer-input"), input147.selectionStart, input147.selectionEnd, input147.value]'),
        [true, 5, 8, 'left right'], '#147 sheet preserves selection');
      await evalJs('input147.blur()');
      await setup();
      await closeSetup();
      assert.ok(await evalJs('document.activeElement === q147("#phone-auto") && input147.selectionStart === 5 && input147.selectionEnd === 8'),
        '#147 dismissed keyboard stays dismissed');

      for (const [key, opener, before, pos, expected] of [
        ['@', '#btn-composer-mention', 'left right', 5, 'left @right'],
        ['/', '#btn-composer-slash', 'right', 0, '/ right']
      ]) {
        await page((before, pos) => type147(before, pos), before, pos);
        await plus();
        assert.ok(await evalJs('document.activeElement === input147'), '#147 Plus keeps focus');
        const labels = await text('#composer-plus-menu');
        for (const label of ['Photo or file', 'Mention file', 'Commands']) assert.ok(labels.includes(label), labels);
        await tap(opener);
        await wait('shown147(q147("#composer-slash-popover"))', 'inline ' + key);
        assert.deepStrictEqual(await evalJs('[input147.value, input147.selectionStart, document.activeElement === input147]'),
          [expected, pos + 1, true], '#147 two-tap insertion');
        await page((before, pos) => type147(before, pos), before, pos);
        await send('Input.insertText', { text: key });
        assert.deepStrictEqual(await evalJs('[input147.value, input147.selectionStart, shown147(q147("#composer-slash-popover"))]'),
          [before.slice(0, pos) + key + before.slice(pos), pos + 1, true], '#147 typed ' + key);
      }

      await evalJs('type147("prefix ")');
      await send('Input.imeSetComposition', { text: '東京', selectionStart: 2, selectionEnd: 2 });
      await evalJs('window.__theoTestWs.renderAll()');
      await send('Input.insertText', { text: '東京駅' });
      assert.deepStrictEqual(await evalJs('[input147 === q147("#composer-input"), input147.value, input147.selectionStart]'),
        [true, 'prefix 東京駅', 10], '#147 refresh during composition');
      await evalJs('keyboard147(458)');
      await wait('document.documentElement.classList.contains("composer-kb-open")', 'multiline keyboard');
      const initial = await evalJs('input147.clientHeight');
      await send('Input.insertText', { text: '\nline'.repeat(24) });
      await sleep(120);
      const tall = await evalJs('[input147.clientHeight, input147.scrollHeight, input147.scrollTop, getComputedStyle(input147).overflowY]');
      assert.ok(tall[0] > initial && tall[0] <= 180 && tall[1] > tall[0] &&
        tall[1] - tall[2] <= tall[0] + 2 && /auto|scroll/.test(tall[3]), '#147 scroll to last line ' + JSON.stringify(tall));
      for (const selector of ['#composer-input', '#composer-send-btn']) {
        const p = await target(selector);
        assert.ok(p.y + p.height / 2 <= 458, '#147 last line and Send clear the keyboard');
      }
      await evalJs('keyboard147(844); type147("")');
      await wait('!document.documentElement.classList.contains("composer-kb-open") && point147("#btn-composer-voice")?.y > 790',
        'voice back in the resting slot after keyboard dismissal');
      assert.deepStrictEqual(await evalJs('commands147'), []);
    }


    async function voice() {
      await tap('#btn-composer-voice');
      await wait('shown147(q147("#phone-voice")) && !!window.rec147', 'mock recording');
      await wait('/^0:0[1-9]$/.test(q147("#phone-voice-time").innerText)', 'elapsed recording time');
      await evalJs('rec147.onresult({ transcript: "keep" })');
      await tap('#phone-voice-done');
      await wait('!shown147(q147("#phone-voice")) && input147.value === "keep"', 'Finish keeps dictation');
      await plus();
      await tap('#btn-composer-plus-voice');
      await wait('shown147(q147("#phone-voice"))', 'dictation with text');
      await evalJs('rec147.onresult({ transcript: "discard" })');
      assert.match(await evalJs('input147.value'), /discard/);
      await tap('#phone-voice-cancel');
      await wait('!shown147(q147("#phone-voice")) && input147.value === "keep"', 'Cancel restores draft');
      assert.deepStrictEqual(await evalJs('commands147'), []);
      await page(() => {
        for (const name of ['__THEO_MOCK_SPEECH_REC', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder'])
          Object.defineProperty(window, name, { configurable: true, value: undefined });
        type147('');
      });
      assert.ok(!await visible('#btn-composer-voice'), '#147 unsupported voice is absent');
      await evalJs('type147("existing")');
      await plus();
      assert.ok(!await visible('#btn-composer-plus-voice'), '#147 no unsupported dictation in Plus');
      await tap('#btn-composer-attach');
    }

    async function chooseWorkspace() {
      await setup();
      await target('#composer-repo-select');
      await page(() => {
        const repo = q147('#composer-repo-select');
        repo.value = 'Atlas';
        repo.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await closeSetup();
      assert.match(await text('#phone-route-label'), /Atlas/);
    }

    async function manualSend() {
      await boot(390);
      await startDraft();
      await chooseWorkspace();
      await setup();
      await pick('[data-select-model-combo="claude-opus-5-6:medium"]');
      if (!await visible('#model-picker-popover')) await setup();
      await pick('#model-picker-accounts [data-picker-select-account]');
      if (await visible('#model-picker-popover')) await closeSetup();
      assert.match(await text('#phone-auto-label'), /Opus/i);
      assert.match(await text('#phone-pin-label'), /pinned.*writer147/i);
      assert.match(await text('#phone-access-label'), /^Full access$/);
      await attach();
      assert.strictEqual(await evalJs('input147.value'), '');
      assert.ok(!await visible('#btn-composer-voice'));
      await tap('#composer-send-btn');
      await wait('commands147.length > 0', 'file-only send');
      const sent = await evalJs('commands147');
      assert.deepStrictEqual(sent.map(c => [c.type, c.newSession, c.targetDeviceId, c.workspace, c.provider,
        c.model, c.effort, c.pinSessionAccount, c.accountId, c.attachments?.map(f => f.name)]),
        [['send', true, pc.id, 'Atlas', 'claude', 'claude-opus-5-6', 'medium', true,
          'claude:' + account.email, ['proof.txt']]], '#147 attachment-only send keeps explicit choices');
    }

    async function inlineRemedy(label) {
      // Measure before touching any other UI or waiting for a toast to go away.
      assert.ok(!await visible('#model-picker-popover'), '#147 Setup must not cover ' + label);
      const clear = await page(() => ['#phone-send-note-text', '#phone-send-note-act'].every(selector => {
        const el = q147(selector);
        if (!shown147(el)) return false;
        const box = el.getBoundingClientRect();
        if (box.top < 0 || box.left < 0 || box.bottom > visualViewport.height || box.right > innerWidth) return false;
        return [0.15, 0.5, 0.85].every(x => [0.25, 0.75].every(y =>
          el.contains(document.elementFromPoint(box.left + box.width * x, box.top + box.height * y))));
      }));
      assert.ok(clear, '#147 readable reason and unobscured ' + label);
      await target('#phone-send-note-act');
      assert.strictEqual(await text('#phone-send-note-act'), label);
    }

    async function recovery(accountRefused = false) {
      await boot(390);
      await startDraft();
      await chooseWorkspace();
      await attach();
      await page(accountRefused => {
        type147('keep this');
        window.__THEO_TEST_QUARANTINE_RES = async cmd => {
          commands147.push(structuredClone(cmd));
          return accountRefused
            ? { ok: false, noRetry: true, blocked: 'account_limit', error: 'Account at limit' }
            : { ok: false, noRetry: true, error: 'Computer offline' };
        };
      }, accountRefused);
      await tap('#composer-send-btn');
      await wait('input147.value === "keep this" && shown147(q147("#phone-send-note"))', 'inline refusal');
      assert.match(await text('#phone-send-note-text'), accountRefused ? /account at limit/i : /offline/i);
      assert.match(await text('#composer-attachments'), /proof\.txt/);
      assert.strictEqual(await evalJs('q147("#composer-repo-select").value'), 'Atlas');
      if (!accountRefused) {
        await tap('#composer-send-btn');
        await sleep(120);
        assert.strictEqual(await evalJs('commands147.length'), 1, '#147 rapid refusal must not send the restored draft twice');
        assert.match(await text('#phone-send-note-text'), /send again/i);
      }
      await inlineRemedy(accountRefused ? 'Choose account' : 'Retry connection');
      await tap('#phone-send-note-act');
      if (accountRefused) {
        await wait('shown147(q147("#model-picker-accounts [data-picker-select-account]"))', 'Choose account opens choices');
        await closeSetup();
      }
      await sleep(500);
      assert.deepStrictEqual(await evalJs('commands147.map(c => [c.type, c.workspace, c.prompt, c.attachments[0]?.name])'),
        [['send', 'Atlas', 'keep this', 'proof.txt']], '#147 recovery must never replay a refused send');
      assert.strictEqual(await evalJs('input147.value'), 'keep this');
      assert.match(await text('#composer-attachments'), /proof\.txt/);
    }

    const reply = { activeTab: 'chat', composerMode: 'reply', selectedThreadId: rows[0].id, openEditorTabs: [rows[0].id] };
    async function rapidTap(width) {
      await boot(width, reply);
      await evalJs('type147("reply once")');
      await sleep(180);
      const point = await target('#composer-send-btn');
      await touch(point);
      // Same coordinates even when the button or its meaning changed.
      await sleep(85);
      await touch(point);
      await wait('commands147.length > 0', 'reply dispatch');
      await sleep(500);
      assert.deepStrictEqual(await evalJs('commands147.map(c => [c.type, c.threadId, c.newSession, c.prompt, c.action || ""])'),
        [['send', rows[0].id, false, 'reply once', '']], '#147 second touch must not interrupt at ' + width);
      assert.ok(await evalJs('!window.rec147'), '#147 no accidental microphone');
      const stop = await visible('#btn-chat-stop') ? '#btn-chat-stop' : '#composer-send-btn.is-stop';
      await target(stop);
      assert.match(await page(s => q147(s).getAttribute('aria-label'), stop), /stop/i);
    }


    async function header() {
      await boot(390, {}, []);
      await startDraft();
      assert.ok(await evalJs('q147("#phone-thread").tabIndex < 0 && !q147("#phone-thread").hasAttribute("aria-haspopup")'),
        '#147 no switcher advertised with empty history');
      await checkChevron(false);
      await tap('#phone-thread');
      assert.ok(!await visible('#phone-switcher'));
      await boot(390);
      await startDraft();
      await setup();
      await pick('#phone-setup-link');
      await wait('shown147(q147("#link-parent-close"))', 'new draft link');
      assert.ok(!await visible('#model-picker-popover'));
      await tap('#link-parent-close');
      await setup();
      await pick('#phone-setup-orchestrate');
      await wait('shown147(q147("#btn-auto-back-to-chat"))', 'Orchestration');
      assert.ok(!await visible('#model-picker-popover'));
      await tap('#btn-auto-back-to-chat');
      await wait('shown147(input147)', 'back to draft');
      await evalJs('type147("parked 147")');
      await tap('#phone-thread');
      await wait('shown147(q147("#phone-switcher"))', 'switch on title');
      assert.ok(!await visible('#phone-index-open'));
      await pick('[data-switch-session="chat147-0"]');
      await wait('q147("#phone-thread").dataset.thread === "chat147-0"', 'reply target');
      assert.match(await text('#phone-thread'), /Release notes[\s\S]*Atlas/);
      assert.doesNotMatch(await text('#phone-auto'), /Atlas/);
      assert.ok(!await visible('#phone-route-label') && !await visible('#phone-context-warn'));
      await tap('#btn-chat-more');
      await wait('shown147(q147("#phone-index-open"))', 'Jump in session menu');
      await pick('#phone-index-open');
      await wait('q147("#phone-index").open', 'Jump to conversation');
      assert.ok(!await visible('#chat-more-menu'));
      assert.match(await text('#phone-index .phone-index-list'), /Earlier question/);
      await tap('#phone-index [data-phone-close]');
      await checkChevron(true);
      await setup();
      assert.ok(!await visible('#composer-repo-select') && !await visible('#composer-device-select'),
        '#147 route is fixed on replies');
      assert.match(await text('#phone-setup-context'), /Context window.*%/i);
      await closeSetup();
      await tap('#phone-thread');
      await wait('shown147(q147("#phone-switcher"))', 'resume parked draft');
      const groups = await evalJs('Array.from(document.querySelectorAll("#phone-switch-list h3"), h => h.innerText)');
      assert.strictEqual(groups[0], 'Unsent drafts');
      await pick('[data-switch-session="__new__"]');
      await wait('input147.value === "parked 147"', 'draft restored after switching');
      assert.deepStrictEqual(await evalJs('commands147'), []);
    }

    async function contextWarning() {
      await boot(390, { ...reply, selectedThreadId: rows[1].id, openEditorTabs: [rows[1].id] });
      await wait('shown147(q147("#phone-context-warn"))', 'context warning');
      assert.match(await text('#phone-context-warn'), /9[0-9]%/);
      await tap('#phone-context-warn');
      await wait('shown147(q147("#ctx-popover"))', 'context remedy');
      await target('#btn-ctx-compact');
      assert.deepStrictEqual(await evalJs('commands147'), [], '#147 opening context never compacts');
    }

    async function blocked(kind, remedy) {
      const overrides = kind === 'pair' ? { devices: [], device: null } :
        { devices: [{ ...pc, online: false, local: false }], device: null };
      await boot(390, kind === 'pair' ? {} : { composerTargetDevice: pc.id }, [], overrides);
      await startDraft();
      await evalJs('type147("not delivered")');
      await tap('#composer-send-btn');
      await wait('shown147(q147("#phone-send-note"))', kind + ' guidance');
      await inlineRemedy(remedy);
      assert.match(await text('#phone-send-note-text'), /computer|connect/i);
      assert.strictEqual(await evalJs('input147.value'), 'not delivered');
      assert.deepStrictEqual(await evalJs('commands147'), []);
    }

    // Exercise the same fallback as a disconnected new draft. As in #67,
    // isolate transport.js with no sockets, no bridge and a fake relay. Only
    // its queue and storage belong to the page. Keep headless quarantine on.
    async function queuedDraft() {
      await boot(390, { composerTargetDevice: pc.id });
      await startDraft();
      await chooseWorkspace();
      await attach();
      const prompt = 'Keep this offline brief';
      await page(value => type147(value), prompt);
      const source = require('fs').readFileSync(require('path').join(repoRoot || rootDir, 'js', 'transport.js'), 'utf8');
      const start = source.indexOf('  function cleanTargetThreadId(');
      const end = source.indexOf('  async function flushOutbox()', start);
      assert.ok(start >= 0 && end > start && source.slice(start, end).includes('async function dispatchRemoteCommand('));
      const priorOutbox = await evalJs('localStorage.getItem("theo_remote_outbox_v1")');
      await evalJs(`(() => {
        const api = window.__theoTestWs.getModelRecommenderApi();
        const cloudCfg = { url: '/fixture147', key: 'fixture' };
        const localWsAuthed = false, edgeWsAuthed = false, localWsDevice = null, connMode = 'offline';
        const refreshCloudConfig = () => {};
        let cloudCmdChain = Promise.resolve();
        window.relay147 = [];
        const fetch = async (url, opts) => {
          relay147.push([url, JSON.parse(opts.body).op]);
          return Response.json({ ok: false, error: 'Fixture unavailable' }, { status: 503 });
        };
        window.mock147 = api.withMockRemoteDispatchForTest(
          () => new Promise(resolve => { window.done147 = resolve; }),
          async function(request) {
            commands147.push(structuredClone(request));
            if (request.type !== 'send') throw Error('Unexpected command ' + request.type);
            const host = this;
            const S = {
              prefs: host.prefs, appState: host.appState, commandProviderRefusal: host.commandProviderRefusal,
              STORAGE_KEYS: host.STORAGE_KEYS, saveJson: host.saveJson, recordFreqUsage: () => {},
              get outbox() { return host.outbox; }, set outbox(value) { host.outbox = value; }
            };
            const renderOutboxBadge = host.renderOutboxBadge;
            ${source.slice(start, end)}
            return dispatchRemoteCommand(request);
          });
      })()`);
      try {
        await tap('#composer-send-btn');
        await wait('commands147.length > 0', 'offline send');
        await wait('JSON.parse(localStorage.getItem("theo_remote_outbox_v1") || "[]").length > 0', 'persisted outbox');
        await sleep(700);
        const pending = () => evalJs('JSON.parse(localStorage.getItem("theo_remote_outbox_v1") || "[]")');
        const queue = await pending();
        const summary = await page(() => ({
          attempts: commands147.length, relay: relay147,
          stop: shown147(q147('#btn-chat-stop')) || shown147(q147('#composer-send-btn.is-stop')),
          transcript: q147('#chat-stream').innerText, note: shown147(q147('#phone-send-note')) && q147('#phone-send-note').innerText
        }));
        console.log('#147 offline new draft', JSON.stringify({ queued: queue.length, ...summary }));
        assert.deepStrictEqual(summary.relay, [['/fixture147', 'get_control']], '#147 relay failed before submission');
        assert.strictEqual(queue.length, 1, '#147 exactly one pending command');
        const [item] = queue;
        assert.deepStrictEqual([item.type, item.newSession, item.prompt, item.provider, item.targetDeviceId, item.workspace,
          item.attachments.map(f => [f.name, f.textContent])], ['send', true, prompt, 'claude', pc.id, 'Atlas', [['proof.txt', 'proof']]]);
        assert.strictEqual(item.id, await evalJs('commands147[0].cmdId'));
        assert.ok(!summary.stop, '#147 a draft held only on this device must not offer Stop');
        assert.ok(summary.transcript.includes(prompt) && summary.transcript.includes('proof.txt'));
        const status = '#chat-stream [data-delivery-cmd="' + item.id + '"][data-delivery-stage="saved"]';
        assert.ok(await visible(status), '#147 local status on the matching message');
        assert.match(await text(status), /queued.*not sent/i);
        assert.match(await text('#phone-send-note-text'), /queued.*not sent.*Studio/is);
        await inlineRemedy('Cancel queued send');
        await evalJs('window.__theoTestWs.renderAll()');
        await sleep(350);
        await inlineRemedy('Cancel queued send');
        assert.strictEqual(await evalJs('q147("#chat-stream").querySelectorAll("[data-delivery-cmd]").length'), 1);
        assert.match(await text(status), /queued for Studio.*not sent/is);
        assert.ok(!await visible(status + ' [data-delivery-action="cancel"]'), '#147 one visible cancellation control');
        assert.deepStrictEqual(await pending(), queue, '#147 refreshing keeps the exact outbox item');
        assert.strictEqual(await evalJs('commands147.length'), 1);
        // This cancels only the local copy. The mock refuses any PC interrupt.
        await tap('#phone-send-note-act');
        await wait('q147("#phone-send-note-act").innerText.trim() === "Restore draft"', 'restore local draft');
        assert.deepStrictEqual(await pending(), [], '#147 cancelled command cannot replay');
        await inlineRemedy('Restore draft');
        await tap('#phone-send-note-act');
        await wait('input147.value === ' + JSON.stringify(prompt), 'queued text restored');
        assert.match(await text('#composer-attachments'), /proof\.txt/);
        assert.strictEqual(await evalJs('q147("#composer-repo-select").value'), 'Atlas');
        assert.strictEqual(await evalJs('q147("#composer-device-select").value'), pc.id);
        assert.deepStrictEqual(await evalJs('commands147.map(c => c.cmdId)'), [item.id], '#147 no replay or Stop');
        assert.deepStrictEqual(await evalJs('relay147'), summary.relay);
        assert.deepStrictEqual(await pending(), []);
      } finally {
        await evalJs('done147(); mock147');
        await page(previousOutbox => {
          for (const cmd of commands147) localStorage.removeItem('theo_delivery_v1:' + cmd.cmdId);
          if (previousOutbox === null) localStorage.removeItem('theo_remote_outbox_v1');
          else localStorage.setItem('theo_remote_outbox_v1', previousOutbox);
        }, priorOutbox);
      }
    }

    async function queued() {
      await boot(390, reply);
      await page(() => {
        type147('waiting for connection');
        window.__THEO_TEST_QUARANTINE_RES = async cmd => {
          commands147.push(structuredClone(cmd));
          return { ok: true, mode: 'queued' };
        };
      });
      await tap('#composer-send-btn');
      // The phone renders Sending before the mocked delivery resolves.
      // Keep the final text and exact command assertions independent of the wait.
      await wait(`(() => {
        const status = q147('#chat-stream [data-delivery-message]');
        return shown147(status) && status.innerText.trim() !== 'Sending';
      })()`, 'queued delivery');
      const status = await text('#chat-stream [data-delivery-message]');
      assert.match(status, /saved on this device|queued/i);
      assert.doesNotMatch(status, /\bsent\b/i);
      assert.deepStrictEqual(await evalJs('commands147.map(c => [c.type, c.threadId])'), [['send', rows[0].id]]);
    }


    // Phone drafts across a switch, uncertain and refused sends, two possible computers.
    // A touch at a control that need not be a 44px target.
    const press = async selector => {
      const p = await evalJs('point147(' + JSON.stringify(selector) + ')');
      assert.ok(p?.hit, '#147 reachable ' + selector + ' ' + JSON.stringify(p));
      await touch(p);
      await sleep(200);
    };
    const sends = () => evalJs('commands147.filter(c => c.type === "send").map(c => [c.threadId || "", c.prompt, (c.attachments || []).map(f => f.name).join()])');
    const draft = () => page(() => {
      const el = q147('#composer-input');
      return [el.value, el.selectionStart, el.selectionEnd, /proof\.txt/.test(q147('#composer-attachments').innerText)];
    });
    const switchTo = async id => {
      await tap('#phone-thread');
      await wait('shown147(q147("#phone-switcher"))', 'switcher');
      await pick('[data-switch-session="' + id + '"]');
      await wait('q147("#phone-thread").dataset.thread === ' + JSON.stringify(id), 'switch to ' + id);
      await sleep(250);
    };
    const status = '#chat-stream [data-delivery-cmd]';
    const transcript = () => page(() => q147('#chat-stream').innerText);
    // An unfinished delivery is kept on the device and resumed by the next page. Start each case without one.
    const forgetDeliveries = async () => {
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page(() => {
        for (const key of Object.keys(localStorage)) if (key.startsWith('theo_delivery_v1:')) localStorage.removeItem(key);
        return new Promise(done => {
          const gone = indexedDB.deleteDatabase('theo_delivery_outbox_v1');
          gone.onsuccess = gone.onerror = gone.onblocked = () => done(true);
        });
      });
    };
    const start = async (...args) => {
      await forgetDeliveries();
      await boot(...args);
    };

    async function switchKeepsDraft() {
      await start(390, reply);
      await attach();
      await evalJs('type147("left middle right", 5, 11)');
      await sleep(300);
      await switchTo('chat147-1');
      assert.deepStrictEqual(await draft(), ['', 0, 0, false], '#147 another session opens with its own empty box');
      await evalJs('type147("second thought", 6)');
      await sleep(300);
      // Back to the list and into the first session again: its text, its file and the selection in the middle return.
      await tap('#view-chat [data-phone-back]');
      await wait('shown147(q147("#view-sessions.active"))', 'Sessions');
      await press('#sessions-full-list [data-session-id="chat147-0"] .sess-title');
      await wait('q147("#phone-thread").dataset.thread === "chat147-0"', 'the first session again');
      await sleep(300);
      assert.deepStrictEqual(await draft(), ['left middle right', 5, 11, true], '#147 a draft returns with its file and its selection');
      await switchTo('chat147-1');
      assert.deepStrictEqual(await draft(), ['second thought', 6, 6, false], '#147 the other draft keeps its own caret');
      assert.deepStrictEqual(await sends(), [], '#147 switching sends nothing');
    }

    // The PC may have taken a prompt whose answer never came back. Nothing is sent again before that is checked.
    async function uncertainSend(pcHasIt) {
      // With a bridge address the page reads this fixture's transcript, as it reads a PC's.
      await start(390, { ...reply, customBridgeUrl: baseUrl });
      await page(() => {
        type147('ship it once');
        window.__THEO_TEST_QUARANTINE_RES = async cmd => {
          commands147.push(structuredClone(cmd));
          if (cmd.type === 'send' && commands147.filter(c => c.type === 'send').length === 1) throw Error('Fixture link dropped');
          return { ok: true, mode: 'local_ws', out: { ok: true, threadId: cmd.threadId || 'sent147' } };
        };
        // Check and Restore sit on the prompt's own status row or on the note above the message box.
        window.action147 = name => {
          const row = q147('#chat-stream [data-delivery-cmd] [data-delivery-action="' + name + '"]');
          if (shown147(row) && !row.disabled) return row;
          const note = q147('#phone-send-note-act');
          return shown147(note) && !note.disabled && new RegExp(name, 'i').test(note.innerText) ? note : null;
        };
        window.told147 = () => [q147('#chat-stream [data-delivery-cmd]')?.innerText || '',
          shown147(q147('#phone-send-note')) ? q147('#phone-send-note').innerText : ''].join('\n');
      });
      const act = async name => {
        const p = await page(name => {
          const el = action147(name);
          if (!el) return null;
          el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
          const b = el.getBoundingClientRect();
          const x = b.x + b.width / 2, y = b.y + b.height / 2;
          return { x, y, hit: el.contains(document.elementFromPoint(x, y)) };
        }, name);
        assert.ok(p?.hit, '#147 reachable ' + name + ' ' + JSON.stringify(p));
        await touch(p);
        await sleep(200);
      };
      await tap('#composer-send-btn');
      await wait('!!action147("check")', 'an unconfirmed send offers a check');
      const waiting = await evalJs('told147()');
      assert.match(waiting, /waiting|checking|unconfirmed/i);
      assert.doesNotMatch(waiting, /\bsent\b|received|delivered/i, '#147 no success before the computer confirms');
      assert.ok(!await evalJs('!!action147("restore")'), '#147 no resend path while the first check runs');
      assert.ok((await transcript()).includes('ship it once') && await evalJs('input147.value === ""'), '#147 the prompt stays on screen, out of the box');
      const settled = '!action147("check") && !action147("restore") && !q147(' + JSON.stringify(status) + ')';
      if (pcHasIt) {
        // The transcript on the computer holds the prompt. One check settles it, with no second send.
        srv.mockThreadHandler = sp => ({ ...threads[sp.get('id')], messages: [...threads[sp.get('id')].messages,
          { id: 'u147-kept', role: 'user', text: 'ship it once', createdAt: new Date(Date.now() + 1000).toISOString() }] });
        await act('check');
        await wait(settled, 'the check finds the prompt on the computer');
        assert.strictEqual((await transcript()).split('ship it once').length - 1, 1, '#147 a confirmed prompt shows once');
        assert.deepStrictEqual(await sends(), [[rows[0].id, 'ship it once', '']], '#147 a check never sends again');
        return;
      }
      // The computer does not have it. The check finds nothing and the half-minute wait runs out (the page clock is
      // moved on): still one send, the prompt still on screen, and no success claimed.
      await act('check');
      await sleep(600);
      await evalJs('(() => { const now = Date.now; Date.now = () => now() + 31000; })()');
      for (let n = 0; n < 60 && !/unconfirmed/i.test(await text(status)); n++) await sleep(200);
      assert.match(await text(status), /unconfirmed/i, '#147 the timed-out status stays unconfirmed');
      await sleep(400);
      const unanswered = await evalJs('told147()');
      assert.match(unanswered, /unconfirmed/i, '#147 an unanswered check ends as unconfirmed');
      assert.doesNotMatch(unanswered, /\bsent\b|received|delivered/i);
      assert.ok((await transcript()).includes('ship it once'), '#147 an unconfirmed prompt stays readable');
      assert.deepStrictEqual(await sends(), [[rows[0].id, 'ship it once', '']], '#147 nothing is resent on its own');
      assert.ok(!await evalJs('!!action147("restore")'), '#147 timeout alone cannot enable a duplicate send');
      assert.ok(await evalJs('!!action147("check")'), '#147 the same prompt can still be checked');
      // Only a matching terminal receipt can unlock recovery. A late reply from a different PC is irrelevant.
      const refuse = deviceId => page(deviceId => {
        const id = commands147.find(c => c.type === 'send').cmdId;
        return window.__theoDelivery.note(id, { cmdId: id, deviceId, deliveryVersion: 1, revision: 1,
          state: 'failed', error: 'Fixture refused' });
      }, deviceId);
      assert.strictEqual(await refuse('wrong147'), false, '#147 ignore a refusal for another computer');
      assert.ok(!await evalJs('!!action147("restore")'));
      assert.strictEqual(await refuse(pc.id), true, '#147 the original computer confirms a refusal');
      await wait('!!action147("restore")', 'restore after confirmed refusal');
      assert.strictEqual((await sends()).length, 1, '#147 even a refusal never auto-resends');
      await act('restore');
      await wait('input147.value === "ship it once" && ' + settled, 'Restore draft returns the prompt');
      await tap('#composer-send-btn');
      await wait('commands147.filter(c => c.type === "send").length === 2', 'the owner sends again');
      await sleep(400);
      const ids = await evalJs('commands147.filter(c => c.type === "send").map(c => c.cmdId)');
      assert.ok(ids[0] && ids[1] && ids[0] !== ids[1] && (await sends()).length === 2, '#147 one new command for the owner\'s resend: ' + ids);
    }

    // A slow send is refused after the owner moved on. The text and file go back to the session they were written for.
    async function refusedAfterSwitch() {
      await start(390, reply);
      await attach();
      await page(() => {
        type147('needs the file');
        window.__THEO_TEST_QUARANTINE_RES = cmd => {
          commands147.push(structuredClone(cmd));
          if (cmd.type !== 'send') return Promise.resolve({ ok: true, mode: 'local_ws', out: { ok: true } });
          return new Promise(done => { window.refuse147 = () => done({ ok: false, error: 'Computer busy' }); });
        };
      });
      await tap('#composer-send-btn');
      await wait('typeof window.refuse147 === "function"', 'a slow send in flight');
      assert.doesNotMatch(await text(status), /\bsent\b|received|delivered/i, '#147 a send in flight is not shown as sent');
      await switchTo('chat147-1');
      await evalJs('type147("other work", 3)');
      await sleep(300);
      await evalJs('refuse147()');
      await sleep(600);
      assert.deepStrictEqual(await draft(), ['other work', 3, 3, false], '#147 a refusal elsewhere leaves this box alone');
      await switchTo('chat147-0');
      await wait('q147("#composer-input").value === "needs the file"', 'the refused prompt is back in its own session');
      assert.match(await text('#composer-attachments'), /proof\.txt/);
      assert.ok(await visible('#composer-send-btn'), '#147 Send shows for the returned draft');
      assert.deepStrictEqual(await sends(), [[rows[0].id, 'needs the file', 'proof.txt']], '#147 a refused send is not retried');
    }

    // Two computers could take a new session. The app asks and sends nothing until the owner chooses.
    async function ambiguousDestination() {
      const office = { ...pc, id: 'pc147b', name: 'Office', local: false };
      const fleet = { devices: [pc, office], providersByDevice: { [office.id]: state.providers },
        workspaces: [{ ...state.workspaces[0], deviceId: pc.id },
          { id: 'Atlas-office', name: 'Atlas', path: 'D:/fixture/Atlas', deviceId: office.id }] };
      await start(390, {}, rows, fleet);
      await startDraft();
      assert.match(await text('#phone-route-label'), /choose/i, '#147 the draft says a destination is needed');
      await evalJs('type147("which computer")');
      await tap('#composer-send-btn');
      await wait('shown147(q147("#phone-send-note"))', 'the send is held for a destination');
      assert.match(await text('#phone-send-note-text'), /choose a computer/i);
      await inlineRemedy('Choose destination');
      assert.deepStrictEqual([await evalJs('commands147'), await evalJs('input147.value')], [[], 'which computer'],
        '#147 nothing is sent while two computers could take it');
      await tap('#phone-send-note-act');
      await wait('shown147(q147("#composer-device-select"))', 'the remedy opens the destination');
      await page(id => {
        const device = q147('#composer-device-select');
        device.value = id;
        device.dispatchEvent(new Event('change', { bubbles: true }));
      }, office.id);
      await closeSetup();
      assert.match(await text('#phone-route-label'), /Office/);
      await tap('#composer-send-btn');
      await wait('commands147.length > 0', 'send to the chosen computer');
      await sleep(300);
      assert.deepStrictEqual(await evalJs('commands147.filter(c => c.type === "send").map(c => [c.newSession, c.targetDeviceId, c.prompt])'),
        [[true, office.id, 'which computer']], '#147 one send, to the computer the owner chose');

      // One computer when the draft starts, so one tap is enough. A second one appearing, or the first one dropping,
      // never moves the draft to another computer.
      await start(390);
      await startDraft();
      await evalJs('type147("stay on Studio")');
      await page((pc, office) => {
        const test = window.__theoTestWs;
        test.getState().devices = [pc, office];
        test.renderAll();
      }, pc, office);
      await sleep(300);
      assert.match(await text('#phone-route-label'), /Studio/, '#147 the draft keeps the computer it started on');
      await page(id => {
        const test = window.__theoTestWs;
        test.getState().devices.find(d => d.id === id).local = false;
        test.setFleetDeviceOnline(id, false);
        test.renderAll();
      }, pc.id);
      await sleep(300);
      await tap('#composer-send-btn');
      await wait('shown147(q147("#phone-send-note"))', 'the send is held while its computer is away');
      assert.match(await text('#phone-send-note-text'), /unavailable|reconnect|offline/i);
      assert.deepStrictEqual([await evalJs('commands147'), await evalJs('input147.value')], [[], 'stay on Studio'],
        '#147 a draft is never rerouted to another computer on its own');
    }

    // Measure the painted arrow relative to the letters, not the full-width
    // switch target. The header's right edge can be a long way from a short title.
    async function checkChevron(switchable) {
      const { root } = await send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#phone-thread' });
      const { node } = await send('DOM.describeNode', { nodeId });
      const arrow = node.pseudoElements?.find(el => el.pseudoType === 'after');
      assert.strictEqual(!!arrow, switchable, '#147 chevron only on a switchable title');
      if (!switchable) return;
      const { model } = await send('DOM.getBoxModel', { backendNodeId: arrow.backendNodeId });
      const title = await page(() => {
        const range = document.createRange();
        range.selectNodeContents(q147('#chat-session-title'));
        const { right, top, bottom } = range.getBoundingClientRect();
        return { right, top, bottom, role: q147('#phone-thread').getAttribute('role') };
      });
      const x = (model.border[0] + model.border[4]) / 2;
      const y = (model.border[1] + model.border[5]) / 2;
      assert.strictEqual(title.role, 'button');
      assert.ok(x > title.right && x - title.right <= 24 && y >= title.top && y <= title.bottom,
        '#147 chevron next to title ' + JSON.stringify({ title, x, y }));
      assert.ok(await page((x, y) => q147('#phone-thread').contains(document.elementFromPoint(x, y)), x, y));
    }

    try {
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await boot(390);
      await startDraft();
      const tools = await evalJs('Array.from(document.querySelectorAll("#phone-tools button")).filter(shown147).map(b => b.id)');
      assert.deepStrictEqual(tools, ['phone-auto'], '#147 one setup button above the field, got ' + tools.join(', '));
      await geometry();
      await typing();
      await voice();
      await header();
      await contextWarning();
      await manualSend();
      await recovery();
      await recovery(true);
      await blocked('offline', 'Retry connection');
      await blocked('pair', 'Pair');
      for (const width of [390, 768]) await rapidTap(width);
      await queued();
      await queuedDraft();
      const uncertainFound = () => uncertainSend(true), uncertainMissing = () => uncertainSend(false);
      const failed = [];
      for (const test of [switchKeepsDraft, uncertainFound, uncertainMissing, refusedAfterSwitch, ambiguousDestination]) {
        try {
          await test();
        } catch (err) {
          console.error('#147', test.name, err.stack);
          failed.push(test.name);
        }
      }
      assert.deepStrictEqual(failed, [], '#147 failed draft and delivery scenarios');
      console.log('[PASS] Adversarial #147: phone setup, title, insertion, voice, context, routing, recovery and rapid Send taps, drafts across a switch, unconfirmed and refused sends, and a choice between two computers');
    } finally {
      [srv.mockStatePayload, srv.mockThreadHandler] = previous;
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
      await forgetDeliveries().catch(() => {});
      await evalJs('(' + function clear() {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        for (const key of ['theo_composer_drafts_v1', 'theo_remote_prefs_v1', 'theo_remote_cache_v3',
          'theo_remote_notifications_v1', 'theo_remote_checked_notifs_v1']) localStorage.removeItem(key);
      } + ')()');
    }
  }
};
