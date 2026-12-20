'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #144: the phone's Search sessions row stays whole and on the keyboard, the Sessions heading stays put
// and the list fits what still shows, whichever way the phone reports its keyboard (owner 2026-12-19, iPhone
// screenshots: the field clipped by the keyboard and its arrows / checkmark bar; docs/mobile-sessions-polish.md).
// A phone keyboard never makes the page shorter: only window.visualViewport shrinks (height), and iOS may also slide
// what shows (offsetTop). The stand-in below reports both, separately and in either event order. Only geometry is
// asserted, in the page's own coordinates against the band [offsetTop, offsetTop + height], plus the one agreed
// interface: js/chat.js sets html.sessions-kb-open with --sessions-vv-top / --sessions-vv-h while the field owns a
// visible keyboard and clears all three on exit; css/theo.css fits the app to them. The fit is handed to the message
// box (New tapped while searching) with no unfitted frame, and let go when a result opens. A stand-in cannot prove
// what an iPhone reports: see the trace.
const W = 390;
const H = 844;
const KB = 386; // 336 px keyboard plus the iOS arrows / checkmark bar
const UP = H - KB; // 458 px still showing
const GAP_MIN = 4; // px between the field and the keyboard (plan, Wave 2 acceptance)
const GAP_MAX = 10;

