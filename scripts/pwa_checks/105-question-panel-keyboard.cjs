'use strict';

const fs = require('fs');
const path = require('path');

// Adversarial #105: the phone keyboard over the question panel (owner 2026-12-11, "Build #2"). A phone's keyboard
// covers the bottom of the screen without making the page shorter: only window.visualViewport shrinks (iOS, and
// Android Chrome by default), so the panel, which sits above the message box, went under it with Next / Submit out
// of reach. Headless Chromium draws no keyboard, so a stand-in visualViewport is moved the way one moves it. While a
// box in the panel has focus and the keyboard is up, the card sits just above the keyboard inside what still shows,
// its Skip / Next row and the box being typed in on screen; the panel keeps its height in the column, so the chat
// behind it never moves; the card never goes below its own place; a closed keyboard, a pinch zoom, or a box outside
// the panel leave it in place; moving on to the next question keeps it lifted; answering puts it back.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl }) {
    const prevState105 = srv.mockStatePayload;
    const prevThreadHandler105 = srv.mockThreadHandler;
    const now105 = Date.now();
    const qTall105 = {
      question: 'Where should the release notes go once a version is live? Each place below is read by a different group of people.',
      header: 'Notes',
      multiSelect: false,
      options: [
        { label: 'In the app (Recommended)', description: 'A short card on Pulse the first time you open the new version, with a link to the full list. Nobody has to look for it.' },
        { label: 'In the memory files', description: 'One line per release in the reference twin, next to the build details. Good for sessions, easy to miss for people.' },
        { label: 'Both', description: 'The card for you and the line for sessions. Two places to keep in step on every release.' }
      ]
    };
    const qNext105 = { question: 'Should the card stay until you close it?', header: 'Stay', multiSelect: false, options: [{ label: 'Yes' }, { label: 'No, a day is enough' }] };
    srv.mockStatePayload = {
      ok: true,
      groups: [],
      rows: [
        {
          id: 'q105-kb',
          title: 'Release notes placement',
          provider: 'claude',
          folder: 'bhfirms/theo',
          model: 'Claude Opus 5.5',
          status: 'waiting',
          dot: 'waiting',
          open: true,
          unread: false,
          at: now105 - 5000,
          pendingQuestion: { approvalId: 'ap105', questions: [qTall105, qNext105] }
        }
      ],
      approvals: [
        { id: 'ap105', approvalId: 'ap105', sessionId: 'q105-kb', provider: 'claude', kind: 'question', toolName: 'AskUserQuestion', title: 'Release notes placement', questions: [qTall105, qNext105], createdAt: now105 - 5000 }
      ],
      providers: {
        antigravity: { signedIn: true, account: { email: 'test@example.com' }, models: ['Gemini 3.1 Pro (High)'] },
        claude: { signedIn: true, account: { email: 'test@example.com' }, models: ['Claude Opus 5.5'] }
      }
    };
    const thrMap105 = {
      'q105-kb': {
        id: 'q105-kb',
        provider: 'claude',
        title: 'Release notes placement',
        model: 'Claude Opus 5.5',
        messages: [
          { id: 'u105-1', role: 'user', text: 'where should the release notes go', toolCalls: [] },
          { id: 'a105-1', role: 'assistant', text: 'Three places fit. Which one?', toolCalls: [], questions: [qTall105, qNext105] }
        ]
      }
    };
    srv.mockThreadHandler = (sp) => thrMap105[sp.get('id')] || null;
    const waitCond105 = async (expr, label, timeoutMs = 5000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`Adversarial #105 timeout: ${label} ${JSON.stringify(await evalJs('window.__q105Probe ? window.__q105Probe() : null').catch(() => null))}`);
    };
    const dockShown105 = `(() => { const d = document.getElementById('chat-question-dock'); return Boolean(d && !d.hidden && d.querySelector('.q-dock-card') && d.getBoundingClientRect().height > 0); })()`;
    // Everything a step compares, in the page's own coordinates (the band is [offsetTop, offsetTop + height])
    const probe105 = `window.__q105Probe = () => {
      const dock = document.getElementById('chat-question-dock');
      const card = dock?.querySelector(':scope > .q-dock-card');
      const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), height: Math.round(b.height) }; };
      const ae = document.activeElement;
      const typing = card?.querySelector('[data-q-writein-input]');
      return {
        lifted: Boolean(dock?.classList.contains('is-kb-lifted')),
        position: card ? getComputedStyle(card).position : '',
        props: ['--q-kb-hold-h', '--q-kb-left', '--q-kb-right', '--q-kb-bottom', '--q-kb-max-h'].filter((p) => dock?.style.getPropertyValue(p)),
        dock: r(dock),
        card: r(card),
        foot: r(card?.querySelector('.q-dock-foot')),
        row: r(typing?.closest('.q-dock-other-row') || typing),
        stage: r(document.getElementById('chat-stream-stage')),
        scrollTop: card ? Math.round(card.scrollTop) : -1,
        focusInPanel: Boolean(dock && ae && dock.contains(ae)),
        focusIsTyping: Boolean(typing && ae === typing),
        kicker: (card?.querySelector('.q-dock-kicker-txt')?.textContent || '').trim(),
        hidden: Boolean(dock?.hidden)
      };
    };`;
    // The chat view's fadeIn (a translateY on .view-pane, replayed when a viewport change shows it again) has stopped
    const settled105 = `(document.getElementById('view-chat')?.getAnimations?.() || []).every((a) => a.playState !== 'running')`;
    const frames105 = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 20))))`;
    // kb(height, offsetTop, scale): the stand-in keyboard; height = innerHeight means no keyboard
    const kb105 = async (h, top, scale = 1) =>
      evalJs(`(async () => { window.__q105Kb(${h}, ${top}, ${scale}); await ${frames105}; return window.__q105Probe(); })()`);
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await new Promise((r) => setTimeout(r, 250));
      await evalJs(`((snap, thrs) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_remote_answered_questions_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: 'q105-kb',
          openEditorTabs: ['q105-kb'],
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: thrs, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(thrMap105)})`);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond105(`Boolean(document.getElementById('mobile-sync-btn'))`, 'boot sync btn');
      await evalJs(`(() => { window.__THEO_ALLOW_PROBE_MOCK_FETCH = true; document.getElementById('mobile-sync-btn')?.click(); return true; })()`);
      await waitCond105(dockShown105, 'phone question panel');
      await evalJs(`(() => {
        ${probe105}
        // The stand-in keyboard: window.visualViewport is [Replaceable], and the app reads it again on every focus
        const fake = new EventTarget();
        Object.assign(fake, { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
        window.__q105RealVV = window.visualViewport;
        Object.defineProperty(window, 'visualViewport', { configurable: true, enumerable: true, get: () => fake });
        window.__q105Kb = (h, top, scale) => {
          fake.height = h;
          fake.offsetTop = top;
          fake.pageTop = top;
          fake.scale = scale;
          fake.dispatchEvent(new Event('resize'));
          fake.dispatchEvent(new Event('scroll'));
        };
        return window.visualViewport === fake;
      })()`);
      assert.strictEqual(await evalJs(`window.visualViewport === window.__q105RealVV`), false, '#105 the stand-in visualViewport is in place');

      // 1. The panel's own place, with no keyboard; focus in its own-answer box lifts nothing while no keyboard is up.
      //    Measured once the chat view's fadeIn (a translateY on .view-pane) has stopped moving it.
      await waitCond105(settled105, 'chat view settled');
      const rest105 = await evalJs(`(async () => { await ${frames105}; return window.__q105Probe(); })()`);
      assert.ok(rest105.card && rest105.card.bottom > 844 - 380 + 6, `#105 fixture: the card's own place must sit under a phone keyboard: ${JSON.stringify(rest105)}`);
      assert.strictEqual(rest105.lifted, false, `#105 no keyboard, nothing lifted: ${JSON.stringify(rest105)}`);
      const focus105 = await evalJs(`(async () => {
        const inp = document.querySelector('#chat-question-dock [data-q-writein-input][data-q-idx="0"]');
        inp.focus();
        await ${frames105};
        return window.__q105Probe();
      })()`);
      assert.deepStrictEqual([focus105.lifted, focus105.focusIsTyping], [false, true], `#105 focus alone lifts nothing: ${JSON.stringify(focus105)}`);

      // 2. The keyboard comes up (380 px with its bar) and the browser pans 150 px to show the box: the card sits just
      //    above the keyboard inside what shows, Skip / Next and the box being typed in on screen, the chat unmoved
      const up105 = await kb105(844 - 380, 150);
      const bandBottom105 = 150 + (844 - 380);
      const fit105 = (p, band) => ({
        lifted: p.lifted,
        fixed: p.position === 'fixed',
        aboveKeyboard: Math.abs(p.card.bottom - Math.min(rest105.card.bottom, band.bottom - 6)) <= 1,
        belowTop: p.card.top >= band.top + 6 - 1,
        footShows: p.foot.top >= p.card.top - 1 && p.foot.bottom <= p.card.bottom + 1 && p.foot.bottom <= band.bottom,
        rowShows: p.row.top >= p.card.top - 1 && p.row.bottom <= p.foot.top + 1,
        inColumn: p.card.left >= 12 && p.card.right <= 378,
        chatUnmoved: Math.abs(p.stage.height - rest105.stage.height) <= 1 && Math.abs(p.dock.top - rest105.dock.top) <= 1,
        stillTyping: p.focusIsTyping
      });
      const fitOk105 = { lifted: true, fixed: true, aboveKeyboard: true, belowTop: true, footShows: true, rowShows: true, inColumn: true, chatUnmoved: true, stillTyping: true };
      assert.deepStrictEqual(fit105(up105, { top: 150, bottom: bandBottom105 }), fitOk105, `#105 keyboard up: ${JSON.stringify({ rest: rest105, up: up105 })}`);
      assert.ok(up105.card.height < rest105.card.height, `#105 the card shrank to the space the keyboard leaves: ${JSON.stringify({ rest: rest105.card, up: up105.card })}`);

      if (process.env.THEO_PWA_SHOT_DIR) {
        // A picture with a drawn keyboard where the real one would be (the band starts at 0 for the shot)
        const shotUp = await kb105(844 - 336, 0);
        assert.ok(shotUp.lifted, '#105 shot: lifted');
        await evalJs(`(() => {
          const k = document.createElement('div');
          k.id = 'q105-fake-kb';
          k.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:336px;z-index:99;background:#2b2b2e;border-top:1px solid #444';
          document.body.appendChild(k);
          document.querySelectorAll('.toast-stack').forEach((t) => { t.dataset.q105Vis = t.style.visibility; t.style.visibility = 'hidden'; });
          return true;
        })()`);
        const shot105 = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.mkdirSync(process.env.THEO_PWA_SHOT_DIR, { recursive: true });
        fs.writeFileSync(path.join(process.env.THEO_PWA_SHOT_DIR, 'question-panel-keyboard-phone.png'), Buffer.from(shot105.data, 'base64'));
        await evalJs(`(() => {
          document.getElementById('q105-fake-kb')?.remove();
          document.querySelectorAll('.toast-stack').forEach((t) => { t.style.visibility = t.dataset.q105Vis || ''; delete t.dataset.q105Vis; });
          return true;
        })()`);
        await kb105(844 - 380, 150);
      }

      // 3. Typing and a pan keep it fitted, and never pull the card's scroll back while the visible height holds: the
      //    owner can scroll up to read the question again
      const pan105 = await evalJs(`(async () => {
        const inp = document.querySelector('#chat-question-dock [data-q-writein-input][data-q-idx="0"]');
        inp.value = 'A pinned note';
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        await ${frames105};
        document.querySelector('#chat-question-dock .q-dock-card').scrollTop = 0;
        window.__q105Kb(844 - 380, 170, 1);
        await ${frames105};
        return window.__q105Probe();
      })()`);
      assert.strictEqual(pan105.scrollTop, 0, `#105 a pan keeps the owner's scroll: ${JSON.stringify(pan105)}`);
      assert.strictEqual(fit105(pan105, { top: 170, bottom: 170 + 844 - 380 }).aboveKeyboard, true, `#105 the card follows a pan: ${JSON.stringify(pan105)}`);
      assert.strictEqual(pan105.focusIsTyping, true, '#105 typing keeps its box');

      // 3b. A toast while the card is lifted never covers it (v155.49.0 keeps toasts off the question panel; the
      //     lifted card is away from the place the panel holds in the column)
      const toast105 = await evalJs(`(async () => {
        const stack = document.getElementById('toast-stack');
        stack.textContent = '';
        window.__theoTestWs.showToast('Could not reach the PC holding that session. Try again once it is back online.');
        await ${frames105};
        await ${frames105};
        const card = document.querySelector('#chat-question-dock .q-dock-card').getBoundingClientRect();
        const shown = Array.from(stack.querySelectorAll('.toast')).filter((t) => getComputedStyle(t).display !== 'none' && getComputedStyle(t).visibility !== 'hidden').map((t) => t.getBoundingClientRect());
        const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const out = { held: stack.classList.contains('is-held'), shown: shown.length, offCard: shown.every((t) => !overlap(t, card)) };
        stack.textContent = '';
        return out;
      })()`);
      assert.ok(toast105.offCard && (toast105.held || toast105.shown >= 1), `#105 a toast stays off the lifted card: ${JSON.stringify(toast105)}`);

      // 4. A keyboard that covers less than the space under the card leaves it on its own place (no jump on the way down)
      // With no dock underneath, a 110px keyboard still overlaps the panel until the viewport pans.
      const short105 = await kb105(844 - 110, 0);
      assert.ok(short105.lifted && short105.card.bottom <= 734, '#105 short keyboard clears the card');
      const low105 = await kb105(844 - 110, 60);
      assert.ok(low105.lifted && Math.abs(low105.card.bottom - rest105.card.bottom) <= 1 && Math.abs(low105.card.top - rest105.card.top) <= 1, `#105 never below its own place: ${JSON.stringify({ rest: rest105.card, low: low105.card })}`);

      // 5. Keyboard down: back in the column, every number cleared
      const down105 = await kb105(844, 0);
      assert.deepStrictEqual(
        { lifted: down105.lifted, position: down105.position, props: down105.props, top: down105.card.top, bottom: down105.card.bottom },
        { lifted: false, position: rest105.position, props: [], top: rest105.card.top, bottom: rest105.card.bottom },
        `#105 keyboard down: ${JSON.stringify(down105)}`
      );

      // 6. A pinch zoom shrinks the visual viewport too, and is not a keyboard
      const zoom105 = await kb105(422, 100, 2);
      assert.strictEqual(zoom105.lifted, false, `#105 a pinch zoom lifts nothing: ${JSON.stringify(zoom105)}`);
      await kb105(844, 0);

      // 7. Typing in the message box with the keyboard up leaves the panel in the column
      const box105 = await evalJs(`(async () => {
        document.getElementById('composer-input')?.focus();
        await ${frames105};
        window.__q105Kb(844 - 380, 150, 1);
        await ${frames105};
        return window.__q105Probe();
      })()`);
      assert.deepStrictEqual([box105.lifted, box105.focusInPanel], [false, false], `#105 the message box is not the panel: ${JSON.stringify(box105)}`);
      await kb105(844, 0);

      // 8. Landscape 844x390 with a 200 px keyboard: the card fits the 190 px left, Skip / Next and the box on screen
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await waitCond105(dockShown105, 'landscape panel');
      await waitCond105(settled105, 'landscape view settled');
      const land105 = await evalJs(`(async () => {
        await ${frames105};
        const rest = window.__q105Probe();
        document.querySelector('#chat-question-dock [data-q-writein-input][data-q-idx="0"]')?.focus();
        window.__q105Kb(390 - 200, 0, 1);
        await ${frames105};
        return { rest, up: window.__q105Probe() };
      })()`);
      const landUp105 = land105.up;
      assert.deepStrictEqual(
        {
          lifted: landUp105.lifted,
          aboveKeyboard: Math.abs(landUp105.card.bottom - Math.min(land105.rest.card.bottom, 190 - 6)) <= 1,
          belowTop: landUp105.card.top >= 6 - 1,
          footShows: landUp105.foot.bottom <= landUp105.card.bottom + 1 && landUp105.foot.bottom <= 190,
          rowShows: landUp105.row.top >= landUp105.card.top - 1 && landUp105.row.bottom <= landUp105.foot.top + 1,
          chatUnmoved: Math.abs(landUp105.stage.height - land105.rest.stage.height) <= 1
        },
        { lifted: true, aboveKeyboard: true, belowTop: true, footShows: true, rowShows: true, chatUnmoved: true },
        `#105 landscape: ${JSON.stringify(land105)}`
      );
      // 8b. Turned back to portrait with the keyboard still up: the panel's held height is measured again for
      //     portrait, so the chat is exactly as tall as with no keyboard (landscape's held height would squeeze it)
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, hasTouch: true }, sessionId);
      await waitCond105(dockShown105, 'portrait panel again');
      await waitCond105(settled105, 'portrait view settled');
      const turn105 = await kb105(844 - 380, 150);
      assert.deepStrictEqual(
        fit105(turn105, { top: 150, bottom: bandBottom105 }),
        fitOk105,
        `#105 turned back with the keyboard up: ${JSON.stringify({ rest: rest105, turned: turn105 })}`
      );
      await kb105(844, 0);

      // 9. Enter moves on to question 2 with the keyboard still up: the new card is lifted and fitted at once
      const next105 = await evalJs(`(async () => {
        const inp = document.querySelector('#chat-question-dock [data-q-writein-input][data-q-idx="0"]');
        inp.focus();
        await ${frames105};
        window.__q105Kb(844 - 380, 150, 1);
        await ${frames105};
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await ${frames105};
        return window.__q105Probe();
      })()`);
      assert.strictEqual(next105.kicker, 'Claude Code · Question 2 of 2', `#105 Enter moved on: ${JSON.stringify(next105)}`);
      assert.deepStrictEqual(
        { lifted: next105.lifted, focusInPanel: next105.focusInPanel, aboveKeyboard: fit105(next105, { top: 150, bottom: bandBottom105 }).aboveKeyboard, footShows: next105.foot.bottom <= bandBottom105 },
        { lifted: true, focusInPanel: true, aboveKeyboard: true, footShows: true },
        `#105 question 2 stays above the keyboard: ${JSON.stringify(next105)}`
      );

      // 10. Submit while lifted: the panel closes and nothing stays lifted or held
      const sent105 = await evalJs(`(async () => {
        document.querySelector('#chat-question-dock [data-q-opt-toggle][data-opt-idx="0"]')?.click();
        window.__theoLastQuarantinedCmd = null;
        window.__THEO_TEST_QUARANTINE_RES = null;
        document.querySelector('#chat-question-dock [data-q-submit]')?.click();
        await new Promise((r) => setTimeout(r, 120));
        await ${frames105};
        const p = window.__q105Probe();
        return { type: window.__theoLastQuarantinedCmd?.type || '', hidden: p.hidden, lifted: p.lifted, props: p.props };
      })()`);
      assert.deepStrictEqual(sent105, { type: 'answerQuestion', hidden: true, lifted: false, props: [] }, `#105 answered: ${JSON.stringify(sent105)}`);

      console.log('[PASS] Adversarial #105: phone keyboard over the question panel (while a box in the panel has focus and the keyboard is up, the card sits just above it inside what shows, with Skip / Next and the typing box on screen, in portrait and landscape; the chat behind it never moves; a pan keeps the owner\'s scroll; never below its own place; keyboard down, a pinch zoom or the message box leave it in the column; Enter to question 2 stays lifted; answering clears it)');
    } finally {
      srv.mockStatePayload = prevState105;
      srv.mockThreadHandler = prevThreadHandler105;
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        if (window.__q105RealVV !== undefined) Object.defineProperty(window, 'visualViewport', { configurable: true, enumerable: true, writable: true, value: window.__q105RealVV });
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_remote_answered_questions_v1');
        return true;
      })()`).catch(() => {});
    }
  }
};
