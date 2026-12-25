(function (factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module !== null && Boolean(module.exports)) module.exports = api;
  globalThis.TheoGoogleConnection = api;
})(function () {
  'use strict';

  const HOMEPAGE_URL = 'https://isabisystems.com/';
  const HELP_URL = 'https://support.google.com/business/answer/6103862?hl=en';
  const SC_URL = 'https://search.google.com/search-console';
  const DEFAULT_LOGO = 'brand/isabi-google-logo.png';
  const POLL_MS = 3000;
  const PRESS_GUARD_MS = 400;
  const DATA_IMG_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const mounts = new WeakMap();

  const PUBLISH_TABLE = {
    preparing: ['Preparing', 'info', 'Getting the new logo ready. Nothing has been sent yet.', 'check'],
    submitting: ['Sending', 'active', 'Sending the new logo to Google now. Do not send it twice.', 'check'],
    accepted: ['Accepted by Google', 'active', 'Google has the new logo, and the old picture is still showing. It can take up to two days to appear.', 'check'],
    uncertain: ['No clear answer', 'warn', 'Google did not answer clearly. Check again instead of sending it twice.', 'check'],
    changed: ['Picture changed', 'warn', 'Google is showing a different picture now. Compare both below.', 'compare'],
    visible: ['Live', 'ready', 'The new ISABI logo is live on Google.', 'done'],
    not_applied: ['Not applied', 'warn', 'Three days passed and the old picture is still showing.', 'retry'],
    rejected: ['Refused', 'error', 'Google refused the logo before taking it.', 'retry'],
    failed: ['Not sent', 'error', 'Stopped before anything was sent to Google.', 'retry']
  };

  const ERROR_TABLE = {
    bad_request: ['THEO\u2019s server could not read that action.', '', 'error'],
    unauthorized: ['You are not signed in to THEO.', 'Sign in under Devices & Pairing first.'],
    browser_trust_revoked: ['Your THEO sign-in expired.', 'Sign in to THEO with your Authenticator code.'],
    forbidden_origin: ['Open THEO at theo.husseinbdeir.workers.dev to connect Google.', '', 'error'],
    forbidden_scope: ['This sign-in belongs to another THEO app.', 'Sign in to THEO with your Authenticator code.', 'error'],
    browser_session_required: ['Sign in to THEO with your Authenticator code first.'],
    stepup_required: ['Enter your 6-digit Authenticator code.'],
    stepup_invalid: ['That 6-digit code was not accepted.', 'Check THEO Authenticator for the current code.', 'error'],
    stepup_reused: ['That 6-digit code was already used.', 'Wait for the next code in THEO Authenticator.'],
    stepup_not_enrolled: ['THEO Authenticator is not set up yet.', 'Set it up first, or do the steps by hand below.'],
    stepup_too_new: ['New Authenticator devices wait 24 hours before changing Google.', 'Try again tomorrow, or do the steps by hand below.'],
    not_configured: ['Google is not set up yet.', 'You can do both steps by hand below.'],
    capability_off: ['Google has not approved this yet.', 'You can change the logo by hand below.'],
    not_connected: ['No Google account is connected yet.'],
    reconnect_required: ['Google access ended and needs reconnecting.'],
    capability_missing: ['This Google permission is not connected yet.'],
    flow_not_found: ['That Google sign-in is no longer open.'],
    flow_expired: ['The Google sign-in link expired after 10 minutes.'],
    flow_denied: ['Sign-in was cancelled on Google.'],
    flow_failed: ['Google sign-in did not finish.', '', 'error'],
    superseded: ['A newer sign-in started in another tab.', 'Finish there, or start again here.'],
    connection_changed: ['The Google connection changed in another tab.', 'Refresh before continuing.'],
    account_mismatch: ['This is not the Google account already connected.', 'Disconnect that one first.', 'error'],
    scope_not_granted: ['The permission box was not ticked on Google.', 'Start again and tick the box.'],
    no_offline_access: ['Google did not grant lasting access.', 'Start again and complete Google\u2019s prompt.'],
    property_not_found: ['This Google account cannot read isabisystems.com in Search Console.', 'Open Search Console below with the owner account.'],
    location_not_found: ['No ISABI Systems profile for isabisystems.com was found on this account.', 'Check the account or change the logo by hand below.'],
    location_ambiguous: ['More than one Business Profile matched isabisystems.com, so THEO stopped.', 'Change the right profile by hand in Google Business Profile.', 'error'],
    location_not_verified: ['The ISABI Systems profile is not verified on Google yet.', 'Finish verification on Google, or change the logo by hand below.'],
    preview_expired: ['The preview expired after 10 minutes.'],
    preview_used: ['This preview was already used.'],
    binding_mismatch: ['The preview no longer matches the current profile.'],
    profile_changed: ['The picture on Google changed while the preview was open.'],
    already_published: ['This logo was already sent for ISABI Systems.', 'Check its status below instead of sending again.', 'info'],
    publish_not_found: ['That logo update was not found.'],
    google_access_pending: ['Google has not approved this yet.', 'You can change the logo by hand below.'],
    google_denied: ['Google refused access for this account.', 'Check that this account manages ISABI Systems.', 'error'],
    google_unavailable: ['Google did not answer in time. Nothing was sent.'],
    revocation_pending: ['THEO has disconnected and is still finishing at Google.', 'You can connect again in a few minutes.']
  };

  const str = (v) => (typeof v === 'string' ? v : '');
  const capOn = (c, k, f) => Boolean(c && c[k] && c[k][f]);

  function validHttpsHost(raw, host) {
    if (!str(raw).startsWith(`https://${host}/`) || /[\u0000-\u0020\u007f]/.test(raw)) return false;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && u.hostname === host && !u.username && !u.password;
    } catch (_) {
      return false;
    }
  }

  const okAuthUrl = (u) => validHttpsHost(u, 'accounts.google.com');
  const okScUrl = (u) => validHttpsHost(u, 'search.google.com');
  const okDataImg = (u) => Boolean(str(u) && u.length <= 3000000 && DATA_IMG_RE.test(u));
  const cleanCode = (s) => String(s || '').replace(/\s+/g, '');
  const isSixDigits = (s) => /^\d{6}$/.test(cleanCode(s));

  function safeLogo(raw) {
    const s = str(raw).trim();
    if (!s || /[\u0000-\u001f\u007f]/.test(s) || s.startsWith('//') || s.startsWith('\\\\')) return DEFAULT_LOGO;
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s) && !/^https?:\/\//i.test(s) ? DEFAULT_LOGO : s;
  }

  function formatDate(v) {
    if (v == null || v === '') return '';
    const d = new Date(typeof v === 'number' ? v : String(v));
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function describePublish(pub) {
    const st = (pub && pub.status) || '', row = PUBLISH_TABLE[st] || ['Unknown', 'warn', 'Could not read the logo status.', 'check'];
    const why = pub && pub.reason && ERROR_TABLE[pub.reason] ? ERROR_TABLE[pub.reason][0] : '';
    return { pill: row[0], tone: row[1], summary: why && (st === 'rejected' || st === 'failed') ? `${row[2]} ${why}` : row[2], mode: row[3] };
  }

  function describeError(httpStatus, body, action) {
    if (httpStatus === 0) {
      return action === 'publish'
        ? makeNote('warn', 'Lost connection before THEO\u2019s server answered.', 'Check status first, or enter a new code to repeat safely.')
        : makeNote('warn', 'Could not reach THEO\u2019s server.', 'Check your connection and try again.');
    }
    const code = (body && body.code) || '', sec = body && body.retryAfterSec > 0 ? body.retryAfterSec : 0;
    const titles = body && Array.isArray(body.titles) ? body.titles.filter((t) => typeof t === 'string' && t.trim()).slice(0, 10) : [];
    if (code === 'stepup_locked') {
      const m = Math.max(1, Math.ceil((sec || 60) / 60));
      return makeNote('error', `Too many wrong codes. Locked for ${m} more ${m === 1 ? 'minute' : 'minutes'}.`, 'You can still do the steps by hand below.');
    }
    if (code === 'google_quota') {
      const m = Math.ceil(sec / 60);
      return makeNote('warn', 'Google\u2019s limit was reached.', `Wait about ${sec >= 60 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : sec > 0 ? `${Math.ceil(sec)} seconds` : 'a moment'} before checking again.`);
    }
    const row = ERROR_TABLE[code] || ['THEO could not finish that step right now.', 'Refresh or do the steps by hand below.'];
    return { tone: row[2] || 'warn', title: row[0], next: row[1] || '', titles };
  }

  const isOk = (r) => Boolean(r && r.status === 200 && r.data && r.data.ok === true);

  function canShareFiles(nav) {
    if (!nav || typeof nav.share !== 'function' || typeof nav.canShare !== 'function' || typeof File !== 'function') return false;
    try {
      return nav.canShare({ files: [new File([new Uint8Array(4)], 'isabi-logo.png', { type: 'image/png' })] }) === true;
    } catch (_) {
      return false;
    }
  }

  function focusNode(root, node) {
    if (!node || node.disabled || typeof node.focus !== 'function') return;
    for (let c = node; c && c !== root; c = c.parentElement) {
      if (c.hidden) return;
      if (c.tagName === 'DETAILS' && !c.open && c !== node.parentElement) {
        const sum = c.querySelector && c.querySelector('summary');
        if (!sum || !sum.contains(node)) return;
      }
    }
    if (root.contains(node)) node.focus({ preventScroll: true });
  }

  function toggleAttr(node, k, v) {
    if (v != null && v !== false && v !== '') {
      const s = v === true ? '' : String(v);
      if (node.getAttribute(k) !== s) node.setAttribute(k, s);
    } else if (node.getAttribute(k) !== null) node.removeAttribute(k);
  }

  function setPill(node, text, tone) {
    node.textContent = text;
    toggleAttr(node, 'data-tone', tone);
  }
  const setPrimary = (node, on) => { node.className = on ? 'theo-google__btn theo-google__btn--primary' : 'theo-google__btn'; };
  const makeNote = (tone, title, next) => ({ tone, title, next: next || '', titles: [] });

  const BREADTH_COPY = 'Google\u2019s Business Profile permission lets THEO manage the whole profile on Google\u2019s side, although THEO only uses it for the ISABI Systems logo.';

  function domKit(doc) {
    const nonDiscBtns = [], allBtns = [];
    function el(tag, cls, ...rest) {
      const n = doc.createElement(tag);
      if (cls) n.className = cls.replace(/(^|\s)_/g, '$1theo-google__');
      for (const it of rest) {
        if (it == null || it === false) continue;
        if (typeof it === 'string') n.appendChild(doc.createTextNode(it));
        else if (typeof it.nodeType === 'number') n.appendChild(it);
        else {
          for (const [k, v] of Object.entries(it)) {
            if (v == null || v === false) continue;
            if (k === 'hidden' || k === 'disabled' || k === 'checked') n[k] = true;
            else n.setAttribute(k, v === true ? '' : String(v));
          }
        }
      }
      return n;
    }
    const auto = (tag, cls, text) => el(tag, cls, { dir: 'auto' }, String(text ?? ''));
    const btn = (label, act, tone) => {
      const b = el('button', tone === 'primary' ? '_btn _btn--primary' : tone === 'danger' ? '_btn _btn--danger' : '_btn', { type: 'button', 'data-act': act }, label);
      allBtns.push(b);
      if (!str(act).startsWith('disconnect-')) nonDiscBtns.push(b);
      return b;
    };
    const extLink = (label, href, extra) => el('a', '_btn', { href, target: '_blank', rel: 'noopener noreferrer', ...extra }, label);
    const card = (name, title, right, ...body) =>
      el('div', '_card', { 'data-card': name, hidden: true },
        el('div', '_card-head', typeof title === 'string' ? el('h3', '_card-title', title) : title, right), ...body);
    const choice = (cap, title, desc) => {
      const radio = el('input', '', { type: 'radio', name: 'theo-google-cap', value: cap, 'data-cap': cap });
      const pill = el('span', '_pill');
      const row = el('label', '_choice', radio, el('span', '_choice-body', el('span', '_choice-top', el('span', '_choice-name', title), pill), el('span', '_choice-desc', desc)));
      return { radio, pill, row };
    };
    const codeStep = (key, act, label, cancelAct) => {
      const input = el('input', '_code-input', {
        type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '6',
        autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false',
        placeholder: '6-digit code', 'aria-label': '6-digit Authenticator code', 'data-input': key
      });
      const submit = btn(label, act, 'primary'), cancel = btn('Cancel', cancelAct);
      const wrap = el('div', '_fieldset', el('label', '_field', el('span', '_label', '6-digit Authenticator code'), input), el('div', '_actions', submit, cancel));
      return { wrap, input, submit, cancel };
    };
    const fillDl = (dlNode, rows) => {
      dlNode.hidden = rows.length === 0;
      dlNode.replaceChildren(...rows.map(([dt, dd, isG]) => el('div', '_dl-row', el('dt', '', dt), isG ? auto('dd', '', dd) : el('dd', '', dd))));
    };
    const renderPhotos = (box, cur, curLabel, logoUrl) => {
      const curInner = cur && cur.present
        ? (okDataImg(cur.dataUrl) ? el('img', '', { src: cur.dataUrl, alt: 'Current picture on Google' }) : el('span', '_photo-empty', 'Picture unavailable'))
        : el('span', '_photo-empty', 'No picture yet');
      box.hidden = false;
      box.replaceChildren(
        el('div', '_photo-card', { 'data-photo': 'current' }, el('span', '_photo-label', curLabel), el('div', '_photo-frame', curInner)),
        el('div', '_photo-card', { 'data-photo': 'approved' }, el('span', '_photo-label', 'New ISABI logo'),
          el('div', '_photo-frame', el('img', '', { src: logoUrl, alt: 'Current ISABI Systems logo' }))));
    };
    return { el, auto, btn, extLink, card, choice, codeStep, fillDl, renderPhotos, nonDiscBtns, allBtns };
  }

  function buildView(kit, logoUrl, nav) {
    const { el, auto, btn, extLink, card, choice, codeStep } = kit;
    const u = { nonDiscBtns: kit.nonDiscBtns, allBtns: kit.allBtns };
    u.live = el('div', '_sr-only', { role: 'status', 'aria-live': 'polite', 'data-live': '1' });
    u.pill = el('span', '_pill', 'Checking\u2026');
    u.nTitle = el('p', '_notice-title');
    u.nList = el('ul', '_list', { hidden: true });
    u.nNext = el('p', '_notice-next');
    u.nBox = el('div', '_notice', { hidden: true }, u.nTitle, u.nList, u.nNext);

    u.stTitle = el('h3', '_card-title');
    u.stBody = el('p', '_text');
    u.stBtn = btn('Check again', 'refresh');
    u.stActs = el('div', '_actions', u.stBtn);
    u.stCard = card('state', u.stTitle, null, u.stBody, u.stActs);

    u.cTitle = el('h3', '_card-title', 'Connect Google');
    u.cIntro = el('p', '_text', { hidden: true });
    u.sOpt = choice('search', 'Homepage check', 'See whether Google indexes isabisystems.com and when it last crawled the page.');
    u.bOpt = choice('business', 'Business Profile logo', 'Check the ISABI Systems profile photo and put the current logo on it.');
    u.startStep = codeStep('start-code', 'start', 'Continue', 'close-connect');
    u.cBreadth = el('p', '_disclosure-note', { hidden: true }, BREADTH_COPY);
    u.cCard = card('connect', u.cTitle, null, u.cIntro,
      el('fieldset', '_fieldset', el('legend', '_legend', 'Choose what to connect'), u.sOpt.row, u.bOpt.row),
      u.cBreadth, u.startStep.wrap);

    u.fCopy = el('p', '_text');
    u.authLink = el('a', '_btn _btn--primary', { target: '_blank', rel: 'noopener noreferrer', 'data-auth-link': '1', hidden: true }, 'Continue to Google');
    u.fCheck = btn('Check now', 'finish-check');
    u.fCancel = btn('Cancel', 'finish-decline');
    u.fCard = card('flow', 'Open Google', null, u.fCopy,
      el('p', '_muted', 'On an iPhone, Google opens in Safari, so switch back to THEO when finished.'),
      el('div', '_actions', u.authLink, u.fCheck, u.fCancel));

    u.cfEmail = auto('strong', '_mono', '');
    u.cfCopy = el('p', '_text');
    u.cfBreadth = el('p', '_muted', { hidden: true }, BREADTH_COPY);
    u.cfAccept = btn('Connect account', 'finish-accept', 'primary');
    u.cfDecline = btn('Decline', 'finish-decline');
    u.cfCard = card('confirm', 'Confirm Google account', null, u.cfEmail, u.cfCopy, u.cfBreadth, el('div', '_actions', u.cfAccept, u.cfDecline));

    u.aEmail = auto('span', '_mono', '');
    u.aEmail.setAttribute('data-account-email', '1');
    u.aMeta = el('p', '_muted');
    u.addBtn = btn('Add access', 'open-connect');
    u.aRefresh = btn('Refresh', 'refresh');
    u.aCard = card('account', 'Google account', u.aEmail, u.aMeta, el('div', '_actions', u.addBtn, u.aRefresh));

    u.hPill = el('span', '_pill', { hidden: true });
    u.hIntro = el('p', '_text', 'See whether Google indexes isabisystems.com and when it last crawled.');
    u.hDl = el('dl', '_dl', { hidden: true });
    u.hPerm = el('p', '_muted', { hidden: true }, 'This Google account has view-only access in Search Console; recrawling needs an owner or full user.');
    u.hCheck = btn('Check homepage', 'inspect-homepage');
    u.hLink = el('a', '_btn', { target: '_blank', rel: 'noopener noreferrer', 'data-home-link': '1', hidden: true }, 'Open Search Console');
    u.hCard = card('homepage', 'Homepage on Google', u.hPill, u.hIntro, u.hDl, u.hPerm,
      el('p', '_muted', 'A crawl date does not show which icon Google uses, and icon changes take days to weeks. Recrawling is a manual step in Search Console; THEO never submits it.'),
      el('div', '_actions', u.hCheck, btn('Copy address', 'copy-homepage'), u.hLink));

    u.lPill = el('span', '_pill', { hidden: true });
    u.lSum = el('p', '_text');
    u.lDl = el('dl', '_dl', { hidden: true });
    u.lPhotos = el('div', '_photos', { 'data-photos': '1', hidden: true });
    u.sYes = btn('Yes, it is live', 'seen-yes', 'primary');
    u.sNo = btn('No, still old', 'seen-no');
    u.sWrap = el('div', '_fieldset', { 'data-seen': '1', hidden: true }, el('p', '_text', 'Is Google now showing the new ISABI logo?'), el('div', '_actions', u.sYes, u.sNo));
    u.pubStep = codeStep('publish-code', 'publish', 'Update logo', 'cancel-preview');
    u.pubStep.wrap.hidden = true;
    u.prevBtn = btn('Preview logo update', 'preview', 'primary');
    u.chkPubBtn = btn('Check on Google', 'inspect-publish', 'primary');
    u.chkLocBtn = btn('Check profile', 'inspect-location');
    u.lCard = card('logo', 'Business Profile logo', u.lPill, u.lSum, u.lDl, u.lPhotos, u.sWrap, u.pubStep.wrap,
      el('div', '_actions', u.prevBtn, u.chkPubBtn, u.chkLocBtn));

    const saveCtrl = canShareFiles(nav) ? btn('Save logo', 'share-logo') : extLink('Open logo to save', logoUrl, { 'data-logo-link': '1' });
    const mStep = (txt, ...acts) => el('li', '_manual-step', el('p', '_manual-step-title', txt), el('div', '_actions', ...acts));
    u.manual = el('details', '_details', { 'data-manual': '1' },
      el('summary', '_summary', el('span', '', 'Do it by hand'), el('span', '_summary-hint', 'Save logo & open Google tools')),
      el('div', '_details-body',
        el('div', '_manual-logo', el('img', '_manual-thumb', { src: logoUrl, alt: 'Current ISABI Systems logo' }),
          el('p', '_muted', 'Current ISABI Systems logo (1000 \u00d7 1000). Each step below is done by you.')),
        el('ol', '_manual-steps',
          mStep('1. Save the current logo to your phone or computer', saveCtrl),
          mStep('2. Change the logo in Google Business Profile', extLink('Google\u2019s instructions', HELP_URL, { 'data-help-link': '1' })),
          mStep('3. Paste the homepage in Search Console to check or recrawl', btn('Copy isabisystems.com', 'copy-homepage'), extLink('Open Search Console', SC_URL, { 'data-sc-link': '1' })))));

    u.dOpen = btn('Disconnect', 'disconnect-ask');
    u.dInit = el('div', '_actions', u.dOpen);
    u.dYes = btn('Confirm disconnect', 'disconnect-confirm', 'danger');
    u.dNo = btn('Keep connected', 'disconnect-cancel');
    u.dWrap = el('div', '_fieldset', { 'data-disc-confirm': '1', hidden: true }, el('p', '_text', 'Remove Google access from THEO now?'), el('div', '_actions', u.dYes, u.dNo));
    u.dCard = card('disconnect', 'Disconnect Google', null, el('p', '_muted', 'THEO sign-in and your AI provider accounts are not affected.'), u.dInit, u.dWrap);

    u.cards = [u.stCard, u.fCard, u.cfCard, u.aCard, u.hCard, u.lCard, u.cCard, u.dCard];
    u.root = el('section', 'theo-google', { 'aria-label': 'Google settings for ISABI Systems' },
      u.live, el('div', '_head', el('div', '_titles', el('h2', '_title', 'Google'), el('p', '_sub', 'Homepage check and Business Profile logo for isabisystems.com.')), u.pill),
      u.nBox, ...u.cards, u.manual);
    return u;
  }

  function mount(rootEl, opts) {
    if (!rootEl || typeof rootEl.replaceChildren !== 'function' || !rootEl.ownerDocument) throw new TypeError('Invalid rootElement');
    if (!opts || typeof opts.request !== 'function' || typeof opts.session !== 'function') throw new TypeError('Invalid options');

    const prev = mounts.get(rootEl);
    if (typeof prev === 'function') prev();

    const doc = rootEl.ownerDocument;
    const win = doc.defaultView || globalThis;
    const nav = (win && win.navigator) || globalThis.navigator;
    const reqFn = opts.request, sessFn = opts.session;
    const copyFn = typeof opts.copyText === 'function' ? opts.copyText : async () => false;
    const toastFn = typeof opts.toast === 'function' ? opts.toast : () => {};
    const nowFn = typeof opts.now === 'function' ? opts.now : () => Date.now();
    const logoUrl = safeLogo(opts.logoUrl);
    const kit = domKit(doc);
    const { auto, fillDl, renderPhotos } = kit;

    let destroyed = false, d = null, stepEpoch = 0, statusSeq = 0, finishTimer = null;
    let statusLoading = false, pollingFinish = false, manualCheck = false, busy = '', pressGuardAt = -Infinity, clockOffset = null;
    let statusData = null, flow = null, homeData = null, locData = null, previewData = null, publishData = null;
    let currentPic = null, pendingPub = null, notice = null;
    let logoFile = null;
    let pickedCap = 'search', userPicked = false, addOpen = false, discAsk = false, manualToggled = false, manualOpen = false, lastLive = '';

    const readNow = () => { const n = Number(nowFn()); return Number.isFinite(n) ? n : Date.now(); };
    const serverNow = () => (clockOffset === null ? null : readNow() + clockOffset);
    const isVisible = () => doc.hidden !== true && doc.visibilityState !== 'hidden';
    const isLockedStep = () => busy === 'publish' || busy === 'start' || busy === 'accept';
    const pressBlocked = () => { const dt = readNow() - pressGuardAt; return dt >= 0 && dt < PRESS_GUARD_MS; };
    const toast = (msg) => { if (!destroyed && msg) { try { toastFn(msg); } catch (_) {} } };
    const announce = (msg) => { if (d && msg && msg !== lastLive) { lastLive = msg; d.live.textContent = msg; } };
    const stopPoll = () => { if (finishTimer !== null) { clearTimeout(finishTimer); finishTimer = null; } };

    function shownBtnsSig() {
      if (!d) return '';
      const ids = [];
      for (let i = 0; i < d.allBtns.length; i += 1) {
        let vis = true;
        for (let c = d.allBtns[i]; c && c !== d.root; c = c.parentElement) {
          if (c.hidden || (c.tagName === 'DETAILS' && !c.open)) { vis = false; break; }
        }
        if (vis) ids.push(i);
      }
      return ids.join(',');
    }

    function armSwapGuard(beforeSig) {
      if (beforeSig && shownBtnsSig() !== beforeSig) {
        pressGuardAt = readNow();
      }
    }

    function readSession() {
      try {
        const s = sessFn() || {};
        return { kind: s.kind === 'browser' || s.kind === 'fleet' ? s.kind : 'none', online: s.online !== false, locked: s.locked === true };
      } catch (_) {
        return { kind: 'none', online: false, locked: true };
      }
    }

    function clearCodes() {
      if (!d) return;
      if (d.startStep.input.value) d.startStep.input.value = '';
      if (d.pubStep.input.value) d.pubStep.input.value = '';
    }

    function beginStep() {
      stepEpoch += 1;
      statusLoading = pollingFinish = manualCheck = false;
      busy = '';
      return stepEpoch;
    }

    function wipeMemory() {
      flow = homeData = locData = previewData = publishData = currentPic = pendingPub = statusData = null;
      discAsk = addOpen = false;
      clearCodes();
    }

    function guardLocked() {
      if (!readSession().locked) return false;
      beginStep();
      stopPoll();
      wipeMemory();
      notice = null;
      render();
      return true;
    }

    function callServer(action, body) {
      try {
        return Promise.resolve(reqFn(action, body || {})).then(
          (r) => ({ status: r && typeof r.status === 'number' ? r.status : 0, data: r && r.data && typeof r.data === 'object' ? r.data : null }),
          () => ({ status: 0, data: null })
        );
      } catch (_) {
        return Promise.resolve({ status: 0, data: null });
      }
    }

    function buildDom() {
      if (d) return;
      d = buildView(kit, logoUrl, nav);
      for (const [ev, fn] of rootEvents) d.root.addEventListener(ev, fn);
      d.manual.addEventListener('toggle', onToggle);
      if (typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', onVisibility);
      rootEl.replaceChildren(d.root);
    }

    function showStateCard(title, body, showBtn) {
      d.stCard.hidden = false;
      d.stTitle.textContent = title;
      d.stBody.textContent = body;
      d.stActs.hidden = !showBtn;
      d.stBtn.disabled = statusLoading;
      return title;
    }

    function syncOpt(opt, canPick, granted, offered, selected, pendingLabel) {
      opt.radio.disabled = !canPick || isLockedStep();
      opt.radio.checked = canPick && selected;
      opt.row.setAttribute('data-selected', opt.radio.checked ? 'true' : 'false');
      opt.row.setAttribute('data-disabled', !canPick ? 'true' : 'false');
      const label = granted ? 'Connected' : offered ? '' : pendingLabel;
      opt.pill.hidden = !label;
      setPill(opt.pill, label, granted ? 'ready' : label ? 'warn' : '');
    }

    function syncCode(step, show, running, idleText, runText, showCancel) {
      const wait = running || isLockedStep();
      step.wrap.hidden = !show;
      step.input.disabled = wait || !show;
      step.submit.disabled = wait || !show || !isSixDigits(step.input.value);
      step.submit.textContent = running ? runText : idleText;
      step.cancel.hidden = !showCancel;
      step.cancel.disabled = wait;
    }

    function renderConnect(sOff, sGrant, bOff, bGrant, reconn, adding) {
      const canS = sOff && !sGrant, canB = bOff && !bGrant;
      if (!userPicked || (pickedCap === 'search' && !canS) || (pickedCap === 'business' && !canB)) {
        pickedCap = canB && !canS ? 'business' : canS ? 'search' : 'business';
      }
      d.cCard.hidden = false;
      d.cTitle.textContent = reconn ? 'Reconnect Google' : adding ? 'Add Google access' : 'Connect Google';
      const email = reconn && statusData.account && str(statusData.account.email);
      d.cIntro.hidden = !email && bOff;
      if (email) d.cIntro.replaceChildren('Access for ', auto('strong', '_mono', email), ' ended. Reconnect with the same account, or disconnect below first.');
      else d.cIntro.textContent = !bOff ? 'Google has not approved this yet. You can change the logo by hand below.' : '';
      syncOpt(d.sOpt, canS, sGrant, sOff, pickedCap === 'search', 'Not set up');
      syncOpt(d.bOpt, canB, bGrant, bOff, pickedCap === 'business', "Waiting for Google's approval");
      d.cBreadth.hidden = !d.bOpt.radio.checked;
      syncCode(d.startStep, canS || canB, busy === 'start', 'Continue', 'Checking\u2026', adding);
    }

    function renderHomepage(isSole) {
      const loading = busy === 'home';
      d.hCard.hidden = false;
      setPrimary(d.hCheck, Boolean(isSole && !homeData));
      d.hCheck.disabled = loading;
      d.hCheck.textContent = loading ? 'Checking\u2026' : homeData ? 'Check again' : 'Check homepage';
      if (!homeData) {
        d.hPill.hidden = d.hPerm.hidden = d.hLink.hidden = true;
        d.hIntro.hidden = false;
        fillDl(d.hDl, []);
        d.hLink.removeAttribute('href');
        return;
      }
      const ok = homeData.verdict === 'PASS', scOk = okScUrl(homeData.resultLink);
      d.hIntro.hidden = true;
      d.hPill.hidden = false;
      setPill(d.hPill, ok ? 'Indexed' : 'Not indexed', ok ? 'ready' : 'warn');
      fillDl(d.hDl, [
        ['Status', homeData.coverage || (ok ? 'Indexed' : 'Not indexed'), true],
        ['Last crawl', formatDate(homeData.lastCrawlTime) || 'None recorded', false],
        ...(homeData.property ? [['Property', homeData.property, true]] : [])
      ]);
      d.hPerm.hidden = homeData.canRequestIndexing !== false;
      d.hLink.hidden = !scOk;
      toggleAttr(d.hLink, 'href', scOk && homeData.resultLink);
    }

    function renderLogo() {
      d.lCard.hidden = d.lPill.hidden = false;
      fillDl(d.lDl, []);
      d.lPhotos.hidden = true;
      d.lPhotos.replaceChildren();
      d.sWrap.hidden = d.pubStep.wrap.hidden = d.prevBtn.hidden = d.chkPubBtn.hidden = d.chkLocBtn.hidden = true;

      if (previewData) {
        const loc = previewData.location || {}, acct = previewData.account || (statusData && statusData.account) || {};
        setPill(d.lPill, 'Confirm logo', 'active');
        d.lSum.textContent = 'Compare both pictures, then enter your 6-digit code to send the new logo.';
        fillDl(d.lDl, [
          ...(loc.title ? [['Profile', loc.title, true]] : []),
          ...(acct.email ? [['Account', acct.email, true]] : []),
          ...(loc.verified === false ? [['Google status', 'Not verified yet', false]] : []),
          ...(loc.pendingEdits === true ? [['Google status', 'Pending edits on profile', false]] : [])
        ]);
        renderPhotos(d.lPhotos, previewData.current, 'On Google now', logoUrl);
        syncCode(d.pubStep, true, busy === 'publish', 'Update logo', 'Sending\u2026', true);
        return;
      }

      const showPrevBtn = () => {
        d.prevBtn.hidden = false;
        d.prevBtn.disabled = busy === 'preview';
        d.prevBtn.textContent = busy === 'preview' ? 'Loading\u2026' : 'Preview logo update';
      };

      if (publishData) {
        const info = describePublish(publishData), checking = busy === 'checkPub';
        const checked = formatDate(publishData.checkedAt || publishData.submittedAt);
        setPill(d.lPill, info.pill, info.tone);
        d.lSum.textContent = info.summary;
        fillDl(d.lDl, [...(locData && locData.title ? [['Profile', locData.title, true]] : []), ...(checked ? [['Checked', checked, false]] : [])]);
        if (currentPic) renderPhotos(d.lPhotos, currentPic, 'On Google now', logoUrl);
        if (info.mode === 'compare' && currentPic && currentPic.imageSha256) {
          d.sWrap.hidden = false;
          d.sYes.disabled = d.sNo.disabled = checking;
        }
        if (info.mode === 'retry') showPrevBtn();
        else {
          d.chkPubBtn.hidden = false;
          d.chkPubBtn.disabled = checking;
          setPrimary(d.chkPubBtn, d.sWrap.hidden && info.mode !== 'done');
          d.chkPubBtn.textContent = checking ? 'Checking\u2026' : info.mode === 'compare' && !currentPic ? 'Load picture' : 'Check on Google';
        }
        return;
      }

      const loadingLoc = busy === 'loc';
      setPill(d.lPill, 'Ready', 'info');
      d.lSum.textContent = 'Compare the current picture on Google with the new ISABI logo before sending.';
      if (locData) fillDl(d.lDl, [['Profile', locData.title || 'ISABI Systems', true], ['Status', locData.verified ? 'Verified' : 'Not verified', false]]);
      showPrevBtn();
      d.chkLocBtn.hidden = false;
      d.chkLocBtn.disabled = loadingLoc;
      d.chkLocBtn.textContent = loadingLoc ? 'Checking\u2026' : 'Check profile';
    }

    function renderDisconnect() {
      const wait = busy === 'disc';
      d.dCard.hidden = false;
      d.dInit.hidden = discAsk;
      d.dWrap.hidden = !discAsk;
      d.dOpen.disabled = d.dYes.disabled = d.dNo.disabled = wait;
      d.dYes.textContent = wait ? 'Disconnecting\u2026' : 'Confirm disconnect';
    }

    function render(targetFocusEl) {
      if (destroyed || !d) return;
      const sess = readSession();
      if (sess.locked) { stopPoll(); wipeMemory(); notice = null; }
      for (const b of d.nonDiscBtns) b.disabled = false;

      if (notice && !sess.locked) {
        d.nBox.hidden = false;
        toggleAttr(d.nBox, 'data-tone', notice.tone);
        d.nTitle.textContent = notice.title || '';
        d.nNext.hidden = !notice.next;
        d.nNext.textContent = notice.next || '';
        d.nList.hidden = !notice.titles || !notice.titles.length;
        d.nList.replaceChildren(...(notice.titles || []).map((t) => auto('li', '', t)));
      } else {
        d.nBox.hidden = true;
        d.nList.replaceChildren();
      }

      for (const c of d.cards) c.hidden = true;
      const showAuth = !sess.locked && Boolean(flow && flow.state === 'waiting' && okAuthUrl(flow.authUrl));
      d.authLink.hidden = !showAuth;
      toggleAttr(d.authLink, 'href', showAuth && flow.authUrl);

      let defaultManual = false, liveMsg = '';
      const gate = (pill, tone, title, body, showBtn, openManual) => {
        defaultManual = openManual;
        setPill(d.pill, pill, tone);
        liveMsg = showStateCard(title, body, showBtn);
      };

      if (sess.locked) gate('Locked', 'warn', 'THEO is locked', 'Unlock THEO to view or change Google access.', true, false);
      else if (!sess.online) gate('Offline', 'warn', 'You are offline', 'Google changes run live and are not saved for later. Reconnect to the internet first.', true, true);
      else if (sess.kind === 'none') gate('Sign-in needed', 'warn', 'Sign in to THEO', 'Pair this browser under Devices & Pairing first.', true, true);
      else if (!statusData && statusLoading) gate('Checking\u2026', 'info', 'Checking Google', 'Contacting THEO\u2019s server\u2026', false, false);
      else if (!statusData) gate('Unavailable', 'warn', 'Could not check Google', 'THEO\u2019s server did not answer.', true, true);
      else if (statusData.configured === false) {
        const hasAcct = statusData.connected === true || statusData.needsReconnect === true || Boolean(statusData.account);
        if (hasAcct) {
          gate('Switched off', 'warn', 'Account still connected', 'Google is switched off. You can still disconnect.', true, true);
          renderDisconnect();
        } else {
          gate('Not set up', 'warn', 'Google is not set up yet', 'You can do both steps by hand below.', true, true);
        }
      } else if (sess.kind === 'fleet' || statusData.browserSession === false) {
        const conn = statusData.connected === true;
        gate('Code needed', 'warn', 'Confirm this browser',
          conn ? 'Google is connected. Sign in to THEO with your Authenticator code to view or change it.' : 'Sign in to THEO with your Authenticator code to connect Google.',
          true, true);
        if (conn) renderDisconnect();
      } else {
        const caps = statusData.capabilities || {};
        const sOff = capOn(caps, 'search', 'offered'), sGrant = capOn(caps, 'search', 'granted');
        const bOff = capOn(caps, 'business', 'offered'), bGrant = capOn(caps, 'business', 'granted');
        const conn = statusData.connected === true, reconn = statusData.needsReconnect === true;
        if (!bOff) defaultManual = true;

        if (!conn && statusData.revocation === 'pending') {
          gate('Sign-out pending', 'info', 'Finishing sign-out', 'THEO has disconnected and is still finishing at Google. You can connect again in a few minutes.', true, !bOff);
        } else {
          if (!conn && statusData.revocation === 'gave_up') {
            showStateCard('Check your Google Account', 'THEO erased its access. Remove THEO in your Google Account settings if still listed.', false);
          }

          if (flow && flow.state === 'confirm') {
            const wait = busy === 'accept' || busy === 'decline', label = flow.capability === 'business' ? 'Business Profile logo' : 'Homepage check';
            setPill(d.pill, 'Confirm account', 'active');
            d.cfCard.hidden = false;
            d.cfEmail.textContent = flow.email || 'Google account';
            d.cfBreadth.hidden = flow.capability !== 'business';
            d.cfCopy.textContent = flow.scopeGranted === false
              ? `The ${label} permission box was not ticked on Google. Cancel and start again.`
              : `Connect this account for ${label}?`;
            d.cfAccept.hidden = flow.scopeGranted === false;
            d.cfAccept.disabled = d.cfDecline.disabled = wait;
            d.cfDecline.textContent = flow.scopeGranted === false ? 'Cancel & try again' : 'Decline';
            if (conn || (reconn && statusData.account)) renderDisconnect();
            liveMsg = flow.scopeGranted === false ? 'Permission box was not ticked.' : 'Confirm your Google account.';
          } else if (flow && flow.state === 'waiting') {
            setPill(d.pill, 'Waiting', 'active');
            d.fCard.hidden = false;
            d.fCopy.textContent = showAuth ? 'Tap Continue to Google, then come back to THEO.' : 'Finish signing in on Google and return here, or cancel to start a new link.';
            d.fCheck.disabled = manualCheck || busy === 'decline';
            d.fCheck.textContent = manualCheck ? 'Checking\u2026' : 'Check now';
            d.fCancel.disabled = busy === 'decline';
            liveMsg = 'Waiting for Google sign-in.';
          } else if (conn) {
            const acct = statusData.account || {}, since = formatDate(acct.connectedAt), parts = [];
            setPill(d.pill, 'Connected', 'ready');
            d.aCard.hidden = false;
            d.aEmail.textContent = acct.email || 'Connected';
            if (sGrant) parts.push('Homepage check');
            if (bGrant) parts.push('Business Profile logo');
            if (since) parts.push(`Since ${since}`);
            if (!bOff && !bGrant) parts.push('Logo: pending Google approval');
            d.aMeta.textContent = parts.join(' \u00b7 ');
            const canAdd = (sOff && !sGrant) || (bOff && !bGrant);
            d.addBtn.hidden = !canAdd || addOpen;
            if (canAdd && !addOpen) d.addBtn.textContent = !bGrant && bOff ? 'Add Business Profile logo' : 'Add Homepage check';
            d.aRefresh.disabled = statusLoading;
            if (bGrant) renderLogo();
            if (sGrant) renderHomepage(!bGrant);
            if (addOpen && canAdd) renderConnect(sOff, sGrant, bOff, bGrant, false, true);
            renderDisconnect();
            liveMsg = publishData ? `Google connected. Logo: ${describePublish(publishData).pill}.` : 'Google connected.';
          } else {
            setPill(d.pill, reconn ? 'Reconnect needed' : 'Not connected', reconn ? 'warn' : 'info');
            renderConnect(sOff, false, bOff, false, reconn, false);
            if (reconn && statusData.account) renderDisconnect();
            liveMsg = reconn ? 'Google needs reconnecting.' : 'Google not connected.';
          }
        }
      }

      if (isLockedStep()) {
        for (const b of d.nonDiscBtns) b.disabled = true;
      }

      if (!manualToggled) manualOpen = defaultManual;
      d.manual.open = manualOpen;
      toggleAttr(d.manual, 'open', manualOpen);

      announce(notice && notice.title ? `${notice.title} ${notice.next || ''}`.trim() : liveMsg);
      if (targetFocusEl) focusNode(rootEl, targetFocusEl);
    }

    function setFlow(raw, authUrl, fallbackId) {
      const f = raw || {}, id = str(f.flowId) || fallbackId || '';
      if (!id) { flow = null; stopPoll(); return false; }
      const same = flow && flow.flowId === id ? flow : null;
      const exp = typeof f.expiresAt === 'number' ? f.expiresAt : (same ? same.expiresAt : 0);
      const sNow = serverNow();
      if (exp > 0 && sNow !== null && sNow >= exp) {
        flow = null;
        stopPoll();
        notice = describeError(409, { code: 'flow_expired' }, 'finish');
        return false;
      }
      const st = f.state === 'confirm' ? 'confirm' : 'waiting';
      flow = {
        flowId: id,
        capability: f.capability === 'business' ? 'business' : (same ? same.capability : 'search'),
        state: st,
        expiresAt: exp,
        authUrl: st === 'confirm' ? '' : (authUrl !== undefined ? authUrl : (same ? same.authUrl : '')),
        accountTag: str(f.accountTag) || (same ? same.accountTag : ''),
        email: (f.account && str(f.account.email)) || (same ? same.email : ''),
        scopeGranted: typeof f.scopeGranted === 'boolean' ? f.scopeGranted : (!same || same.scopeGranted !== false)
      };
      return true;
    }

    function schedulePoll() {
      stopPoll();
      if (destroyed || !flow || flow.state !== 'waiting' || !isVisible()) return;
      const s = readSession();
      if (s.locked || !s.online || s.kind !== 'browser') return;
      if (!setFlow(flow)) { render(); return; }
      finishTimer = setTimeout(() => { finishTimer = null; pollFinish(false); }, POLL_MS);
    }

    function finishConnected() {
      stopPoll();
      flow = null;
      addOpen = false;
      notice = null;
      toast('Google connected.');
    }

    async function pollFinish(manual, skipGuard) {
      const byOwner = manual === true;
      if (destroyed || isLockedStep() || busy === 'decline' || (!byOwner && !isVisible())) {
        if (!isVisible()) stopPoll();
        return;
      }
      if (guardLocked()) return;
      const s = readSession();
      if (!s.online || s.kind !== 'browser' || !flow || flow.state !== 'waiting') { stopPoll(); render(); return; }
      if (!setFlow(flow)) { render(); return; }
      if (pollingFinish) {
        if (byOwner && !manualCheck) { manualCheck = true; render(); }
        return;
      }

      const flowId = flow.flowId, ep = stepEpoch;
      pollingFinish = true;
      if (byOwner) {
        manualCheck = true;
        render();
      }

      const res = await callServer('finish', { flowId });
      const wasManual = manualCheck;
      pollingFinish = manualCheck = false;
      if (destroyed || guardLocked() || ep !== stepEpoch || !flow || flow.flowId !== flowId) return;
      const beforeSig = skipGuard ? '' : shownBtnsSig();

      if (isOk(res)) {
        const st = res.data.state;
        if (st === 'waiting') {
          const ok = setFlow({ ...flow, expiresAt: res.data.expiresAt }, undefined, flowId);
          if (!ok) { render(); armSwapGuard(beforeSig); return; }
          if (wasManual || notice) {
            notice = null;
            render(wasManual ? d.fCheck : null);
          }
          schedulePoll();
          return;
        }
        if (st === 'confirm') {
          stopPoll();
          setFlow(res.data, '', flowId);
          notice = null;
          render(flow && flow.scopeGranted === false ? d.cfDecline : d.cfAccept);
          armSwapGuard(beforeSig);
          return;
        }
        if (st === 'done') { finishConnected(); await refresh(); armSwapGuard(beforeSig); return; }
        if (st === 'declined') { stopPoll(); flow = null; notice = makeNote('info', 'Google sign-in cancelled.'); render(); armSwapGuard(beforeSig); return; }
      }

      const code = res.data && res.data.code;
      stopPoll();
      if (res.status !== 0 && code !== 'google_unavailable') flow = null;
      if (code === 'revocation_pending' && statusData) {
        statusData = { ...statusData, connected: false, account: null, needsReconnect: false, revocation: 'pending' };
      }
      notice = describeError(res.status, res.data, 'finish');
      render(wasManual && flow ? d.fCheck : null);
      armSwapGuard(beforeSig);
      if (flow) schedulePoll();
    }

    function applyStatus(data, keepStep) {
      statusData = data;
      clockOffset = typeof data.serverTime === 'number' && Number.isFinite(data.serverTime) ? data.serverTime - readNow() : null;
      if ('publish' in data) {
        publishData = data.publish && typeof data.publish === 'object' ? data.publish : null;
        if (!publishData && !keepStep) currentPic = null;
      }
      if (!data.connected && !keepStep) publishData = currentPic = previewData = pendingPub = homeData = locData = null;
    }

    async function refresh() {
      if (destroyed) return;
      buildDom();
      if (guardLocked()) return;
      const beforeSig = shownBtnsSig();
      const s = readSession();
      if (!s.online || s.kind === 'none') {
        if (!isLockedStep()) { beginStep(); stopPoll(); }
        render();
        return;
      }

      const seq = ++statusSeq, ep = stepEpoch;
      statusLoading = true;
      if (!flow || flow.state !== 'waiting') render();

      const res = await callServer('status', {});
      if (destroyed || seq !== statusSeq || (!isLockedStep() && ep !== stepEpoch) || guardLocked()) return;
      statusLoading = false;

      if (isOk(res)) {
        const lockedStep = isLockedStep();
        applyStatus(res.data, lockedStep);
        if (!lockedStep) {
          if (res.data.browserSession !== false && res.data.flow) {
            setFlow(res.data.flow);
            const needTag = Boolean(flow && flow.state === 'confirm' && !flow.accountTag);
            if (needTag) flow.state = 'waiting';
            if (!needTag || !isVisible()) render();
            if (flow && flow.state === 'waiting' && isVisible()) {
              await pollFinish(false, true);
              if (needTag && flow && flow.state === 'waiting') render();
            }
            armSwapGuard(beforeSig);
            return;
          }
          if (flow && !res.data.flow) { flow = null; stopPoll(); }
        }
        render();
        armSwapGuard(beforeSig);
        return;
      }

      if (!isLockedStep()) {
        if (!flow) statusData = null;
        stopPoll();
        notice = describeError(res.status, res.data, 'status');
      }
      render();
      armSwapGuard(beforeSig);
    }

    async function runStep(name, action, payload, errFocus, onOk, onErr) {
      if (destroyed || busy === name || (isLockedStep() && action !== 'disconnect')) return;
      const s = readSession();
      if (s.locked || !s.online || (action !== 'disconnect' && s.kind !== 'browser') || s.kind === 'none') { render(); return; }
      const ep = beginStep();
      stopPoll();
      busy = name;
      notice = null;
      render();

      const res = await callServer(action, payload);
      if (destroyed || ep !== stepEpoch || guardLocked()) return;
      const beforeSig = shownBtnsSig();
      statusSeq += 1;
      statusLoading = false;
      busy = '';

      if (isOk(res)) {
        await onOk(res.data, ep);
        armSwapGuard(beforeSig);
        return;
      }
      const errCode = res.data && res.data.code;
      if (errCode === 'reconnect_required' && statusData) {
        previewData = pendingPub = null;
        statusData = { ...statusData, connected: false, needsReconnect: true };
      } else if (errCode === 'already_published' && res.data.publish) {
        publishData = res.data.publish;
        previewData = pendingPub = null;
      } else if (errCode === 'revocation_pending' && statusData) {
        flow = previewData = pendingPub = null;
        statusData = { ...statusData, connected: false, account: null, needsReconnect: false, revocation: 'pending' };
      }
      if (onErr && (await onErr(res, ep)) === true) {
        armSwapGuard(beforeSig);
        return;
      }
      notice = describeError(res.status, res.data, action);
      render(errCode === 'already_published' ? d.chkPubBtn : errFocus);
      armSwapGuard(beforeSig);
    }

    function warnBadPic(cur) {
      if (cur && cur.present && !okDataImg(cur.dataUrl)) {
        notice = makeNote('warn', 'Could not display the picture from Google.', 'Check it directly on Google first.');
      }
    }

    function takeCode(step, action) {
      const code = cleanCode(step.input.value);
      clearCodes();
      if (/^\d{6}$/.test(code)) return code;
      notice = describeError(403, { code: 'stepup_required' }, action);
      render(step.input);
      return '';
    }

    function handleStart() {
      if (!d || busy === 'start') return;
      const code = takeCode(d.startStep, 'start');
      if (!code) return;
      const cap = pickedCap === 'business' ? 'business' : 'search';
      return runStep('start', 'start', { capability: cap, stepUp: { code } }, d.startStep.input, (data) => {
        if (!okAuthUrl(data.authUrl) || typeof data.flowId !== 'string' || !data.flowId) {
          flow = null;
          notice = makeNote('error', 'Refused an unexpected sign-in link.', 'Start again below.');
          render(d.startStep.input);
          return;
        }
        setFlow({ flowId: data.flowId, capability: cap, state: 'waiting', expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : 0 }, data.authUrl);
        render(d.authLink);
        schedulePoll();
      });
    }

    function handleDecision(accept) {
      const name = accept ? 'accept' : 'decline';
      if (!flow || busy === 'accept' || busy === 'decline') return;
      if (!accept && !readSession().online) { stopPoll(); flow = null; render(); return; }
      const { flowId, capability: cap, accountTag } = flow;
      const wasConnected = Boolean(statusData && statusData.connected);
      const payload = accept ? { flowId, accept: true, accountTag } : { flowId, accept: false };

      return runStep(name, 'finish', payload, null,
        async (data) => {
          flow = null;
          addOpen = false;
          if (accept && data.state === 'done') { finishConnected(); await refresh(); return; }
          notice = makeNote('info', 'Google sign-in cancelled. Nothing was saved.');
          render(d.startStep.input);
        },
        async (res, ep) => {
          if (accept && res.status === 0) {
            notice = describeError(0, null, 'finish');
            render(d.cfAccept);
            return true;
          }
          if (accept && res.data && res.data.code === 'flow_not_found') {
            const stRes = await callServer('status', {});
            if (destroyed || ep !== stepEpoch || guardLocked()) return true;
            if (isOk(stRes)) {
              applyStatus(stRes.data);
              if (stRes.data.connected === true && (!wasConnected || capOn(stRes.data.capabilities, cap, 'granted'))) {
                finishConnected();
                render();
                return true;
              }
            }
          }
          flow = null;
          return false;
        });
    }

    function handlePublish() {
      if (!d || busy === 'publish' || !previewData) return;
      const code = takeCode(d.pubStep, 'publish');
      if (!code) return;
      const { previewId, bindDigest } = previewData;
      if (!pendingPub || pendingPub.previewId !== previewId || pendingPub.bindDigest !== bindDigest) {
        pendingPub = { previewId, bindDigest, requestId: globalThis.crypto.randomUUID() };
      }
      return runStep('publish', 'publish', { requestId: pendingPub.requestId, previewId, bindDigest, stepUp: { code } }, d.pubStep.input,
        (data) => {
          if (data.publish) publishData = data.publish;
          currentPic = previewData && previewData.current ? previewData.current : null;
          previewData = pendingPub = null;
          render(d.chkPubBtn);
        },
        (res) => {
          const k = str(res.data && res.data.code);
          if (res.status === 0 || k.startsWith('stepup_')) return false;
          previewData = pendingPub = null;
          notice = describeError(res.status, res.data, 'publish');
          render(publishData ? d.chkPubBtn : d.prevBtn);
          return true;
        });
    }

    function handleInspectPublish(seenVal) {
      if (!publishData || busy === 'checkPub') return;
      const payload = { what: 'publish', publishId: publishData.publishId };
      if (typeof seenVal === 'boolean') {
        if (!currentPic || !currentPic.imageSha256) return;
        payload.seen = { imageSha256: currentPic.imageSha256, isNewLogo: seenVal };
      }
      return runStep('checkPub', 'inspect', payload, d.chkPubBtn, (data) => {
        if (data.publish) publishData = data.publish;
        if (data.current && typeof data.current === 'object') {
          currentPic = data.current;
          warnBadPic(data.current);
        }
        if (publishData && publishData.status === 'visible') toast('New ISABI logo is live on Google.');
        render(publishData && publishData.status === 'changed' ? d.sYes : d.chkPubBtn);
      });
    }

    const clickActions = {
      refresh: () => { notice = null; refresh(); },
      start: handleStart,
      'open-connect': () => { addOpen = true; userPicked = false; render(d.startStep.input); },
      'close-connect': () => { addOpen = false; clearCodes(); render(d.addBtn); },
      'finish-check': () => pollFinish(true),
      'finish-accept': () => handleDecision(true),
      'finish-decline': () => handleDecision(false),
      'inspect-homepage': () => runStep('home', 'inspect', { what: 'homepage' }, d.hCheck, (data) => {
        homeData = data;
        if (data.resultLink && !okScUrl(data.resultLink)) {
          notice = makeNote('warn', 'Ignored an unexpected Search Console link.', 'Open Search Console by hand below.');
        }
        render(d.hCheck);
      }),
      'inspect-location': () => runStep('loc', 'inspect', { what: 'location' }, d.chkLocBtn, (data) => {
        if (data.location) locData = data.location;
        render(d.chkLocBtn);
      }),
      preview: () => runStep('preview', 'preview', {}, null, (data) => {
        previewData = data;
        if (data.location) locData = data.location;
        pendingPub = null;
        clearCodes();
        warnBadPic(data.current);
        render(d.pubStep.input);
      }),
      'cancel-preview': () => { beginStep(); previewData = pendingPub = null; clearCodes(); render(d.prevBtn); },
      publish: handlePublish,
      'inspect-publish': () => handleInspectPublish(undefined),
      'seen-yes': () => handleInspectPublish(true),
      'seen-no': () => handleInspectPublish(false),
      'copy-homepage': async () => {
        let ok = false;
        try { ok = (await Promise.resolve(copyFn(HOMEPAGE_URL))) === true; } catch (_) {}
        if (destroyed) return;
        if (ok) { toast(`Copied ${HOMEPAGE_URL}`); announce(`Copied ${HOMEPAGE_URL}`); }
        else { notice = makeNote('info', `Copy ${HOMEPAGE_URL} by hand.`); render(); }
      },
      'share-logo': async () => {
        if (destroyed) return;
        try {
          const file = logoFile || await loadLogo();
          if (!nav || !nav.canShare({ files: [file] })) throw new Error('share');
          await nav.share({ files: [file], title: 'ISABI Systems logo' });
        } catch (err) {
          if (destroyed || (err && err.name === 'AbortError')) return;
          notice = makeNote('info', 'Could not open the share sheet.', 'Press and hold the logo picture below, or right-click it, and save it.');
          render();
        }
      },
      'disconnect-ask': () => { discAsk = true; render(d.dYes); },
      'disconnect-cancel': () => { discAsk = false; render(d.dOpen); },
      'disconnect-confirm': () => runStep('disc', 'disconnect', {}, d.dYes, (data) => {
        const rev = str(data.revocation) || 'done', prev = statusData || {}, caps = prev.capabilities || {};
        const off = (k) => ({ offered: capOn(caps, k, 'offered'), granted: false });
        wipeMemory();
        statusData = {
          ...prev, ok: true, contract: 1, configured: prev.configured !== false, browserSession: prev.browserSession !== false,
          connected: false, account: null, needsReconnect: false, flow: null, publish: null, revocation: rev,
          capabilities: { search: off('search'), business: off('business') }
        };
        notice = makeNote(rev === 'pending' ? 'info' : 'ready', 'Google disconnected. THEO sign-in and your AI provider accounts are not affected.');
        toast('Google disconnected.');
        render();
      })
    };

    const attr = (e, k) => (e.target && e.target.getAttribute ? e.target.getAttribute(k) : '');
    const rootEvents = [
      ['click', (e) => {
        if (destroyed || !d) return;
        const hit = e.target && e.target.closest ? e.target : null;
        if (hit && hit.closest('a, [data-input], .theo-google__field')) return;
        if (pressBlocked()) {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          return;
        }
        const t = hit ? hit.closest('[data-act]') : null;
        const act = t && !t.disabled ? t.getAttribute('data-act') : '';
        if (!act || (isLockedStep() && !act.startsWith('disconnect-'))) return;
        const fn = clickActions[act];
        if (fn) fn();
      }],
      ['change', (e) => {
        if (isLockedStep() || pressBlocked()) return;
        const cap = attr(e, 'data-cap');
        if (cap === 'search' || cap === 'business') { pickedCap = cap; userPicked = true; render(); }
      }],
      ['input', (e) => {
        if (isLockedStep()) return;
        const k = attr(e, 'data-input');
        if (k === 'start-code') d.startStep.submit.disabled = busy === 'start' || !isSixDigits(d.startStep.input.value);
        else if (k === 'publish-code') d.pubStep.submit.disabled = busy === 'publish' || !isSixDigits(d.pubStep.input.value);
      }],
      ['keydown', (e) => {
        if (e.key !== 'Enter' || isLockedStep() || pressBlocked()) return;
        const k = attr(e, 'data-input');
        if (k === 'start-code' && !d.startStep.submit.disabled) { e.preventDefault(); handleStart(); }
        else if (k === 'publish-code' && !d.pubStep.submit.disabled) { e.preventDefault(); handlePublish(); }
      }]
    ];

    // Loaded when the steps open: an iPhone opens the share sheet only straight after the tap, not after a download.
    async function loadLogo() {
      const r = await ((win && win.fetch) || globalThis.fetch)(logoUrl);
      if (!r || !r.ok) throw new Error('logo');
      logoFile = new File([await r.blob()], 'isabi-google-logo.png', { type: 'image/png' });
      return logoFile;
    }

    function onToggle() {
      if (d && d.manual.open && !logoFile && canShareFiles(nav)) loadLogo().catch(() => {});
      if (d && Boolean(d.manual.open) !== manualOpen) { manualToggled = true; manualOpen = Boolean(d.manual.open); }
    }

    function onVisibility() {
      if (destroyed || !d) return;
      if (!isVisible()) { stopPoll(); return; }
      if (flow && flow.state === 'waiting') {
        if (setFlow(flow)) pollFinish(false);
        else render();
      }
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      stepEpoch += 1;
      statusSeq += 1;
      stopPoll();
      if (d) {
        clearCodes();
        for (const [ev, fn] of rootEvents) d.root.removeEventListener(ev, fn);
        d.manual.removeEventListener('toggle', onToggle);
      }
      if (typeof doc.removeEventListener === 'function') doc.removeEventListener('visibilitychange', onVisibility);
      wipeMemory();
      notice = d = null;
      if (mounts.get(rootEl) === destroy) mounts.delete(rootEl);
      rootEl.replaceChildren();
    }

    mounts.set(rootEl, destroy);
    return { refresh, destroy };
  }


  return { mount };
});