module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    const prevThreadHandler = srv.mockThreadHandler;
    const now = Date.now();
    const id = (n) => `14400000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
    const subjects = ['Release checks and sign-off', 'Verify the payment flow', 'Check the mobile layout', 'Compare usage reports', 'Release notes for the store'];
    const rows = [];
    for (let n = 1; n <= 46; n += 1) {
      rows.push({
        id: id(n),
        title: n === 1 ? 'Review archived sessions' : `${subjects[n % subjects.length]} ${n}`,
        provider: 'claude',
        status: 'completed',
        statusLabel: 'Completed',
        dot: 'idle',
        folder: n % 3 ? 'theo' : 'isabi',
        branch: 'main',
        model: 'Claude Opus 5.5',
        open: n <= 4,
        pinned: n === 1,
        group: n > 44 ? 'grp144b' : n > 42 ? 'grp144a' : '',
        updatedAt: Math.floor(now / 1000) - 60 * n,
        lastWorkedAt: now - 60000 * n,
        deviceId: 'pc144',
        deviceName: 'Theo'
      });
    }
    const snap = {
      ok: true,
      generatedAt: now,
      device: { id: 'pc144', name: 'Theo', role: 'host' },
      devices: [{ id: 'pc144', name: 'Theo', online: true, local: true, sessionCount: rows.length, lastSeen: now }],
      providers: { antigravity: { signedIn: true, accounts: [] }, claude: { signedIn: true, accounts: [] } },
      groups: [{ id: 'grp144a', name: 'Earlier work', collapsed: true }, { id: 'grp144b', name: 'Later work', collapsed: true }],
      workspaces: [],
      approvals: [],
      rows
    };
    const frames = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 20))))`;
    const trace = [];
    const failures = [];
    const near = (a, b) => Math.abs(a - b) <= 1;
    // What a keyboard-up step must show. band: what the phone still shows, in the page's coordinates.
    const fitUp = (p, band, rest) => ({
      typing: p.active === 'sess-search-input' && p.sameInput,
      owner: p.kbClasses.join() === 'sessions-kb-open' && p.kbProps.join() === '--sessions-vv-h,--sessions-vv-top' &&
        p.vvTop === `${band.top}px` && p.vvH === `${band.bottom - band.top}px`,
      fieldInBand: p.wrap.shown && p.wrap.top >= band.top && p.wrap.bottom <= band.bottom,
      gap: p.wrap.shown && band.bottom - p.wrap.bottom >= GAP_MIN && band.bottom - p.wrap.bottom <= GAP_MAX,
      noStrip: near(p.toolbar.bottom, band.bottom),
      headingStays: p.heading.shown && near(p.heading.top - band.top, rest.heading.top),
      listFits: p.list.top >= band.top && p.list.bottom <= p.toolbar.top + 1 && p.list.height >= 120,
      pageStill: p.scrollY === 0 && p.docTop === 0 && p.overflowX === 0
    });
    // What a keyboard-down (or let-go) step must show: the page as it was at rest, nothing left behind.
    const fitDown = (p, rest) => ({
      shell: p.shell.top === 0 && p.shell.bottom === H,
      toolbarBack: p.toolbar.top === rest.toolbar.top && p.toolbar.bottom === rest.toolbar.bottom,
      fieldBack: p.wrap.top === rest.wrap.top && p.wrap.bottom === rest.wrap.bottom,
      headingBack: p.heading.top === rest.heading.top,
      listBack: p.list.top === rest.list.top && p.list.bottom === rest.list.bottom,
      nothingLeft: p.kbClasses.length === 0 && p.kbProps.length === 0,
      pageStill: p.scrollY === 0 && p.docTop === 0 && p.overflowX === 0
    });
    const note = (step, band, p, verdict, extra) => {
      const failed = Object.keys(verdict).filter((k) => verdict[k] !== true);
      trace.push({ step, band, failed, ...(extra || {}), probe: p });
      if (failed.length) {
        failures.push({ step, band, failed, field: [p.wrap.top, p.wrap.bottom], toolbar: [p.toolbar.top, p.toolbar.bottom],
          heading: [p.heading.top, p.heading.bottom], list: [p.list.top, p.list.bottom], shell: [p.shell.top, p.shell.bottom], ...(extra || {}) });
      }
      return failed;
    };
    const probe = () => evalJs(`(async () => { await ${frames}; return window.__k144Probe(); })()`);
    // set(part, events): change part of what the stand-in reports, then fire its events in the order given
    const set = (part, events) => evalJs(`window.__k144Set(${JSON.stringify(part)}, ${JSON.stringify(events)})`);
    const kb = async (h, top, events = ['resize', 'scroll'], scale = 1) => {
      await set({ height: h, offsetTop: top, scale }, events);
      return probe();
    };
    const waitFor = async (expr, label, timeoutMs = 5000) => {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (await evalJs(expr)) return;
        await sleep(50);
      }
      throw new Error(`Adversarial #144 timeout: ${label}`);
    };
    const focusField = () => evalJs(`(() => { document.getElementById('sess-search-input').focus({ preventScroll: true }); return document.activeElement?.id; })()`);
    const blurField = () => evalJs(`(() => { document.getElementById('sess-search-input').blur(); return true; })()`);
    const shot = async (name, clip, drawKeyboardAt) => {
      if (!process.env.THEO_PWA_SHOT_DIR) return;
      if (drawKeyboardAt !== undefined) {
        await evalJs(`document.body.insertAdjacentHTML('beforeend', '<div id="k144-fake-kb" style="position:fixed;left:0;right:0;top:${drawKeyboardAt}px;bottom:0;z-index:999999;background:rgba(43,43,46,.82);color:#ddd;border-top:2px solid #e0b050;padding:12px;text-align:center;font:14px system-ui">Simulated keyboard and accessory bar</div>')`);
      }
      const png = await cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { x: 0, width: W, scale: 1, ...clip } } : {}) }, sessionId);
      await evalJs(`document.getElementById('k144-fake-kb')?.remove()`);
      fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, name), Buffer.from(png.data, 'base64'));
    };

    try {
      srv.mockStatePayload = snap;
      srv.mockThreadHandler = (sp) => {
        const row = rows.find((r) => r.id === sp.get('id'));
        return row ? { id: row.id, provider: row.provider, title: row.title, model: row.model, messages: [
          { id: `${row.id}-u`, role: 'user', text: 'Where does the release stand?', toolCalls: [] },
          { id: `${row.id}-a`, role: 'assistant', text: 'Every check passed.', toolCalls: [] }] } : null;
      };
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(150);
      await evalJs(`((s) => {
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'sessions', composerMode: 'reply', openEditorTabs: s.rows.slice(0, 4).map((r) => r.id),
          sessStatus: 'all', sessProvider: 'all', sessActiveOnly: false, sessDraftsOnly: false, selectedDeviceFilter: 'all',
          theme: 'light', themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: s, snapshot: s, threads: {}, updatedAt: Date.now() }));
        return true;
      })(${JSON.stringify(snap)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      const deadline = Date.now() + 8000;
      let cards = 0;
      while (Date.now() < deadline) {
        cards = await evalJs(`document.querySelectorAll('#sessions-full-list .session-card[data-session-id^="14400000"]').length`).catch(() => 0);
        if (cards >= 20) break;
        await sleep(100);
      }
      assert.ok(cards >= 20, `#144 fixture: the Sessions list drew (${cards} cards)`);

      await evalJs(`(() => {
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        // Nothing leaves the page: every command is recorded and answered here
        window.__k144Cmds = [];
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => { window.__k144Cmds.push(cmd); return { ok: true, mode: 'quarantined' }; };
        // The stand-in keyboard: window.visualViewport is [Replaceable], and the app reads it again on every focus
        const fake = new EventTarget();
        Object.assign(fake, { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
        // Listeners held on the stand-in and on window 'resize' from here on: a fit that lets go leaves none
        const held = window.__k144Held = { vv: 0, win: 0 };
        const count = (target, key, only) => {
          const add = target.addEventListener.bind(target);
          const remove = target.removeEventListener.bind(target);
          const seen = new Map();
          target.addEventListener = (type, fn, opts) => {
            if (!only || type === only) { const k = type; const s = seen.get(k) || new Set(); if (!s.has(fn)) { s.add(fn); held[key] += 1; } seen.set(k, s); }
            return add(type, fn, opts);
          };
          target.removeEventListener = (type, fn, opts) => {
            const s = seen.get(type);
            if (s && s.delete(fn)) held[key] -= 1;
            return remove(type, fn, opts);
          };
          return () => { target.addEventListener = add; target.removeEventListener = remove; };
        };
        const undoVv = count(fake, 'vv', '');
        const undoWin = count(window, 'win', 'resize');
        window.__k144Undo = () => { undoVv(); undoWin(); };
        window.__k144RealVV = window.visualViewport;
        Object.defineProperty(window, 'visualViewport', { configurable: true, enumerable: true, get: () => fake });
        window.__k144Set = (part, events) => {
          Object.assign(fake, part);
          if ('offsetTop' in part) fake.pageTop = part.offsetTop;
          fake.width = window.innerWidth;
          for (const type of events || []) fake.dispatchEvent(new Event(type));
          return true;
        };
        const input = window.__k144Input = document.getElementById('sess-search-input');
        window.__k144Probe = () => {
          const r = (el) => { if (!el) return { top: -1, bottom: -1, left: -1, right: -1, height: 0, shown: false }; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height), shown: cs.display !== 'none' && cs.visibility !== 'hidden' && b.width > 0 && b.height > 0 }; };
          const root = document.documentElement;
          const list = document.getElementById('view-container');
          const lr = list.getBoundingClientRect();
          const first = [...document.querySelectorAll('#sessions-full-list .session-card')].find((c) => { const b = c.getBoundingClientRect(); return b.height > 0 && b.top >= lr.top - 1; });
          const live = document.getElementById('sess-search-input');
          return {
            vv: { height: fake.height, offsetTop: fake.offsetTop, scale: fake.scale },
            innerHeight: window.innerHeight,
            scrollY: Math.round(window.scrollY), docTop: Math.round(root.scrollTop + document.body.scrollTop),
            overflowX: root.scrollWidth - window.innerWidth,
            listTop: Math.round(list.scrollTop), listRoom: Math.round(list.scrollHeight - list.clientHeight),
            firstCard: first ? first.dataset.sessionId.slice(-2) : '',
            cards: [...document.querySelectorAll('#sessions-full-list .session-card')].filter((c) => c.getBoundingClientRect().height > 0).length,
            shell: r(document.querySelector('.app-shell')),
            topbar: r(document.querySelector('.mobile-topbar')),
            heading: r(document.getElementById('phone-heading')),
            scope: r(document.getElementById('phone-scope')),
            list: r(list),
            toolbar: r(document.getElementById('phone-toolbar')),
            wrap: r(live?.closest('.sess-search-wrap')),
            input: r(live),
            clear: r(document.getElementById('sess-search-clear')),
            newBtn: r(document.getElementById('btn-sess-new-session')),
            active: document.activeElement?.id || document.activeElement?.tagName || '',
            sameInput: live === input,
            value: live?.value ?? null,
            phoneHome: root.classList.contains('phone-home'),
            kbClasses: [...root.classList].filter((c) => /(^|-)kb(-|$)/.test(c)),
            kbProps: [...root.style].filter((p) => /^--(sessions-vv|kb-vv)/.test(p)).sort(),
            vvTop: root.style.getPropertyValue('--sessions-vv-top'),
            vvH: root.style.getPropertyValue('--sessions-vv-h'),
            view: document.querySelector('.view-pane.active')?.id || '',
            held: { ...held }
          };
        };
        return window.visualViewport === fake;
      })()`);
      assert.strictEqual(await evalJs(`window.visualViewport === window.__k144RealVV`), false, '#144 the stand-in visualViewport is in place');

      // 0. At rest: the phone layout, Search and New in the bottom row, a list long enough to scroll and read part-way
      await evalJs(`(() => { const l = document.getElementById('view-container'); l.scrollTop = 300; return true; })()`);
      const rest = await probe();
      trace.push({ step: 'rest', band: { top: 0, bottom: H }, failed: [], probe: rest });
      assert.ok(rest.phoneHome && rest.wrap.shown && rest.toolbar.shown && rest.heading.shown && rest.toolbar.bottom === H &&
        rest.wrap.bottom <= H && rest.listRoom > 600 && rest.listTop === 300 && rest.kbClasses.length === 0,
        `#144 fixture: phone Sessions at rest: ${JSON.stringify(rest)}`);
      await shot('sessions-keyboard-rest.png');

      // 1. Focus alone (a hardware keyboard, or the moment before the phone reports anything) moves nothing
      await focusField();
      const focus = await probe();
      note('focus, nothing reported yet', { top: 0, bottom: H }, focus, { typing: focus.active === 'sess-search-input', ...fitDown(focus, rest), listKept: focus.listTop === 300 });

      // 2. Shrink only: the keyboard covers the bottom 386 px and the phone does not slide the page
      const band0 = { top: 0, bottom: UP };
      const shrink = await kb(UP, 0, ['resize']);
      note('shrink only (height 458, offsetTop 0, resize)', band0, shrink, { ...fitUp(shrink, band0, rest), listKept: shrink.listTop === 300 });
      await shot('sessions-keyboard-shrink.png', null, UP);

      // 3. Keyboard down with the field still focused (hardware keyboard attached, or the keyboard swiped away):
      //    the page as it was, the list where it was read
      const down1 = await kb(H, 0);
      note('keyboard down, focus kept', { top: 0, bottom: H }, down1, { typing: down1.active === 'sess-search-input', ...fitDown(down1, rest), listKept: down1.listTop === 300 });

      // 4. Shrink and full slide: iOS shows the bottom 458 px of the page (offsetTop 386)
      const bandPan = { top: KB, bottom: H };
      const pan = await kb(UP, KB, ['scroll', 'resize']);
      note('shrink + full slide (458, offsetTop 386, scroll then resize)', bandPan, pan, fitUp(pan, bandPan, rest));
      await shot('sessions-keyboard-slide.png', { y: KB, height: UP });

      // 5. Shrink and a partial slide: the page slid 44 px short of the field (the arrows / checkmark bar's height)
      const bandPart = { top: KB - 44, bottom: H - 44 };
      const part = await kb(UP, KB - 44, ['resize', 'scroll']);
      note('shrink + partial slide (458, offsetTop 342)', bandPart, part, fitUp(part, bandPart, rest));
      await shot('sessions-keyboard-partial-slide.png', { y: KB - 44, height: UP });

      // 6. Typing with the keyboard up: the same input node keeps the caret and every letter, Clear shows inside what
      //    shows, the results fit, and no message is sent
      await kb(UP, 0);
      for (const text of ['R', 'Rel', 'Release']) {
        await evalJs(`(() => { const el = document.getElementById('sess-search-input'); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        await sleep(60);
      }
      await sleep(250);
      const typed = await probe();
      note('typing "Release" (458, offsetTop 0)', band0, typed, {
        ...fitUp(typed, band0, rest),
        text: typed.value === 'Release',
        clearInBand: !typed.clear.shown || (typed.clear.top >= band0.top && typed.clear.bottom <= band0.bottom),
        results: typed.cards > 0
      }, { cards: typed.cards });
      await shot('sessions-keyboard-typing.png', null, UP);

      // 7. Dismissing the keyboard keeps the query and the results (plan: "Dismissing the keyboard keeps the query")
      const cardsUp = typed.cards;
      const down2 = await kb(H, 0);
      note('keyboard down after typing', { top: 0, bottom: H }, down2, { ...fitDown(down2, rest), text: down2.value === 'Release', results: down2.cards === cardsUp });
      await evalJs(`(() => { const el = document.getElementById('sess-search-input'); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(200);

      // 8. Event order and delay. iOS reports the slide and the shrink as two events some 100 ms apart, in either
      //    order, and up to half a second after focus; each must settle on the same fit
      const orders = [
        ['resize then scroll, together', async () => kb(UP, KB, ['resize', 'scroll'])],
        ['scroll then resize, together', async () => kb(UP, KB, ['scroll', 'resize'])],
        ['slide first, shrink 120 ms later', async () => { await set({ offsetTop: KB }, ['scroll']); await sleep(120); return kb(UP, KB, ['resize']); }],
        ['shrink first, slide 120 ms later', async () => { await set({ height: UP }, ['resize']); await sleep(120); return kb(UP, KB, ['scroll']); }],
        ['both 350 ms after focus, resize only', async () => { await sleep(350); return kb(UP, KB, ['resize']); }]
      ];
      for (const [label, report] of orders) {
        await blurField();
        await kb(H, 0);
        await focusField();
        const p = await report();
        note(`order: ${label}`, bandPan, p, fitUp(p, bandPan, rest));
      }

      // 9. Focus leaving with the keyboard still reported up (iOS's checkmark / Done) lets go at once
      await blurField();
      const blur = await probe();
      note('blur, keyboard still reported', { top: 0, bottom: H }, blur, { blurred: blur.active !== 'sess-search-input', ...fitDown(blur, rest),
        noListenersLeft: blur.held.vv === rest.held.vv && blur.held.win === rest.held.win }, { held: blur.held });
      await kb(H, 0);

      // 10. Ten open / close cycles, the slide alternating: the same fit every time, and nothing accumulates
      const heldBefore = (await probe()).held;
      const cycleFails = [];
      let lastUp = null;
      for (let i = 0; i < 10; i += 1) {
        const top = i % 2 ? KB : 0;
        const band = { top, bottom: top + UP };
        await focusField();
        lastUp = await kb(UP, top, i % 2 ? ['scroll', 'resize'] : ['resize', 'scroll']);
        const up = fitUp(lastUp, band, rest);
        const closed = await kb(H, 0);
        await blurField();
        const after = await probe();
        const dn = { ...fitDown(closed, rest), ...Object.fromEntries(Object.entries(fitDown(after, rest)).map(([k, v]) => [`blur_${k}`, v])) };
        const bad = [...Object.keys(up).filter((k) => !up[k]).map((k) => `up.${k}`), ...Object.keys(dn).filter((k) => !dn[k]).map((k) => `down.${k}`)];
        if (bad.length) cycleFails.push({ cycle: i + 1, band, bad });
      }
      const heldAfter = (await probe()).held;
      note('ten cycles', { top: KB, bottom: H }, lastUp, {
        everyCycle: cycleFails.length === 0,
        noListenersLeft: heldAfter.vv === rest.held.vv && heldAfter.win === rest.held.win
      }, { cycleFails: cycleFails.slice(0, 2), cyclesFailed: cycleFails.length, heldBefore, heldAfter });

      // 11. Not a keyboard: a pinch zoom, or a cover of 100 px or less (a hardware keyboard's shortcut bar)
      await focusField();
      const zoom = await kb(H / 2, 100, ['resize', 'scroll'], 2);
      note('pinch zoom (scale 2)', { top: 0, bottom: H }, zoom, fitDown(zoom, rest));
      const bar = await kb(H - 90, 0);
      note('90 px shortcut bar', { top: 0, bottom: H }, bar, fitDown(bar, rest));
      await kb(H, 0);

      // 11b. The phone turned with the keyboard up: only the window reports it (no visualViewport event). Where the
      //      phone layout still applies the fit follows the new band; where it does not, nothing is left behind
      await kb(UP, 0);
      await set({ height: W - 200, offsetTop: 0 }, []);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: H, height: W, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await waitFor(`window.innerWidth === ${H}`, 'turned to landscape');
      await sleep(80);
      const turned = await probe();
      const bandTurn = { top: 0, bottom: W - 200 };
      note('turned to landscape, 200 px keyboard, window resize only', bandTurn, turned, turned.phoneHome && turned.wrap.shown ? {
        typing: turned.active === 'sess-search-input',
        owner: turned.kbClasses.join() === 'sessions-kb-open' && turned.vvTop === '0px' && turned.vvH === `${W - 200}px`,
        shell: turned.shell.top === 0 && turned.shell.bottom === bandTurn.bottom,
        fieldInBand: turned.wrap.top >= 0 && turned.wrap.bottom <= bandTurn.bottom
      } : { nothingLeft: turned.kbClasses.length === 0 && turned.kbProps.length === 0 }, { phoneLayout: turned.phoneHome });
      await set({ height: H, offsetTop: 0 }, []);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await waitFor(`window.innerWidth === ${W}`, 'turned back');
      await sleep(80);
      const upright = await probe();
      note('turned back, keyboard down', { top: 0, bottom: H }, upright, { typing: upright.active === 'sess-search-input', ...fitDown(upright, rest) });
      await blurField();

      // 12. A result opened while the keyboard is still reported up: the field no longer shows, so it gives up the
      //     caret and the fit at once, and nothing is listened to any more
      const heldIdle = (await probe()).held;
      await focusField();
      await kb(UP, 0);
      await evalJs(`(() => { const el = document.getElementById('sess-search-input'); el.value = 'Release'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      // Past the re-reads that follow a focus, so only the change of screen itself can be what lets go. Chrome takes
      // the caret out of a field that stops showing on its own; WebKit can leave it there, so the stand-in below
      // keeps document.activeElement on the field until the app itself blurs it
      await sleep(1000);
      const filteredTop = await evalJs(`(() => {
        const list = document.getElementById('view-container');
        list.scrollTop = 210;
        return list.scrollTop;
      })()`);
      assert.ok(filteredTop > 0, '#144 filtered results scroll');
      await evalJs(`(() => {
        const input = document.getElementById('sess-search-input');
        const real = Object.getOwnPropertyDescriptor(Document.prototype, 'activeElement').get;
        const stuck = window.__k144Stuck = { on: true, blurs: 0 };
        Object.defineProperty(document, 'activeElement', { configurable: true, get() { return stuck.on ? input : real.call(document); } });
        const blur = input.blur.bind(input);
        input.blur = () => { stuck.blurs += 1; stuck.on = false; return blur(); };
        // ...and tells nobody that the caret left (no focusout): only the change of screen is there to be read
        const hush = (e) => { if (stuck.on && e.target === input) e.stopImmediatePropagation(); };
        window.addEventListener('focusout', hush, true);
        window.addEventListener('blur', hush, true);
        window.__k144Unstick = () => {
          stuck.on = false;
          delete document.activeElement;
          delete input.blur;
          window.removeEventListener('focusout', hush, true);
          window.removeEventListener('blur', hush, true);
        };
        [...document.querySelectorAll('#sessions-full-list .session-card .sess-title')].find(t => {
          const b = t.getBoundingClientRect();
          return b.height > 0 && b.top >= document.getElementById('phone-scope').getBoundingClientRect().bottom &&
            b.bottom <= document.getElementById('phone-toolbar').getBoundingClientRect().top;
        }).click();
        return true;
      })()`);
      await waitFor(`document.querySelector('.view-pane.active')?.id === 'view-chat'`, 'the result opened');
      const opened = await probe();
      const stuck = await evalJs(`(() => { const s = { ...window.__k144Stuck }; window.__k144Unstick(); return s; })()`);
      const openedComposer = opened.active === 'composer-input';
      note('result opened, keyboard still reported', band0, opened, {
        blurredByApp: stuck.blurs === 1 && stuck.on === false,
        left: opened.active !== 'sess-search-input',
        sessionsLetGo: !opened.kbClasses.includes('sessions-kb-open') && !opened.vvTop && !opened.vvH,
        shell: openedComposer ? opened.shell.top === 0 && opened.shell.bottom === UP : opened.shell.top === 0 && opened.shell.bottom === H,
        // (the chat screen adds one window 'resize' listener of its own the first time it opens: counted from here)
        noListenersLeft: openedComposer || opened.held.vv === heldIdle.vv,
        queryKept: (await evalJs(`document.getElementById('sess-search-input').value`)) === 'Release'
      });
      await evalJs(`(() => { document.activeElement?.blur?.(); return true; })()`);
      await kb(H, 0);
      await waitFor(`document.querySelector('#view-chat [data-phone-back]')?.offsetWidth > 0`, 'visible chat Back');
      await evalJs(`document.querySelector('#view-chat [data-phone-back]').click()`);
      await waitFor(`document.querySelector('.view-pane.active')?.id === 'view-sessions'`, 'back on Sessions');
      await waitFor(`document.getElementById('phone-search-cancel').offsetWidth > 0`, 'search restored');
      const returned = await probe();
      assert.strictEqual(returned.value, 'Release');
      assert.ok(Math.abs(returned.listTop - filteredTop) <= 1,
        `#144 Back restores the filtered list at ${filteredTop}, got ${returned.listTop}`);
      await evalJs(`document.getElementById('phone-search-cancel').click()`);
      await waitFor(`document.getElementById('btn-sess-new-session').offsetWidth > 0`, 'New returns after Cancel');

      // 13. Only Cancel is offered during search. Take the fastest possible path
      // through Cancel to New while the keyboard still reports its old band.
      // No frame should show a missing or double viewport fit.
      const bandNew = { top: KB, bottom: H };
      await focusField();
      await kb(UP, KB, ['scroll', 'resize']);
      const handoff = await evalJs(`(async () => {
        const root = document.documentElement;
        const shell = document.querySelector('.app-shell');
        const seen = [];
        let on = true;
        const sample = () => {
          const b = shell.getBoundingClientRect();
          seen.push([Math.round(b.top), Math.round(b.bottom), root.classList.contains('sessions-kb-open') ? 1 : 0, root.classList.contains('composer-kb-open') ? 1 : 0]);
          if (on) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
        const start = document.getElementById('btn-sess-new-session');
        const cancel = document.getElementById('phone-search-cancel');
        if (start.offsetWidth || !cancel.offsetWidth) throw Error('#144 searching offers Cancel only');
        cancel.click();
        if (!start.offsetWidth || cancel.offsetWidth) throw Error('#144 Cancel must reveal New');
        start.click();
        const until = performance.now() + 3000;
        while (performance.now() < until && !(document.activeElement?.id === 'composer-input' && root.classList.contains('composer-kb-open'))) await new Promise((r) => setTimeout(r, 30));
        await ${frames};
        await ${frames};
        on = false;
        return { frames: seen.length, unfitted: seen.filter((s) => s[0] !== ${KB} || s[1] !== ${H}).length, both: seen.filter((s) => s[2] && s[3]).length,
          neither: seen.filter((s) => !s[2] && !s[3]).length, first: seen[0], last: seen[seen.length - 1] };
      })()`);
      const drafted = await probe();
      note('Cancel then New with keyboard still reported', bandNew, drafted, {
        caretMoved: drafted.active === 'composer-input' && drafted.view === 'view-chat',
        composerOwns: drafted.kbClasses.join() === 'composer-kb-open' && drafted.kbProps.join() === '--kb-vv-h,--kb-vv-top',
        shellFits: drafted.shell.top === bandNew.top && drafted.shell.bottom === bandNew.bottom,
        sampled: handoff.frames >= 3,
        neverUnfitted: handoff.unfitted === 0,
        oneOwner: handoff.both === 0 && handoff.neither === 0
      }, { handoff });
      await evalJs(`(() => { document.getElementById('composer-input')?.blur(); return true; })()`);
      const letGo = await kb(H, 0);
      note('message box let go', { top: 0, bottom: H }, letGo, { nothingLeft: letGo.kbClasses.length === 0 && letGo.kbProps.length === 0,
        shell: letGo.shell.top === 0 && letGo.shell.bottom === H, noListenersLeft: letGo.held.vv === heldIdle.vv && (openedComposer || letGo.held.win === opened.held.win) });

      // 14. Nothing was sent while searching
      const sent = await evalJs(`(window.__k144Cmds || []).filter((c) => c && (c.type === 'send' || c.newSession)).length`);
      assert.strictEqual(sent, 0, '#144 searching sends no message and starts no session');

      if (process.env.THEO_PWA_SHOT_DIR) {
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'sessions-keyboard-trace.json'), JSON.stringify({ viewport: [W, H], keyboard: KB, failures, trace }, null, 1));
      }
      assert.strictEqual(failures.length, 0, `#144 the Search sessions row under a phone keyboard, ${failures.length} of ${trace.length - 1} steps failed: ${JSON.stringify(failures)}`);

      console.log('[PASS] Adversarial #144: phone Search sessions stays whole on the keyboard with the heading and list fitted, through shrink, slide, either event order, typing, dismissal, blur, ten cycles, an opened result and New handed to the message box');
    } finally {
      srv.mockStatePayload = prevState;
      srv.mockThreadHandler = prevThreadHandler;
      await evalJs(`(() => {
        const el = document.getElementById('sess-search-input');
        if (el) { el.blur(); if (el.value) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }
        if (window.__k144Unstick) window.__k144Unstick();
        document.getElementById('composer-input')?.blur();
        document.getElementById('k144-fake-kb')?.remove();
        document.documentElement.classList.remove('sessions-kb-open', 'composer-kb-open', 'composer-kb-extras');
        ['--sessions-vv-h', '--sessions-vv-top', '--kb-vv-h', '--kb-vv-top'].forEach((p) => document.documentElement.style.removeProperty(p));
        if (window.__k144Undo) window.__k144Undo();
        if (window.__k144RealVV !== undefined) Object.defineProperty(window, 'visualViewport', { configurable: true, enumerable: true, writable: true, value: window.__k144RealVV });
        for (const k of ['__k144Unstick', '__k144Stuck', '__k144Undo', '__k144RealVV', '__k144Set', '__k144Probe', '__k144Input', '__k144Held', '__k144Cmds']) delete window[k];
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        return true;
      })()`).catch(() => {});
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
