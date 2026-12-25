'use strict';

// Adversarial #161: the Google connection in Settings (owner 2026-12-25: "add the google connection"). Connecting, the
// homepage check, one confirmed logo update and disconnecting work inside the app on a phone and on a PC. Nothing is
// asked of the relay before Settings opens, a double tap sends one update, and no code, sign-in address, picture or
// email is kept on the device. The relay is a stand-in that answers with test/google-contract.json.
const fs = require('node:fs');
const path = require('node:path');

module.exports = {
  async run({ assert, cdp, sessionId, evalJs, srv, baseUrl, repoRoot, sleep }) {
    const fixtures = JSON.parse(fs.readFileSync(path.join(repoRoot, 'test', 'google-contract.json'), 'utf8'));
    const previous = [srv.mockStatePayload, srv.mockThreadHandler];
    const shots = process.env.THEO_GOOGLE_SHOTS || '';
    const send = (method, args = {}) => cdp.send(method, args, sessionId);
    const page = (fn, ...args) => evalJs('(' + fn + ')(...' + JSON.stringify(args) + ')');
    const keys = ['theo_remote_prefs_v1', 'theo_remote_cache_v3', 'theo_composer_drafts_v1'];
    const now = Date.now();
    const pc = { id: 'pc161', name: 'Studio', local: true, online: true, lastSeen: now };
    const snap = { ok: true, generatedAt: now, device: { ...pc, role: 'host' }, devices: [pc], rows: [], groups: [], approvals: [], workspaces: [], providers: {} };
    const token = 'bt1.theo.1.1798000000.1899000000.' + 'a'.repeat(64);

    const wait = async (condition, why) => {
      for (let i = 0; i < 120; i++) {
        if (await evalJs('Boolean(' + condition + ')')) return;
        await sleep(50);
      }
      throw Error('#161 timeout: ' + why + ' | ' + await evalJs('document.getElementById("settings-google")?.innerText.slice(0, 600)'));
    };
    const shot = async (name) => {
      if (!shots) return;
      await sleep(150);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(shots, { recursive: true });
      fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(data, 'base64'));
    };

    // The stand-in relay: it keeps one connection and one update, and answers like the real one.
    const install = (fx) => {
      const g = window.google161 = { calls: [], connected: false, business: false, flow: null, publish: null, hold: null };
      window.__THEO_GOOGLE_STAND_IN = true;
      const copy = (v) => JSON.parse(JSON.stringify(v));
      const status = () => {
        const s = copy(g.connected ? fx.status.connected : fx.status.ready);
        s.capabilities.search = { offered: true, granted: g.connected };
        s.capabilities.business = { offered: true, granted: g.business };
        s.publish = g.publish && copy(g.publish);
        s.flow = g.flow && { ...copy(fx.status.waiting.flow), ...g.flow, expiresAt: Date.now() + 600000 };
        return s;
      };
      const reply = async (action, body) => {
        if (action === 'status') return status();
        if (action === 'start') {
          g.flow = { capability: body.capability, state: 'waiting' };
          return { ...copy(fx.start), expiresAt: Date.now() + 600000 };
        }
        if (action === 'finish') {
          if (body.accept === true) { g.connected = true; g.business ||= g.flow.capability === 'business'; g.flow = null; return fx.finish.done; }
          return g.flow.state === 'confirm' ? { ...copy(fx.finish.confirm), capability: g.flow.capability, expiresAt: Date.now() + 600000 } :
            { ...copy(fx.finish.waiting), expiresAt: Date.now() + 600000 };
        }
        if (action === 'inspect' && body.what === 'homepage') return fx.inspect.homepage;
        if (action === 'inspect' && body.what === 'location') return fx.inspect.location;
        if (action === 'inspect') {
          const out = copy(body.seen ? fx.inspect.publishVisible : fx.inspect.publishChanged);
          g.publish = out.publish;
          return out;
        }
        if (action === 'preview') return { ...copy(fx.preview), expiresAt: Date.now() + 600000 };
        if (action === 'publish') {
          if (g.hold) await g.hold;
          g.publish = copy(fx.publish.accepted.publish);
          return fx.publish.accepted;
        }
        if (action === 'disconnect') { g.connected = g.business = false; g.publish = null; return fx.disconnect; }
        throw Error('unexpected action ' + action);
      };
      const real = window.fetch.bind(window);
      window.fetch = async (url, options) => {
        const u = new URL(url.url || url, location.href);
        // Settings also reads the Authenticator status. Nothing here may reach the live relay.
        if (u.origin !== location.origin && !u.pathname.startsWith('/google/')) return Response.json({ ok: false }, { status: 503 });
        const m = /^\/google\/([a-z]+)$/.exec(u.pathname);
        if (!m) return real(url, options);
        const body = JSON.parse(options.body);
        g.calls.push({ host: u.host, action: m[1], body, auth: options.headers.Authorization, method: options.method, cache: options.cache, credentials: options.credentials });
        return Response.json(await reply(m[1], body));
      };
      window.ui161 = () => document.getElementById('settings-google');
      window.el161 = (sel) => [...ui161().querySelectorAll(sel)].find((el) => el.getClientRects().length && !el.disabled);
      window.calls161 = (action) => g.calls.filter((c) => c.action === action);
    };

    const boot = async (width, height, theme, edgeAccessKey = token, start = {}) => {
      const phone = width <= 600;
      srv.mockStatePayload = snap;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
      await send('Emulation.setTouchEmulationEnabled', { enabled: phone, maxTouchPoints: 5 });
      await send('Page.navigate', { url: baseUrl + '/manifest.json' });
      await sleep(200);
      await page((snap, keys, theme, edgeAccessKey, start) => {
        if (start.pin) localStorage.setItem('theo_remote_pin_v1', start.pin);
        keys.forEach((k) => localStorage.removeItem(k));
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.setItem(keys[0], JSON.stringify({ activeTab: start.tab || 'pulse', customBridgeUrl: location.origin, edgeAccessKey, theme, themeUserSet: true, sound: false }));
        localStorage.setItem(keys[1], JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      }, snap, keys, theme, edgeAccessKey, start);
      await send('Page.navigate', { url: baseUrl + '/?nosse=1&allowprobe=1' });
      await wait('document.readyState === "complete" && window.__theoTestWs && window.TheoGoogleConnection', 'boot');
      await page(install, fixtures);
      await sleep(300);
    };
    const openSettings = async () => {
      await page(() => {
        const tab = document.createElement('button');
        tab.dataset.tab = 'analytics';
        tab.hidden = true;
        document.body.append(tab);
        tab.click();
        tab.remove();
      });
      await wait('calls161("status").length > 0', 'status after opening Settings');
    };
    const tap = async (sel, times = 1) => {
      await wait('el161(' + JSON.stringify(sel) + ')', 'can be pressed: ' + sel);
      await page((s) => el161(s).scrollIntoView({ block: 'center' }), sel);
      await sleep(450); // the section ignores presses for 400 ms after its buttons change
      const { x, y } = await page((s) => { const r = el161(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
      for (let i = 0; i < times; i++) {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      }
      await sleep(120);
    };
    const type = async (sel, text) => {
      await tap(sel);
      await send('Input.insertText', { text });
      await sleep(60);
    };
    const layout = async (label, phone) => {
      const bad = await page((phone) => {
        const root = ui161();
        const box = root.getBoundingClientRect();
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
        for (const el of root.querySelectorAll('*')) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height || el.closest('[class*="sr-only"]')) continue;
          const name = el.className || el.tagName;
          if (r.right > box.right + 1 || r.left < box.left - 1) out.push('past the edge: ' + name);
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
          if (own && parseFloat(getComputedStyle(el).fontSize) < 11) out.push('text under 11 px: ' + name);
          if (!phone) continue;
          if (el.matches('button, a, summary, input:not([type="radio"])') && r.height < 43.5) out.push('small target ' + Math.round(r.height) + ': ' + (el.textContent || name).slice(0, 30));
          if (el.matches('input:not([type="radio"])') && parseFloat(getComputedStyle(el).fontSize) < 16) out.push('input under 16 px');
        }
        return [...new Set(out)];
      }, phone);
      assert.deepEqual(bad, [], '#161 layout ' + label);
    };
    const nothingKept = async (label, words) => {
      const kept = await page(async (words) => {
        const text = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.cookie, history.state]);
        const cached = [];
        for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) if (/\/google\//.test(req.url)) cached.push(req.url);
        return [...words.filter((w) => text.includes(w)), ...cached];
      }, words);
      assert.deepEqual(kept, [], '#161 kept on the device ' + label);
    };

    try {
      for (const [width, height, theme] of [[390, 844, 'dark'], [1280, 860, 'light']]) {
        const phone = width <= 600;
        const label = `${width} ${theme}`;
        await boot(width, height, theme);
        assert.equal(await evalJs('google161.calls.length'), 0, '#161 nothing is asked before Settings opens');
        await openSettings();
        await wait('el161("[data-input=\\"start-code\\"]")', 'the connect step');
        const first = await evalJs('google161.calls[0]');
        assert.deepEqual([first.host, first.method, first.auth, first.cache, first.credentials],
          ['theo-edge-relay.husseinbdeir.workers.dev', 'POST', 'Bearer ' + token, 'no-store', 'omit']);
        await layout('connect ' + label, phone);
        await shot(`connect-${width}`);

        await tap('[data-cap="business"]');
        await type('[data-input="start-code"]', '135790');
        await tap('[data-act="start"]', 2);
        await wait('el161("[data-auth-link]")', 'the link to Google');
        assert.equal(await evalJs('calls161("start").length'), 1, '#161 a double tap starts once');
        assert.deepEqual(await evalJs('calls161("start")[0].body'), { capability: 'business', stepUp: { code: '135790' } });
        const link = await page(() => { const a = el161('[data-auth-link]'); return [a.tagName, a.target, a.rel, new URL(a.href).host]; });
        assert.deepEqual(link, ['A', '_blank', 'noopener noreferrer', 'accounts.google.com']);
        await layout('waiting ' + label, phone);
        await shot(`waiting-${width}`);
        await nothingKept('while waiting ' + label, ['135790', 'accounts.google.com']);

        // Leaving Settings and coming back keeps the same step and its link.
        await page(() => { const b = document.createElement('button'); b.dataset.tab = 'pulse'; document.body.append(b); b.click(); b.remove(); });
        await sleep(200);
        await openSettings();
        await wait('el161("[data-auth-link]")', 'the link is still there after coming back');

        await evalJs('google161.flow.state = "confirm"');
        await wait('el161("[data-act=\\"finish-accept\\"]")', 'the account to confirm');
        assert.match(await evalJs('ui161().innerText'), /owner@example\.com/);
        await layout('confirm ' + label, phone);
        await shot(`confirm-${width}`);
        await tap('[data-act="finish-accept"]');
        await wait('el161("[data-act=\\"inspect-homepage\\"]")', 'connected');

        await tap('[data-act="inspect-homepage"]');
        await wait('/Submitted and indexed/.test(ui161().innerText)', 'the homepage result');
        await tap('[data-act="preview"]');
        await wait('el161("[data-input=\\"publish-code\\"]")', 'the logo preview');
        assert.deepEqual(await page(() => [...ui161().querySelectorAll('[data-photo] img')].map((i) => new URL(i.src).protocol)), ['data:', 'http:']);
        await layout('preview ' + label, phone);
        await shot(`preview-${width}`);
        await evalJs('google161.hold = new Promise((r) => { google161.release = r; }), true');
        await type('[data-input="publish-code"]', '246802');
        await tap('[data-act="publish"]', 2);
        await sleep(200);
        assert.equal(await evalJs('calls161("publish").length'), 1, '#161 a double tap sends one update');
        await evalJs('google161.release(), true');
        await wait('/Accepted by Google/.test(ui161().innerText)', 'accepted');
        assert.ok(!/\bLive\b/.test(await evalJs('ui161().querySelector("[data-card=\\"logo\\"]").innerText')), '#161 accepted is not shown as live');
        const sent = await evalJs('calls161("publish")[0].body');
        assert.deepEqual(Object.keys(sent).sort(), ['bindDigest', 'previewId', 'requestId', 'stepUp']);
        assert.deepEqual([sent.previewId, sent.bindDigest, sent.stepUp.code], [fixtures.preview.previewId, fixtures.preview.bindDigest, '246802']);
        await layout('accepted ' + label, phone);

        await tap('[data-act="inspect-publish"]');
        await wait('el161("[data-act=\\"seen-yes\\"]")', 'the changed picture to compare');
        await shot(`changed-${width}`);
        await tap('[data-act="seen-yes"]');
        await wait('/\\bLive\\b/.test(ui161().querySelector("[data-card=\\"logo\\"]").innerText)', 'live after the owner said so');
        assert.deepEqual(await evalJs('calls161("inspect").at(-1).body.seen'), { imageSha256: fixtures.inspect.publishChanged.current.imageSha256, isNewLogo: true });
        await layout('live ' + label, phone);
        await shot(`live-${width}`);
        await nothingKept('at the end ' + label, ['135790', '246802', 'accounts.google.com', 'owner@example.com', 'data:image/png;base64,iVBOR']);
        assert.equal(await evalJs('[...ui161().querySelectorAll("[data-input]")].every((i) => i.value === "")'), true, '#161 codes are cleared');

        await tap('[data-act="disconnect-ask"]');
        await tap('[data-act="disconnect-confirm"]');
        await wait('calls161("disconnect").length === 1 && !/owner@example/.test(ui161().innerText)', 'disconnected');
      }

      // The narrowest phone, a large one, and the state most owners see first: Google not set up, and an old PC link.
      for (const width of [320, 440]) {
        await boot(width, 800, 'dark');
        await page((fx) => { const f = window.fetch; window.fetch = (u, o) => /\/google\/status$/.test(String(u)) ? Promise.resolve(Response.json(fx)) : f(u, o); }, fixtures.status.notConfigured);
        await page(() => { const b = document.createElement('button'); b.dataset.tab = 'analytics'; document.body.append(b); b.click(); b.remove(); });
        await wait('/not set up yet/.test(ui161().innerText)', 'not set up');
        const manual = await page(() => [...ui161().querySelectorAll('details a')].filter((a) => a.getClientRects().length).map((a) => a.href));
        assert.ok(manual.includes('https://support.google.com/business/answer/6103862?hl=en') && manual.some((h) => h.startsWith('https://search.google.com/search-console')),
          '#161 the steps by hand are open and linked: ' + manual);
        assert.ok(!(await evalJs('Boolean(el161("[data-act=\\"start\\"]"))')), '#161 nothing to start before setup');
        await layout('not set up ' + width, true);
        await page(() => ui161().scrollIntoView({ block: 'start' }));
        await shot(`setup-${width}`);
      }
      await boot(390, 844, 'light', 'k'.repeat(64));
      await page((fx) => { const f = window.fetch; window.fetch = (u, o) => /\/google\/status$/.test(String(u)) ? Promise.resolve(Response.json(fx)) : f(u, o); }, fixtures.status.fleet);
      await page(() => { const b = document.createElement('button'); b.dataset.tab = 'analytics'; document.body.append(b); b.click(); b.remove(); });
      await wait('/Authenticator code/.test(ui161().innerText)', 'a device paired by link is asked to sign in');
      assert.ok(await evalJs('Boolean(el161("[data-act=\\"disconnect-ask\\"]"))'), '#161 it can still disconnect');

      // Behind a PIN the section stays empty and asks nothing. It opens with the unlock, and closes when the sign-in ends.
      await boot(390, 844, 'dark', token, { tab: 'analytics', pin: '2468' });
      await wait('!document.getElementById("pin-overlay").hidden', 'the PIN screen');
      assert.deepEqual(await evalJs('[google161.calls.length, ui161().childElementCount]'), [0, 0], '#161 nothing behind the lock');
      await evalJs('google161.connected = true');
      for (const digit of '2468') await page((d) => document.querySelector('#pin-pad button[data-digit="' + d + '"]').click(), digit);
      await wait('/owner@example\\.com/.test(ui161().innerText)', 'the section after the PIN');
      await page((fx) => { window.fetch = () => Promise.resolve(Response.json(fx.body, { status: fx.http })); }, fixtures.errors.revoked);
      await evalJs('window.old161 = ui161().firstElementChild, true');
      await tap('[data-act="inspect-homepage"]');
      await wait('!/owner@example/.test(ui161().innerText) && /Sign in to THEO/.test(ui161().innerText)', 'the section after the sign-in ended');
      assert.equal(await evalJs('old161.isConnected'), false, '#161 what the old sign-in showed is thrown away');
      console.log('[PASS] Adversarial #161: the Google connection connects, checks, updates the logo once and disconnects, and keeps nothing on the device');
    } finally {
      [srv.mockStatePayload, srv.mockThreadHandler] = previous;
      await page((keys) => keys.forEach((k) => localStorage.removeItem(k)), [...keys, 'theo_remote_pin_v1', 'theo_remote_pin_hash_v1']).catch(() => {});
      await send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    }
  }
};
