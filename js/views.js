(() => {
  'use strict';

  window.__theoRegisterModule('views', (S) => {
  // Notifications panel (owner 2026-12-12, "Build #1": the bell "opens a panel beside it (like VS Code)" instead of
  // the centred window). It opens beside what opened it: above the sidebar status bar's bell on a desktop, under the
  // top bar's bell on a phone or tablet, under the chat's Menu button where no bell shows (a phone's chat tab hides
  // the top bar). A bell press opens it and the next closes it; a press outside, Escape or Back close it too. It
  // lists the alerts (unread first) and every pop-up this tab has shown (showToast in app.js), so one that went after
  // 3 seconds can be read later; Clear all empties both, and the push settings sit behind the gear. The ids keep their
  // modal names (#notif-modal, #notif-modal-body, #notif-modal-close).
  const NOTIF_TRIGGER_SEL = '[data-push-act="header-bell"], #btn-chat-more-alerts';
  let notifSettingsOpen = false;
  let notifAnchorEl = null;

  function isNotifPanelOpen() {
    const panel = S.$('notif-modal');
    return Boolean(panel && !panel.hidden);
  }

  function syncNotifBellsExpanded(open) {
    for (const b of document.querySelectorAll('[data-push-act="header-bell"]')) {
      if (b.getAttribute('aria-expanded') !== (open ? 'true' : 'false')) b.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  }

  function openNotifModal(trigger = null) {
    const modal = S.$('notif-modal');
    if (!modal) return;
    S.seedUncheckedTheoNotifications();
    const wasHidden = modal.hidden;
    if (trigger && trigger.isConnected) notifAnchorEl = trigger;
    else if (wasHidden) notifAnchorEl = null;
    if (wasHidden) notifSettingsOpen = false;
    renderNotifModal();
    modal.hidden = false;
    placeNotifPanel();
    syncNotifBellsExpanded(true);
    if (wasHidden) {
      // (held back by pushUiHistoryState while a step back off the last entry is on its way: deferNotifHistoryPush)
      S.pushUiHistoryState('notif-modal');
      try {
        modal.focus({ preventScroll: true });
      } catch {}
    }
  }

  function toggleNotifModal(trigger = null) {
    if (isNotifPanelOpen()) closeNotifModal();
    else openNotifModal(trigger);
  }

  function toggleNotifSettings() {
    notifSettingsOpen = !notifSettingsOpen;
    renderNotifModal();
  }

  function firstShownEl(...els) {
    for (const el of els) {
      if (!el || !el.isConnected || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  // The chat's Alerts row closes Menu before opening the panel. Return focus to the
  // visible trigger, including after a breakpoint change while the panel is open.
  function notificationAnchor() {
    return firstShownEl(notifAnchorEl, S.$('rail-push-btn'), S.$('mobile-push-btn'), S.$('phone-chat-menu'), S.$('phone-top-menu'));
  }

  // Placed when it opens and on every window resize. Width 380 to 440 px (the sidebar's width when wider), one
  // column with 8 px margins on a phone; its height stops below the top bar and above the phone's bottom tabs.
  function placeNotifPanel() {
    const panel = S.$('notif-modal');
    if (!panel || panel.hidden) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const narrow = vw <= 640;
    const margin = narrow ? 8 : 12;
    const anchor = notificationAnchor();
    const ar = anchor ? anchor.getBoundingClientRect() : null;
    const shown = (el) => {
      if (!el || el.hidden) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    let topLimit = 0;
    for (const el of document.querySelectorAll(TOAST_TOP_SEL)) {
      const r = shown(el);
      if (r && r.top < vh * 0.3) topLimit = Math.max(topLimit, r.bottom);
    }
    const dock = shown(S.$(S.isPhoneHome() ? 'phone-toolbar' : 'mobile-bottom-dock'));
    const footLimit = dock && dock.top > vh * 0.5 ? dock.top : vh;
    const sideEl = anchor?.closest?.('#ide-explorer-sidebar');
    const side = sideEl ? sideEl.getBoundingClientRect() : null;
    const width = narrow ? vw - margin * 2 : Math.min(Math.max(380, side ? side.width - 12 : 0), 440, vw - margin * 2);
    let left;
    if (narrow) left = margin;
    else if (side) left = side.left + 6;
    else if (ar && ar.left + ar.width / 2 > vw / 2) left = ar.right - width;
    else left = ar ? ar.left : vw - margin - width;
    // In line with the sidebar's own popovers (6 px in) when it opens from the sidebar's bell.
    left = Math.max(side ? 6 : margin, Math.min(left, vw - margin - width));
    // A bell in the lower half (the sidebar status bar) opens it upwards; one at the top opens it downwards.
    const upward = Boolean(ar && ar.top + ar.height / 2 > vh / 2);
    const set = (prop, val) => {
      if (panel.style[prop] !== val) panel.style[prop] = val;
    };
    set('left', `${Math.round(left)}px`);
    set('right', 'auto');
    set('width', `${Math.round(width)}px`);
    let maxH;
    if (upward) {
      const bottom = vh - ar.top + 6;
      set('top', 'auto');
      set('bottom', `${Math.round(bottom)}px`);
      maxH = vh - bottom - (topLimit + 8);
    } else {
      const top = Math.max(ar ? ar.bottom : 0, topLimit) + (S.isPhoneHome() ? 4 : 6);
      set('bottom', 'auto');
      set('top', `${Math.round(top)}px`);
      maxH = footLimit - margin - top;
    }
    set('maxHeight', `${Math.round(Math.max(160, Math.min(maxH, 560)))}px`);
  }

  // Also on a visual-viewport resize: a phone keyboard closing (focus moving into the panel) brings the bottom tabs
  // back without a window resize on iOS.
  const replaceNotifPanelIfOpen = () => {
    if (isNotifPanelOpen()) placeNotifPanel();
  };
  window.addEventListener('resize', replaceNotifPanelIfOpen);
  window.visualViewport?.addEventListener?.('resize', replaceNotifPanelIfOpen);

  // Enter or Space on a focused row opens it, as a click does (rows are focusable; their Mark read button is its own
  // stop).
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target?.closest?.('#notif-modal .notif-item-row[tabindex]');
    if (!row || e.target !== row) return;
    e.preventDefault();
    row.click();
  });

  // Opening pushes a history entry so a phone's Back closes the panel. Any other close steps back off that entry
  // (its popstate is swallowed, app.js), so no dead Back press is left behind each open.
  // One step back at a time: while one is on its way, no other close steps back again (it would step twice for one
  // entry and could leave the app), and every history push the app makes meanwhile (the panel reopened, a tab
  // switched by the same press that closed the panel, another overlay) is held and made once the step has landed:
  // pushed before it, the step would undo it and leave the view with no entry of its own (the next Back would go
  // past it, out of the app). Once the step lands, a view left on another tab without an entry of its own gets one.
  // A step whose popstate never comes is given up after 3 s and the held pushes are made then.
  let notifHistoryStepPending = false;
  let notifHeldPushes = [];
  let notifStepTimer = 0;
  function startNotifHistoryStep() {
    notifHistoryStepPending = true;
    clearTimeout(notifStepTimer);
    notifStepTimer = setTimeout(finishNotifHistoryStep, 3000);
    history.back();
  }
  function deferNotifHistoryPush(overlay, phoneFrom = '') {
    if (!notifHistoryStepPending) return false;
    notifHeldPushes.push({ overlay: String(overlay || ''), tab: S.prefs.activeTab || 'pulse', phoneFrom: String(phoneFrom || '') });
    return true;
  }
  // Each held push is made with the tab it was asked for, unless it no longer stands: an overlay closed meanwhile,
  // the panel's own entry asked for twice, or an entry the history already ends on (a tab switched away and back).
  function finishNotifHistoryStep() {
    notifHistoryStepPending = false;
    clearTimeout(notifStepTimer);
    const held = notifHeldPushes;
    notifHeldPushes = [];
    let panelPushed = false;
    for (const h of held) {
      if (h.overlay) {
        const el = S.$(h.overlay);
        if (el && (el.hidden || (h.overlay === 'phone-review' && !el.open))) continue;
        if (h.overlay === 'notif-modal') {
          if (panelPushed) continue;
          panelPushed = true;
        }
      }
      const st = history.state;
      if (st && st.theoTab === h.tab && (st.overlay || '') === h.overlay) continue;
      try {
        history.pushState({ theoTab: h.tab, overlay: h.overlay, ...(h.phoneFrom ? { phoneFrom: h.phoneFrom } : {}) }, '');
      } catch {}
    }
    try {
      const tab = S.prefs.activeTab || 'pulse';
      if (history.state && history.state.theoTab && history.state.theoTab !== tab) S.pushUiHistoryState('');
    } catch {}
  }
  function consumeNotifHistoryStep() {
    if (!notifHistoryStepPending) return false;
    finishNotifHistoryStep();
    return true;
  }

  // A press anywhere outside the panel closes it (capture phase, so a handler that stops the click cannot keep it
  // open); a bell's own press toggles it in the click handler instead.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!isNotifPanelOpen()) return;
      const t = e.target;
      if (t?.closest?.('#notif-modal') || t?.closest?.(NOTIF_TRIGGER_SEL)) return;
      closeNotifModal({ outside: true });
    },
    true
  );

  // Pop-ups kept for the panel: this tab's own (sessionStorage, so they survive the reload a new version makes),
  // newest first, 40 at most. The same words again within a minute bump one entry ("3 times"). Every pop-up is kept;
  // one whose target names an alert (usage, request, turn end: nav.id is the id the alert is logged under) is drawn
  // only while that alert is not listed (renderNotifModal), so an alert never logged, cleared or replaced still
  // leaves its pop-up.
  const TOAST_HISTORY_KEY = 'theo_toast_history_v1';
  const TOAST_HISTORY_CAP = 40;
  let toastHistory = null;
  let toastHistorySeq = 0;

  function loadToastHistory() {
    if (toastHistory) return toastHistory;
    let raw = null;
    try {
      raw = JSON.parse(sessionStorage.getItem(TOAST_HISTORY_KEY) || 'null');
    } catch {}
    toastHistory = Array.isArray(raw)
      ? raw
          .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.text === 'string')
          .slice(0, TOAST_HISTORY_CAP)
      : [];
    return toastHistory;
  }

  function saveToastHistory() {
    try {
      sessionStorage.setItem(TOAST_HISTORY_KEY, JSON.stringify(toastHistory || []));
    } catch {}
  }

  function toastNavForHistory(nav) {
    if (!nav || typeof nav !== 'object') return null;
    const out = Object.create(null);
    let n = 0;
    for (const [k, v] of Object.entries(nav)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
        out[k] = v;
        n++;
      }
    }
    return n ? { ...out } : null;
  }

  // opts.keep === false: a pop-up that must not outlive its moment (a pairing code) is shown and not kept.
  function keepToastInPanel(msg, navTarget = null, opts = null) {
    if (opts && opts.keep === false) return;
    const text = String(msg ?? '').trim();
    if (!text) return;
    const list = loadToastHistory();
    const nav = toastNavForHistory(navTarget);
    const now = Date.now();
    const last = list[0];
    // (never into an entry from before a Clear all: it would come back counting repeats the owner cleared)
    if (
      last &&
      last.text === text.slice(0, 600) &&
      JSON.stringify(last.nav || null) === JSON.stringify(nav) &&
      now - Number(last.ts || 0) < 60000 &&
      Number(last.ts || 0) > notifClearedAt()
    ) {
      last.ts = now;
      last.n = (Number(last.n) || 1) + 1;
    } else {
      toastHistorySeq += 1;
      list.unshift({ id: `popup-${now.toString(36)}-${toastHistorySeq}`, text: text.slice(0, 600), ts: now, n: 1, ...(nav ? { nav } : {}) });
      if (list.length > TOAST_HISTORY_CAP) list.length = TOAST_HISTORY_CAP;
    }
    saveToastHistory();
    if (isNotifPanelOpen()) renderNotifModal();
  }

  // Clear all empties this tab's pop-ups and stamps the time in localStorage, so every other open tab leaves out its
  // own pop-ups from before it too (the alert log they were hidden behind is shared and was just emptied).
  const NOTIF_CLEARED_AT_KEY = 'theo_notif_cleared_at_v1';
  function clearToastHistory() {
    toastHistory = [];
    saveToastHistory();
    try {
      localStorage.setItem(NOTIF_CLEARED_AT_KEY, String(Date.now()));
    } catch {}
  }

  function notifClearedAt() {
    try {
      return Number(localStorage.getItem(NOTIF_CLEARED_AT_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function getNotifPopupNav(id) {
    const p = loadToastHistory().find((x) => x.id === String(id || ''));
    return p && p.nav && typeof p.nav === 'object' ? { ...p.nav } : null;
  }

  // Toasts (showToast in app.js) sit bottom-right, as in VS Code: in the corner beside the message box when the shown
  // toasts are clear of it, else just above the highest thing at the foot of the screen they would cover (every
  // visible strip of the message box, the question panel, the background-tasks strip, the Context Window drawer,
  // either "Jump to latest" button, the phone dock; the open notifications panel). Never above the lowest top bar: older toasts that do not fit
  // below it are held back (is-squeezed), a newest one that alone does not fit shows one line, and with no room for
  // one line the stack waits out of sight (is-held) with its toasts' time stopped. The outline rail
  // pushes the column left when it reaches the stack. Re-placed every frame while a toast shows, since what lies
  // under it can change at any time (a pill appears, split focus moves the message box, a tab switch).
  const TOAST_FOOT_IDS = ['chat-question-dock', 'chat-live-bgtasks', 'ctx-popover', 'btn-chat-jump-bottom', 'btn-split-jump-bottom', 'mobile-bottom-dock', 'phone-toolbar'];
  const TOAST_TOP_SEL = '#wco-titlebar, #ide-workbench-topbar, .mobile-topbar';
  const TOAST_GAP = 6;
  let toastLastVw = 0;
  let toastRaf = 0;

  function runToastPlacement(stack) {
    if (!stack) return;
    placeToastStack(stack);
    if (toastRaf) return;
    const tick = () => {
      toastRaf = 0;
      if (!stack.isConnected || stack.childElementCount === 0) return;
      placeToastStack(stack);
      toastRaf = requestAnimationFrame(tick);
    };
    toastRaf = requestAnimationFrame(tick);
  }

  function placeToastStack(stack) {
    const toasts = Array.from(stack.children);
    if (toasts.length === 0) return;
    const box = (el) => {
      if (!el || el.hidden) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const narrow = vw <= 640;
    const margin = narrow ? 12 : 16;
    if (vw !== toastLastVw) {
      // Widths and wraps change with the window: measure every toast again, all shown for the moment.
      toastLastVw = vw;
      for (const t of toasts) t.classList.remove('is-squeezed', 'is-one-line');
      for (const t of toasts) {
        const r = box(t);
        if (r) {
          t._toastW = r.width;
          t._toastH = r.height;
        }
      }
    }
    const cands = toasts.slice(-4);
    let topLimit = 0;
    for (const el of document.querySelectorAll(TOAST_TOP_SEL)) {
      const r = box(el);
      if (r && r.top < vh * 0.3) topLimit = Math.max(topLimit, r.bottom);
    }
    topLimit += 8;
    const obstacles = [];
    const form = S.$('chat-composer-form');
    if (box(form)) for (const c of form.children) obstacles.push(box(c));
    for (const id of TOAST_FOOT_IDS) obstacles.push(box(S.$(id)));
    // Approve and Deny of a request shown in the thread: while that row shows in the lower half of the screen a toast
    // goes above it, never over the two buttons. A row scrolled out of its pane, or higher up, is not in the way.
    for (const row of document.querySelectorAll('#view-chat :is(#chat-stream, #chat-split-stream) .approval-actions')) {
      const r = box(row);
      const pane = r && box(row.closest('#chat-stream, #chat-split-stream'));
      if (!pane) continue;
      const top = Math.max(r.top, pane.top);
      const bottom = Math.min(r.bottom, pane.bottom, vh);
      if (bottom - top > 1 && (top + bottom) / 2 > vh / 2) obstacles.push({ top, bottom, left: r.left, right: r.right });
    }
    // A question panel lifted over a phone keyboard (chat.js syncQuestionDockKeyboard) shows its card away from the
    // place the panel keeps in the column, and above the screen's lower half in landscape: the card itself is in the
    // way, wherever it sits, so a toast goes above it or waits.
    const qDock = S.$('chat-question-dock');
    const liftedCard = qDock?.classList.contains('is-kb-lifted') ? box(qDock.querySelector(':scope > .q-dock-card')) : null;
    // The open notifications panel (placeNotifPanel), wherever it meets the toast column: one opened upwards from the
    // sidebar's bell is in the way at the foot (a toast goes above it or waits); one dropped from a bell at the top
    // moves the stack's top limit below it (toasts that do not fit under it wait).
    const notifPanel = box(S.$('notif-modal'));
    const notifUp = Boolean(notifPanel && notifPanel.top + notifPanel.height / 2 > vh / 2);
    const widest = Math.max(...cands.map((t) => t._toastW || 0)) || Math.min(380, vw - 24);
    const meetsColumn = (r, right) => {
      const colRight = vw - right;
      const colLeft = narrow ? 0 : colRight - widest;
      return Boolean(r && r.right > colLeft && r.left < colRight);
    };
    const bottomFor = (right) => {
      let bottom = margin;
      for (const r of obstacles) {
        // A phone task strip can sit entirely above mid-screen when the context drawer is open.
        if (r && (narrow || r.bottom > vh * 0.5) && meetsColumn(r, right)) bottom = Math.max(bottom, vh - r.top + 10);
      }
      if (meetsColumn(liftedCard, right)) bottom = Math.max(bottom, vh - liftedCard.top + 10);
      if (notifUp && meetsColumn(notifPanel, right)) bottom = Math.max(bottom, vh - notifPanel.top + 10);
      return bottom;
    };
    const topFor = (right) => (notifPanel && !notifUp && meetsColumn(notifPanel, right) ? Math.max(topLimit, notifPanel.bottom + 8) : topLimit);
    const fit = (bottom, right) => {
      const room = vh - bottom - topFor(right);
      const shown = [];
      let used = 0;
      for (let i = cands.length - 1; i >= 0; i--) {
        const h = (cands[i]._toastH || 40) + (shown.length ? TOAST_GAP : 0);
        if (shown.length && used + h > room) break;
        used += h;
        shown.push(cands[i]);
      }
      return { room, shown, used };
    };
    let right = margin;
    let bottom = bottomFor(right);
    let placed = fit(bottom, right);
    if (!narrow) {
      // The outline rail, when the stack would reach it, moves the column to its left.
      const top = vh - bottom - placed.used;
      for (const rail of document.querySelectorAll('.chat-outline-rail')) {
        const r = box(rail);
        if (r && r.right > vw - right - widest && r.top < vh - bottom && r.bottom > top) right = Math.max(right, vw - r.left + 6);
      }
      if (right !== margin) {
        bottom = bottomFor(right);
        placed = fit(bottom, right);
      }
    }
    const newest = toasts[toasts.length - 1];
    // One line is the Dismiss button plus the card's padding and border (46 px on touch, 36 px with a mouse). With no
    // room even for that, the whole stack is held out of sight (its toasts' time stops, app.js) until room returns:
    // a toast never covers the question panel or the top bar.
    const oneLine = Math.max(36, (newest.querySelector('.toast-close')?.offsetHeight || 22) + 14);
    stack.classList.toggle('is-held', placed.room < oneLine);
    for (const t of toasts) {
      t.classList.toggle('is-squeezed', cands.includes(t) && !placed.shown.includes(t));
      t.classList.toggle('is-one-line', t === newest && (t._toastH || 0) > placed.room);
    }
    const rightPx = `${Math.round(right)}px`;
    const bottomPx = `${Math.round(Math.max(12, bottom))}px`;
    if (stack.style.getPropertyValue('--toast-right') !== rightPx) stack.style.setProperty('--toast-right', rightPx);
    if (stack.style.getPropertyValue('--toast-bottom') !== bottomPx) stack.style.setProperty('--toast-bottom', bottomPx);
  }

  // opts.outside: closed by a press elsewhere, which takes the focus itself. Any other close with the focus inside
  // the panel (Escape, the close button) hands it back to the bell that opened it. opts.fromBack: closed by Back,
  // which has already left the panel's history entry. opts.navigating: closed to go somewhere (a row, a pop-up's
  // Open, All push settings): no step back (it would land after the navigation and undo its place in history) and
  // no focus back to the bell; settleNotifHistoryAfterNav then turns the panel's entry into the new place's.
  function closeNotifModal(opts = {}) {
    const modal = S.$('notif-modal');
    if (modal && !modal.hidden) {
      const hadFocus = modal.contains(document.activeElement);
      modal.hidden = true;
      if (!opts.fromBack && !opts.navigating) settleNotifHistoryAfterNav();
      if (hadFocus && !opts.outside && !opts.navigating) {
        const back = notificationAnchor();
        try {
          back?.focus({ preventScroll: true });
        } catch {}
      }
    }
    notifAnchorEl = null;
    syncNotifBellsExpanded(false);
  }

  // The panel's history entry, after any close that was not Back (a plain close, or a navigating close once its
  // navigation ran). Still the current entry and still on the tab it was pushed for: nothing moved, so step back off
  // it (its popstate swallowed). Still current but the tab changed without an entry of its own (a row's session, a
  // push opened while the panel was up, All push settings): it becomes the new place's entry, so Back goes to where
  // the panel was opened, never out of the app. Not current: the navigation pushed its own entry; leave history be.
  function settleNotifHistoryAfterNav(overlay = 'notif-modal') {
    try {
      // A step back already on its way takes the panel's entry away; when it lands, a held reopen of a panel that is
      // closed again is dropped and a tab changed meanwhile gets its entry (finishNotifHistoryStep).
      if (notifHistoryStepPending) return;
      const st = history.state;
      if (!st || st.overlay !== overlay) return;
      const tab = S.prefs.activeTab || 'pulse';
      if (st.theoTab === tab) {
        startNotifHistoryStep();
      } else {
        history.replaceState({ theoTab: tab, overlay: '', ...(S.isPhoneHome() ? {phoneFrom: st.theoTab} : {}) }, '');
      }
    } catch {}
  }

  const NOTIF_ICON_CHECK =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4l3 3 6.6-7"/></svg>';

  const notifIcons = {
    approval: '<path d="M12 3 4 6v6c0 4 4 7 8 9 4-2 8-5 8-9V6Z"/><path d="m9 12 2 2 4-4"/>',
    question: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2.2c-1.5 1-2 1.3-2 2.8m0 3h.01"/>',
    message: '<path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H9l-6 3V7a3 3 0 0 1 3-3Z"/><path d="M8 9h8m-8 4h5"/>',
    quota: '<path d="M3.6 18a9 9 0 1 1 16.8 0H3.6ZM12 14l4-5"/>',
    success: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    pending: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    warning: '<path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z"/><path d="M12 10v4m0 3h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9h.01"/>',
    empty: '<path d="M3 13 7 4h10l4 9v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm0 0h5l2 3h4l2-3h5"/>'
  };

  function notifIcon(kind, unread = false) {
    return `<span class="notif-icon is-${kind}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${notifIcons[kind]}</svg>${unread ? '<span class="notif-item-dot" role="img" aria-label="Unread"></span>' : ''}</span>`;
  }

  // A turn-end tag can mean a question or work still in progress. Only show a check for an explicit success.
  function notifKind(text, nav) {
    const tag = String(nav?.tag || nav?.id || '');
    if (tag.startsWith('theo-quota-')) return 'quota';
    if (/^(❓|Question\b)/i.test(text)) return 'question';
    if (tag.startsWith('theo-app-') || /^(⚡|Approval needed\b)/i.test(text)) return 'approval';
    if (/^(⏳|⏸|↻)/.test(text)) return 'pending';
    if (/^(✓|✅|(?:(?:📋|💻) )?Copied\b)/.test(text)) return 'success';
    if (/^(⚠|❌|Could not\b|Failed to\b|Unable to\b)/i.test(text)) return 'warning';
    if (/^theo-(done|unread)-/.test(tag) || nav?.threadId) return 'message';
    return 'info';
  }

  const notifMarker = /^(?:⚡|❓|●|✓|💬|⏳|⏸|⚠|✅|❌|📋|💻|🔢|🏷|✎|↻|■)\uFE0F?\s+/u;

  function toastMessageHtml(text, nav) {
    // Preserve the original text for the history entry, with the leading glyph drawn by notifIcon.
    const marker = text.match(notifMarker)?.[0] || '';
    const plain = text.slice(marker.length);
    // Only split Theo's own "Outcome (session): preview" format, even for titles containing punctuation.
    let content = S.esc(plain);
    if (nav?.sessionTitle && /^theo-(app|done)-/.test(nav.tag)) {
      const session = ` (${nav.sessionTitle})`;
      const start = plain.indexOf(session + ': ');
      if (start > 0) {
        const end = start + session.length;
        content = `<strong>${S.esc(plain.slice(0, end))}</strong>${S.esc(plain.slice(end))}`;
      }
    }
    return marker ? `<span hidden>${S.esc(marker)}</span>${content}` : content;
  }

  // The heading should make sense without the excerpt. Only the reported outcome
  // can say that something finished or shipped. Keep the original message in history.
  function sessionToastCopy(outcome, title, body) {
    const name = String(title).replace(/\s+/g, ' ').trim();
    const prefix = name.split(/\s+[-–—]\s+/, 1)[0];
    const topic = name.length > 32 && prefix.length >= 6 ? prefix : name;
    const detail = body.trim();
    switch (outcome) {
      case 'Approval Needed': {
        const tool = detail.match(/^([\w.-]{1,14})(?::|$)/)?.[1];
        return [tool && tool !== 'Permission' ? `${tool} needs approval` : 'Approval needed', topic];
      }
      case 'Question':
        return [/^[^\n`<>]{1,28}\?$/.test(detail) ? detail : 'Your answer is needed', topic];
      case 'Live': {
        const version = detail.match(/^Released in (v\d+(?:\.\d+){1,3})\.(?:\s|$)/i)?.[1];
        return [version ? `${version} is live` : 'Deployment live', topic];
      }
      case 'Not live yet':
        return ['Not live yet', topic];
      case 'Done':
        return ['Task finished', topic];
      case 'Not done':
        return ['Task unfinished', topic];
      case 'Still working':
        return ['Still working', topic];
      case 'Reply': {
        // A short, complete reply can speak for itself. Never promote a cut-off clause.
        if (/^[^\n`<>*_]{4,27}[.!?]$/.test(detail) && !detail.endsWith('...')) return [detail, topic];
        // A review bullet often starts with a named function followed by several
        // lines of code. Use the subject, without trying to infer a verdict.
        const subject = detail.match(/^(?:[-*•]|\d+[.)])?\s*`([\w.$/-]{1,28})`\s*:/)?.[1];
        const heading = /\breview\b/i.test(name) ? 'Review feedback' : 'New reply';
        const context = subject && !topic.includes(subject) ? `${topic} · ${subject}` : topic;
        return [heading, context];
      }
      default:
        return [outcome, topic];
    }
  }

  function toastContentHtml(msg, nav) {
    const text = String(msg ?? '');
    const icon = notifIcon(notifKind(text, nav));
    // Live frames use "Outcome (session): body" and push uses "Outcome — session: body".
    // Match the actual session name so punctuation inside it never cuts the title short.
    if (nav?.sessionTitle && (nav.threadId || nav.tab) && /^theo-(done|app)-/.test(nav.tag)) {
      const plain = text.replace(notifMarker, '');
      for (const separator of [` (${nav.sessionTitle}): `, ` — ${nav.sessionTitle}: `]) {
        const start = plain.indexOf(separator);
        if (start <= 0) continue;
        const outcome = plain.slice(0, start).replace(/ from THEO$/, '');
        const body = plain.slice(start + separator.length);
        const [heading, context] = sessionToastCopy(outcome, nav.sessionTitle, body);
        return `<button type="button" class="toast-session">${icon}<span class="toast-msg"><strong>${S.esc(heading)}</strong><span class="toast-preview">${S.esc(context)}</span></span></button>`;
      }
    }
    return `${icon}<span class="toast-msg">${toastMessageHtml(text, nav)}</span>`;
  }

  // A request's body (approval, tool permission or question: the host labels tool permissions as questions) is
  // shown verbatim with its line breaks; a reply's words (finished or unread session alerts) take the excerpt path;
  // any other alert (quota, briefings, host status and errors) is plain text, so a command, path or error in them
  // never changes.
  function notifAlertBodyHtml(it) {
    if (!it.body) return '';
    const tag = String(it.tag || it.id || '');
    const body = String(it.body);
    if (tag.startsWith('theo-app-')) {
      return `<div class="notif-item-sub mono approval-verbatim">${S.esc(body.length > 600 ? `${body.slice(0, 599)}…` : body)}</div>`;
    }
    if (tag.startsWith('theo-unread-') || tag.startsWith('theo-done-')) {
      return `<div class="notif-item-sub">${S.formatMarkdownExcerpt(body, { max: 600 })}</div>`;
    }
    return `<div class="notif-item-sub">${S.esc(body)}</div>`;
  }

  // Classify the whole snapshot before filtering it. A child may be closed, on a
  // different host, or outside the current sidebar view. Keep the role on cached alerts too.
  function sessionAlerts(rows = S.appState?.rows || []) {
    const roles = new Map();
    for (const r of rows) {
      if (!r?.id) continue;
      if (r.parentId && r.parentId !== r.id) {
        roles.set(r.id, 'sub');
        if (!r.archived && roles.get(r.parentId) !== 'sub') roles.set(r.parentId, 'parent');
      } else if (!roles.has(r.id)) roles.set(r.id, 'standalone');
    }
    const role = (id, fallback) => roles.get(id) || fallback || 'standalone';
    const allows = (id, fallback) => {
      if (!id) return true;
      switch (role(id, fallback)) {
        case 'sub': return S.prefs.notif.subSessions === true;
        case 'parent': return S.prefs.notif.parentSessions !== false;
        default: return S.prefs.notif.standaloneSessions !== false;
      }
    };
    const visible = item => allows(item?.threadId || item?.sessionId, item?.sessionRole);
    return { role, allows, visible };
  }

  // A second tab periodically renews the same push subscription. Keep it from
  // restoring its older session choices on the next renewal or preference save.
  window.addEventListener('storage', (e) => {
    if (e.key !== S.STORAGE_KEYS.PREFS || !e.newValue) return;
    const saved = S.loadJson(S.STORAGE_KEYS.PREFS, null)?.notif;
    if (!saved) return;
    let changed = false;
    for (const key of ['standaloneSessions', 'parentSessions', 'subSessions']) {
      if (typeof saved[key] !== 'boolean' || saved[key] === S.prefs.notif[key]) continue;
      S.prefs.notif[key] = saved[key];
      changed = true;
    }
    if (changed) S.renderAll();
  });

  function sessionAlertChoices(nf) {
    const choices = [
      ['standaloneSessions', 'Standalone sessions'],
      ['parentSessions', 'Parent sessions'],
      ['subSessions', 'Sub-sessions']
    ];
    return `<fieldset class="session-alert-choices">
      <legend>Session alerts on this device</legend>
      ${choices.map(([key, label]) => `<label>
        <span>${label}</span>
        <input type="checkbox" data-nf="${key}" ${nf[key] ? 'checked' : ''}>
      </label>`).join('')}
    </fieldset>`;
  }

  function renderNotifModal() {
    const panel = S.$('notif-modal');
    const bodyEl = S.$('notif-modal-body');
    if (!panel || !bodyEl) return;

    const nf = Object.assign({ ...S.DEFAULT_NOTIF }, S.prefs.notif || {});
    const pushActive = Boolean(nf.enabled && S.pushSub && S.notifPerm() === 'granted');
    const alerts = S.sessionAlerts();
    const items = S.loadNotifLog().filter((x) => x && typeof x === 'object' && alerts.visible(x));
    const popups = loadToastHistory().filter(p => alerts.visible(p.nav));
    const badgeCount = S.computeTheoUnreadBadgeCount(items, { alerts });
    const uncheckedCount = items.filter((x) => !x.checked).length;
    // The head counts what the bell it hangs from counts: the desktop sidebar's bell leaves out requests still
    // waiting (the Inbox is their home, app.js updateAppBadgeCount); the phone's bell and the Home Screen badge do not.
    const fromSidebarBell = Boolean(
      notificationAnchor()?.closest?.('#ide-explorer-sidebar')
    );
    const headCount = fromSidebarBell ? S.computeTheoUnreadBadgeCount(items, { excludeLiveApprovals: true, alerts }) : badgeCount;

    const countEl = S.$('notif-panel-count');
    if (countEl) {
      const txt = headCount > 99 ? '99+' : String(headCount);
      if (countEl.textContent !== txt) countEl.textContent = txt;
      countEl.hidden = headCount <= 0;
      countEl.setAttribute('aria-label', `${headCount} unread`);
    }
    const checkAllBtn = S.$('notif-panel-check-all');
    if (checkAllBtn) checkAllBtn.hidden = !(uncheckedCount > 0 || badgeCount > 0);
    const clearAllBtn = S.$('notif-panel-clear-all');
    const clearedAt = notifClearedAt();
    const livePopups = popups.filter((p) => Number(p.ts) > clearedAt);
    if (clearAllBtn) clearAllBtn.hidden = items.length === 0 && livePopups.length === 0 && badgeCount <= 0;
    // A head button that hid while it had the focus (Clear all, Mark all read) hands it to the panel, so Escape and
    // Tab still work from there.
    const ae = document.activeElement;
    if (ae && ae.hidden && panel.contains(ae) && !panel.hidden) {
      try {
        panel.focus({ preventScroll: true });
      } catch {}
    }
    const gearBtn = S.$('notif-panel-gear');
    if (gearBtn) gearBtn.setAttribute('aria-expanded', notifSettingsOpen ? 'true' : 'false');

    const settingsEl = S.$('notif-panel-settings');
    if (settingsEl) {
      settingsEl.hidden = !notifSettingsOpen;
      if (notifSettingsOpen) {
        S.domPatch.setHtml(
          settingsEl,
          `<div class="notif-settings-row"><span>Push on this device</span><strong class="${pushActive ? 'is-on' : 'is-off'}">${pushActive ? 'On' : 'Off'}</strong></div>
          <div class="notif-settings-row"><span>Home Screen badge</span><strong class="tabular">${badgeCount}</strong></div>
          ${sessionAlertChoices(nf)}
          <div class="notif-settings-acts">
            ${
              pushActive
                ? '<button type="button" class="btn-ghost-sm" data-push-act="test">Send test push</button><button type="button" class="btn-ghost-sm" data-push-act="reset">Re-pair push</button>'
                : `<button type="button" class="btn-brass-sm" data-push-act="enable">${S.pushBusy ? 'Enabling…' : 'Turn on push'}</button>`
            }
            <button type="button" class="btn-ghost-sm" data-notif-act="open-settings">All push settings</button>
          </div>`
        );
      }
    }

    // Unread alerts first (newest first), then read alerts and pop-ups by time. A pop-up whose own alert is listed
    // is that alert's echo and is left out, and so is one from before a Clear all made in any tab.
    const shownAlerts = items.slice(0, 40);
    const listedIds = new Set(shownAlerts.map((it) => String(it.id || '')).filter(Boolean));
    // Echoes, pop-ups that repeat a listed alert (the alert log keeps one entry per session, so an earlier pop-up of
    // that session, an earlier turn or question, is its only record and stays):
    // - Requests by tag (theo-app-<session>, shared by the PC's push, id app-<request>, and the state frame, id =
    //   tag): the newest pop-up of a listed request tag, and any within 2 minutes of it (the same request shown by
    //   its push and by the frame). Older ones are earlier requests of that session.
    // - Turn-end and usage ids name their turn or window: every pop-up carrying a listed one is that alert.
    // - The newest turn-end pop-up of a session whose listed turn-end or unread alert came within 2 minutes of it (the
    //   turn-end alert replaced by the session's unread alert).
    const sessionAlertAt = new Map();
    const listedRequestTags = new Set();
    for (const it of shownAlerts) {
      const tag = String(it.tag || '');
      if (tag.startsWith('theo-app-')) listedRequestTags.add(tag);
      const sid = String(it.threadId || '');
      if (!sid || !(tag.startsWith('theo-done-') || tag.startsWith('theo-unread-'))) continue;
      sessionAlertAt.set(sid, Math.max(sessionAlertAt.get(sid) || 0, Number(it.ts) || 0));
    }
    const newestRequestPopupAt = new Map();
    for (const p of livePopups) {
      const tag = p.nav && typeof p.nav === 'object' ? String(p.nav.tag || '') : '';
      if (listedRequestTags.has(tag)) newestRequestPopupAt.set(tag, Math.max(newestRequestPopupAt.get(tag) || 0, Number(p.ts) || 0));
    }
    const echoUsed = new Set();
    const isEcho = (p) => {
      const nav = p.nav && typeof p.nav === 'object' ? p.nav : null;
      if (!nav) return false;
      const sid = String(nav.threadId || '');
      const id = String(nav.id || '');
      const tag = String(nav.tag || '');
      const turnEnd = tag.startsWith('theo-done-');
      if (newestRequestPopupAt.has(tag)) return Number(p.ts) >= newestRequestPopupAt.get(tag) - 120000;
      if (id && listedIds.has(id) && !id.startsWith('theo-app-')) {
        if (turnEnd && sid) echoUsed.add(`sess:${sid}`);
        return true;
      }
      if (sid && turnEnd && !echoUsed.has(`sess:${sid}`) && sessionAlertAt.has(sid)) {
        if (Math.abs(sessionAlertAt.get(sid) - Number(p.ts)) < 120000) {
          echoUsed.add(`sess:${sid}`);
          return true;
        }
      }
      return false;
    };
    const entries = [
      ...shownAlerts.map((it) => ({ kind: 'alert', ts: Number(it.ts) || 0, unread: !it.checked, it })),
      // (livePopups is newest first, so the newest match of each alert or session is the one taken as its echo)
      ...livePopups.filter((p) => !isEcho(p)).map((p) => ({ kind: 'popup', ts: Number(p.ts) || 0, unread: false, p }))
    ]
      .sort((a, b) => Number(b.unread) - Number(a.unread) || b.ts - a.ts)
      .slice(0, 50);

    const rowHtml = (e) => {
      if (e.kind === 'popup') {
        const p = e.p;
        const hasNav = Boolean(p.nav && typeof p.nav === 'object');
        const times = Number(p.n) > 1 ? ` · ${Number(p.n)} times` : '';
        return `
          <div class="notif-item-row is-popup${hasNav ? ' is-nav' : ''}" data-dp-key="p:${S.esc(p.id)}" data-notif-popup="${S.esc(p.id)}"${hasNav ? ' tabindex="0" role="button"' : ''}>
            ${notifIcon(notifKind(p.text, p.nav))}
            <div class="notif-item-body">
              <div class="notif-item-text">${toastMessageHtml(p.text, p.nav)}</div>
              <div class="notif-item-meta tabular">${S.esc(S.timeAgo(p.ts))}${times}${hasNav ? ' · <span class="notif-item-cta">Open</span>' : ''}</div>
            </div>
          </div>`;
      }
      const it = e.it;
      const key = S.esc(it.id || it.tag);
      const title = String(it.title || 'THEO Notification');
      const kind = notifKind(title, it);
      const plain = title.replace(notifMarker, '');
      const parts = plain.match(/^(Approval Needed|Question(?: from THEO)?|Unread Session|Done|Live|Not live yet|Not done|Still working|Reply from THEO)(?: [·—] |: )(.+)$/i);
      const label = parts ? parts[1].replace(/^Unread Session$/i, 'New reply').replace(/^Approval Needed$/i, 'Approval needed') : '';
      return `
          <div class="notif-item-row ${it.checked ? 'checked' : 'unchecked'}" data-dp-key="a:${key}" data-notif-open="${key}" tabindex="0">
            ${notifIcon(kind, !it.checked)}
            <div class="notif-item-body">
              <div class="notif-item-title">${S.esc(parts ? parts[2] : plain)}</div>
              <div class="notif-item-meta tabular">${label ? `<span class="notif-label">${S.esc(label)}</span>` : ''}${S.esc(S.timeAgo(it.ts))}</div>
              ${notifAlertBodyHtml(it)}
            </div>
            ${
              it.checked
                ? ''
                : `<button type="button" class="notif-check-btn" data-notif-check="${key}" data-micro-tip="Mark read" aria-label="Mark read">${NOTIF_ICON_CHECK}</button>`
            }
          </div>`;
    };

    // Rows are keyed and a redraw waits while a press is held in the list: a new alert arriving mid-press would
    // otherwise move another entry under the pressed node, and the click would open or mark that one.
    const bodyHtml =
      entries.length === 0
        ? `<div class="notif-panel-empty">${notifIcon('empty')}No notifications</div>`
        : `<div class="notif-inbox-list">${entries.map((e, i) => {
            const divider = !e.unread && entries[i - 1]?.unread ? '<div class="notif-history" data-dp-key="history">History</div>' : '';
            return divider + rowHtml(e);
          }).join('')}</div>`;
    S.domPatch.runWhenPointerFree(bodyEl, 'notif-panel-body', () => {
      // A focused control the redraw removes (a row's Mark read button once it is read) hands the focus to its row,
      // or to the panel when the row went too, so the keyboard never drops to the page.
      const ae = document.activeElement;
      const focusRowKey = ae && bodyEl.contains(ae) ? ae.closest('.notif-item-row')?.getAttribute('data-dp-key') || '' : null;
      S.domPatch.setHtml(bodyEl, bodyHtml);
      if (focusRowKey !== null && !bodyEl.contains(document.activeElement) && !panel.hidden) {
        const row = focusRowKey ? Array.from(bodyEl.querySelectorAll('.notif-item-row')).find((r) => r.getAttribute('data-dp-key') === focusRowKey) : null;
        try {
          (row || panel).focus({ preventScroll: true });
        } catch {}
      }
    });
    // What the panel hangs from can change while it is open (a push opening a chat hides a phone's top bar).
    if (!panel.hidden) placeNotifPanel();
  }

  function renderPwaReadyPulseCardHtml() {
    const hosts = S.getUnifiedFleetDevices().filter((d) => d && d.pwaReady);
    if (hosts.length === 0) return '';
    const online = hosts.filter((d) => d.online);
    const readyOnline = online.filter((d) => d.pwaReady.ready);
    let tone = 'is-pending';
    let title = 'Not ready for phone-only use yet';
    let sub = 'Fix the items marked below to run sessions from your phone.';
    if (online.length === 0) {
      tone = 'is-off';
      title = 'No PC is online';
      sub = 'THEO needs one PC switched on and awake to run sessions.';
    } else if (readyOnline.length === online.length) {
      tone = 'is-ready';
      title =
        online.length === 1
          ? `${online[0].name || online[0].id} is ready for phone-only use`
          : `${online.length} PCs are ready for phone-only use`;
      sub = 'Keep one PC switched on and awake.';
    } else if (readyOnline.length > 0) {
      tone = 'is-partial';
      title = `${readyOnline.length} of ${online.length} online PCs are ready for phone-only use`;
      sub = 'You can run sessions on any ready PC. The others need the items below.';
    }
    const hasNotes = hosts.some((d) =>
      d.pwaReady.checks.some((c) => !c.ok && (c.level === 'info' ? d.online : true))
    );
    const open = S.pwaReadyCardOpen === null ? tone !== 'is-ready' : S.pwaReadyCardOpen;
    const hostsHtml = hosts
      .map((d) => {
        const pr = d.pwaReady;
        // Every required item, and a note only when it is not met.
        const shown = pr.checks.filter((c) => c.level === 'required' || !c.ok);
        const needsSetup = pr.checks.some(
          (c) => !c.ok && (c.id === 'keepalive' || c.id === 'autostart')
        );
        const rows = shown
          .map((c) => {
            const kind = c.ok ? 'is-ok' : c.level === 'required' ? 'is-fail' : 'is-note';
            const mark = c.ok ? '✓' : c.level === 'required' ? '✕' : 'i';
            return `<li class="pwa-ready-row ${kind}"><span class="pwa-ready-mark" aria-hidden="true">${mark}</span><span class="pwa-ready-text"><strong>${S.esc(c.title)}</strong> <span class="pwa-ready-detail">${S.esc(c.detail)}</span></span></li>`;
          })
          .join('');
        return `
          <div class="pwa-ready-host">
            <div class="pwa-ready-host-head">
              <span class="sess-device-badge ${d.online ? 'is-online' : ''}">${d.online ? '●' : '◐'} ${S.esc(d.name || d.id)}</span>
              <span class="fleet-setup-pill ${pr.ready ? 'is-ready' : 'is-pending'} tabular">${pr.ready ? '✓' : '!'} ${pr.okCount}/${pr.totalCount}</span>
              <span class="meta-timestamp">${d.online ? 'online' : 'offline, last report'}</span>
            </div>
            <ul class="pwa-ready-list">${rows}</ul>
            ${needsSetup && d.online ? `<div class="pwa-ready-host-actions">${S.renderApplyPcSetupButtonHtml(d, 'btn-ghost-sm')}</div>` : ''}
          </div>`;
      })
      .join('');
    return `
      <div class="pwa-ready-card ${tone} ${open ? 'is-open' : ''}" id="pulse-pwa-ready-card">
        <button type="button" class="pwa-ready-head" data-pwa-ready-toggle="1" aria-expanded="${open ? 'true' : 'false'}" aria-controls="pulse-pwa-ready-body">
          <span class="pwa-ready-head-main">
            <span class="pwa-ready-title">${S.esc(title)}</span>
            <span class="meta-timestamp">${S.esc(sub)}${tone === 'is-ready' && hasNotes ? ' One note inside.' : ''}</span>
          </span>
          <span class="pwa-ready-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
        </button>
        <div class="pwa-ready-body" id="pulse-pwa-ready-body" ${open ? '' : 'hidden'}>${hostsHtml}</div>
      </div>
    `;
  }

  const releasePhases = {
    RECEIVED: 'Received', WAITING: 'Waiting for tests', TESTING: 'Testing', READY: 'Preflight passed',
    REBUILDING: 'Rebuilding', PUBLISHING: 'Publishing', RECONCILING: 'Checking publication',
    INTERVENTION: 'Needs attention', VERIFIED: 'Verified live'
  };

  function releaseDuration(ms) {
    const seconds = Math.floor(ms / 1000);
    return seconds < 60 ? `${seconds}s` : formatSilentGap(seconds);
  }

  function buildReleaseProgressView(q) {
    const rows = S.readReleaseProgress(q)?.progress;
    if (!rows?.length) return null;
    const now = Date.now();
    const minute = 60000;
    const offline = q.progressOffline ?? q.offline;
    const seen = new Set();
    const active = [];
    let outcome = null;
    let quiet = null;
    for (const e of rows) {
      // A locked batch may supersede several individual preflights under a new submission id.
      const keys = [...(e.entryIds || [])];
      if (e.outcomeId) keys.push(`outcome:${e.outcomeId}`);
      if (keys.some((k) => seen.has(k))) continue;
      keys.forEach((k) => seen.add(k));
      const age = Math.max(0, now - e.updatedAt);
      if (e.phase === 'VERIFIED' || e.phase === 'INTERVENTION') {
        if (age < (e.phase === 'VERIFIED' ? 10 : 60) * minute) outcome ??= e;
      } else if (age < 15 * minute) active.push(e);
      else if (age < 120 * minute) quiet ??= e;
    }
    // Show work in flight first. Leave room for a recent failure without replaying the room's history.
    const failure = outcome?.phase === 'INTERVENTION';
    const shown = active.slice(0, failure ? 1 : 2);
    if (failure) shown.push(outcome);
    if (!shown.length) {
      const latest = (quiet?.revision || 0) > (outcome?.revision || 0) ? quiet : outcome;
      if (!latest) return null;
      shown.push(latest);
    }
    let attention = false;
    let summary = '';
    const html = shown.map((e) => {
      const { phase, submittedAt, updatedAt, testStartedAt, testElapsedMs, passed, total } = e;
      const age = Math.max(0, now - updatedAt);
      const stale = e === quiet;
      const failed = phase === 'INTERVENTION';
      const warn = stale || offline || q.progressDelayed || phase === 'RECONCILING';
      const title = releasePhases[phase] + (e.candidateVersion ? ` v${e.candidateVersion}` : '');
      const status = offline ? 'Offline' : stale ? 'Stale' : q.progressDelayed ? 'Last known' : '';
      attention ||= failed || warn;
      if (!summary) summary = [status, title].filter(Boolean).join(' · ');
      const details = [e.stage, e.activeCheck, e.reason].filter((s) => s && s !== releasePhases[phase]);
      if (passed !== undefined) details.push(total ? `${passed} of ${total} passed` : `${passed} passed`);

      // Only the initial wait and accumulated testing are measured. Time after testing may include
      // handoff, upload and verification. Do not let a quiet or disconnected runner advance the clocks.
      const tick = status ? 0 : age;
      const times = [];
      if (testStartedAt !== undefined) times.push(`Waited ${releaseDuration(testStartedAt - submittedAt)}`);
      else if (phase === 'WAITING') times.push(`Waiting ${releaseDuration(updatedAt - submittedAt + tick)}`);
      if (testElapsedMs !== undefined) {
        times.push(`Tests ${releaseDuration(testElapsedMs + (phase === 'TESTING' ? tick : 0))}`);
      }
      const ageText = updatedAt > now ? 'Clock mismatch' : age < 1000 ? 'Updated now' : `Updated ${releaseDuration(age)} ago`;
      const tone = failed ? 'is-failed' : warn ? 'is-quiet' : phase === 'VERIFIED' ? 'is-verified' : '';
      return `<div class="rl-progress ${tone}" data-dp-key="progress:${e.revision}">
        <div class="rl-progress-head"><strong>${S.esc(title)}</strong><span class="tabular">${status ? status + ' · ' : ''}${ageText}</span></div>
        ${details.length ? `<div>${S.esc([...new Set(details)].join(' · '))}</div>` : ''}
        ${times.length ? `<div class="rl-progress-times tabular">${status ? 'At last update · ' : ''}${times.join(' · ')}</div>` : ''}
      </div>`;
    }).join('');
    return { html, summary, attention, count: shown.length };
  }

  // Browser work a paired PC runs for the owner (docs/browser-work.md, Wave 2 contract). This reads
  // S.appState.browserWork = { deviceId, jobs: [{ id, threadId, kind, state, reason, updatedAt, startedAt,
  // cancellable }] }, or null from an older Hub, and draws status only: the list carries no address, file or
  // evidence. Its one command is a live cancel of one job by its ID through S.requestBrowserWork. Nothing here
  // retries, resumes or keeps a command for later. PWA Speed keeps its own progress, cancel and retry.
  function createBrowserWorkView() {
    const esc = S.esc;
    const STALE_MS = 30000;
    const DISMISSED_KEY = 'theo_browser_work_dismissed_v1';
    const KINDS = { public: 'Public browser task', signed: 'Signed-in browser task', suite: 'Browser suite' };
    const STATES = {
      queued: 'Waiting', opening: 'Opening', working: 'Working', cleaning: 'Finishing', completed: 'Completed',
      cancelled: 'Cancelled', failed: 'Failed', uncertain: 'Outcome uncertain', interrupted: 'Interrupted'
    };
    const ACTIVE = new Set(['queued', 'opening', 'working', 'cleaning']);
    const ACTIONS = {
      payment: ['Payment confirmation unavailable', 'Check your payment history before paying again.'],
      form: ['Form submission unconfirmed', 'Check for a confirmation before submitting the form again.'],
      save: ['Save unconfirmed', 'Check the saved record before repeating the change.'],
      submit: ['Submission unconfirmed', 'Check the record or receipt before submitting again.']
    };
    const diagnostic = j => j.state !== 'uncertain' &&
      (j.purpose === 'test' || j.purpose === 'check' || j.kind === 'suite');
    const action = j => j.state === 'uncertain' && Object.hasOwn(ACTIONS, j.purpose) ? ACTIONS[j.purpose] : null;
    const NOTES = {
      uncertain: 'The action may have gone through. Check the receipt before trying again.',
      interrupted: 'This task stopped before it finished. Continue in the conversation. THEO picks up only from a safe point.'
    };
    const pending = new Map();   // id -> token of the cancel in flight
    const messages = new Map();  // id -> { text, state }: the outcome of the last cancel, until the job moves on
    const overlay = new Map();   // id -> { raw, at }: the PC's reply to a cancel, until a snapshot catches up
    const lastState = new Map(); // id -> state last seen
    const collapsed = new Set(); // conversations whose progress the owner hid
    const dismissed = new Set(readDismissed());
    let overlayDevice = '', threadId = '', timer = null, lastSpeedKey = '';

    function readDismissed() {
      try {
        const ids = JSON.parse(sessionStorage.getItem(DISMISSED_KEY) || '[]');
        return Array.isArray(ids) ? ids.filter(id => typeof id === 'string').slice(-100) : [];
      } catch {
        return [];
      }
    }

    // The Hub sends short safe text. Anything shaped like an address or a local path is dropped here too.
    const clean = (text, max) => String(text ?? '')
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link removed]')
      .replace(/(?:\b[a-z]:[\\/]|\\\\|\/(?:Users|home|tmp|var|private)\/)\S*/gi, '[path removed]')
      .replace(/\s+/g, ' ').trim().slice(0, max);
    const time = v => Number.isSafeInteger(v) && v > 0 ? v : 0;
    const span = ms => {
      const minutes = Math.floor(Math.max(0, ms) / 60000);
      return !minutes ? 'less than a minute' : minutes < 60 ? minutes + ' min' :
        Math.floor(minutes / 60) + ' hr ' + minutes % 60 + ' min';
    };

    function read(now) {
      const bw = S.appState?.browserWork;
      if (!bw || typeof bw.deviceId !== 'string' || !bw.deviceId || !Array.isArray(bw.jobs)) return null;
      if (overlayDevice !== bw.deviceId) {
        overlay.clear();
        overlayDevice = bw.deviceId;
      }
      const offline = bw.offline === true || navigator.onLine === false || isRowHostOffline({ deviceId: bw.deviceId });
      const jobs = [], seen = new Map();
      const add = raw => {
        if (!raw || typeof raw.id !== 'string' || !raw.id || raw.id.length > 120) return;
        const known = seen.get(raw.id);
        // Two rows with one ID cannot be told apart, so neither can be cancelled.
        if (known) return void (known.ambiguous = true);
        const state = Object.hasOwn(STATES, raw.state) ? raw.state : '';
        const active = ACTIVE.has(state);
        const updatedAt = time(raw.updatedAt);
        const skew = active && updatedAt - now > STALE_MS;
        const job = {
          id: raw.id, deviceId: bw.deviceId, threadId: typeof raw.threadId === 'string' ? raw.threadId : '',
          purpose: typeof raw.purpose === 'string' ? raw.purpose : '',
          resolved: raw.resolved === true && raw.purpose === 'test' && ['failed', 'interrupted'].includes(state),
          kind: Object.hasOwn(KINDS, raw.kind) ? raw.kind : '', state,
          reason: state === 'uncertain' && raw.reason === 'Check the receipt before retrying' ? '' : clean(raw.reason, 160),
          updatedAt, startedAt: time(raw.startedAt), cancellable: raw.cancellable === true, ambiguous: false,
          active, terminal: Boolean(state) && !active, skew, age: now - updatedAt,
          stale: active && (!updatedAt || now - updatedAt > STALE_MS || skew), offline: active && offline
        };
        seen.set(job.id, job);
        jobs.push(job);
      };
      for (const raw of bw.jobs.slice(0, 60)) {
        const over = raw && typeof raw.id === 'string' ? overlay.get(raw.id) : null;
        if (over && time(raw.updatedAt) >= time(over.raw.updatedAt)) overlay.delete(raw.id);
        add(over && overlay.has(raw.id) ? over.raw : raw);
      }
      for (const [id, over] of overlay) {
        if (seen.has(id)) continue;
        if (now - over.at > STALE_MS) overlay.delete(id);
        else add(over.raw);
      }
      return { deviceId: bw.deviceId, offline, jobs };
    }

    // Surface new problems even if the owner hid earlier progress.
    function snapshot(now = Date.now()) {
      const data = read(now);
      const ids = new Set();
      for (const job of data?.jobs || []) {
        ids.add(job.id);
        const status = job.stale ? 'stale' : job.state;
        if (attention(job) && lastState.get(job.id) !== status && job.threadId) {
          collapsed.delete(job.threadId);
        }
        lastState.set(job.id, status);
        if (messages.has(job.id) && messages.get(job.id).state !== job.state) messages.delete(job.id);
      }
      for (const id of lastState.keys()) if (!ids.has(id)) lastState.delete(id);
      for (const id of messages.keys()) if (!ids.has(id)) messages.delete(id);
      // PWA Speed repeats the live counts. Redraw an open panel when they change, also by the clock.
      const key = speedKey(data);
      if (key !== lastSpeedKey) {
        lastSpeedKey = key;
        queueMicrotask(() => S.pwaAudit?.repaint());
      }
      // Whichever surface drew, wake when the next row goes stale, and at least every 30 s while a task is
      // active so the minutes stay true. Nothing runs in a hidden tab.
      clearTimeout(timer);
      timer = null;
      let wait = overlay.size ? STALE_MS : Infinity;
      for (const job of data?.jobs || []) {
        if (job.active) wait = Math.min(wait, STALE_MS, job.stale ? STALE_MS : job.updatedAt + STALE_MS - now + 50);
      }
      if (wait < Infinity && !document.hidden) timer = setTimeout(paint, Math.max(250, wait));
      return data;
    }

    const liveJobs = data => !data || data.offline ? [] : data.jobs.filter(j => j.active && !j.stale);
    const speedKey = data => liveJobs(data).length ? data.deviceId + ' ' + countsText(liveJobs(data)) : '';

    const attention = job => job.state === 'uncertain' || (!diagnostic(job) && (job.stale || !job.state));
    const tone = job => attention(job) ? 'is-attention' : job.offline ? 'is-quiet' :
      job.active ? job.state === 'queued' ? 'is-waiting' : 'is-live' : job.state === 'completed' ? 'is-done' : '';
    const chip = job => job.resolved ? 'Resolved by a later pass' :
      diagnostic(job) && job.state === 'failed' ? (job.purpose === 'check' ? 'Check failed' : 'Test failed') :
      diagnostic(job) && job.state === 'completed' ? 'Passed' :
      job.stale ? 'Stale' : !job.state ? 'Status unknown' :
      (job.offline ? 'Last known · ' : '') + STATES[job.state];
    const rank = job => attention(job) ? 0 : job.active ? job.state === 'queued' ? 2 : 1 : 3;
    const order = (a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt;

    function countsText(jobs) {
      const n = { working: 0, waiting: 0, attention: 0, finished: 0 };
      for (const job of jobs) {
        n[attention(job) ? 'attention' : job.state === 'queued' ? 'waiting' : job.active ? 'working' : 'finished']++;
      }
      return [n.working && n.working + ' working', n.waiting && n.waiting + ' waiting',
        n.attention && n.attention + (n.attention === 1 ? ' needs attention' : ' need attention'),
        n.finished && n.finished + ' finished'].filter(Boolean).join(' · ');
    }

    // Measured from the PC's own times. A quiet or disconnected PC never advances the clock.
    function timeText(job, now) {
      if (job.skew) return 'This device and the PC disagree on the time';
      if (!job.active) return job.updatedAt && job.age >= 0 ? 'Updated ' + (job.age < 60000 ? 'just now' : span(job.age) + ' ago') : '';
      const end = job.stale ? job.updatedAt : now;
      const ran = job.startedAt && job.startedAt <= end ? span(end - job.startedAt) : '';
      const queued = job.state === 'queued';
      if (!job.stale) return ran ? (queued ? 'Waiting ' : 'Running ') + ran : '';
      if (!job.updatedAt) return 'No update time from the PC';
      return ['No update for ' + (job.age < 60000 ? 'over 30 seconds' : span(job.age)),
        ran && (queued ? 'Waited ' : 'Ran ') + ran + ' before that'].filter(Boolean).join(' · ');
    }

    // Cancel needs a live path to the PC that owns the job and a fresh, unambiguous row.
    function canCancel(job) {
      return typeof S.requestBrowserWork === 'function' && job.active && job.cancellable && !job.stale &&
        !job.offline && !job.ambiguous && !pending.has(job.id);
    }

    const sessionOf = id => id ? (S.appState?.rows || []).find(r => r && r.id === id && !r.draft) || null : null;

    function button(act, text, id, { off = false, danger = false, label = '' } = {}) {
      return `<button type="button" class="bw-btn${danger ? ' is-danger' : ''}" data-dp-key="bw-${act}-${esc(id)}"
        data-bw-act="${act}" data-bw-id="${esc(id)}"${label ? ` aria-label="${esc(label)}"` : ''}${
        off ? ' aria-disabled="true"' : ''}>${esc(text)}</button>`;
    }

    function jobHtml(job, now, where, single = false) {
      const kind = action(job)?.[0] || (job.purpose === 'test' ? 'Automated test' :
        job.purpose === 'check' ? 'Page check' : KINDS[job.kind] || 'Browser task');
      const session = where === 'thread' ? null : sessionOf(job.threadId);
      const owner = where === 'thread' ? '' : session ? String(session.title || 'Untitled session').slice(0, 60) :
        job.threadId ? 'Conversation not listed here' : 'Independent task';
      const wired = typeof S.requestBrowserWork === 'function';
      const busy = pending.has(job.id);
      const notes = [
        job.skew ? 'Controls are paused until the times agree.' :
          job.stale ? 'The PC has not reported on this task for over 30 seconds. Controls are paused until it does.' :
          job.offline ? 'The PC is offline. This is the last status it sent.' : '',
        action(job)?.[1] || (!job.resolved && NOTES[job.state]),
        job.active && wired && !job.cancellable && job.state !== 'cleaning' ? 'This step cannot be cancelled.' : '',
        job.ambiguous ? 'The PC listed this task twice. Controls are paused.' : '',
        messages.get(job.id)?.text
      ].filter(Boolean);
      const meta = timeText(job, now);
      const actions = where === 'inspector' ? '' : [
        job.active && wired && job.cancellable ? button('cancel', busy ? 'Cancelling…' : 'Cancel task', job.id,
          { off: !canCancel(job), danger: true, label: (busy ? 'Cancelling… ' : 'Cancel task: ') + kind }) : '',
        single && job.active ? button('keep', 'Hide progress', job.threadId) : '',
        session ? `<button type="button" class="bw-btn" data-dp-key="bw-open-${esc(job.id)}" data-open-chat="${esc(session.id)}">Open conversation</button>` : '',
        job.terminal && !(single && job.state === 'completed') ? button('dismiss', 'Dismiss', job.id, { label: 'Dismiss: ' + kind + ' ' + STATES[job.state].toLowerCase() }) : ''
      ].join('');
      return `<div class="bw-job ${tone(job)}" data-dp-key="bw-job-${esc(job.id)}" data-bw-job="${esc(job.id)}"
          data-bw-state="${esc(job.stale ? 'stale' : job.state || 'unknown')}">
        ${single ? '' : `<div class="bw-job-head"><strong>${esc(kind)}</strong><span class="bw-chip" role="status">${esc(chip(job))}</span></div>`}
        ${owner ? `<div class="bw-job-owner">${esc(owner)}</div>` : ''}
        ${job.reason ? `<div class="bw-job-reason">${esc(job.reason)}</div>` : ''}
        ${meta ? `<div class="bw-job-meta tabular">${esc(meta)}</div>` : ''}
        <div class="bw-job-notes" role="status">${notes.map(n => `<div>${esc(n)}</div>`).join('')}</div>
        ${actions ? `<div class="bw-actions">${actions}</div>` : ''}
      </div>`;
    }

    // The conversation that asked sees one row it can open or fold. Folding hides progress and stops nothing.
    function threadHtml(id, now) {
      const data = snapshot(now);
      const jobs = data ? data.jobs.filter(j => j.threadId === id && !dismissed.has(j.id) &&
        !diagnostic(j) && !['failed', 'interrupted'].includes(j.state)).sort(order) : [];
      if (!jobs.length) return '';
      const first = jobs[0];
      const single = jobs.length === 1;
      const done = jobs.every(j => j.state === 'completed');
      const titles = { signed: 'Signed-in browser', public: 'Public page check', suite: 'Browser tests' };
      const title = single ? action(first)?.[0] || titles[first.kind] || 'Browser task' : 'Browser work';
      const lead = single ? chip(first) : countsText(jobs);
      const hint = single && first.kind === 'signed'
        ? 'THEO uses a separate signed-in browser. Your tabs stay untouched.'
        : 'THEO works in a separate browser. Your tabs stay untouched.';
      // A reader can expand a completed result. DOM patch preserves that choice on refresh.
      if (done) collapsed.delete(id);
      const open = !done && !collapsed.has(id);
      const clear = single && done;
      return `<details class="bw-thread ${tone(first)}${clear ? ' bw-clearable' : ''}" data-dp-key="bw-thread-${esc(id)}" data-bw-thread="${esc(id)}"
          data-rendered-open="${open ? 1 : 0}"${open ? ' open' : ''}>
        <summary>
          <svg class="bw-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            ${done ? '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>' :
              '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M2 9h20M6 6.5h.1M9 6.5h.1"/>'}
          </svg>
          <span class="bw-sum-title">${esc(title)}</span>
          <span class="bw-sum-text" role="status">${esc(lead)}</span>
          ${single && first.reason ? `<span class="bw-preview">${esc(first.reason)}</span>` : ''}
        </summary>
        <div class="bw-list">${jobs.map(j => jobHtml(j, now, 'thread', single)).join('')}</div>
        <div class="bw-actions bw-keep">${!single && jobs.some(j => j.active) ? button('keep', 'Hide progress', id) : ''}
          <span class="bw-hint">${hint}</span></div>
      </details>${clear ? button('dismiss', '\u00d7', first.id, { label: 'Dismiss completed task' }) : ''}`;
    }

    function inspectorHtml(id) {
      if (!id) return '';
      const now = Date.now();
      const jobs = (snapshot(now)?.jobs || []).filter(j => j.threadId === id && j.terminal &&
        (diagnostic(j) || ['failed', 'interrupted'].includes(j.state))).sort(order);
      if (!jobs.length) return '';
      return `<section class="bw-activity" aria-label="Browser checks">
        <div class="bw-activity-head"><strong>Browser checks</strong></div>
        <div class="bw-list">${jobs.map(j => jobHtml(j, now, 'inspector')).join('')}</div></section>`;
    }

    // Every browser task of the paired PC, beside the release line and PWA Speed.
    function activityHtml(where) {
      const now = Date.now();
      const data = snapshot(now);
      const jobs = data ? data.jobs.filter(j => !dismissed.has(j.id) && !j.resolved &&
        !(diagnostic(j) && j.terminal && j.threadId)).sort(order) : [];
      if (!jobs.length) return '';
      const shown = jobs.slice(0, 8);
      const devices = typeof S.getUnifiedFleetDevices === 'function' ? S.getUnifiedFleetDevices() : [];
      const pc = devices.length > 1 ? devices.find(d => d?.id === data.deviceId)?.name : '';
      const pulse = where === 'pulse';
      return `<section class="${pulse ? 'pwa-ready-card ' : ''}bw-activity" id="${pulse ? 'pulse' : 'ide'}-browser-work"
          aria-label="Browser work">
        <div class="bw-activity-head"><strong>Browser work${pc ? ' · ' + esc(String(pc).slice(0, 40)) : ''}</strong>
          <span class="tabular">${esc(countsText(jobs))}</span></div>
        <div class="bw-list">${shown.map(j => jobHtml(j, now, where)).join('')}</div>
        ${jobs.length > shown.length ? `<div class="bw-hint">${jobs.length - shown.length} more not shown</div>` : ''}
      </section>`;
    }

    // One line in PWA Speed, so the same counts show where the scan waits. No controls: Speed keeps its own.
    function speedLine(deviceId) {
      const data = snapshot();
      const jobs = data?.deviceId === deviceId ? liveJobs(data) : [];
      return jobs.length ? `<p data-dp-key="browser-work">Browser work on this PC · ${esc(countsText(jobs))}</p>` : '';
    }

    function paintThread() {
      let el = document.getElementById('chat-browser-work');
      if (!el) {
        // Made on first use: a PC that sends no browser work leaves the composer dock as it was.
        const anchor = threadId && threadHtml(threadId, Date.now()) ? document.getElementById('chat-wait-watch') : null;
        if (!anchor) return;
        el = document.createElement('div');
        el.id = 'chat-browser-work';
        el.hidden = true;
        anchor.after(el);
      }
      S.domPatch.runWhenPointerFree(el, 'browser-work-thread', () => {
        const html = threadId ? threadHtml(threadId, Date.now()) : '';
        S.domPatch.setHtml(el, html);
        el.hidden = !html;
      });
    }

    function renderThread(row, isNewDraft) {
      threadId = isNewDraft || !row?.id || row.id === '__new__' ? '' : String(row.id);
      paintThread();
    }

    function paint() {
      paintThread();
      S.renderIdeReleaseLine?.();
      const card = document.getElementById('pulse-browser-work');
      if (S.prefs?.activeTab === 'pulse') {
        const html = activityHtml('pulse');
        if (!card) {
          if (html) S.renderPulseView?.();
        } else {
          S.domPatch.runWhenPointerFree(card, 'browser-work-pulse', () => {
            if (html) S.domPatch.setOuterHtml(card, html);
            else card.remove();
          });
        }
      }
      snapshot();
    }

    async function cancel(id) {
      const job = snapshot()?.jobs.find(j => j.id === id);
      if (!job || !canCancel(job)) return paint();
      const token = {};
      pending.set(id, token);
      messages.delete(id);
      paint();
      let text = '';
      try {
        const reply = await Promise.race([
          S.requestBrowserWork(job.deviceId, { action: 'cancel', id }),
          new Promise((_, reject) => setTimeout(reject, 20000, Error('No reply')))
        ]);
        if (pending.get(id) !== token) return;
        if (!reply || reply.deviceId !== job.deviceId || typeof reply.ok !== 'boolean') throw Error('Unconfirmed');
        const next = reply.browserWork;
        if (next?.deviceId === job.deviceId && Array.isArray(next.jobs)) {
          const at = Date.now();
          for (const raw of next.jobs) if (raw && typeof raw.id === 'string') overlay.set(raw.id, { raw, at });
        }
        const now = snapshot()?.jobs.find(j => j.id === id);
        text = !reply.ok ? 'Not cancelled. ' + (clean(reply.error, 120) || 'The PC declined the request.') :
          now?.active ? 'Cancel requested. Waiting for the PC to stop the task.' : '';
      } catch {
        // No reply says nothing about whether the PC acted. The same ID can be cancelled again by hand.
        text = 'No confirmation from the PC. Check the status here before trying again.';
      } finally {
        if (pending.get(id) === token) {
          pending.delete(id);
          const now = snapshot()?.jobs.find(j => j.id === id);
          if (text && now) messages.set(id, { text, state: now.state });
          paint();
        }
      }
    }

    // The pressed button is gone after the redraw. Keep focus in the same block, and for a keyboard press
    // with nothing left there, on the control beside it (a tap must not open the phone keyboard).
    function refocus(home, fallbacks, byKeyboard) {
      const next = home?.isConnected && !home.hidden ? home.querySelector('summary, button') : null;
      const target = next || (byKeyboard ? fallbacks.map(sel => document.querySelector(sel)).find(el => el && el.offsetWidth) : null);
      target?.focus({ preventScroll: true });
    }

    document.addEventListener('click', e => {
      const fold = e.target.closest?.('details.bw-thread > summary');
      if (fold && !fold.parentElement.classList.contains('is-done')) {
        // The browser toggles the row after this handler: record where it is going.
        const row = fold.parentElement;
        if (row.open) collapsed.add(row.dataset.bwThread);
        else collapsed.delete(row.dataset.bwThread);
        return;
      }
      const btn = e.target.closest?.('[data-bw-act]');
      if (!btn || btn.getAttribute('aria-disabled') === 'true' || S.isPinLocked?.()) return;
      const { bwAct: act, bwId: id } = btn.dataset;
      const home = btn.closest('#chat-browser-work, .bw-activity');
      if (act === 'cancel') return void cancel(id);
      if (act === 'keep') {
        collapsed.add(id);
      } else if (act === 'dismiss') {
        dismissed.add(id);
        try {
          sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissed].slice(-100)));
        } catch {}
      } else return;
      paint();
      refocus(home, home?.id === 'chat-browser-work' ? ['#composer-input'] :
        ['#ide-pwa-speed .speed-button', '#pulse-release-line-card .speed-button'], e.detail === 0);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && S.appState?.browserWork) paint();
    });

    function currentJob(id) {
      return read(Date.now())?.jobs.find(j => j.threadId === id && j.active && !j.ambiguous);
    }
    return { renderThread, activityHtml, inspectorHtml, speedLine, currentJob };
  }
  S.browserWork = createBrowserWorkView();

  // Wave 2 Release Continuity (v1 frozen contract):
  // row.releaseContinuity = { token, state, observedAt, nextAt, reason, noticeId?, version? }
  // States: waiting | checking | retry | queued | releasing | verifying | verified | blocked | cancelled.
  // Non-terminal evidence > 120s is stale and displaces "running". Terminal notices (verified, blocked, cancelled)
  // persist in the sidebar and original thread while idle and across reconnects without starting a model turn.
  function createReleaseContinuityView() {
    const esc = S.esc;
    const STALE_MS = 120000;
    const REFRESH_MS = 15000;
    const STATE_LABELS = {
      waiting: 'Waiting',
      checking: 'Checking',
      retry: 'Retry scheduled',
      queued: 'Queued',
      releasing: 'Releasing',
      verifying: 'Verifying',
      verified: 'Verified',
      blocked: 'Blocked',
      cancelled: 'Cancelled'
    };
    const TERMINAL = new Set(['verified', 'blocked', 'cancelled']);
    const ACTIVE_WORK = new Set(['checking', 'releasing', 'verifying']);
    const seenByRowKey = new Map();
    const lastEffectiveByRowId = new Map();
    let activeThreadId = '';
    let timer = null;

    function fallbackClean(text, max = 160) {
      if (typeof S.sanitizeReleaseContinuityText === 'function') {
        return S.sanitizeReleaseContinuityText(text, max);
      }
      return String(text ?? '')
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link removed]')
        .replace(/(?:\b[a-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home|tmp|var|private|etc|opt|mnt|root|srv)\/)\S*/gi, '[path removed]')
        .replace(/(?:\.\.?[\\/]\S+|\b[\w.-]+(?:[\\/][\w.-]+)+\.(?:py|js|cjs|mjs|json|txt|md|log|ps1|cmd|sh|exe|html|css)\b)/gi, '[path removed]')
        .replace(/(?:^|\s)(?:--[a-zA-Z0-9][\w-]*(?:=\S+)?|-[uU]\b)/g, ' [arg removed]')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
    }

    function fallbackNormalize(raw) {
      if (typeof S.normalizeReleaseContinuity === 'function') {
        return S.normalizeReleaseContinuity(raw);
      }
      if (raw === undefined) return undefined;
      if (raw === null) return null;
      if (typeof raw !== 'object' || Array.isArray(raw)) {
        return { token: '', state: 'unknown', rawState: '', known: false, terminal: false, observedAt: 0, nextAt: 0, reason: '' };
      }
      const rawToken = typeof raw.token === 'string' ? fallbackClean(raw.token, 120) : '';
      const token = /\[(?:link|path|arg) removed\]/.test(rawToken) ? '' : rawToken;
      const rawState = typeof raw.state === 'string' ? raw.state.trim().toLowerCase() : '';
      const known = Object.hasOwn(STATE_LABELS, rawState);
      const state = known ? rawState : 'unknown';
      const terminal = TERMINAL.has(state);
      const toMs = (v) => {
        const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) || Date.parse(v) : 0;
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
      };
      const observedAt = toMs(raw.observedAt);
      const nextAt = toMs(raw.nextAt);
      const reason = fallbackClean(raw.reason, 160);
      const verRaw = typeof raw.version === 'string' ? fallbackClean(raw.version, 40) : '';
      const version = verRaw && !/\[(?:link|path|arg) removed\]/.test(verRaw) && /^[vV]?[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/.test(verRaw) ? verRaw : '';
      const rawNotice = typeof raw.noticeId === 'string' ? fallbackClean(raw.noticeId, 160) : '';
      const noticeId = rawNotice && !/\[(?:link|path|arg) removed\]/.test(rawNotice) ? rawNotice : terminal && token ? `${token}:${state}` : '';
      return { token, state, rawState: rawState.slice(0, 40), known, terminal, observedAt, nextAt, reason, ...(noticeId ? { noticeId } : {}), ...(version ? { version } : {}) };
    }

    function reconcileRowRc(row) {
      if (!row || !row.id || row.isLinkedDraft || row.id === '__new__') return null;
      const key = `${row.deviceId || ''}\0${row.id}`;
      if (row.releaseContinuity === undefined || row.releaseContinuity === null) {
        seenByRowKey.delete(key);
        return null;
      }
      const next = fallbackNormalize(row.releaseContinuity);
      if (!next) return null;
      const prev = seenByRowKey.get(key);
      let chosen = next;
      if (prev) {
        if (typeof S.pickWinningReleaseContinuity === 'function') {
          chosen = S.pickWinningReleaseContinuity(prev, next) || next;
        } else if (prev.token && prev.token === next.token) {
          if (prev.terminal && !next.terminal) chosen = prev;
          else if (prev.observedAt > 0 && next.observedAt > 0 && next.observedAt < prev.observedAt && next.known) chosen = prev;
        }
      }
      seenByRowKey.set(key, chosen);
      if (seenByRowKey.size > 600) {
        const firstKey = seenByRowKey.keys().next().value;
        if (firstKey !== undefined) seenByRowKey.delete(firstKey);
      }
      return chosen;
    }

    function fmtAge(ms) {
      const clamped = Math.max(0, ms);
      if (clamped < 5000) return 'just now';
      if (clamped < 60000) return `${Math.floor(clamped / 1000)}s ago`;
      const mins = Math.floor(clamped / 60000);
      if (mins < 60) return `${mins}m ago`;
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      return rem ? `${hrs}h ${rem}m ago` : `${hrs}h ago`;
    }

    function fmtSpan(ms) {
      const clamped = Math.max(0, ms);
      if (clamped < 60000) return `${Math.max(1, Math.floor(clamped / 1000))}s`;
      const mins = Math.floor(clamped / 60000);
      if (mins < 60) return `${mins}m`;
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
    }

    function fmtUntil(ms) {
      if (ms <= 0) return 'due now';
      if (ms < 60000) return `in ${Math.max(1, Math.ceil(ms / 1000))}s`;
      const mins = Math.ceil(ms / 60000);
      if (mins < 60) return `in ${mins}m`;
      const hrs = Math.floor(mins / 60);
      const rem = mins % 60;
      return rem ? `in ${hrs}h ${rem}m` : `in ${hrs}h`;
    }

    function isOfflineForRow(row) {
      const navOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      return Boolean(navOffline || S.isSurfaceOffline?.() || isRowHostOffline?.(row));
    }

    function evaluate(row, now = Date.now()) {
      const rc = reconcileRowRc(row);
      if (!rc) return null;
      const offline = isOfflineForRow(row);
      const unknown = !rc.known;
      const terminal = rc.terminal;
      const skew = !terminal && !unknown && rc.observedAt > 0 && rc.observedAt - now > STALE_MS;
      const missingTime = !terminal && !unknown && !(rc.observedAt > 0);
      const expired = !terminal && !unknown && rc.observedAt > 0 && now - rc.observedAt > STALE_MS;
      const stale = !terminal && !unknown && (missingTime || expired || skew);
      const stageLabel = unknown ? 'Status unknown' : STATE_LABELS[rc.state];
      const effectiveState = unknown ? 'unknown' : stale ? 'stale' : offline && !terminal ? `offline:${rc.state}` : rc.state;

      const badgeText = unknown
        ? 'Status unknown'
        : stale
          ? `Stale · ${stageLabel}`
          : offline && !terminal
            ? `Offline · ${stageLabel}`
            : stageLabel;

      const pillText =
        rc.state === 'verified' && rc.version
          ? `Verified · ${rc.version}`
          : badgeText;

      const verifiedText = skew
        ? 'Clock mismatch'
        : !(rc.observedAt > 0)
          ? 'Last check unknown'
          : `Last verified ${fmtAge(now - rc.observedAt)}`;

      let nextText = '';
      if (offline && !terminal) {
        nextText = 'Reconnect host to refresh release status';
      } else if (unknown) {
        nextText = 'Check host release status before retrying';
      } else if (stale) {
        nextText =
          rc.nextAt > now
            ? `Supervisor check ${fmtUntil(rc.nextAt - now)}`
            : 'Host check overdue — awaiting reconciliation';
      } else {
        const checkSuffix = rc.nextAt > 0 ? ` (check ${fmtUntil(rc.nextAt - now)})` : '';
        switch (rc.state) {
          case 'waiting':
            nextText = `Host will recheck availability${checkSuffix}`;
            break;
          case 'checking':
            nextText = `Preflight checks in progress${checkSuffix}`;
            break;
          case 'retry':
            nextText =
              rc.nextAt > 0
                ? rc.nextAt > now
                  ? `Automatic retry ${fmtUntil(rc.nextAt - now)}`
                  : 'Automatic retry due now'
                : 'Automatic retry scheduled';
            break;
          case 'queued':
            nextText = `Queued in release line${checkSuffix}`;
            break;
          case 'releasing':
            nextText = `Deploying and syncing release${checkSuffix}`;
            break;
          case 'verifying':
            nextText = `Verifying live deployment${checkSuffix}`;
            break;
          case 'verified':
            nextText = 'Release complete — no action needed';
            break;
          case 'blocked':
            nextText = 'Review the existing request before retrying';
            break;
          case 'cancelled':
            nextText = 'Cancelled — start a new release if needed';
            break;
          default:
            nextText = 'Check host release status';
        }
      }

      const correctionText = unknown
        ? 'Unrecognized release status from host. Live status paused until valid evidence arrives.'
        : skew
          ? 'Host and device clocks disagree by over 2m. Live status paused until clocks agree.'
          : stale && missingTime
            ? `Missing verification timestamp after ${stageLabel}. Live status paused until host reconciles.`
            : stale
              ? `No supervisor update for ${fmtSpan(now - rc.observedAt)} after ${stageLabel}. Live status paused until host reconciles.`
              : offline && !terminal
                ? 'Host is offline. Showing last received release status.'
                : '';

      const tone =
        rc.state === 'blocked'
          ? 'is-blocked'
          : stale || unknown
            ? 'is-attention'
            : rc.state === 'verified'
              ? 'is-verified'
              : rc.state === 'cancelled'
                ? 'is-cancelled'
                : offline && !terminal
                  ? 'is-offline'
                  : ACTIVE_WORK.has(rc.state)
                    ? 'is-active'
                    : 'is-waiting';

      const pillCls =
        rc.state === 'blocked'
          ? 'rel-left'
          : stale || unknown
            ? 'rel-stale'
            : rc.state === 'verified'
              ? 'rel-live'
              : offline && !terminal
                ? ''
                : ACTIVE_WORK.has(rc.state)
                  ? 'rel-now'
                  : rc.state === 'cancelled'
                    ? ''
                    : 'rel-next';

      const iconKind =
        rc.state === 'blocked'
          ? 'blocked'
          : stale || unknown
            ? 'alert'
            : rc.state === 'verified'
              ? 'verified'
              : rc.state === 'cancelled'
                ? 'cancelled'
                : ACTIVE_WORK.has(rc.state) && !offline
                  ? 'active'
                  : 'clock';

      const tip = [badgeText, rc.version || '', rc.reason || '', correctionText || '', verifiedText, nextText]
        .filter(Boolean)
        .join(' · ');
      const noticeId = rc.noticeId || (terminal && rc.token ? `${rc.token}:${rc.state}` : '');
      const sig = `${effectiveState}|${pillText}|${rc.reason}|${rc.version || ''}|${noticeId}|${verifiedText}|${nextText}`;

      return {
        token: rc.token,
        state: rc.state,
        effectiveState,
        known: rc.known,
        unknown,
        terminal,
        stale,
        skew,
        offline,
        observedAt: rc.observedAt,
        nextAt: rc.nextAt,
        reason: rc.reason,
        version: rc.version || '',
        noticeId,
        stageLabel,
        badgeText,
        pillText,
        verifiedText,
        nextText,
        correctionText,
        tone,
        pillCls,
        iconKind,
        tip,
        sig
      };
    }

    function iconSvg(kind) {
      if (kind === 'verified') {
        return '<svg class="rc-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="m5.3 8.2 1.9 1.9 3.6-3.8"/></svg>';
      }
      if (kind === 'blocked') {
        return '<svg class="rc-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="m5.7 5.7 4.6 4.6M10.3 5.7l-4.6 4.6"/></svg>';
      }
      if (kind === 'alert') {
        return '<svg class="rc-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2 1.6 13.4h12.8L8 2.2Z"/><path d="M8 6.2v3.4M8 11.7h.01"/></svg>';
      }
      if (kind === 'cancelled') {
        return '<svg class="rc-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="m3.7 12.3 8.6-8.6"/></svg>';
      }
      if (kind === 'active') {
        return '<svg class="rc-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.2v3M8 10.8v3M2.2 8h3M10.8 8h3"/><circle cx="8" cy="8" r="2.2"/></svg>';
      }
      return '<svg class="rc-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.5v3.7l2.5 1.6"/></svg>';
    }

    function pillHtml(viewOrRow, now = Date.now()) {
      const v = viewOrRow && viewOrRow.sig ? viewOrRow : evaluate(viewOrRow, now);
      if (!v) return '';
      scheduleTimer(now);
      const cls = ['ide-row-pill', 'rel-pill', 'rc-pill', 'rel-word', 'tabular', v.pillCls].filter(Boolean).join(' ');
      return `<span class="${cls}" data-rc-pill="1" data-rc-state="${esc(v.effectiveState)}"${v.token ? ` data-rc-token="${esc(v.token)}"` : ''}${v.noticeId ? ` data-rc-notice-id="${esc(v.noticeId)}"` : ''} data-micro-tip="${esc(v.tip)}" aria-label="${esc(`Release: ${v.tip}`)}">${iconSvg(v.iconKind)}<span>${esc(v.pillText)}</span></span>`;
    }

    function noticeHtml(row, now = Date.now()) {
      const v = evaluate(row, now);
      if (!v) return '';
      const bodyParts = [v.correctionText, v.reason].filter(Boolean);
      return `<div class="rc-notice ${v.tone}" data-dp-key="rc-notice-${esc(row.id)}" data-rc-state="${esc(v.effectiveState)}"${v.token ? ` data-rc-token="${esc(v.token)}"` : ''}${v.noticeId ? ` data-rc-notice-id="${esc(v.noticeId)}"` : ''}>
        <div class="rc-head">
          ${iconSvg(v.iconKind)}
          <strong class="rc-title">Release</strong>
          <span class="rc-badge">${esc(v.badgeText)}</span>
          ${v.version ? `<span class="rc-ver tabular">${esc(v.version)}</span>` : ''}
        </div>
        ${bodyParts.length ? `<div class="rc-body">${bodyParts.map((p) => `<div>${esc(p)}</div>`).join('')}</div>` : ''}
        <div class="rc-meta tabular">
          <span class="rc-verified-at">${esc(v.verifiedText)}</span>
          <span class="rc-next">${esc(v.nextText)}</span>
        </div>
      </div>`;
    }

    function isDisplacingRunning(row, detail = null, liveStream = null, now = Date.now()) {
      if (!row || row.releaseContinuity == null) return false;
      const v = evaluate(row, now);
      if (!v) return false;
      // A later conversation turn has its own lifetime. Its Stop button must
      // not depend on the health of a previous release.
      if (row.status === 'working' && row.runStartedAt && !v.offline) return false;
      const live = liveStream || S.liveStreamsByThreadId?.get?.(row.id);
      const hasNewerLive = Boolean(
        live &&
          live.status === 'working' &&
          !(Number(live.pendingPermissionCount || 0) > 0) &&
          now - Number(live.receivedAt || 0) < 45000 &&
          (!v.terminal || Number(live.receivedAt || 0) > (v.observedAt || 0) + 1000)
      );
      if (hasNewerLive) return false;
      const msgs = (detail || S.threadsCache?.[row.id])?.messages;
      const lastMsg = Array.isArray(msgs) && msgs.length ? msgs[msgs.length - 1] : null;
      const hasNewerOptimistic = Boolean(
        lastMsg?.optimistic &&
          now - Number(lastMsg.optimisticAt || 0) < 90000 &&
          Number(lastMsg.optimisticAt || 0) > (v.observedAt || 0) + 500
      );
      if (hasNewerOptimistic) return false;
      return true;
    }

    function findRow(id) {
      if (!id) return null;
      return (S.appState?.rows || []).find((r) => r && r.id === id && !r.draft) || null;
    }

    function scheduleTimer(now = Date.now()) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (typeof document !== 'undefined' && document.hidden) return;
      const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
      let wait = Infinity;
      for (const r of rows) {
        if (!r || r.archived || r.releaseContinuity == null) continue;
        const v = evaluate(r, now);
        if (!v) continue;
        lastEffectiveByRowId.set(r.id, v.effectiveState);
        if (v.terminal || v.unknown) continue;
        wait = Math.min(wait, REFRESH_MS);
        if (!v.stale && v.observedAt > 0) {
          wait = Math.min(wait, Math.max(40, v.observedAt + STALE_MS - now + 25));
        }
        if (v.nextAt > now) {
          wait = Math.min(wait, Math.max(40, v.nextAt - now + 25));
        }
      }
      if (wait < Infinity) {
        timer = setTimeout(onTick, Math.max(40, Math.min(wait, STALE_MS + 100)));
      }
    }

    function paintThread(now = Date.now()) {
      const row = activeThreadId ? findRow(activeThreadId) : null;
      const html = row ? noticeHtml(row, now) : '';
      let el = typeof document !== 'undefined' && document.getElementById ? document.getElementById('chat-release-continuity') : null;
      if (!el) {
        if (!html) {
          scheduleTimer(now);
          return;
        }
        const anchor = document.getElementById('chat-wait-watch');
        if (!anchor) return;
        el = document.createElement('div');
        el.id = 'chat-release-continuity';
        el.setAttribute('role', 'status');
        el.hidden = true;
        anchor.after(el);
      }
      S.domPatch.runWhenPointerFree(el, 'release-continuity-thread', () => {
        const freshRow = activeThreadId ? findRow(activeThreadId) : null;
        const freshHtml = freshRow ? noticeHtml(freshRow, Date.now()) : '';
        if (el._rcHtml !== freshHtml) {
          S.domPatch.setHtml(el, freshHtml);
          el._rcHtml = freshHtml;
        }
        el.hidden = !freshHtml;
      });
      scheduleTimer(now);
    }

    function renderThread(row, isNewDraft) {
      activeThreadId = isNewDraft || !row?.id || row.id === '__new__' ? '' : String(row.id);
      paintThread(Date.now());
    }

    function onTick() {
      timer = null;
      const now = Date.now();
      let anyFlipped = false;
      const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
      for (const r of rows) {
        if (!r || r.archived || r.releaseContinuity == null) continue;
        const prevEff = lastEffectiveByRowId.get(r.id);
        const v = evaluate(r, now);
        if (v && prevEff && prevEff !== v.effectiveState) {
          anyFlipped = true;
        }
      }
      paintThread(now);
      S.renderSessionsView?.();
      S.renderIdeSidebar?.();
      if (anyFlipped) {
        S.syncAndRenderEditorTabs?.();
        if (S.prefs?.activeTab === 'chat') S.renderChatView?.();
      }
      scheduleTimer(now);
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) onTick();
      });
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => onTick());
      window.addEventListener('offline', () => onTick());
    }

    return { evaluate, pillHtml, noticeHtml, isDisplacingRunning, renderThread, paint: onTick };
  }
  S.releaseContinuity = createReleaseContinuityView();

  function getReleaseContinuityView(row, now = Date.now()) {
    return S.releaseContinuity.evaluate(row, now);
  }

  function renderReleaseContinuityPillHtml(viewOrRow, now = Date.now()) {
    return S.releaseContinuity.pillHtml(viewOrRow, now);
  }

  function isReleaseContinuityDisplacingRunning(row, detail = null, liveStream = null, now = Date.now()) {
    return S.releaseContinuity.isDisplacingRunning(row, detail, liveStream, now);
  }

  // Private aggregate view. Keep results in this dialog only. Never put
  // them in appState, offline storage, exported traces or the notification log.
  function installResponsePanel(S) {
    const get = id => document.getElementById('response-'+id);
    const dialog = get('panel'), open = get('open');
    if (!dialog || !open) return;
    const host = get('host'), days = get('days'), filter = get('filter');
    const live = get('status'), body = get('body'), toggle = get('toggle'), clear = get('clear');
    const esc = S.esc;
    const ms = v => v == null ? '—' : v < 1000 ? Math.round(v)+' ms' : (v/1000).toFixed(2)+' s';
    const labels = {receipt:'Send to receipt',activity:'First activity',firstText:'Readable text arrives',
      admission:'Arrival to admission',engine:'Engine startup',thread:'Thread preparation',tools:'Tool startup',
      acceptance:'Submit to acceptance',recording:'Submit to recording',estimate:'Recording to model item¹',
      readable:'Model item to text',output:'Arrival to text',flush:'Text to forwarding',completion:'Arrival to completion'};
    const statuses = {insufficient:'Insufficient samples',pending:'Possible slowdown',warning:'Slowdown detected',
      healthy:'Within range',recovered:'Recovered',unavailable:'Comparison unavailable'};
    const missing = {hidden:'hidden tab',offscreen:'offscreen',unobserved:'unobserved',
      legacyOffscreen:'offscreen (unverified)',stale:'stale render',noText:'no text',failed:'failed',
      cancelled:'cancelled',pending:'pending',unavailable:'unavailable',reconnect:'reconnected'};
    const failureLabels = {refused:'refused',uncertain:'uncertain start',beforeOutput:'failed before text',
      afterOutput:'failed after text',unknown:'unknown failure'};
    let data, ticket = 0, confirming = false;
    function warn(n) {
      get('hint').textContent = n ? n+' slowdown'+(n===1?'':'s')+' detected · Review timings' :
        'Time to first readable text and slowdown warnings';
    }
    S.noteResponseWarnings = warn;
    function resetClear() { confirming=false; clear.textContent='Clear history'; }
    function render() {
      const g = data?.groups[Number(filter.value)];
      body.replaceChildren();
      if (!g) {
        body.textContent = data?.enabled ? 'Waiting for a real send on this PC. No test prompts are sent.' :
          'Collection is off. No saved timings.';
        return;
      }
      const p = g.stages.paint;
      const rows = Object.entries(labels).map(([key,label])=>{
        const s = g.stages[key];
        return '<tr><th scope="row">'+label+'</th><td>'+ms(s.median)+'</td><td>'+ms(s.p90)+'</td><td>'+s.n+'</td></tr>';
      }).join('');
      const hasFailureMap = Boolean(g.failures && typeof g.failures === 'object' && !Array.isArray(g.failures));
      const gaps = Object.entries(g.missing || {}).filter(([,n])=>Number(n)>0)
        .map(([key,n])=>Number(n)+' '+(!hasFailureMap && key === 'offscreen'
          ? missing.legacyOffscreen : missing[key]||'unavailable')).join(' · ');
      const failBreakdown = hasFailureMap
        ? Object.entries(failureLabels).filter(([k])=>Number(g.failures[k])>0)
            .map(([k,label])=>Number(g.failures[k])+' '+label).join(' · ')
        : '';
      const hubFailures = failBreakdown ||
        (!hasFailureMap && Number(g.failed)>0 ? Number(g.failed)+' failed (breakdown unavailable)' : '');
      const alertKey = statuses[g.alert] ? g.alert : 'unavailable';
      const windows = [[g.current,'Latest'],[g.prior,'Previous']].map(([w,title])=>
        '<p><b>'+title+' '+w.n+'</b> · '+ms(w.median)+' median · '+ms(w.p90)+' p90<br>'+esc(w.builds.join(', ')||'No build observed')+'</p>').join('');
      body.innerHTML = '<div class="response-heading"><b>Send to visible text</b><span data-alert="'+esc(alertKey)+'">'+
        esc(statuses[alertKey])+'</span></div><div class="response-values"><div>Median<strong>'+ms(p.median)+
        '</strong></div><div>90th percentile<strong>'+ms(p.p90)+'</strong></div></div>'+
        '<p>'+p.n+' of '+g.n+' sends measured · '+g.cancelled+' cancelled · '+g.reconnects+' reconnected</p>'+
        (hubFailures?'<p>Hub outcomes · '+esc(hubFailures)+'</p>':'')+
        (gaps?'<p>Missing paint · '+esc(gaps)+'</p>':'')+
        '<h3>Recent comparison</h3>'+windows+
        '<p>Client build / Hub revision. Warnings use up to 14 days. Two checks five sends apart must show at least 25% and 500 ms more than the preceding 30 sends.</p>'+
        '<details><summary>Stage timings</summary><table><thead><tr><th>Stage</th><th>Median</th><th>p90</th><th>Count</th></tr></thead><tbody>'+rows+
        '</tbody></table><p>¹ Estimate including engine, network and provider work. Tool startup can overlap other stages. A dash means unavailable.</p></details>';
    }
    async function load(op='read') {
      resetClear();
      const mine=++ticket, selected=filter.selectedOptions[0]?.text;
      live.textContent='Checking this PC…';
      data=null;
      body.replaceChildren();
      filter.replaceChildren();
      for(const el of [toggle,clear,filter,host,days,get('refresh')]) el.disabled=true;
      try {
        const result = await S.responseRequest(host.value,{op,days:Number(days.value)});
        if (mine!==ticket) return;
        data=result;
        warn(data.warnings);
        toggle.textContent=data.enabled?'Pause collection':'Resume collection';
        live.textContent=(data.enabled?'Collecting':'Paused')+' · '+data.total+' sends · '+data.dropped+' dropped · '+
          data.warnings+' active warnings · Hub '+data.release;
        for (const [i,g] of data.groups.entries()) {
          const text=[g.provider,g.model,g.effort,g.account,g.route,g.kind].join(' · ');
          const opt=new Option((g.alert==='warning'?'⚠ ':'')+text,String(i));
          filter.add(opt);
          if (selected===opt.text && op==='read') opt.selected=true;
        }
        filter.hidden=!data.groups.length;
        filter.disabled=filter.hidden;
        toggle.disabled=clear.disabled=false;
        render();
      } catch {
        if (mine===ticket) live.textContent='Timings unavailable. Connect to an updated Hub and refresh to check its current state.';
      } finally {
        if (mine===ticket) host.disabled=days.disabled=get('refresh').disabled=false;
      }
    }
    open.addEventListener('click',()=>{
      const devices=S.getUnifiedFleetDevices?.() || [];
      host.replaceChildren();
      for (const d of devices.length ? devices : [S.appState?.device]) {
        if (d?.id && d.id!=='auto') host.add(new Option(d.name||'This PC',d.id));
      }
      const pc=S.appState?.rows?.find(r=>r.id===S.prefs?.selectedThreadId)?.deviceId;
      if (pc && [...host.options].some(o=>o.value===pc)) host.value=pc;
      dialog.showModal();
      load();
    });
    for (const el of [days,host]) el.addEventListener('change',()=>load());
    filter.addEventListener('change',()=>{resetClear();render();});
    get('close').addEventListener('click',()=>dialog.close());
    get('refresh').addEventListener('click',()=>load());
    toggle.addEventListener('click',()=>load(data.enabled?'disable':'enable'));
    clear.addEventListener('click',()=>{
      if (confirming) return load('clear');
      confirming=true;
      clear.textContent='Confirm clear on this PC';
    });
    dialog.addEventListener('close',()=>{
      ticket++;
      data=null;
      resetClear();
      body.replaceChildren();
      host.replaceChildren();
      filter.replaceChildren();
      live.textContent='';
    });
  }
  installResponsePanel(S);

  // PWA Speed belongs to one Hub across the fleet. Keep form values and an
  // unconfirmed command in this tab, separate from the confirmed snapshots.
  function createPwaAuditPanel() {
    const dialog = S.$('pwa-speed');
    const body = S.$('speed-body');
    const scroll = S.$('speed-scroll');
    const feedback = S.$('speed-feedback');
    const esc = S.esc;
    const modes = ['auto', 'daily', 'weekly', 'monthly', 'disabled'];
    const symptoms = ['opening', 'updating', 'navigating', 'typing'];
    const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Beirut', day: 'numeric', month: 'short', year: 'numeric' });
    const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Beirut', hour: 'numeric', minute: '2-digit' });
    const freshFor = 120000;
    let audit, lastSnapshot, pending, pendingBase, draft, preview, opener, staleTimer;
    let availability, progressTimer;
    let reading = false, busy = false, checking = false, disconnected = false;
    let previewId = 0, readId = 0, error = '', notice = '';
    let page = 'home', detail = '', stack = [], reportApp = '', symptom = '', note = '';
    let chosen = null, includeDisabled = false;
    const active = row => !row.archived && row.mode !== 'disabled';
    const eligible = () => audit.apps.filter(active);
    const rowOf = id => audit.apps.find(row => row.app === id);
    const label = id => rowOf(id)?.label || id;
    const names = ids => esc(ids.map(label).join(', '));
    const title = word => word.charAt(0).toUpperCase() + word.slice(1);
    const count = n => n + (n === 1 ? ' app' : ' apps');
    const hour = ms => clock.format(ms).replace(':00', '');
    const date = ms => ms > 0 && Number.isFinite(+new Date(ms)) ? day.format(ms) + ' at ' + hour(ms) + ' Beirut' : '';
    const timing = ms => Number.isFinite(ms) ? (ms < 1000 ? ms + ' ms' : Number((ms / 1000).toFixed(2)) + ' s') : 'Unmeasured';
    const v2 = () => audit?.capabilities?.automatic === true;
    const stale = (a = audit) => disconnected || a?.offline || !a?.confirmedAt || Date.now() - a.confirmedAt >= freshFor;
    const locked = () => Boolean(pending || stale());
    const heading = text => `<h2 tabindex="-1">${esc(text)}</h2>`;
    const options = (values, selected, name = title) => values.map(value =>
      `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(name(value))}</option>`).join('');
    const btn = (action, text, { app = '', disabled = false, primary = false } = {}) =>
      `<button type="button" data-dp-key="${action}-${esc(app)}" data-speed="${action}" data-app="${esc(app)}"
        ${primary ? 'class="speed-primary"' : ''} ${disabled ? 'disabled' : ''}>${esc(text)}</button>`;
    const write = (action, text, app = '', primary = false, disabled = false) =>
      btn(action, text, { app, primary, disabled: disabled || locked() });
    const gap = r => r.unchecked || (!('unchecked' in r) && audit.lastRun?.unchecked?.find(m => m.app === r.app)) ||
      (r.last?.result === 'partial' && { reason: r.last.text });
    const slow = r => Boolean(r.problems?.length || r.last?.result === 'slow');
    const blocked = r => r.blocker || r.investigation?.status === 'blocked';
    const baseline = r => r.baseline === true || (r.baseline == null && r.last?.result === 'healthy' &&
      r.history?.length === 1 && !r.history[0].actions?.some(a => a.usualMs > 0));
    const priority = r => blocked(r) ? 0 : slow(r) ? 1 : gap(r) || r.retryAt ? 2 : r.investigation ? 3 : 4;
    const ordered = rows => rows.sort((a, b) => priority(a) - priority(b));
    const due = () => v2() && Array.isArray(audit.dueNow) && audit.dueNow.every(id => rowOf(id) && active(rowOf(id)))
      ? audit.dueNow : null;

    function button() {
      const state = audit || S.appState?.pwaAudit;
      const status = !state?.deviceId ? 'Connect' : pending ? 'Pending' : state.error ? 'Unavailable' :
        stale(state) ? 'Last known' : state.apps?.some(r => !r.archived && blocked(r)) ? 'Needs attention' :
        state.run ? (state.run.waiting ? 'Waiting' : 'Checking') :
        state.capabilities?.automatic === true && !state.schedule?.time && !state.counts?.slow ? 'Off' :
        state.status?.text || 'Choose time';
      return `<button type="button" class="speed-button" data-open-pwa-speed aria-haspopup="dialog" aria-controls="pwa-speed">PWA Speed - ${esc(status)}</button>`;
    }

    function measuredTime(a) {
      const usual = a.usualMs > 0 ? ', usually ' + timing(a.usualMs) : '';
      return timing(a.ms) + usual;
    }

    const disruptionLabels = { reload: 'Unexpected reload', lost_state: 'Lost state', failed_action: 'Action failed' };
    function measurement(a) {
      const kind = disruptionLabels[a.kind];
      const lost = a.lostMs > 0 ? ' · ' + timing(a.lostMs) + (a.kind === 'slow' ? ' over the limit' : ' lost') : '';
      return `<div>${esc(a.label || a.id)} · ${esc(a.profile)} · ${kind || measuredTime(a) + lost}</div>`;
    }

    function blockerSummary(text = '') {
      if (/\b(?:sign[ -]?in|log[ -]?in|authentication|credentials)\b/i.test(text)) return text;
      if (/\b(?:not found|missing|cannot find|no such file|ENOENT)\b/i.test(text) &&
          /\bscripts?\b|\.[cm]?js\b|[a-z]:[\\/]|\/[\w.-]+\//i.test(text)) {
        return 'A file needed for speed checks is missing on this PC. View details to see which file to restore, then check again.';
      }
      return text;
    }

    function investigationState(row) {
      const item = row.investigation;
      if (!item) return '';
      return 'Investigation ' + ({ sent: 'sent', queued: 'queued', waiting: 'waiting', blocked: 'blocked' }[item.status] || item.status);
    }

    // A sent investigation says nothing about delivery of a later report.
    // The Hub lists reports newest first. Never carry a receipt to a new case.
    function latestReport(row) {
      if (!row) return null;
      const report = audit.reports?.find(r => r.app === row.app);
      if (!report?.investigationId) return report;
      if (!row.investigation) return report.followUp?.status === 'closed' ? report : null;
      if (!row.investigation.id || row.investigation.id === report.investigationId) return report;
      return null;
    }

    function reportDelivery(report) {
      if (!report) return '';
      if (report.saved) return 'Report saved on the Hub only. It was not forwarded to the investigation.';
      switch (report.followUp?.status) {
        case 'queued': return 'Report queued for the existing investigation.';
        case 'waiting': return 'Report waiting for delivery. THEO will try again.';
        case 'sent': return 'Report sent to the existing investigation.';
        case 'blocked': return 'Report delivery blocked.';
        case 'closed': return 'Report saved. The investigation closed before delivery.';
      }
      if (!report.investigationId) return 'Report saved. Replay pending.';
      // A replay that opened its own investigation has no follow-up.
      if (report.runId && !report.followUp) return '';
      return 'Report saved on the Hub. Delivery to the investigation is unconfirmed.';
    }

    function blockedAddition(row) {
      const item = row.investigation;
      if (!item) return false;
      // An older blocked addition may have fallen outside the ten latest reports.
      const incident = item.id && audit.investigations?.find(i => i.id === item.id);
      return incident?.followUps?.some(f => f.status === 'blocked') ||
        audit.reports?.some(r => r.app === row.app && r.investigationId === item.id && r.followUp?.status === 'blocked');
    }

    function thread(row, primary = false, text = 'Open investigation') {
      const id = row.investigation?.threadId;
      return id ? `<button type="button" ${primary ? 'class="speed-primary"' : ''} data-ide-open-session="${esc(id)}"
        data-session-prov="codex">${text}</button>` : '';
    }

    function history(row) {
      const results = (row.history || []).slice(0, 7);
      if (!results.length) return '';
      return `<details data-dp-key="history"><summary>Measurements (${results.length})</summary>${results.map((h, i) =>
        `<div class="speed-result"><strong>${esc(h.date)} · ${i === 0 && baseline(row) ? 'Baseline recorded' : esc(h.result)}</strong>
          ${esc([h.fromVersion, h.version].filter(Boolean).join(' → '))}
          ${h.fix ? ` · Fixed ${timing(h.fix.beforeMs)} → ${timing(h.fix.afterMs)}` : ''}
          ${(h.actions || []).map(measurement).join('')}
          ${(h.unmeasured || []).map(g => `<div>${esc(g.id)} · ${esc(g.profile)} · Unmeasured · ${esc(g.reason)}</div>`).join('')}
        </div>`).join('')}</details>`;
    }

    function next(s, counts) {
      if (s.paused) return `Paused · Saved time ${esc(s.time)} Beirut`;
      if (!s.time) return 'Automatic checks are off';
      const skip = s.skipDate ? `Skipping ${esc(s.skipDate)} · ` : '';
      const amount = Number.isInteger(counts?.due) ? ' · ' + count(counts.due) + ' due' : '';
      return skip + (s.nextAt ? `Next check ${date(s.nextAt)}${amount}` : `Daily at ${esc(s.time)} Beirut`);
    }

    // The first batch is a Hub choice. A missing preview must never turn an
    // opt-in into a setTime command on a capable host.
    function validBatch(batch) {
      return batch?.nextAt && batch.time && Array.isArray(batch.apps) && Array.isArray(batch.excluded) &&
        batch.apps.every(id => rowOf(id) && active(rowOf(id)));
    }

    function batchText(batch) {
      const first = batch.apps.every(id => !rowOf(id).last && !gap(rowOf(id)));
      const n = batch.apps.length;
      const start = n ? `${count(n)} ${n === 1 ? 'is' : 'are'} ready for ${first ? 'a first check' : 'a check'}.` : 'No apps due right now.';
      return `<p>${start} ${n ? 'THEO will check them when this PC is free. ' : ''}Confirmed slowdowns start an investigation.</p>
        <p class="speed-next">Daily at ${hour(batch.nextAt)} Beirut from ${day.format(batch.nextAt)}</p>
        <details data-dp-key="batch"><summary>Review apps${batch.excluded.length ? ' · ' + batch.excluded.length + ' excluded' : ''}</summary>
          ${names(batch.apps) || 'No immediate check'}${batch.excluded.length ? `<p>Excluded · ${names(batch.excluded)}</p>` : ''}
          ${page === 'home' ? btn('apps', 'Manage apps') : ''}
        </details>`;
    }

    const preciseTime = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Beirut', hour: 'numeric', minute: '2-digit', second: '2-digit'
    });

    function runAge(run) {
      const minutes = Math.floor((Date.now() - run.startedAt) / 60000);
      if (!Number.isFinite(minutes) || !run.startedAt || minutes < 0) return '';
      if (!minutes) return 'less than a minute';
      return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' hr ' + minutes % 60 + ' min';
    }

    // Optional run.prepared = { verified, changing }: apps whose build is verified, or still updating, while
    // timing waits. It counts apps and never a result, so it stays out of the progress bar and the totals.
    function prepared(run) {
      const p = run?.prepared;
      const left = Array.isArray(run?.remaining) ? run.remaining.length : run?.total - run?.done;
      if (!p || stale() || ![p.verified, p.changing].every(n => Number.isSafeInteger(n) && n >= 0) ||
          !(p.verified + p.changing > 0) || !(p.verified + p.changing <= left)) return null;
      return p;
    }

    function preparedText(run, queued) {
      const p = prepared(run);
      if (!p) return '';
      const later = p.changing ? (p.changing === 1 ? ' The updating app is timed after its release settles.' :
        ' Updating apps are timed after their releases settle.') : '';
      return `<p data-dp-key="prepared">${queued ? 'Ready means the build is verified. No app has been timed yet.' :
        'Still to time · ' + p.verified + ' ready' + (p.changing ? ' · ' + p.changing + ' updating' : '') + '.'}${later}</p>`;
    }

    function progress(run) {
      const waiting = !!run.waiting;
      const queued = waiting && !run.done;
      const age = runAge(run);
      const probe = waiting && run.id && availability?.runId === run.id && availability;
      const delayed = probe && probe.ageMs + Date.now() - probe.receivedAt > 60000;
      const reason = !delayed && !stale() && probe && ({
        isabi: 'ISABI release tests are using the browser.',
        reserved: 'The browser is reserved for another test.',
        preflight: 'ISABI is preparing a release.',
        browser: 'Another test is using the browser.',
        quiet: 'Quiet Host is on.'
      })[probe.reason];
      const status = waiting ? reason || run.waiting : run.current ? 'Checking ' + label(run.current) : 'Preparing check';
      const activity = probe ? 'Availability checked at ' + preciseTime.format(probe.at) + ' Beirut' :
        audit.confirmedAt ? 'Status received at ' + preciseTime.format(audit.confirmedAt) + ' Beirut' : '';
      const remaining = run.remaining || [];
      return `<div data-dp-key="progress">
        <div role="status">${esc(status)}${queued ? '' : ' · ' + esc(run.done) + ' of ' + esc(run.total) + ' finished'}</div>
        ${queued ? '' : `<progress aria-label="Apps finished" max="${esc(run.total)}" value="${esc(run.done)}"></progress>`}
        ${preparedText(run, queued)}
        ${waiting ? `<p>${run.recheckAt ? 'Trying again ' + date(run.recheckAt) :
          run.waiting.startsWith('Quiet Host') ? 'THEO will continue when the PC is free. Turn off Quiet Host to allow checks.' :
          run.waiting.includes('being released') ? 'THEO will resume after the release.' :
          queued ? 'THEO will start automatically when the browser is free.' : 'THEO will resume automatically when the browser is free.'}</p>` :
          remaining.length && run.current ? '<p>Next up · ' + esc(label(remaining[0])) + '</p>' : ''}
        ${delayed && !stale() ? '<p class="speed-warning">The Hub hasn’t checked availability recently. Your place is saved.</p>' : ''}
        ${!stale() ? `<div class="speed-activity">
          <span>${age ? (queued ? 'Queued for ' : 'Elapsed · ') + esc(age) + '<br>' : ''}${esc(activity)}<br>Updates every 15 seconds</span>
          ${btn('refresh', reading ? 'Updating…' : 'Refresh now', {disabled: reading || busy})}
        </div>` : ''}
        <details data-dp-key="remaining"><summary>${queued ? 'Queued apps' : 'Remaining apps'}</summary>
          ${names(remaining) || 'Finishing'}</details>
      </div>`;
    }

    // The Hub sends timing and disruption as separate findings for the same trial.
    function issueRow(row) {
      const findings = row.problems || [];
      const first = findings[0];
      const action = first && (first.label || first.id);
      const byAction = new Map();
      for (const f of findings) {
        const name = f.label || f.id || action;
        if (!byAction.has(name)) byAction.set(name, []);
        byAction.get(name).push(f);
      }
      const lines = [];
      for (const [name, group] of byAction) {
        if (name !== action) lines.push('<strong>' + esc(name) + '</strong>');
        for (const [kind, label] of Object.entries(disruptionLabels)) {
          const matches = group.filter(f => f.kind === kind);
          const profiles = new Set(matches.map(f => f.profile).filter(Boolean));
          if (matches.length) lines.push(esc([label, ...profiles].join(' · ')));
        }
        const sample = group[0];
        if (Number.isFinite(sample.ms)) lines.push(esc(sample.profile) + ' · ' + measuredTime(sample));
      }
      const delay = first?.lostMs > 0 ? timing(first.lostMs) + (first.kind === 'slow' ? ' over the limit' : ' slower') : '';
      return `<button type="button" class="speed-row" data-speed="detail" data-app="${esc(row.app)}"
        data-dp-key="issue-${esc(row.app)}"><strong>${esc([row.label, action, delay].filter(Boolean).join(' · '))}</strong>
        <span>${lines.join('<br>') || 'View details'}</span><span aria-hidden="true">›</span></button>`;
    }

    function summary(rows) {
      // Only count comparisons from the latest batch, even when older
      // problems still need the owner's attention.
      const problem = rows.find(r => blocked(r) || slow(r));
      const gaps = rows.filter(r => !slow(r) && (gap(r) || r.retryAt));
      const retry = rows.filter(r => r.retryAt).sort((a, b) => a.retryAt - b.retryAt)[0];
      const last = audit.summaryRun || audit.lastRun;
      const { total, completed, baselines, healthy, slow: slowCount } = last || {};
      const comparable = Number.isInteger(baselines) && baselines >= 0 && baselines <= healthy &&
        healthy + slowCount === completed && completed <= total;
      const complete = completed === total && !slowCount && !last?.unchecked?.length && last?.clean !== false;
      const passed = comparable ? healthy - baselines : 0;
      const counts = comparable ? [passed && `${passed} passed`, baselines && `${baselines} baseline${baselines === 1 ? '' : 's'}`,
        slowCount && `${slowCount} slow`, total > completed && `${total - completed} incomplete`].filter(Boolean).join(' · ') :
        Number.isInteger(completed) ? `${completed} of ${esc(total)} measured` : '';
      const at = date(last?.finishedAt) || esc(last?.date);
      const stats = last ? ['Last check', counts, at].filter(Boolean).join(' · ') : '';
      const follow = retry ? `<p>${esc(retry.label)} retries ${date(retry.retryAt)}</p>` : '';
      if (problem) {
        const title = blocked(problem) ? `${problem.label} needs attention` : 'Open speed issues';
        const affected = rows.filter(slow);
        const evidence = affected.map(issueRow).join('');
        const blockedFirst = blocked(problem);
        const state = blockedAddition(problem) ? '' : investigationState(problem);
        const scope = affected.some(r => r.investigation?.id !== problem.investigation?.id) ? problem.label + ' · ' : '';
        return { title, info: `<div data-dp-key="issues">${esc(blockerSummary(problem.blocker))}
          ${blockedFirst ? '' : evidence}${state ? '<p>' + esc(scope + state) + '</p>' : ''}</div>`, problem, stats, follow, afterAction: blockedFirst ? evidence : '' };
      }
      if (audit.run) {
        const ready = audit.run.waiting && !audit.run.done && prepared(audit.run);
        return { title: ready ? `Checking ${count(audit.run.total)} · ${ready.verified} ready, ${ready.changing} updating` :
          audit.run.waiting ? audit.run.done ? 'Waiting to resume' : count(audit.run.total) + ' queued' : 'Check in progress', info: '' };
      }
      if (audit.failure || gaps.length || audit.counts?.unchecked) {
        return { title: gaps.length ? `${count(gaps.length)} still to check` : 'Check incomplete',
          info: esc(audit.failure || (!retry && gaps[0] ? `${gaps[0].label} · ${gap(gaps[0]).reason || 'Incomplete'}` : '')), stats, follow };
      }
      if (audit.schedule.paused) return { title: 'Automatic checks paused', info: '', stats };
      if (!audit.schedule.time) return { title: 'Automatic checks are off', info: '', stats };
      if (!total || !complete) return { title: 'Automatic checks on', stats,
        info: last ? '' : rows.length ? 'Waiting for the first check.' : 'No apps enabled.' };
      const stamp = at ? 'Last check · ' + at : '';
      if (comparable && baselines === total) return { title: total === 1 ? 'Baseline recorded' : `${total} baselines recorded`,
        info: 'THEO will compare future checks with these first measurements.', stats: stamp };
      const all = total === rows.length && rows.every(r => r.last?.result === 'healthy' &&
        (!last.startedAt || r.last.at >= last.startedAt));
      const clean = passed === total && !stale();
      return { title: `${all && rows.length > 1 ? 'All ' : ''}${count(total)} checked`,
        info: clean ? 'No slowdowns found in this check' : '', stats: clean ? stamp : stats };
    }

    function home() {
      const s = audit.schedule, run = audit.run;
      const rows = ordered(audit.apps.filter(r => !r.archived && (active(r) || blocked(r) || slow(r) || gap(r))));
      const result = summary(rows);
      const off = !s.time && !s.paused;
      const setup = off && v2() && !draft && !run && !result.problem && validBatch(audit.enablePreview);
      const issue = result.problem;
      const chooseTime = off && !issue && !run && !setup;
      const resume = s.paused && !draft && !run && !issue;
      const viewApps = !issue && !setup && !chooseTime && !resume;
      const primary = issue ? (!blocked(issue) && thread(issue, true, 'View investigation')) || btn('detail', 'View details', { app: issue.app, primary: true }) :
        run ? btn('close', 'Continue in background', { primary: true }) :
        setup ? write('enable', 'Turn on automatic checks', '', true) :
        chooseTime ? btn('settings', draft ? 'Review settings' : 'Choose time', { primary: true }) :
        resume ? write('resume', 'Resume checks', '', true) : btn('apps', 'View apps', { primary: true });
      const status = off ? 'Automatic checks off' : s.paused ? 'Automatic checks paused' : 'Automatic checks on';
      return `<section>
        ${result.title.startsWith('Automatic checks') ? '' : `<div class="speed-kicker">${status}</div>`}
        ${heading(result.title)}
        ${result.info ? `<div class="speed-summary">${result.info}</div>` : ''}
        ${result.stats ? `<p>${result.stats}</p>` : ''}${result.follow || ''}
        ${stale() ? '' : S.browserWork.speedLine(audit.deviceId)}
        ${run ? progress(run) : ''}
        ${setup ? batchText(audit.enablePreview) : !off && !run ? `<p class="speed-next">${s.paused ? 'Saved time ' + esc(s.time) + ' Beirut' : next(s, audit.counts)}</p>` : ''}
        ${draft?.time ? `<p>Unsaved time · ${esc(draft.time)} Beirut</p>` : ''}
        ${off && !v2() && !run ? '<p>Choose a daily time to schedule checks. You can also check once.</p>' : ''}
        ${primary}${result.afterAction || ''}
        </section><section class="speed-links">
        ${!chooseTime ? btn('settings', setup ? 'Change time' : 'Settings') : ''}
        ${!run ? btn('manual', 'Check once') : ''}
        ${run || (!setup && !viewApps) ? btn('apps', 'View apps') : ''}
        ${run ? write('cancel', 'Cancel check') : ''}
        ${audit.apps.some(r => !r.archived) ? btn('form', 'Something felt slow?') : ''}
        </section>`;
    }

    function appStatus(r, showInvestigation = true) {
      if (r.archived) return 'Archived';
      const p = r.problems?.[0];
      const status = blocked(r) ? 'Needs attention' : slow(r) ? p?.lostMs ? `${p.label || p.id} ${p.kind === 'slow' ? 'over the limit' : 'slower'}` : 'Slowdown' :
        r.retryAt ? 'Retry planned' : gap(r) ? 'Incomplete' : audit.run?.current === r.app ? 'Checking' :
        baseline(r) ? 'Baseline recorded' : r.last?.result === 'healthy' ? 'Checked' : 'First check pending';
      return [r.mode === 'disabled' && 'Disabled', status, showInvestigation && investigationState(r)].filter(Boolean).join(' · ');
    }

    function appList(rows) {
      return ordered(rows).map(r => `<button type="button" class="speed-row" data-speed="detail" data-app="${esc(r.app)}"
        data-dp-key="app-${esc(r.app)}"><strong>${esc(r.label)}</strong><span>${esc(appStatus(r))}</span><span aria-hidden="true">›</span></button>`).join('');
    }

    function apps() {
      const managed = audit.apps.filter(r => !active(r));
      return `<section>${heading('Apps')}${appList(eligible()) || '<p>No enabled apps.</p>'}
        ${managed.length ? `<details data-dp-key="managed"><summary>Manage apps (${managed.length})</summary>${appList(managed)}</details>` : ''}</section>`;
    }

    function dueText(row) {
      const deferred = row.build?.deferredTo;
      const update = deferred ? 'Update deferred to ' + deferred : row.build?.changed ? 'Update pending' : '';
      return esc([row.tier && row.tier !== 'none' && title(row.tier), row.nextDate && 'Due ' + row.nextDate, update].filter(Boolean).join(' · '));
    }

    function editPreview() {
      const row = draft.app && preview?.apps?.find(r => r.app === draft.app && r.mode === draft.mode);
      const setup = !draft.app && v2() && !audit.schedule.time;
      const ready = row || (!draft.app && preview?.schedule?.time === draft.time &&
        (!setup || (validBatch(preview.enablePreview) && preview.enablePreview.time === draft.time)));
      const context = row ? dueText(row) || row.reason?.text && esc(row.reason.text) :
        ready ? setup ? batchText(preview.enablePreview) : next(preview.schedule, preview.counts) : '';
      return `<div class="speed-edit" data-dp-key="preview">
        <div aria-live="polite">${checking ? 'Checking next run…' : ready ? context :
          draft.time === '' ? 'Enter a valid time.' : 'Review the current settings before saving.'}</div>
        ${ready ? write('save', setup ? 'Turn on automatic checks' : row ? 'Save frequency' : 'Save time', '', true) :
          draft.time !== '' ? btn('preview', 'Review change', { disabled: checking || locked() }) : ''}
        ${btn('discard', 'Discard edit', { disabled: !!pending })}</div>`;
    }

    function settings() {
      const s = audit.schedule;
      const batch = !s.time && v2() && audit.enablePreview;
      const editing = draft && !draft.app;
      const time = editing ? draft.time : s.time || batch?.time || '';
      return `<section>${heading('Settings')}
        ${s.time ? `<p>${s.paused ? 'Automatic checks paused' : 'Automatic checks on'} · ${esc(s.time)} Beirut</p>` : '<p>Automatic checks are off</p>'}
        <label class="speed-line">Daily time · Beirut
          <input id="speed-time" type="time" required value="${esc(time)}" ${pending || draft?.app ? 'disabled' : ''}></label>
        ${editing && s.skipDate ? '<p>Saving a new time clears the skip.</p>' : ''}
        ${!editing && s.time && !s.paused && !s.skipDate && audit.apps.some(r => r.retryAt)
          ? '<p>Skip next also cancels scheduled retries.</p>' : ''}
        ${editing ? editPreview() : s.time ? `${s.paused ? '' : '<p>' + next(s, audit.counts) + '</p>'}<div class="speed-line">
          ${s.paused ? write('resume', 'Resume', '', true, !!draft) : write('pause', 'Pause', '', false, !!draft)}
          ${s.paused ? '' : write('skipNext', s.skipDate ? 'Undo skip' : 'Skip next', '', false, !!draft)}</div>` :
          validBatch(batch) ? batchText(batch) + write('enable', 'Turn on automatic checks', '', true, !!draft) :
          `<p>${v2() ? 'Review the time with the Hub before enabling checks.' : 'Saving a time starts daily checks.'}</p>`}
        ${draft?.app ? btn('detail', 'Review edit for ' + label(draft.app), { app: draft.app }) : ''}
        ${!audit.run && audit.apps.some(r => r.retryAt) ? write('cancel', 'Cancel pending retries') : ''}
        </section><section><strong>App frequency</strong>
        <p>Adaptive checks follow usage and build changes. Choose an app to set a fixed frequency or turn its checks off.</p>
        ${btn('apps', 'Manage apps')}</section>`;
    }

    function frequency(r) {
      const editing = draft?.app === r.app;
      const reason = r.usage?.state === 'unknown' && r.tier === 'daily' && ['usage_unknown', 'never_scanned'].includes(r.reason?.code)
        ? 'Daily until usage is known' : r.reason?.text;
      return `<section>
        <label class="speed-line"><strong>Frequency</strong>
          <select data-mode="${esc(r.app)}" ${pending || (draft && !editing) ? 'disabled' : ''}>
          ${options(modes, editing ? draft.mode : r.mode, m => m === 'auto' ? 'Adaptive frequency' : title(m))}</select></label>
        ${editing ? `<p>Saved · ${r.mode === 'auto' ? 'Adaptive' : esc(title(r.mode))}</p>${editPreview()}` :
          `<p>${dueText(r)}</p>${draft ? btn(draft.app ? 'detail' : 'settings', 'Review pending edit', { app: draft.app }) : ''}`}
        ${r.mode === 'auto' ? `<details data-dp-key="why"><summary>Why this frequency?</summary>
          ${esc(reason)}<p>Recent or unknown usage stays daily. After 7 days of verified inactivity checks move to weekly, then monthly after 30 days. A changed build or shared dependency brings the next check forward.</p></details>` : ''}
        ${r.mode === 'disabled' ? write('restoreMode', 'Restore adaptive frequency', r.app, false, !!draft) : ''}
        ${write('archive', 'Archive', r.app, false, !!draft)}
      </section>`;
    }

    function details() {
      const r = rowOf(detail);
      if (!r) return `<section>${heading(reading ? 'Looking for the app…' : 'App unavailable')}${btn('apps', 'View apps')}</section>`;
      const item = r.investigation;
      const latest = r.history?.[0];
      const evidence = r.last || latest;
      const actions = r.problems?.length ? r.problems : latest?.actions;
      const missing = gap(r);
      const one = !r.archived && !audit.run;
      const report = latestReport(r);
      const delivery = reportDelivery(report);
      const addition = blockedAddition(r);
      const retry = item?.status === 'blocked' || addition;
      const warning = r.blocker || missing?.reason;
      const explained = report?.followUp?.status === 'blocked' && /^Your report could not be added/i.test(warning);
      return `<section data-dp-key="app-${esc(r.app)}">
        <div class="speed-kicker">${esc(appStatus(r, !delivery || item?.status !== 'sent'))}</div>${heading(r.label)}
        ${warning ? `<p class="speed-warning">${esc(warning)}</p>` : ''}
        ${delivery && !explained ? `<p role="status" data-dp-key="delivery">${delivery}</p>` : ''}
        ${r.retryAt ? `<p>Retry ${date(r.retryAt)}</p>` : ''}
        ${r.last ? `<p>Last result · ${date(r.last.at) || esc(r.last.date)}</p>` : ''}
        ${(actions || []).map(measurement).join('') || esc(r.last?.text)}
        ${r.build?.version ? `<p>Current build ${esc(r.build.version)}</p>` : ''}
        ${r.lastHealthyDate && r.last?.result !== 'healthy' ? `<p>Last healthy ${esc(r.lastHealthyDate)}</p>` : ''}
        ${history(r)}
        ${r.archived ? write('restore', 'Restore', r.app, true, !!draft) : `
          ${item?.text && item.status !== 'sent' && !warning?.includes(item.text) ? `<p>${esc(item.text)}</p>` : ''}
          ${thread(r, !retry)}
          ${retry ? write('investigate', addition ? 'Retry delivery' : 'Retry investigation', r.app, true) : ''}
          ${!item && !evidence ? '<p>A first measurement makes manual investigation available.</p>' : ''}
          ${r.mode === 'disabled' ? '<p>One-time checks leave this app disabled.</p>' : ''}
          ${one ? write('one', 'Check once', r.app, !item?.threadId && !retry) :
            `<p>${audit.run.current === r.app ? 'Checking this app' : 'A check is in progress'}</p>`}
          <div class="speed-line">${btn('form', 'Something felt slow?', { app: r.app })}
          ${!item && evidence ? write('investigate', 'Start investigation', r.app) : ''}</div>`}
      </section>${r.archived ? '' : frequency(r)}`;
    }

    function manual() {
      if (audit.run) return `<section>${heading('Check in progress')}${progress(audit.run)}</section>`;
      const ids = due();
      const gaps = eligible().filter(gap).map(r => r.app);
      const all = ids?.length === eligible().length;
      const retry = gaps.length && (!ids || gaps.length !== ids.length || gaps.some(id => !ids.includes(id)));
      return `<section data-dp-key="run">${heading('Check once')}<p>Automatic settings stay unchanged.</p>
        ${ids?.length ? `<p>${names(ids)}</p>${write('start', all ? 'Check ' + count(ids.length) :
          'Check ' + ids.length + (ids.length === 1 ? ' due app' : ' due apps'), '', true)}` :
          ids ? `<p>No apps due now. ${next(audit.schedule, audit.counts)}</p>` :
            `<p>The Hub checks which apps are due today.</p>${write('start', 'Check due apps', '', true)}`}
        ${btn('pick', ids && !ids.length ? 'Choose apps to recheck' : 'Choose apps', { primary: !!ids && !ids.length })}
        ${retry ? write('unchecked', 'Retry incomplete (' + gaps.length + ')') : ''}
      </section>`;
    }

    function selected() {
      return audit.apps.filter(r => !r.archived && chosen?.has(r.app) &&
        (active(r) || (includeDisabled && chosen.get(r.app) === 'disabled'))).map(r => r.app);
    }

    function pick() {
      const enabled = eligible(), disabled = audit.apps.filter(r => !r.archived && !active(r));
      const ids = selected();
      const choices = rows => rows.map(r => `<label class="speed-choice" data-dp-key="pick-${esc(r.app)}">
        <input type="checkbox" data-choose="${esc(r.app)}" ${ids.includes(r.app) ? 'checked' : ''}>${esc(r.label)}</label>`).join('');
      return `<section>${heading('Choose apps')}<p>Just this check. Automatic settings stay unchanged.</p>
        <fieldset ${pending ? 'disabled' : ''}>
          ${enabled.length ? btn('all', disabled.length ? 'Select all enabled' : 'Select all') : ''}${btn('clear', 'Clear selection')}
          ${choices(enabled)}
          ${disabled.length ? `<label class="speed-choice speed-result"><input type="checkbox" id="speed-disabled" ${includeDisabled ? 'checked' : ''}>
            Include disabled apps for this check</label>${includeDisabled ? choices(disabled) : ''}` : ''}
        </fieldset>${audit.run ? '<p>Another check is running.</p>' : write('selected', `Check ${count(ids.length)}`, '', true, !ids.length)}
      </section>`;
    }

    function form() {
      const rows = audit.apps.filter(r => !r.archived);
      const current = rows.find(r => r.app === reportApp);
      return `<section>${heading('What felt slow?')}
        <fieldset ${pending ? 'disabled' : ''}>
          <label class="speed-line">App<select id="speed-app" required>
            ${options(['', ...rows.map(r => r.app)], current?.app || '', id => id ? label(id) : 'Choose an app')}</select></label>
          <fieldset class="speed-symptoms" aria-label="What felt slow?">${symptoms.map(s =>
            `<label class="speed-choice"><input type="radio" name="speed-symptom" value="${s}" ${symptom === s ? 'checked' : ''}>${title(s)}</label>`).join('')}</fieldset>
          <label>Optional note<textarea id="speed-note" maxlength="200" rows="3" placeholder="What happened?">${esc(note)}</textarea></label>
        </fieldset>
        <p>${current?.investigation ? 'THEO will save your report with the existing investigation and show its delivery status.' :
          'Sending asks THEO to replay this action and investigate.'} No screen content is attached.</p>
        ${current?.investigation ? thread(current) : ''}
        ${write('report', 'Send report', '', true, !current || !symptom)}
      </section>`;
    }

    const screens = { home, settings, apps, detail: details, manual, pick, form };
    let rendered;
    function render() {
      if (!dialog.open) return;
      const old = stale();
      // Snapshot traffic can be frequent. Don't postpone the read each time
      // we repaint, and never poll in the background or over a pending edit.
      if (!audit?.run || page !== 'home' || old || pending || busy || document.hidden) {
        clearTimeout(progressTimer);
        progressTimer = null;
      } else if (!progressTimer && !reading) {
        progressTimer = setTimeout(() => {
          progressTimer = null;
          if (dialog.open && !document.hidden && !S.isPinLocked() && page === 'home' && audit?.run &&
              !stale() && !pending && navigator.onLine) refresh(true);
        }, 15000);
      }
      clearTimeout(staleTimer);
      if (!old) staleTimer = setTimeout(() => {
        render();
        updateDashboard();
        refreshIfStale();
      }, Math.max(1, audit.confirmedAt + freshFor - Date.now()));
      dialog.querySelector('[data-speed="back"]').hidden = !stack.length;
      const message = busy ? 'Pending · Waiting for the Hub…' : pending ? 'Pending · No confirmation. Check progress before retrying.' :
        error || (old ? '' : notice);
      const freshness = old ? `${audit?.offline || disconnected ? 'PC offline' : 'Waiting for current data'} · ${
        audit?.confirmedAt ? 'Last confirmed ' + date(audit.confirmedAt) : 'No confirmed time'}` : '';
      feedback.classList.toggle('speed-warning', !!(old || error || pending));
      S.domPatch.setHtml(feedback, [esc(freshness), esc(message)].filter(Boolean).join('<br>') +
        (old ? btn('refresh', reading ? 'Refreshing…' : 'Refresh', { disabled: reading || busy }) : '') +
        (pending && !busy ? `<div class="speed-line">${btn('retry', 'Retry request', { disabled: old })}${btn('dismiss', 'Dismiss request')}</div>` : ''));
      rendered = audit;
      if (!audit?.schedule) {
        const hint = reading ? 'Looking for the PC that runs PWA Speed…' : audit?.error || 'Connect the PC that runs PWA Speed, then refresh.';
        S.domPatch.setHtml(body, '<section>' + esc(hint) + '</section>');
        return;
      }
      S.domPatch.setHtml(body, `<div data-dp-key="${page}-${esc(detail)}">${screens[page]()}</div>`);
    }

    function show(nextPage, app = '', focusKey = '') {
      page = nextPage;
      detail = app;
      render();
      if (!dialog.open) return;
      scroll.scrollTop = 0;
      const target = focusKey && [...body.querySelectorAll('button')].find(b => b.dataset.dpKey === focusKey && !b.disabled);
      const disclosure = target && target.closest('details');
      if (disclosure) disclosure.open = true;
      (target || body.querySelector('h2'))?.focus({ preventScroll: !target });
    }

    function back() {
      const prev = stack.pop();
      if (prev) {
        error = notice = '';
        show(prev.page, prev.detail, prev.key);
        const field = prev.field && S.$(prev.field);
        if (field && body.contains(field)) {
          field.focus();
          if (prev.selection) field.setSelectionRange(...prev.selection);
        }
      } else dialog.close();
    }

    function updateDashboard() {
      S.renderIdeReleaseLine();
      S.renderPulseView();
    }

    function invalidatePreview() {
      ++previewId;
      preview = null;
      checking = false;
    }

    // A receipt can lose a race to a newer snapshot. Keep the new revision,
    // including its actual receipt time. An offline flag still applies even
    // if the fleet is carrying an older copy of the speed report.
    function accept(state, snapshot = false) {
      if (!state?.schedule || !Array.isArray(state.apps) || !Number.isInteger(state.rev) ||
          state.rev < audit?.rev || (state.rev === audit?.rev && state.confirmedAt < audit.confirmedAt)) {
        if (snapshot && state?.offline && audit) audit = { ...audit, offline: true };
        if (!audit && state?.deviceId) audit = { deviceId: state.deviceId, error: state.error };
        return false;
      }
      if (audit && (state.rev !== audit.rev || state.offline || state.schedule.time !== audit.schedule?.time ||
          state.schedule.nextAt !== audit.schedule?.nextAt || state.capabilities?.automatic !== audit.capabilities?.automatic)) {
        invalidatePreview();
        notice = '';
      }
      if (chosen) {
        for (const [id, mode] of chosen) {
          const row = state.apps.find(r => r.app === id);
          if (!row || row.archived || (row.mode === 'disabled' && mode !== 'disabled')) chosen.delete(id);
        }
      }
      if (reportApp && !state.apps.some(r => r.app === reportApp && !r.archived)) reportApp = '';
      if (!snapshot || state.confirmedAt > (audit?.confirmedAt || 0) || (audit?.offline && !state.offline)) disconnected = false;
      audit = state;
      if (!busy || snapshot) reconcileSetting();
      return true;
    }

    function sync() {
      const state = S.appState?.pwaAudit;
      if (audit && (!S.appState || (state?.deviceId && state.deviceId !== audit.deviceId))) {
        dialog.close();
        ++readId;
        invalidatePreview();
        audit = lastSnapshot = draft = pending = pendingBase = chosen = null;
        note = reportApp = symptom = notice = error = '';
        includeDisabled = reading = busy = disconnected = false;
        stack = [];
        page = 'home';
      }
      if (!state?.deviceId || lastSnapshot === state) return;
      lastSnapshot = state;
      const wasFresh = !stale();
      if (accept(state, true) && wasFresh) refreshIfStale();
      if (dialog.open) S.domPatch.runWhenPointerFree(body, 'pwa-speed', render);
    }

    async function checkPreview() {
      invalidatePreview();
      const id = previewId, edit = draft;
      const base = audit.rev;
      checking = !!edit && edit.time !== '' && !locked();
      error = notice = '';
      render();
      if (!checking) return;
      try {
        const reply = await S.requestPwaAudit(audit.deviceId, { ...edit, action: 'preview' });
        if (id !== previewId || draft !== edit) return;
        if (reply.ok && reply.preview && accept(reply.pwaAudit) && id === previewId &&
            base === audit.rev && (reply.rev == null || reply.rev === audit.rev)) preview = reply.preview;
        else error = reply.error || 'Settings changed. Review your edit against the latest settings.';
      } catch {
        if (id === previewId) {
          disconnected = true;
          error = 'Pending edit. Reconnect and review the change.';
        }
      } finally {
        if (id === previewId) checking = false;
        render();
      }
    }

    // Only on the transition to stale. A failed read leaves manual Refresh
    // available without scheduling another automatic attempt.
    function refreshIfStale() {
      if (dialog.open && stale() && !audit?.offline && !disconnected && navigator.onLine && !S.isPinLocked()) refresh();
    }

    async function refresh(automatic = false) {
      if (reading || busy) return;
      clearTimeout(progressTimer);
      progressTimer = null;
      const id = ++readId;
      const host = audit?.deviceId;
      const before = audit;
      reading = true;
      if (!automatic) {
        error = notice = '';
        render();
      }
      try {
        // Older standalone snapshots omitted the audit. Only probe with reads.
        const hosts = host ? [host] : S.getUnifiedFleetDevices().filter(d => d?.id && d.online !== false).map(d => d.id);
        const reply = await Promise.any(hosts.map(async device => {
          const result = await S.requestPwaAudit(device, { action: 'state' });
          if (!result.ok || !result.pwaAudit?.schedule || result.pwaAudit.error) throw Error('Unavailable');
          return result;
        }));
        if (id !== readId || busy || !dialog.open || S.isPinLocked() || (audit && reply.deviceId !== audit.deviceId)) return;
        if (accept(reply.pwaAudit)) {
          const p = reply.availability;
          availability = p && p.runId === audit.run?.id && Number.isFinite(+new Date(p.at)) &&
            Number.isFinite(p.ageMs) ? { ...p, receivedAt: Date.now() } : null;
        } else if (before === audit) disconnected = true;
        updateDashboard();
      } catch {
        if (id === readId && before === audit) {
          disconnected = true;
          invalidatePreview();
        }
      } finally {
        if (id === readId) {
          reading = false;
          render();
        }
      }
    }

    function confirmed(request) {
      const s = audit.schedule;
      switch (request.action) {
        case 'enable': return !s.paused && s.time === request.time;
        case 'setTime': return s.time === request.time;
        case 'pause': return s.paused;
        case 'resume': return !s.paused;
        case 'skipNext': return !!s.skipDate === request.skip;
        case 'setMode': return rowOf(request.app)?.mode === request.mode;
        case 'setArchived': return rowOf(request.app)?.archived === request.archived;
        default: return true;
      }
    }

    function reconcileSetting() {
      if (!pending || !pendingBase || audit.deviceId !== pendingBase.host || audit.rev <= pendingBase.rev ||
          stale() || audit.error || !['enable', 'setTime', 'pause', 'resume', 'skipNext', 'setMode', 'setArchived'].includes(pending.action)) return;
      if (pending.action === 'resume' && audit.schedule.paused !== false) return;
      if (pending.action === 'skipNext' && typeof audit.schedule.skipDate !== 'string') return;
      if (!confirmed(pending)) return;
      if (['setTime', 'setMode', 'enable'].includes(pending.action)) draft = null;
      pending = pendingBase = null;
      busy = false;
      error = '';
      notice = 'Settings confirmed by the Hub.';
    }

    async function submit(command) {
      if (!command || busy || stale() || (pending && pending !== command)) return;
      // Retrying investigate without an open case would start a new one.
      if (command === pending && pendingBase.caseId && rowOf(command.app)?.investigation?.id !== pendingBase.caseId) {
        pending = pendingBase = null;
        error = 'The investigation changed. Review its status before trying again.';
        render();
        updateDashboard();
        return;
      }
      const host = audit.deviceId;
      if (!pending) pendingBase = { host, rev: audit.rev, caseId: command.action === 'investigate' && rowOf(command.app)?.investigation?.id };
      const request = command.requestId ? command : { ...command, requestId: crypto.randomUUID() };
      const screen = page;
      pending = request;
      busy = true;
      ++readId;
      reading = false;
      invalidatePreview();
      error = notice = '';
      render();
      scroll.scrollTop = 0;
      try {
        const reply = await S.requestPwaAudit(host, request);
        if (pending !== request) return;
        if (!reply.pwaAudit?.schedule || reply.pwaAudit.offline || !reply.pwaAudit.confirmedAt ||
            typeof reply.ok !== 'boolean') throw Error('Missing confirmation');
        const current = accept(reply.pwaAudit);
        pending = pendingBase = null;
        if (!reply.ok) {
          error = reply.error || 'The Hub declined this request. Review the updated settings.';
          return;
        }
        const action = request.action;
        if (!current || stale() || !confirmed(request)) {
          error = 'The Hub replied with different or older data. Review the latest status.';
          if (!current) disconnected = true;
          return;
        }
        if (['setTime', 'setMode', 'enable'].includes(action)) draft = null;
        if (action === 'report') {
          if (reply.already && !reply.investigationId && !reply.changed) {
            notice = 'A replay is already pending. Your new note has not been sent.';
          } else {
            note = symptom = reportApp = '';
            // Prefer the live receipt in details, which may already be newer
            // than the command acknowledgement (especially after a retry).
            const latest = latestReport(rowOf(request.app));
            const shown = page === screen && latest && latest.id === reply.reportId && reportDelivery(latest);
            notice = shown ? '' : reportDelivery(reply) || 'Report saved.';
          }
        } else if (action === 'run') {
          chosen = null;
          includeDisabled = false;
          notice = reply.already ? 'A check is already running.' : reply.apps?.length === 0 ? 'No apps due.' : 'Check requested.';
        } else if (action === 'investigate') notice = reply.already ? '' : 'Investigation requested.';
        else if (action === 'cancel') notice = 'Cancellation requested. Unfinished apps stay due.';
        else if (action === 'enable') notice = reply.queued ? 'Automatic checks on. First check queued.' : 'Automatic checks on.';
        else notice = reply.note === 'tomorrow' ? 'Saved for tomorrow.' : 'Saved.';
        if (page === screen && ['enable', 'run', 'report'].includes(action)) {
          stack = [];
          if (action === 'report') stack.push({ page: 'home' });
          show(action === 'report' ? 'detail' : 'home', action === 'report' ? request.app : '');
        }
        S.syncData({ force: true }).catch(() => {});
      } catch {
        // A transport failure says nothing about whether the Hub acted.
        // Only a confirmed setting can also be reconciled from a snapshot.
      } finally {
        if (audit?.deviceId === host && (!pending || pending === request)) {
          busy = false;
          render();
          updateDashboard();
        }
      }
    }

    dialog.addEventListener('keydown', e => e.stopPropagation());
    dialog.addEventListener('cancel', e => {
      if (stack.length) {
        e.preventDefault();
        back();
      }
    });
    dialog.addEventListener('input', e => {
      if (e.target.id === 'speed-note') note = e.target.value;
    });
    dialog.addEventListener('change', e => {
      const { id, dataset, name, value, checked } = e.target;
      if (pending || S.isPinLocked()) return;
      if (id === 'speed-time' || dataset.mode) {
        const row = rowOf(dataset.mode);
        draft = row ? value === row.mode ? null : { app: row.app, mode: value } :
          value === audit.schedule.time && value ? null : { time: value };
        checkPreview();
        return;
      }
      if (id === 'speed-app') reportApp = value;
      if (name === 'speed-symptom') symptom = value;
      if (id === 'speed-disabled') {
        includeDisabled = checked;
        if (!checked) for (const r of audit.apps) if (!active(r)) chosen.delete(r.app);
      }
      if (dataset.choose) {
        const r = rowOf(dataset.choose);
        if (r && checked && (active(r) || includeDisabled)) chosen.set(r.app, r.mode);
        else chosen.delete(dataset.choose);
      }
      render();
    });

    function changeSetting(action, fields = {}) {
      submit({ action, ...fields, ...(v2() ? { expectedRev: audit.rev } : {}) });
    }

    dialog.addEventListener('click', e => {
      if (S.isPinLocked()) return;
      if (e.target.closest('[data-ide-open-session]')) {
        opener = null;
        return dialog.close();
      }
      e.stopPropagation();
      const target = e.target.closest('[data-speed]');
      if (!target || target.matches(':disabled')) return;
      const { speed: action, app } = target.dataset;
      if (action === 'close') return dialog.close();
      if (action === 'back') return back();
      if (action === 'refresh') return refresh();
      if (action === 'retry') return submit(pending);
      if (action === 'dismiss') {
        pending = pendingBase = null;
        error = notice = '';
        render();
        updateDashboard();
        return;
      }
      if (Object.hasOwn(screens, action)) {
        if (action === 'pick' && !chosen) chosen = new Map((due() || []).map(id => [id, rowOf(id).mode]));
        if (action === 'form' && app && !pending) reportApp = app;
        stack.push({ page, detail, key: target.dataset.dpKey });
        error = notice = '';
        return show(action, app);
      }
      if (pending) return;
      if (action === 'discard') {
        draft = null;
        return checkPreview();
      }
      if (action === 'all' || action === 'clear') {
        if (action === 'all') for (const r of eligible()) chosen.set(r.app, r.mode);
        else chosen.clear();
        return render();
      }
      if (rendered !== audit || stale()) return render();
      switch (action) {
        case 'preview': return checkPreview();
        case 'save':
          if (!draft || !preview) return;
          if (draft.app) return changeSetting('setMode', draft);
          if (audit.schedule.time || !v2()) return changeSetting('setTime', draft);
          return enable(preview.enablePreview);
        case 'enable': return enable(audit.enablePreview);
        case 'pause': case 'resume': return changeSetting(action);
        case 'cancel': return submit({ action });
        case 'skipNext': return changeSetting(action, { skip: !audit.schedule.skipDate });
        case 'archive': case 'restore': return changeSetting('setArchived', { app, archived: action === 'archive' });
        case 'restoreMode': return changeSetting('setMode', { app, mode: 'auto' });
        case 'investigate': return submit({ action, app });
        case 'report':
          if (reportApp && symptom) return submit({ action, app: reportApp, symptom, note: note.trim() });
          return;
        case 'unchecked': return runApps(eligible().filter(gap).map(r => r.app));
        case 'one': return runApps([app]);
        case 'selected': return runApps(selected());
        case 'start': {
          const ids = due();
          if (!ids || ids.length) submit({ action: 'run', scope: 'due', ...(ids ? { apps: ids } : {}) });
        }
      }
    });

    function enable(batch) {
      if (v2() && !audit.schedule.time && !audit.schedule.paused && validBatch(batch)) {
        changeSetting('enable', { time: batch.time, apps: batch.apps });
      }
    }

    function runApps(ids) {
      if (ids.length && !audit.run) submit({ action: 'run', scope: 'apps', apps: ids });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && dialog.open && page === 'home' && audit?.run && !pending &&
          !S.isPinLocked() && navigator.onLine) refresh(true);
    });

    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      clearTimeout(progressTimer);
      progressTimer = null;
      availability = null;
      clearTimeout(staleTimer);
      ++readId;
      reading = false;
      updateDashboard();
      if (!S.isPinLocked() && opener?.isConnected) opener.focus({ preventScroll: true });
      opener = null;
    });

    function open(appId, trigger) {
      if (S.isPinLocked()) return;
      const destination = typeof appId === 'string' && appId;
      if (dialog.open) {
        if (!destination || (page === 'detail' && detail === appId)) return;
        const focus = document.activeElement;
        stack.push({ page, detail, key: focus?.dataset.dpKey, field: focus?.id,
          selection: focus?.id === 'speed-note' ? [focus.selectionStart, focus.selectionEnd] : null });
        show('detail', appId);
        return refresh();
      }
      sync();
      opener = trigger || document.activeElement;
      S.closeStatusPopovers();
      dialog.showModal();
      if (destination) {
        stack = [{ page: 'home' }];
        show('detail', appId);
      } else if (pending || draft || page === 'form' && (note || symptom || reportApp) || page === 'pick' && chosen) {
        show(page, detail);
      } else {
        stack = [];
        show('home');
      }
      refresh();
    }
    // The browser work line on the home screen changes without a new speed report.
    function repaint() {
      if (dialog.open) S.domPatch.runWhenPointerFree(body, 'pwa-speed', render);
    }
    return { open, sync, button, repaint };
  }
  S.pwaAudit = createPwaAuditPanel();

  function renderPulseReleaseLineCardHtml() {
    const speed = S.pwaAudit.button();
    const q = typeof S.releaseQueueWithShipNext === 'function' ? S.releaseQueueWithShipNext(S.appState?.releaseQueue) : S.appState?.releaseQueue;
    const list = (k) => (Array.isArray(q?.[k]) ? q[k] : []);
    const releasing = list('releasing');
    const waiting = list('waiting');
    const stale = list('stale');
    const leftOut = list('leftOut');
    // App releases (owner 2026-12-09): THEO, Planner and the other PWAs, drawn by the sidebar's reader (sidebar.js).
    const apps = typeof S.getAppReleaseRows === 'function' ? S.getAppReleaseRows(q) : [];
    const progress = buildReleaseProgressView(q);
    if (!q || (!progress && !q.lock && !releasing.length && !waiting.length && !stale.length && !leftOut.length && !apps.length)) {
      return speed ? `<div class="pwa-ready-card pulse-release-card speed-head" id="pulse-release-line-card">
        <span class="pwa-ready-title">Release Line</span>${speed}</div>` : '';
    }
    // v155.26.0: what a row says beyond its place (a hold, an auto-wake waiting for the owner, the batch a left-out
    // change waits for) is the host's, read through the sidebar's reader (sidebar.js getReleaseEntryMark).
    const entryMark = typeof S.getReleaseEntryMark === 'function' ? S.getReleaseEntryMark : () => null;
    // v119: a change with no entry ticket or held back, main failing a check, a check set aside (see sidebar.js).
    const holdCaptions = typeof S.renderReleaseHoldCaptionsHtml === 'function' ? S.renderReleaseHoldCaptionsHtml(q) : '';
    // Counted from the rows' own words, so the subtitle never names a hold its rows do not show.
    const noTicketCount = waiting.filter((e) => Boolean(e?.noTicket) && Boolean(entryMark(e, 'hold'))).length;
    const mainRed = Boolean(q.mainRed && Number(q.mainRed.until) > Date.now());
    const asideCount = (Array.isArray(q.gatesAside) ? q.gatesAside : []).filter((g) => g && Number(g.until) > Date.now()).length;
    const leftOutMarks = leftOut.map((e) => entryMark(e, 'wake', 'wait'));
    const attentionCount = leftOutMarks.filter((m) => m?.kind === 'wake').length;
    // No slow or speed check counts since the speed check after each release was retired (2026-12-18).
    const appsReleasing = apps.filter((e) => e.stage === 'releasing').length;
    const appsLeftOut = apps.filter((e) => e.stage === 'left_out').length;
    const tone =
      progress?.attention || attentionCount > 0 || mainRed || noTicketCount > 0
        ? 'is-partial'
        : releasing.length || appsReleasing
          ? 'is-ready'
          : '';
    const open =
      S.pulseReleaseCardOpen === null
        ? Boolean(progress || attentionCount > 0 || leftOut.length || releasing.length || mainRed || noTicketCount > 0 || appsReleasing || appsLeftOut)
        : Boolean(S.pulseReleaseCardOpen);
    const waitingTotal = Math.max(waiting.length, Number(q.waitingTotal) || 0);
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const findRow = (hint) => {
      if (!hint || !/^[0-9a-f]{8}$/.test(String(hint.idPrefix || ''))) return null;
      return (
        rows.find(
          (r) =>
            r &&
            r.id &&
            String(r.id).toLowerCase().startsWith(hint.idPrefix) &&
            (S.liveProviderOf(r.provider)) === hint.provider
        ) || null
      );
    };
    const parts = [];
    const pushRow = (e, cls, badge, rightText, glyph = '', waitingRow = false, lm = null) => {
      const linked = findRow(e?.session);
      const prov = e?.session ? (S.liveProviderOf(e.session.provider)) : '';
      const toneCls = lm?.kind === 'wake' && lm.tone === 'amber' ? ' is-amber' : '';
      const tip = [e?.summary, e?.branch, lm?.tip, e?.why].filter(Boolean).join(' · ');
      const openAttrs = linked
        ? ` role="button" tabindex="0" data-ide-open-session="${S.esc(linked.id)}" data-session-prov="${prov}"`
        : '';
      const retryDev = e?.wakeDeviceId || linked?.deviceId || q.bestReleaseQueueDeviceId || '';
      const wakeCtrl = lm
        ? `<span class="ide-rl-wake-pill is-${lm.tone || 'wait'}" data-micro-tip="${S.esc(lm.tip)}">${S.esc(lm.label)}</span>` +
          (lm.retry
            ? `<button type="button" class="ide-link-pill ide-rl-retry-btn" data-rl-retry="${S.esc(e.id)}" data-rl-device="${S.esc(retryDev)}" data-micro-tip="Reset auto-wake guard and retry headless wake now">Retry</button>`
            : '')
        : waitingRow && typeof S.renderReleaseShipNextHtml === 'function'
          ? S.renderReleaseShipNextHtml(e, q.bestReleaseQueueDeviceId || linked?.deviceId || '', waitingTotal)
          : '';
      parts.push(`
        <div class="ide-bg-row ide-rl-row ${cls}${toneCls}"${openAttrs} data-micro-tip="${S.esc(tip)}">
          ${S.renderReleaseBadgeHtml(badge, lm?.icon || glyph)}
          ${S.PROVIDER_ICONS[prov] ? `<span class="prov-glyph">${S.PROVIDER_ICONS[prov]}</span>` : ''}
          <span class="ide-bg-copy">
            <span class="ide-bg-title">${S.esc(e?.label || e?.id || '')}</span>
            <span class="ide-bg-sub">${S.esc(e?.summary || e?.branch || '')}</span>
            ${lm?.tip || e?.why ? `<span class="ide-rl-why">${S.esc([lm?.tip, e?.why].filter(Boolean).join(' · '))}</span>` : ''}
          </span>
          <span class="ide-bg-right tabular">${wakeCtrl}<span class="ide-bg-age">${S.esc(rightText || '')}</span></span>
        </div>
      `);
    };
    if (q.offline) {
      parts.push(
        `<div class="ide-rl-caption is-offline"><span>Cloudflare not reached${q.lastOkAt ? `: ${S.esc(S.timeAgo(q.lastOkAt))}` : ''}</span></div>`
      );
    }
    if (progress) parts.push(progress.html);
    if (holdCaptions) parts.push(holdCaptions);
    // Who holds the release lock: a tip on the PC's release list, text where there is no hover.
    const lockHolder = [q.lock?.holder, q.lock?.pc].filter(Boolean).join(' on ');
    if (lockHolder) parts.push(`<div class="ide-rl-why">Release lock: ${S.esc(lockHolder)}</div>`);
    for (const e of releasing) {
      pushRow(e, 'is-releasing', 'Releasing', q.lock?.version ? `v${q.lock.version}` : 'in batch', 'relShip');
    }
    const cap = Math.max(1, Number(q.nextBatchSize) || 3);
    waiting.forEach((e, i) => {
      const pos = Number(e?.pos) || i + 1;
      const hold = entryMark(e, 'hold');
      if (hold) {
        pushRow(
          { ...e, why: `${hold.tip} · ${pos} of ${waitingTotal} in line, place kept` },
          `is-left${hold.tone === 'amber' ? ' is-amber' : ''}`,
          hold.label,
          hold.label,
          hold.icon,
          true
        );
        return;
      }
      pushRow(e, pos <= cap ? 'is-next' : '', `#${pos}`, e?.queuedAt ? S.timeAgo(e.queuedAt) : '', '', true);
    });
    leftOut.forEach((e, i) => {
      pushRow(e, 'is-left', 'Left out', e?.leftOutAt ? S.timeAgo(e.leftOutAt) : '', 'relLeft', false, leftOutMarks[i]);
    });
    for (const e of stale) {
      const h = Number(e?.quietHours) || 0;
      const quiet = h >= 24 ? `${Math.floor(h / 24)}d+ quiet` : h ? `${h}h+ quiet` : 'quiet';
      pushRow(e, 'is-stale', 'Stale', quiet, 'relStale');
    }
    if (apps.length && typeof S.renderAppReleaseRowsHtml === 'function') parts.push(S.renderAppReleaseRowsHtml(q));
    const subParts = [];
    if (progress && !open) subParts.push(progress.summary);
    else if (progress && !waitingTotal && !releasing.length) {
      subParts.push(progress.count === 1 ? 'ISABI' : `ISABI · ${progress.count} submissions`);
    }
    if (mainRed) subParts.push('main fails a check');
    if (releasing.length + appsReleasing) subParts.push(`${releasing.length + appsReleasing} releasing`);
    if (waitingTotal) subParts.push(`${waitingTotal} waiting`);
    if (appsLeftOut) subParts.push(`${appsLeftOut} app${appsLeftOut > 1 ? 's' : ''} left out`);
    if (noTicketCount) subParts.push(`${noTicketCount} without a ticket`);
    if (asideCount) subParts.push(`${asideCount} check${asideCount > 1 ? 's' : ''} set aside`);
    if (attentionCount) subParts.push(`${attentionCount} needs wake check`);
    else if (leftOut.length) {
      // Every left-out change waits for a batch: say which, in the host's words ("wakes after v1"); several waiting on
      // one batch read "after v1" (the host's `after`), whatever each does once it ends.
      const waits = leftOutMarks.filter((m) => m?.kind === 'wait');
      const afters = [...new Set(waits.map((m) => m.after || ''))];
      if (leftOut.length === 1 && waits.length === 1) {
        subParts.push(`1 left out (${waits[0].label.toLowerCase()})`);
      } else if (waits.length === leftOut.length && afters.length === 1 && afters[0]) {
        subParts.push(`${leftOut.length} left out (after ${afters[0]})`);
      } else {
        subParts.push(`${leftOut.length} left out`);
      }
    }
    if (stale.length) subParts.push(`${stale.length} stale`);
    // An older host's ISABI stopwatch status (`q.stopwatch`) is not drawn: retired 2026-12-18 with the speed check after
    // each release. PWA Speed has its own button above.
    const sub = subParts.length
      ? subParts.join(' · ')
      : q.lock
        ? 'Release lock active'
        : `${apps.length} app release${apps.length > 1 ? 's' : ''}`;
    return `
      <div class="pwa-ready-card pulse-release-card ${tone} ${open ? 'is-open' : ''}" id="pulse-release-line-card">
        ${speed ? '<div class="speed-head">' : ''}
        <button type="button" class="pwa-ready-head" data-pulse-rel-toggle="1" aria-expanded="${open ? 'true' : 'false'}" aria-controls="pulse-release-line-body">
          <span class="pwa-ready-head-main">
            <span class="pwa-ready-title">Release Line</span>
            <span class="meta-timestamp">${S.esc(sub)}</span>
          </span>
          <span class="pwa-ready-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
        </button>
        ${speed ? speed + '</div>' : ''}
        <div class="pwa-ready-body" id="pulse-release-line-body" ${open ? '' : 'hidden'}>${parts.join('')}</div>
      </div>
    `;
  }

  // Release Lanes Phase 5 on the release card (owner 2026-12-10: "each tier's count, misses and drill status from the
  // report, turning green when ready"). Every state word is isabi's tier_shadow_report.py's, as sent by the PC the
  // fleet pick chose (theo-hub unsaved-work.js refreshReleaseTiers -> releaseQueue.tiers; transport.js
  // pickFleetReleaseTiers): a tier is green when that report says ready or live. Each PC's report reads only its own
  // shadow log, and a preflight logs its miss on the PC its session ran on, so the other PCs' copies (`tiersOthers`)
  // add their misses and their drill (red-team 2026-12-10): a tier the chosen report calls ready but with a miss on
  // another PC is held back, red, and never offered for the owner's yes. A miss is news (item, open card) for 7 days;
  // it stays drawn after that. Shared by the Pulse card and the desktop release popover. Null when there is nothing
  // to show: no report, or Phase 5 is over (every tier live with its live batches logged).
  const RELEASE_TIER_MISS_NEWS_MS = 7 * 24 * 3600 * 1000;
  // A Send drill tap (runTierDrill below): its row reads "Asking" until that PC's line says the drill is asked or sent
  // (90 s at most), so a second tap never asks twice.
  const TIER_DRILL_START_MS = 90 * 1000;
  const tierDrillStarts = new Map(); // device id -> until (ms)
  function isTierDrillStarting(devId) {
    const until = tierDrillStarts.get(devId) || 0;
    if (!until) return false;
    if (Date.now() > until) {
      tierDrillStarts.delete(devId);
      return false;
    }
    return true;
  }

  function formatTierLockSecs(secs) {
    const s = Math.max(0, Math.round(Number(secs) || 0));
    if (s < 90) return `${s} s`;
    const m = Math.round(s / 60);
    return m < 90 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  }

  // "Say yes" (owner 2026-12-11, "#3"): a ready tier's row on the card, and a tap on that tier's ready push, open a new
  // session with the request to switch it on filled in. Nothing is sent: the owner reads it and taps Send. Offered only
  // where the card itself offers the switch: the tier reads ready (theo-hub strips readiness from a count not every
  // PC is in), no other PC's copy holds a miss in it, it is not live yet, and the report names a setting that holds it
  // (so the phone drill has its receipt). The setting it pins keeps the tiers this card reads live, so the session runs
  // the report again first, with ISABI_TIERS unset (a PC's own environment never becomes the committed default), and
  // stops unless the tier still reads ready AND exactly those tiers read live (red-team 2026-12-11: a second yes sent
  // before the first shipped, or a tier live only in one PC's environment, would otherwise switch a tier back off). A
  // draft opened from an older state therefore cannot switch anything on by itself.
  // Since 2026-12-12 ("#1") the request is one isabi command, `tier_shadow_report.py --switch <tier> --live <tiers>`:
  // it does that count itself, writes both pins dated, refuses to fill OWNER_PHONE_DRILL without the owner's own words,
  // and never ships; the session then runs the tier checks and the tools lane.
  const TIER_YES_KEY_RE = /^[a-z][a-z0-9_-]{0,23}$/;   // theo-hub unsaved-work.js RELEASE_TIER_KEY_RE
  const TIER_READY_PUSH_TAG_RE = /^isabi-tier-ready-([a-z][a-z0-9_-]{0,23})$/;   // unsaved-work.js buildTierReadyPushPlans
  const TIER_YES_PUSH_WAIT_MS = 15000;
  // The request's own shape (buildTierYesPrompt; a draft saved under v155.51.0's four steps still reads as one), so the
  // new-session box can tell one of these from the owner's text.
  const TIER_YES_REQUEST_RE = /^Yes: switch the ([^\n]{1,64}) release tier on\.\n\nThe ISABI release card reads it ready for my yes: [^\n]*\n\n1\. In isabi, [^\n]*\n2\. [^\n]*\n3\. [^\n]*(?:\n4\. [^\n]*)?$/;

  function buildTierYesPrompt(offer) {
    const name = offer.name;
    return [
      `Yes: switch the ${name} release tier on.`,
      '',
      `The ISABI release card reads it ready for my yes: ${offer.evidence} full runs that shipped, ${offer.shadow} ${name} batches in shadow, 0 misses. Live now: ${offer.liveNames || 'none'}.`,
      '',
      `1. In isabi, on a fresh branch from main, run \`python build/tier_shadow_report.py --switch ${offer.key} --live ${offer.liveKeys || 'none'}\`. It counts again with ISABI_TIERS unset and writes both pins, dated, only if ${name} still reads ready and the same tiers are live. If it refuses, stop and tell me why.`,
      '2. If it asks about the phone drill, ask me whether the drill push reached my phone. Only if I say it did, run the command it prints, with my answer as `--drill-word`; if it did not, stop and tell me (the drill runs again first). Never answer that for me.',
      '3. Run `python build/verify_release_tiers.py`, commit both files in one change, then ship it through the tools lane. If `TIERS_DEFAULT` changes on main before it ships, stop and ask me.'
    ].join('\n');
  }

  let tierYesSyncQueued = false;

  // The tier a Say yes request in the new-session box is for (its name), or '' for anything else.
  function tierYesRequestName(text) {
    const m = TIER_YES_REQUEST_RE.exec(String(text || '').trim());
    return m ? m[1] : '';
  }

  function buildReleaseTiersView(q, nowMs = Date.now()) {
    const t = q?.tiers && typeof q.tiers === 'object' && Number(q.tiers.v) === 1 ? q.tiers : null;
    const tiers = Array.isArray(t?.tiers) ? t.tiers.filter((x) => x && x.key) : [];
    if (!t || !tiers.length) return null;
    const bar = t.bar && typeof t.bar === 'object' ? t.bar : {};
    const liveExit = Number(bar.liveExitBatches) || 0;
    if (liveExit > 0 && tiers.every((x) => x.live && (Number(x.liveBatches) || 0) >= liveExit)) return null;
    const of = (n, total) => (Number(total) > 0 ? `${n} of ${total}` : String(n));
    const slash = (n, total) => (Number(total) > 0 ? `${n}/${total}` : String(n));
    // A count toward the report's bar: "3 of 15 batches" below it, "16 batches, bar met" once past it.
    const toward = (n, total, unit) => (Number(total) > 0 ? (n < total ? `${n} of ${total} ${unit}` : `${n} ${unit}, bar met`) : `${n} ${unit}`);
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const names = (list) => list.map((x) => x.name).join(', ');
    const nameOf = (key) => tiers.find((x) => x.key === key)?.name || (key === 'shared' ? 'Shared core' : key);
    const fleet = typeof S.getUnifiedFleetDevices === 'function' ? S.getUnifiedFleetDevices() : [];
    const pcOf = (devId) => {
      if (!devId || fleet.length <= 1) return '';
      const d = fleet.find((x) => x && x.id === devId);
      return d ? String(d.name || d.hostname || '').trim() : '';
    };
    const pcName = pcOf(q.tiersDeviceId);
    const others = (Array.isArray(q.tiersOthers) ? q.tiersOthers : [])
      .filter((o) => o && o.tiers && typeof o.tiers === 'object' && Number(o.tiers.v) === 1)
      .map((o) => ({ pc: pcOf(o.devId) || 'another PC', t: o.tiers }));
    const elsewhere = new Map(); // tier key -> [{ n, pc }]: misses the other PCs' logs hold in that tier
    for (const o of others) {
      for (const x of Array.isArray(o.t.tiers) ? o.t.tiers : []) {
        const n = Number(x?.misses) || 0;
        if (n > 0 && x.key) elsewhere.set(x.key, [...(elsewhere.get(x.key) || []), { n, pc: o.pc }]);
      }
    }
    const elsewhereN = (key) => (elsewhere.get(key) || []).reduce((sum, e) => sum + e.n, 0);
    const elsewhereWords = (key) => (elsewhere.get(key) || []).map((e) => `${plural(e.n, 'miss', 'misses')} on ${e.pc}`).join(', ');
    const ready = tiers.filter((x) => x.ready && !x.live);
    const readyClean = ready.filter((x) => !elsewhereN(x.key));
    const heldBack = ready.filter((x) => elsewhereN(x.key));
    // A count not every PC is in (owner 2026-12-11, "#2"): the host strips `ready` and says why (`held`, the report's
    // first reason) and which tiers its rows call ready (`heldReady`), so such a tier reads "Held", never a bare "10/10".
    const held = t.held && typeof t.held === 'object' && !Array.isArray(t.held) ? t.held : null;
    const heldKeys = new Set(held && Array.isArray(t.heldReady) ? t.heldReady.map(String) : []);
    // A miss on another PC outranks the wait (red-team round 1): such a tier stays red, never "reads ready by itself".
    const heldFleet = tiers.filter((x) => heldKeys.has(x.key) && !x.live && !x.ready && !elsewhereN(x.key));
    const live = tiers.filter((x) => x.live);
    const evidence = Number(t.evidence) || 0;
    const missTotal = (Number(t.missCount) || 0) + others.reduce((sum, o) => sum + (Number(o.t.missCount) || 0), 0);
    const missRows = [
      ...(Array.isArray(t.misses) ? t.misses : []).map((m) => ({ m, pc: pcName })),
      ...others.flatMap((o) => (Array.isArray(o.t.misses) ? o.t.misses : []).map((m) => ({ m, pc: o.pc })))
    ]
      .filter((r) => r.m && typeof r.m === 'object')
      .sort((a, b) => (Number(b.m.at) || 0) - (Number(a.m.at) || 0));
    const recentMisses = missRows.filter((r) => Number(r.m.at) > 0 && nowMs - Number(r.m.at) < RELEASE_TIER_MISS_NEWS_MS).length;
    // The drill as the chosen report counts it, so the row and the report's "drill first" never disagree (red-team
    // round 2). Since isabi 2026-12-11 the report counts the newest drill a phone took on any PC (`own: false` and `pc`
    // when it was another's); a copy from older isabi tools counts its own PC's only, so a drill a phone took on another
    // PC is still named beside it.
    const drill = t.drill && typeof t.drill === 'object' ? t.drill : null;
    const drillOk = Boolean(drill && Number(drill.ok) > 0);
    const drillFailed = Boolean(drill && !drillOk);
    const drillElsewhere = drillOk
      ? null
      : others
          .filter((o) => o.t.drill && typeof o.t.drill === 'object' && Number(o.t.drill.ok) > 0)
          .sort((a, b) => (Number(b.t.drill.sentAt) || 0) - (Number(a.t.drill.sentAt) || 0))[0] || null;
    // PCs whose newest drill no phone took while another PC's counts (red-team round 1): each gets an amber row, so a
    // PC whose own urgent notices may not arrive is never hidden behind "Done".
    const drillFailedOn = drillOk && Array.isArray(t.drillFailedOn) ? t.drillFailedOn.filter((x) => x && x.pc).slice(0, 3) : [];
    // The drill from the card (owner 2026-12-12, "#2"): a drill row asks one PC's THEO service for the drill, as
    // `python build/release_batch.py sweep-drill` typed there would (theo-hub requestReleaseTierDrill). Each PC's copy
    // names itself as the release room does (`pc`), says whether its service takes the drill (`canDrill`) and whether
    // one it was asked for is on its way (`drillAsk`). The row's PC is the chosen copy's, or the one the row names.
    const tierCopies = [
      { devId: String(q.tiersDeviceId || ''), t },
      ...(Array.isArray(q.tiersOthers) ? q.tiersOthers : [])
        .filter((o) => o && o.tiers && typeof o.tiers === 'object' && Number(o.tiers.v) === 1)
        .map((o) => ({ devId: String(o.devId || ''), t: o.tiers }))
    ];
    const copyOfPc = (name) => (name ? tierCopies.find((c) => typeof c.t.pc === 'string' && c.t.pc === name) || null : null);
    const drillTargets = [];
    const drillAction = (copy) => {
      if (!copy || !copy.devId) return '';
      const where = String(copy.t.pc || pcOf(copy.devId) || 'that PC');
      const ask0 = copy.t.drillAsk && typeof copy.t.drillAsk === 'object' ? copy.t.drillAsk : null;
      // A PC's word that a drill is on its way ages out as the PC's own does (asked 30 min, sent 10 min): an offline
      // PC's last copy must not say "in a moment" for good (red-team round 1, Low).
      const askAge = ask0 ? Date.now() - (Number(ask0.at) || 0) : Infinity;
      const ask = ask0 && askAge < (ask0.state === 'asked' ? 30 : 10) * 60 * 1000 ? ask0 : null;
      if (ask && (ask.state === 'asked' || ask.state === 'sent')) {
        tierDrillStarts.delete(copy.devId);   // the host's own word now: never "Asking" after it
        return ask.state === 'asked'
          ? `<span class="ide-rl-wake-pill is-wait" data-micro-tip="${S.esc(`${where}'s THEO service has the drill and pushes it to every THEO phone in a moment.`)}">Asked</span>`
          : `<span class="ide-rl-wake-pill is-wait" data-micro-tip="${S.esc(`${where} pushed the drill. Its tier report counts it within a minute or two.`)}">Sent</span>`;
      }
      if (isTierDrillStarting(copy.devId)) {
        return `<span class="ide-rl-wake-pill is-wait" data-micro-tip="${S.esc(`Asking ${where}'s THEO service for the drill`)}">Asking</span>`;
      }
      const dev = fleet.find((d) => d && d.id === copy.devId);
      if (copy.t.canDrill !== true || (dev && dev.online === false)) return '';
      if (!drillTargets.includes(copy.devId)) drillTargets.push(copy.devId);
      return `<button type="button" class="ide-link-pill ide-rl-retry-btn ide-rl-drill-btn" data-tier-drill="${S.esc(copy.devId)}" data-micro-tip="${S.esc(`Asks ${where}'s THEO service to send the drill now: one urgent notice marked DRILL to every THEO phone, as python build/release_batch.py sweep-drill would there. Nothing fails and no lane freezes.`)}">Send drill</button>`;
    };
    const parts = [];
    const row = (cls, badge, title, sub, right, tip = '', action = '') =>
      parts.push(`
        <div class="ide-bg-row ide-rl-row ide-rl-tier-row ${cls}" data-micro-tip="${S.esc(tip || sub)}">
          ${S.renderReleaseBadgeHtml(badge, '')}
          <span class="ide-bg-copy">
            <span class="ide-bg-title">${S.esc(title)}</span>
            <span class="ide-bg-sub">${S.esc(sub)}</span>
          </span>
          <span class="ide-bg-right tabular">${action}<span class="ide-bg-age">${S.esc(right || '')}</span></span>
        </div>
      `);
    // The tiers the report's setting switches on (it names every tier ready and every tier live), and the Say yes
    // offers: one per ready tier, each with the setting that tier's yes writes (the live tiers kept, report order).
    const switchKeys = new Set(t.switchSetting && !t.waitsForDrill ? String(t.switchSetting).split(/[\s,;+|]+/).filter(Boolean) : []);
    // The setting a tier's yes writes: the tiers live now plus that one (report order).
    const settingFor = (x) => tiers.filter((y) => (y.live || y.key === x.key) && TIER_YES_KEY_RE.test(y.key)).map((y) => y.key).join(',');
    // "Yes sent" (owner 2026-12-12, "#2"): once a tier's yes request was sent as a new session, on this device or any
    // other (js/chat.js tierYesStartFor, THEO Store `grouping_starts`), every row of that tier until it reads live
    // carries "Yes sent", which opens that session, instead of a second Say yes. Keyed by the setting the yes writes, so
    // a yes given while other tiers were live no longer counts once they change. { state: 'started', threadId,
    // provider } or { state: 'sent' } (queued for a PC, its session not known yet), or null.
    const yesSentOf = (x) => {
      if (x.live || !TIER_YES_KEY_RE.test(x.key) || typeof S.tierYesStartFor !== 'function') return null;
      const k = S.tierYesStartKey?.(x.key, settingFor(x)) || '';
      const s = k ? S.tierYesStartFor(k) : null;
      return s && (s.state === 'sent' || (s.state === 'started' && s.threadId)) ? s : null;
    };
    const yesSent = [];
    const sentOf = new Map();
    for (const x of tiers) {
      const s = yesSentOf(x);
      if (!s) continue;
      sentOf.set(x.key, s);
      yesSent.push({ key: x.key, name: String(x.name || x.key), start: s });
    }
    // A yes sent from another device reaches this card by itself (red-team 2026-12-12, High: a desktop on the local
    // bridge reads `grouping_starts` only with a grouping bar on screen): while a tier could take a yes, the card asks
    // the store, at most every 45 s (js/chat.js syncGroupingStarts), off the render.
    if (!tierYesSyncQueued && tiers.some((x) => !x.live && (x.ready || heldKeys.has(x.key)))) {
      tierYesSyncQueued = true;
      setTimeout(() => {
        tierYesSyncQueued = false;
        S.syncTierYesStarts?.();
      }, 0);
    }
    const yes = [];
    const yesOffer = (x) => {
      if (!TIER_YES_KEY_RE.test(x.key) || !switchKeys.has(x.key)) return null;
      const live = tiers.filter((y) => y.live && TIER_YES_KEY_RE.test(y.key));
      const offer = {
        key: x.key,
        name: String(x.name || x.key),
        setting: settingFor(x),
        liveNames: live.map((y) => String(y.name || y.key)).join(', '),
        liveKeys: live.map((y) => y.key).join(','),
        evidence,
        shadow: Number(x.shadow) || 0
      };
      yes.push(offer);
      return offer;
    };
    const yesSentButton = (x) => {
      const s = sentOf.get(x.key);
      if (!s) return '';
      const nm = String(x.name || x.key);
      return s.state === 'started'
        ? `<button type="button" class="ide-link-pill ide-rl-retry-btn ide-rl-yes-btn is-sent" data-tier-yes-sent="${S.esc(x.key)}" data-ide-open-session="${S.esc(s.threadId)}" data-session-prov="${S.esc(s.provider || '')}" data-micro-tip="${S.esc(`Your yes for ${nm} is sent. Opens that session.`)}">Yes sent</button>`
        : `<button type="button" class="ide-link-pill ide-rl-retry-btn ide-rl-yes-btn is-sent" data-tier-yes-sent="${S.esc(x.key)}" aria-disabled="true" data-micro-tip="${S.esc(`Your yes for ${nm} is sent and waits for a PC to start its session.`)}">Yes sent</button>`;
    };
    const yesButton = (offer) =>
      offer
        ? `<button type="button" class="ide-link-pill ide-rl-retry-btn ide-rl-yes-btn" data-tier-yes="${S.esc(offer.key)}" data-micro-tip="${S.esc(`Opens a new session with the request to switch ${offer.name} on filled in. Nothing is sent until you tap Send.`)}">Say yes</button>`
        : '';
    parts.push(
      `<div class="ide-rl-caption" data-micro-tip="${S.esc(`Lead batches that ran every check and shipped. A tier needs ${bar.batches || 'the bar'} of these in all.`)}"><span>Full runs that shipped</span><span class="tabular">${S.esc(Number(bar.batches) > 0 && evidence >= Number(bar.batches) ? `${evidence}, bar met` : slash(evidence, bar.batches))}</span></div>`
    );
    for (const x of tiers) {
      const shadow = Number(x.shadow) || 0;
      const misses = Number(x.misses) || 0;
      const other = elsewhereN(x.key);
      const otherWords = other ? ` · ${elsewhereWords(x.key)}` : '';
      const base = `${toward(shadow, bar.tierBatches, 'in shadow')} · ${plural(misses, 'miss', 'misses')}${otherWords}`;
      if (x.live) {
        const lb = Number(x.liveBatches) || 0;
        const lock = x.liveLockSecs !== undefined ? ` · median lock ${formatTierLockSecs(x.liveLockSecs)}` : '';
        row(
          misses || other ? 'is-left' : 'is-live',
          'Live',
          x.name,
          `Live · ${toward(lb, liveExit, 'live batches')}${lock}${misses ? ` · ${plural(misses, 'miss', 'misses')}` : ''}${otherWords}`,
          slash(lb, liveExit)
        );
      } else if (x.ready && !other) {
        const offer = yesOffer(x);
        const sentBtn = yesSentButton(x);
        row('is-live', 'Ready', x.name, `${base} · ${sentBtn ? 'yes sent' : t.waitsForDrill ? 'phone drill first' : 'ready for your yes'}`, '', '', sentBtn || yesButton(offer));
      } else if (x.ready) {
        row(
          'is-left',
          'Held',
          x.name,
          `${base} · held back`,
          '',
          `Ready on ${pcName ? `${pcName}'s` : 'its'} log, but ${elsewhereWords(x.key)}: a check this tier would skip failed there.`,
          yesSentButton(x)
        );
      } else if (heldKeys.has(x.key) && !other) {
        row(
          'is-stale',
          'Held',
          x.name,
          `${base} · waits for every PC's count`,
          '',
          'Ready on the rows read, but the count is not one every PC is in yet (Fleet count below says why). It reads ready again by itself once it is.',
          yesSentButton(x)
        );
      } else {
        row(misses || other ? 'is-left' : shadow > 0 ? 'is-next' : '', slash(shadow, bar.tierBatches), x.name, base, '', '', yesSentButton(x));
      }
    }
    // Why the count is not one every PC is in: isabi's own reason (tier_shadow_report.py fleet.held), or the host's
    // `report` when its run did not finish. The time is the reason's own (a PC's last word, its newest row).
    if (held) {
      const hp = String(held.pc || '').trim() || 'another PC';
      const hn = Number(held.n) || 0;
      const hAt = Number(held.at) > 0 ? Number(held.at) : 0;
      const ago = hAt ? S.timeAgo(hAt) : '';
      const why = {
        stale: [`Waiting for ${hp}'s word`, `${hp} last said its rows are all in the release room ${ago || 'over a day ago'}. No tier reads ready until every PC has said so within a day.`],
        newer: [`Waiting for ${hp}'s word on newer rows`, `${hp} logged rows after its last word that its rows are all in the release room.`],
        unsent: [`${hp} has ${plural(hn, 'row', 'rows')} not in the room yet`, `${hp} said it has ${plural(hn, 'row', 'rows')} not in the release room yet; its next report run sends them.`],
        behind: [`${hp}'s newest row is not in the room yet`, `${hp} said its rows are all in, but its newest row is not in the release room this PC read.`],
        silent: [`${hp} never said its rows are all in`, `${hp} has rows in the release room but has never said they are all there (no THEO service on it runs the tier report).`],
        // Owner 2026-12-12 ("#1"): a PC THEO pairs counts too, rows or none.
        unheard: [`${hp} never said a word`, `THEO pairs ${hp}, but its THEO service has never told the release room its rows are all there (it runs no tier report that reads the room yet). A batch it led or a miss it found may be missing, so no tier reads ready until it says so.`],
        paired: ['THEO\'s list of paired PCs is not read', 'The tier report could not read THEO\'s list of the PCs it pairs: none written yet, or not renewed within a day (the THEO service renews it while it reads its fleet). No tier reads ready until it can.'],
        own: hn
          ? [`${plural(hn, 'row', 'rows')} of ${hp} not in the room yet`, `${hp} could not send ${plural(hn, 'row', 'rows')} to the release room; its next report run sends them.`]
          : [`${hp}'s word did not reach the room`, `${hp} could not tell the release room its rows are all in; its next report run tries again.`],
        room: ['The release room could not be read', 'The report could not read the release room and tries again in 10 minutes. The counts may lack another PC\'s rows.'],
        'one-pc': ['Counted on one PC only', 'The report counts one PC\'s log (ISABI_TIER_FLEET=off, --local, or no release room there): no tier is offered from it.'],
        report: ['The tier report did not finish', 'The last run of isabi\'s tier report did not finish. The counts are from before it, and nothing reads ready until a run finishes.']
      }[String(held.kind || '')] || ['Not a count every PC is in', 'The report could not count every PC. Run python build/tier_shadow_report.py to see why.'];
      const more = Number(held.more) || 0;
      row(
        'is-stale',
        heldFleet.length ? 'Held' : 'Wait',
        'Fleet count',
        why[0],
        ago,
        `${why[1]}${more ? ` ${plural(more, 'more reason', 'more reasons')}: python build/tier_shadow_report.py lists them.` : ''}`
      );
    }
    const drillWhen = drill && Number(drill.sentAt) > 0 ? S.timeAgo(drill.sentAt) : '';
    const reportOf = pcName ? `${pcName}'s report` : 'this report';
    // The drill counts fleet-wide (isabi 2026-12-11): one a phone took on another PC is named after it.
    const drillFrom = drill && drill.own === false && drill.pc ? String(drill.pc) : '';
    if (drillOk) {
      row(
        'is-live',
        'Done',
        'Phone notice drill',
        `Reached ${of(Number(drill.ok) || 0, Number(drill.devices) || 0)} THEO devices${drillFrom ? ` · sent from ${drillFrom}` : ''}`,
        drillWhen,
        drillFrom ? `Every PC counts the newest drill a phone took. This one was sent from ${drillFrom}.` : ''
      );
    } else if (drillElsewhere) {
      const act = drillAction(tierCopies[0]);
      row(
        drillFailed ? 'is-left is-amber' : '',
        drillFailed ? 'Again' : 'Owed',
        'Phone notice drill',
        `Done on ${drillElsewhere.pc}; ${reportOf} has not counted it yet`,
        Number(drillElsewhere.t.drill.sentAt) > 0 ? S.timeAgo(drillElsewhere.t.drill.sentAt) : '',
        `Every PC counts a drill a phone took once its report reads the release room (isabi tools from 2026-12-11). To count one there now: python build/release_batch.py sweep-drill on ${pcName || 'the PC whose log is shown'}${act.includes('data-tier-drill') ? ', or Send drill' : ''}.`,
        act
      );
    } else if (drillFailed) {
      // The drill no phone took was sent from the PC it names (another PC's), else from the chosen copy's PC.
      const act = drillAction(drillFrom ? copyOfPc(drillFrom) : tierCopies[0]);
      row(
        'is-left is-amber',
        'Again',
        'Phone notice drill',
        `No phone took it${drillFrom ? ` (sent from ${drillFrom})` : ''}. Run it again before a tier goes on.`,
        drillWhen,
        `No phone took the drill. Run python build/release_batch.py sweep-drill on ${drillFrom || pcName || 'that PC'}${act.includes('data-tier-drill') ? ', or Send drill' : ''}.`,
        act
      );
    } else {
      const act = drillAction(tierCopies[0]);
      row('', 'Owed', 'Phone notice drill', `Not run${pcName ? ` on ${pcName}` : ''} yet. It comes before any tier goes on.`, '', `python build/release_batch.py sweep-drill${act.includes('data-tier-drill') ? ', or Send drill' : ''}`, act);
    }
    for (const f of drillFailedOn) {
      const fpc = String(f.pc);
      const act = drillAction(copyOfPc(fpc));
      row(
        'is-left is-amber',
        'Again',
        `Drill on ${fpc}`,
        `No phone took ${fpc}'s newest drill`,
        Number(f.at) > 0 ? S.timeAgo(f.at) : '',
        `Another PC's drill reached the phone, so it counts, but ${fpc}'s own urgent notices may not arrive. Run python build/release_batch.py sweep-drill on ${fpc}${act.includes('data-tier-drill') ? ', or Send drill' : ''}.`,
        act
      );
    }
    for (const { m, pc } of missRows.slice(0, 6)) {
      const gate = String(m.gate || '');
      row(
        'is-left',
        'Miss',
        `${nameOf(m.tier)}${m.version ? ` · v${m.version}` : ''}`,
        `${gate.split('/').pop() || 'a check the tier would have skipped'}${pc && (others.length || fleet.length > 1) ? ` · ${pc}` : ''}`,
        Number(m.at) > 0 ? S.timeAgo(m.at) : '',
        gate ? `A check this tier would have skipped failed${pc ? ` on ${pc}` : ''}: ${gate}` : ''
      );
    }
    if (heldBack.length) {
      parts.push(
        `<div class="ide-rl-caption is-alert"><span>${S.esc(`${names(heldBack)} held back by a miss on another PC`)}</span></div>`
      );
    } else if (t.switchSetting && readyClean.length) {
      const yesOpen = readyClean.filter((x) => !sentOf.has(x.key));
      const words = yesOpen.length ? `On your yes: ${names(yesOpen)} goes on` : `Yes sent: ${names(readyClean)} goes on once it ships`;
      parts.push(
        `<div class="ide-rl-caption is-ready" data-micro-tip="${S.esc(`release_scope.py TIERS_DEFAULT = "${t.switchSetting}"`)}"><span>${S.esc(words)}</span></div>`
      );
    } else if (t.waitsForDrill && readyClean.length) {
      parts.push('<div class="ide-rl-caption"><span>Ready on the evidence. The phone drill comes first.</span></div>');
    }
    // Rows withdrawn on the owner's word (a false miss) count on no PC; named here as in the push, never hidden.
    const withdrawnN = Number(t.withdrawn) || 0;
    if (withdrawnN > 0) {
      parts.push(
        `<div class="ide-rl-caption" data-micro-tip="${S.esc('Withdrawn with tier_shadow_report.py --withdraw: counted on no PC. The report names each one, who withdrew it and why.')}"><span>${S.esc(`${plural(withdrawnN, 'row', 'rows')} withdrawn on your word`)}</span></div>`
      );
    }
    const shared = Number(t.shared) || 0;
    const asOf = Number(t.asOf) || 0;
    parts.push(
      `<div class="ide-rl-caption"><span>${S.esc(`${plural(shared, 'Shared core batch', 'Shared core batches')}${pcName ? ` · ${pcName}'s log` : ''}`)}</span><span class="tabular">${S.esc(asOf ? `log ${S.timeAgo(asOf)}` : 'no batch yet')}</span></div>`
    );
    const subParts = [];
    const readyOpen = readyClean.filter((x) => !sentOf.has(x.key));
    const readySent = readyClean.filter((x) => sentOf.has(x.key));
    if (readyOpen.length) subParts.push(`${names(readyOpen)} ready`);
    if (readySent.length) subParts.push(`${names(readySent)} yes sent`);
    if (heldBack.length) subParts.push(`${names(heldBack)} held back`);
    if (heldFleet.length) subParts.push(`${names(heldFleet)} waits for every PC`);
    if (live.length) subParts.push(`${names(live)} live`);
    subParts.push(toward(evidence, bar.batches, 'batches'));
    subParts.push(plural(missTotal, 'miss', 'misses'));
    if (drillFailed) subParts.push('drill not received');
    else if (!drill) subParts.push('drill owed');
    else if (drillFailedOn.length) subParts.push(`drill not received on ${drillFailedOn.map((f) => String(f.pc)).join(', ')}`);
    return {
      html: parts.join(''),
      sub: subParts.join(' · '),
      tone: recentMisses > 0 || drillFailed || drillFailedOn.length || heldBack.length || heldFleet.length ? 'is-partial' : readyClean.length || live.length ? 'is-ready' : '',
      // A tier held for the fleet count is news like a ready one: it never drops back to "10/10" unexplained. A tier
      // whose yes is sent stays news until it reads live, so its "Yes sent" (the session) stays one tap away on a desktop.
      news: readyClean.length + heldFleet.length + recentMisses + (drillFailed ? 1 : 0) + drillFailedOn.length,
      readyCount: readyClean.length,
      yes,
      drillTargets,
      yesSent
    };
  }

  // Send drill (owner 2026-12-12, "#2"): asks the PC the button names for the phone notice drill. Only a PC the card on
  // this page's state offers it for; one tap at a time (tierDrillStarts above). The PC itself refuses one while another
  // waits, or within 2 minutes of its last drill's push.
  let tierDrillBusy = false;
  async function runTierDrill(devId) {
    const id = String(devId || '').trim();
    if (!id || tierDrillBusy || S.isPinLocked?.()) return;
    const offered = (buildReleaseTiersView(S.appState?.releaseQueue)?.drillTargets || []).includes(id);
    if (!offered) {
      S.showToast?.('That PC does not offer the drill from here any more. The card says where it stands.');
      S.renderAll?.();
      return;
    }
    tierDrillBusy = true;
    tierDrillStarts.set(id, Date.now() + TIER_DRILL_START_MS);
    S.renderAll?.();
    try {
      const res = await S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'releaseTierDrill',
        subAction: 'releaseTierDrill',
        liveOnly: true,
        targetDeviceId: id
      }).catch(() => null);
      const reply = S.readDirectPcReply ? S.readDirectPcReply(res)?.reply : res?.out;
      const ok = Boolean(res && res.ok !== false && reply && reply.ok !== false && reply.changed === true && reply.skipped !== 'live_only');
      if (ok) {
        S.showToast?.('The drill is on its way: one urgent notice marked DRILL reaches every THEO phone in a moment.');
        S.syncData?.({ force: true })?.catch?.(() => {});
        return;
      }
      tierDrillStarts.delete(id);
      S.renderAll?.();
      S.showToast?.(String(reply?.error || res?.error || 'Could not reach that PC to send the drill'));
    } finally {
      tierDrillBusy = false;
    }
  }

  // The exact requests this tab wrote into the new-session box (newest last, a few kept): only one of these, unedited,
  // may ever be replaced (red-team round 2: an owner's edit to a request is the owner's text).
  const TIER_YES_FILLS_KEY = 'theo_tier_yes_fills_v1';
  function readTierYesFills() {
    try {
      const v = JSON.parse(sessionStorage.getItem(TIER_YES_FILLS_KEY) || '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-6) : [];
    } catch {
      return [];
    }
  }
  function noteTierYesFill(text) {
    const t = String(text || '').trim();
    try {
      sessionStorage.setItem(TIER_YES_FILLS_KEY, JSON.stringify([...readTierYesFills().filter((x) => x !== t), t].slice(-6)));
    } catch {}
  }

  // A tier whose yes is sent already (here or on another device): its session opens, with a toast saying so ('opened');
  // one still queued for a PC only says so ('sent'). Never a second yes.
  function openTierYesSent(sent) {
    if (sent.start.state !== 'started' || !sent.start.threadId) {
      S.showToast?.(`Your yes for ${sent.name} is sent and waits for a PC to start its session.`);
      return 'sent';
    }
    const sid = String(sent.start.threadId);
    const prov = String(sent.start.provider || '');
    S.closeFloatingUiMenus?.();
    S.closeStatusPopovers?.();
    S.deactivateInbox?.();
    S.flushComposerDraftSave?.();
    S.ensureEditorTabOpen?.(sid, { explicit: true });
    S.setPinnedNav?.({ threadId: sid, provider: prov, durationMs: 45000 });
    S.prefs.selectedThreadId = sid;
    S.prefs.lastReplyThreadId = sid;
    S.prefs.composerMode = 'reply';
    S.noteSplitActiveThreadSelected?.(sid);
    S.prefs.activeTab = 'chat';
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.switchTab('chat');
    S.renderAll?.();
    Promise.resolve(S.fetchThreadDetail?.(sid, prov)).catch(() => {});
    S.showToast?.(`Your yes for ${sent.name} is sent already: this is its session.`);
    return 'opened';
  }

  // Say yes: a new session with the tier's switch request filled in (buildTierYesPrompt), never sent. Returns true when
  // the request is in the box and on screen; false, with nothing changed, when the card on the state this page holds
  // does not offer that tier's yes; 'shown', with a toast, when the draft is this tier's request edited (or written in
  // another tab): brought to the front unchanged; 'kept', with nothing changed and a toast, when the new-session draft
  // holds anything else. Such a draft is never touched (red-team 2026-12-11): its text, files, parent link, group,
  // model and a phase handoff still loading all stay, and two tiers never share one draft. An unedited request this
  // tab wrote for this tier is replaced with today's words (one copy). A tier whose yes is sent already: 'opened' or
  // 'sent' (openTierYesSent), before anything else.
  function startTierYesSession(key) {
    if (S.isPinLocked?.() || typeof S.enterNewSessionMode !== 'function') return false;
    const view = buildReleaseTiersView(S.appState?.releaseQueue);
    const sent = (view?.yesSent || []).find((o) => o.key === String(key || ''));
    if (sent) return openTierYesSent(sent);
    const offer = (view?.yes || []).find((o) => o.key === String(key || ''));
    if (!offer) return false;
    const draft = S.peekNewSessionDraft?.();
    if (!draft) return false;
    const draftText = String(draft.text || '').trim();
    const draftTier = tierYesRequestName(draftText);
    const ownFill = Boolean(draftText && draftTier === offer.name && readTierYesFills().includes(draftText));
    // The new-session draft brought to the front exactly as it is: open already (the chat comes forward), or opened as
    // it was saved (its provider, link and model restored, nothing filled).
    const bringDraftForward = () => {
      S.closeFloatingUiMenus?.();
      S.closeStatusPopovers?.();
      S.deactivateInbox?.();
      if (S.isNewSessionMode?.()) {
        if (S.prefs.activeTab !== 'chat') {
          S.prefs.activeTab = 'chat';
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
          S.switchTab('chat');
          S.renderChatView?.(false);
        }
        return;
      }
      const savedProv = S.getSavedNewDraftLinkMeta?.()?.modelOverride?.provider || S.prefs.newDraftTabProv || '';
      // A saved draft for a provider this app does not run is not a wish for Claude: only the two it runs are read.
      const preferAgy = /*parity:open_session_and_draft*/ /*codex:none*/ savedProv === 'antigravity' || !S.isDoorProvider(savedProv) || !S.hasSignedInProviderRemote?.('claude');
      S.enterNewSessionMode(/*parity:open_session_and_draft*/ /*codex:none*/ preferAgy ? 'antigravity' : 'claude');
    };
    if (Number(draft.atts) > 0 || (draftText && !ownFill)) {
      const sameTier = draftTier === offer.name && !(Number(draft.atts) > 0);
      S.showToast?.(
        sameTier
          ? `Your ${draftTier} yes draft is kept as it is. Send it, or clear it for fresh words.`
          : draftTier
            ? `Your new-session draft holds the ${draftTier} yes. Send or clear it first: one tier at a time.`
            : 'Your new-session draft is kept as it is. Send or clear it, then Say yes.'
      );
      if (!sameTier) return 'kept';
      // This tier's own request, edited or written in another tab: the yes the owner asked for, shown, never refilled
      // (red-team round 3).
      bringDraftForward();
      return 'shown';
    }
    if (S.isNewSessionMode?.() || ownFill) {
      // The new-session draft is open (empty, or this tab's unedited request; the request goes in as the owner set it
      // up: provider, model, link), or this tab's unedited request is saved (reopened with its link and model).
      bringDraftForward();
    } else {
      // An empty draft not open anywhere: a new session with no parent (the switch is its own work), default model.
      S.closeFloatingUiMenus?.();
      S.closeStatusPopovers?.();
      S.deactivateInbox?.();
      S.enterNewSessionMode(/*parity:open_session_and_draft*/ /*codex:none*/ S.hasSignedInProviderRemote?.('claude') ? 'claude' : 'antigravity', { parentId: '' });
    }
    const box = S.$('composer-input');
    if (!box) return false;
    const text = buildTierYesPrompt(offer);
    box.value = '';
    const inp = S.insertComposerPrefill?.(text);
    if (!inp) return false;
    noteTierYesFill(text);
    // The send that carries this request's first line, and only that send, records the yes against its session
    // (js/chat.js noteTierYesPending, as a grouping button's start): from then on every device reads "Yes sent".
    S.noteTierYesPending?.(S.tierYesStartKey?.(offer.key, offer.setting) || '', text);
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    S.flushComposerDraftSave?.();
    return true;
  }

  // A tap on a tier's ready push ("Cosmetic ready for your yes", tag isabi-tier-ready-<tier>) is that tier's Say yes
  // (js/app.js applyNotificationNav, clicked navs only). The service worker posts one tap to every THEO window up to 4
  // times and keeps it for a cold start: one tap opens one draft, a repeat within 5 s is the same tap (the same list
  // item tapped again later is a new one). A window the owner is not looking at acts only once it comes into view: a
  // tap another window already took (a shared mark) does nothing there; within 20 s (a phone app the tap brought back,
  // through a passcode) it is the yes; later it only opens the card. A tier this page's state does not offer opens the
  // card; a cold start reads its cached state, so a fresh state that offers it within 15 s opens the draft then,
  // unless the owner moved on (another tab or session, a key or pointer press, a focused field).
  const TIER_YES_REPEAT_MS = 5000;
  const TIER_YES_HIDDEN_MS = 20000;
  const TIER_YES_TAKEN_KEY = 'theo_tier_yes_tap_taken_v1';
  let lastTierYesTap = { key: '', at: 0 };
  let tierYesHiddenTap = null;
  let tierYesVisibleBound = false;
  let tierYesPushWait = null;

  function cancelTierYesPushWait() {
    const w = tierYesPushWait;
    tierYesPushWait = null;
    if (!w) return;
    clearTimeout(w.timer);
    document.removeEventListener('keydown', w.cancel, true);
    document.removeEventListener('pointerdown', w.cancel, true);
  }

  function isTierYesRepeat(navKey, nowMs) {
    return Boolean(navKey && navKey === lastTierYesTap.key && nowMs - lastTierYesTap.at < TIER_YES_REPEAT_MS);
  }

  function openTierCardFromTap() {
    S.pulseTiersCardOpen = true;
    S.prefs.activeTab = 'pulse';
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.switchTab('pulse');
    S.renderAll();
  }

  function runTierYesTap(key, navKey) {
    lastTierYesTap = { key: navKey, at: Date.now() };
    tierYesHiddenTap = null;
    if (navKey) {
      try {
        localStorage.setItem(TIER_YES_TAKEN_KEY, navKey);
      } catch {}
    }
    cancelTierYesPushWait();
    const res = startTierYesSession(key);
    if (res === true || res === 'shown' || res === 'opened') return;
    openTierCardFromTap();
    if (res === 'kept' || res === 'sent') return;
    const sel = String(S.prefs.selectedThreadId || '');
    const until = Date.now() + TIER_YES_PUSH_WAIT_MS;
    const ownerBusy = () => {
      const ae = document.activeElement;
      return Boolean(ae && ae !== document.body && (/^(?:INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable));
    };
    const tick = () => {
      if (!tierYesPushWait) return;
      if (Date.now() > until || S.prefs.activeTab !== 'pulse' || String(S.prefs.selectedThreadId || '') !== sel || ownerBusy()) {
        cancelTierYesPushWait();
        return;
      }
      if (startTierYesSession(key)) {
        cancelTierYesPushWait();
        return;
      }
      tierYesPushWait.timer = setTimeout(tick, 500);
    };
    const cancel = () => cancelTierYesPushWait();
    tierYesPushWait = { timer: setTimeout(tick, 500), cancel };
    document.addEventListener('keydown', cancel, true);
    document.addEventListener('pointerdown', cancel, true);
    S.syncData?.({ force: true })?.catch?.(() => {});
  }

  function onTierYesVisible() {
    const p = tierYesHiddenTap;
    if (!p || document.visibilityState !== 'visible') return;
    tierYesHiddenTap = null;
    const now = Date.now();
    if (isTierYesRepeat(p.navKey, now)) return;
    let taken = '';
    try {
      taken = localStorage.getItem(TIER_YES_TAKEN_KEY) || '';
    } catch {}
    if (p.navKey && taken === p.navKey) return;
    if (now > p.until) {
      lastTierYesTap = { key: p.navKey, at: now };
      openTierCardFromTap();
      return;
    }
    runTierYesTap(p.key, p.navKey);
  }

  function handleTierReadyPushNav(nav) {
    const m = TIER_READY_PUSH_TAG_RE.exec(String(nav?.tag || nav?.checkedNotifTag || '').trim());
    if (!m || !nav.clicked) return false;
    const key = m[1];
    const navKey = nav.ts ? `${key}|${nav.ts}` : '';
    const now = Date.now();
    if (isTierYesRepeat(navKey, now)) return true;
    if (document.visibilityState === 'hidden') {
      tierYesHiddenTap = { key, navKey, until: now + TIER_YES_HIDDEN_MS };
      if (!tierYesVisibleBound) {
        tierYesVisibleBound = true;
        document.addEventListener('visibilitychange', onTierYesVisible);
      }
      return true;
    }
    runTierYesTap(key, navKey);
    return true;
  }

  function renderPulseReleaseTiersCardHtml() {
    const v = buildReleaseTiersView(S.appState?.releaseQueue);
    if (!v) return '';
    const open = S.pulseTiersCardOpen === null || S.pulseTiersCardOpen === undefined ? v.news > 0 : Boolean(S.pulseTiersCardOpen);
    return `
      <div class="pwa-ready-card pulse-release-card pulse-tiers-card ${v.tone} ${open ? 'is-open' : ''}" id="pulse-release-tiers-card">
        <button type="button" class="pwa-ready-head" data-pulse-tiers-toggle="1" aria-expanded="${open ? 'true' : 'false'}" aria-controls="pulse-release-tiers-body">
          <span class="pwa-ready-head-main">
            <span class="pwa-ready-title">ISABI Release Tiers</span>
            <span class="meta-timestamp">${S.esc(v.sub)}</span>
          </span>
          <span class="pwa-ready-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
        </button>
        <div class="pwa-ready-body" id="pulse-release-tiers-body" ${open ? '' : 'hidden'}>${v.html}</div>
      </div>
    `;
  }

  // The ISABI Speed card (a slow-screen alert or the stopwatch's status line from an older host's `q.stopwatch`) was
  // retired 2026-12-18 with the speed check after each release; PWA Speed has its own button on the release card.


  // Phase plans (v152): sessions whose plan has a phase coming up, so the owner is reminded while working
  // elsewhere. Sessions waiting between phases (none under way, not running) come first. Tap opens the session;
  // the cross hides that reminder (and the session's strip) until the plan moves on.
  const PLAN_ROW_DISMISS_SVG =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
  function renderPulsePlansCardHtml() {
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const list = rows.filter(
      (r) =>
        r &&
        r.id &&
        !r.archived &&
        !r.claudeDesktopScratch &&
        r.phasePlan &&
        typeof r.phasePlan === 'object' &&
        r.phasePlan.next &&
        r.phasePlan.next.id &&
        !S.isPhasePlanDismissed?.(r.id, r.phasePlan)
    );
    if (!list.length) return '';
    const isWaiting = (r) => !r.phasePlan.current && r.status !== 'working';
    list.sort((a, b) => Number(isWaiting(b)) - Number(isWaiting(a)) || Number(b.at || 0) - Number(a.at || 0));
    const waitingCount = list.filter(isWaiting).length;
    const open = S.pulsePlansCardOpen === null || S.pulsePlansCardOpen === undefined ? true : Boolean(S.pulsePlansCardOpen);
    const unitName = (p, u) => `${p.label || 'Phase'} ${u.id}`;
    const rowsHtml = list
      .slice(0, 8)
      .map((r) => {
        const p = r.phasePlan;
        const prov = S.providerOfFeature(r.provider, 'provider_ui_label');
        const total = Math.max(0, Number(p.total) || 0);
        const finished = Math.min(total, Math.max(0, Number(p.finished) || 0));
        const nextTxt = `Up next: ${unitName(p, p.next)}${p.next.title ? ` · ${p.next.title}` : ''}`;
        const sub = p.current ? `Now ${unitName(p, p.current)} · ${nextTxt}` : nextTxt;
        const right = r.status === 'working' ? 'Running' : r.at ? S.timeAgo(r.at) : '';
        return `
          <div class="ide-bg-row ide-rl-row" role="button" tabindex="0" data-ide-open-session="${S.esc(r.id)}" data-session-prov="${prov}" aria-label="${S.esc(`${r.title || 'Session'}: ${sub}`)}">
            <span class="plan-pill tabular" aria-hidden="true">${finished}/${total}</span>
            <span class="prov-glyph">${S.PROVIDER_ICONS[prov] || ''}</span>
            <span class="ide-bg-copy">
              <span class="ide-bg-title">${S.esc(r.title || 'Session')}</span>
              <span class="ide-bg-sub">${S.esc(sub)}</span>
            </span>
            <span class="ide-bg-right tabular"><span class="ide-bg-age">${S.esc(right)}</span><button type="button" class="plan-row-dismiss" data-plan-dismiss-row="${S.esc(r.id)}" aria-label="${S.esc(`Hide the ${unitName(p, p.next)} reminder for ${r.title || 'this session'} until the plan moves on`)}">${PLAN_ROW_DISMISS_SVG}</button></span>
          </div>
        `;
      })
      .join('');
    const subParts = [`${list.length} session${list.length === 1 ? '' : 's'}`];
    if (waitingCount) subParts.push(`${waitingCount} waiting to start`);
    return `
      <div class="pwa-ready-card pulse-release-card pulse-plans-card ${open ? 'is-open' : ''}" id="pulse-plans-card">
        <button type="button" class="pwa-ready-head" data-pulse-plans-toggle="1" aria-expanded="${open ? 'true' : 'false'}" aria-controls="pulse-plans-body">
          <span class="pwa-ready-head-main">
            <span class="pwa-ready-title">Upcoming Phases</span>
            <span class="meta-timestamp">${S.esc(subParts.join(' · '))}</span>
          </span>
          <span class="pwa-ready-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
        </button>
        <div class="pwa-ready-body" id="pulse-plans-body" ${open ? '' : 'hidden'}>${rowsHtml}</div>
      </div>
    `;
  }

  function formatUsdMetric(val) {
    const num = Number(val || 0) || 0;
    return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function renderPulseMfgTopupCardHtml() {
    const mt = S.appState?.mfgTopup;
    if (!mt || (!mt.behind && !mt.phase)) return '';
    const ph = String(mt.phase || '').trim();
    const isRunning = ['preparing', 'extracting', 'verifying', 'reconciling', 'releasing'].includes(ph);
    const devAttr = `data-mfg-device="${S.esc(mt.hostDeviceId || '')}"`;
    let tone = 'is-pending';
    let title = 'Manufacturing Workbooks Ahead of Seed';
    let sub = '';
    let chipsHtml = '';
    let actionsHtml = '';

    if (isRunning) {
      tone = 'is-pending is-running';
      title = 'Manufacturing Top-Up Running';
      const elapsedSec = mt.startedAtMs ? Math.max(0, Math.floor((Date.now() - Number(mt.startedAtMs)) / 1000)) : 0;
      const elapsedTxt =
        elapsedSec >= 60
          ? `${Math.floor(elapsedSec / 60)}m ${String(elapsedSec % 60).padStart(2, '0')}s`
          : `${elapsedSec}s`;
      sub = [mt.phaseLabel || ph, mt.untilDate ? `through ${mt.untilDate}` : '', elapsedTxt]
        .filter(Boolean)
        .join(' · ');
      actionsHtml = `<button type="button" class="btn-ghost-sm" disabled>Running…</button>`;
    } else if (ph === 'done') {
      tone = 'is-ready';
      const sc = mt.summaryCard && typeof mt.summaryCard === 'object' ? mt.summaryCard : null;
      const noChanges = Boolean(mt.noChanges || sc?.noChanges);
      title = noChanges ? 'Manufacturing Seed Already in Sync' : 'Manufacturing Top-Up Live';
      if (noChanges) {
        sub = mt.untilDate ? `No new workbook changes through ${mt.untilDate}` : 'No new workbook changes detected';
      } else {
        const until = sc?.untilDate || mt.untilDate || mt.cutoff || '';
        const parts = [];
        if (until) parts.push(`Through ${until}`);
        parts.push(`+${Number(sc?.addedCount || 0) || 0} new`);
        parts.push(`${Number(sc?.editedCount || 0) || 0} edited`);
        if (Number(sc?.foldedCount || 0) > 0) parts.push(`${Number(sc.foldedCount)} folded`);
        if (sc?.coreHash) parts.push(`seed ${sc.coreHash}`);
        sub = parts.join(' · ');
        const chipList = [];
        if (sc) {
          chipList.push(`Sales TTC ${formatUsdMetric(sc.salesTtcUsd)}`);
          chipList.push(`Op Profit ${formatUsdMetric(sc.opProfitUsd)}`);
          if (Number(sc.elapsedSec || 0) > 0) chipList.push(`${Number(sc.elapsedSec)}s`);
        }
        if (chipList.length) {
          chipsHtml = `<div class="pulse-mfg-topup-chips">${chipList
            .map((c) => `<span class="pulse-mfg-topup-chip tabular">${S.esc(c)}</span>`)
            .join('')}</div>`;
        }
      }
      actionsHtml = `<button type="button" class="btn-ghost-sm" data-mfg-topup-act="dismiss" ${devAttr}>Dismiss</button>`;
    } else if (ph === 'failed') {
      tone = 'is-off';
      title = 'Manufacturing Top-Up Stopped';
      sub = [
        mt.failedStage ? `Stage: ${mt.failedStage}` : '',
        mt.errorSummary || mt.phaseLabel || 'Check host logs.'
      ]
        .filter(Boolean)
        .join(' · ');
      actionsHtml = [
        `<button type="button" class="btn-brass-sm" data-mfg-topup-act="diagnose" ${devAttr}>Diagnose in Session</button>`,
        `<button type="button" class="btn-ghost-sm" data-mfg-topup-act="run" ${devAttr}>Retry</button>`,
        `<button type="button" class="btn-ghost-sm" data-mfg-topup-act="dismiss" ${devAttr}>Dismiss</button>`
      ].join('');
    } else {
      tone = 'is-pending';
      title = 'Manufacturing Workbooks Ahead of Seed';
      const addN = Number(mt.totalAddedDays || 0) || 0;
      const editN = Number(mt.totalEditedDays || 0) || 0;
      sub = [
        mt.cutoff ? `Live cutoff ${mt.cutoff}` : 'Live cutoff pending',
        `+${addN} new day${addN === 1 ? '' : 's'}`,
        `${editN} edited day${editN === 1 ? '' : 's'}`
      ].join(' · ');
      const companies = Array.isArray(mt.companies) ? mt.companies : [];
      if (companies.length) {
        chipsHtml = `<div class="pulse-mfg-topup-chips">${companies
          .map((c) => {
            const co = String(c?.company || '').trim();
            const a = Number(c?.addedDays || 0) || 0;
            const e = Number(c?.editedDays || 0) || 0;
            const segs = [];
            if (a > 0) segs.push(`+${a}d`);
            if (e > 0) segs.push(`${e}d ed`);
            return `<span class="pulse-mfg-topup-chip tabular">${S.esc(co || 'Site')}: ${S.esc(segs.join(' / ') || '0d')}</span>`;
          })
          .join('')}</div>`;
      }
      actionsHtml = `<button type="button" class="btn-brass-sm" data-mfg-topup-act="run" ${devAttr}>Run Manufacturing Top-Up</button>`;
    }

    return `
      <div class="pwa-ready-card pulse-mfg-topup-card ${tone}" id="pulse-mfg-topup-card">
        <div class="pulse-mfg-topup-inner">
          <div class="pulse-mfg-topup-head">
            <span class="pwa-ready-title">${S.esc(title)}</span>
            <span class="meta-timestamp pulse-mfg-topup-sub">${S.esc(sub)}</span>
          </div>
          ${chipsHtml}
          <div class="pulse-mfg-topup-actions">${actionsHtml}</div>
        </div>
      </div>
    `;
  }

  async function handleMfgTopupAction(act, targetDeviceId = '') {
    if (act === 'diagnose') {
      const diagPrompt =
        String(S.appState?.mfgTopup?.diagnosticPrompt || '').trim() ||
        'Headless Manufacturing top-up failed. Inspect ~/.theo/mfg-topup/status.json and ~/.theo/mfg-topup/run.log and fix the issue.';
      S.enterNewSessionMode('antigravity', { repoPrefix: 'isabi-app' });
      const applyDiagPrompt = () => {
        const inp = S.$('composer-input');
        if (!inp) return;
        S.insertComposerPrefill(diagPrompt);
        inp.focus();
      };
      applyDiagPrompt();
      setTimeout(applyDiagPrompt, 45);
      return;
    }
    if (act === 'dismiss') {
      const prevMt = S.appState?.mfgTopup || null;
      if (S.appState) {
        S.appState.mfgTopup = prevMt?.behind
          ? {
              ...prevMt,
              phase: '',
              phaseLabel: '',
              summaryCard: null,
              errorSummary: '',
              failedStage: '',
              diagnosticPrompt: ''
            }
          : null;
      }
      renderPulseView();
      await S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'dismissMfgTopupResult',
        subAction: 'dismissMfgTopupResult',
        liveOnly: true,
        ...(targetDeviceId ? { targetDeviceId } : {})
      }).catch(() => null);
      return;
    }
    if (act === 'run') {
      const prevMt = S.appState?.mfgTopup || null;
      if (S.appState) {
        S.appState.mfgTopup = {
          ...(prevMt || {}),
          phase: 'preparing',
          phaseLabel: 'Preparing isolated top-up worktrees',
          startedAtMs: Date.now()
        };
      }
      renderPulseView();
      const runRes = await S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'runMfgTopup',
        subAction: 'runMfgTopup',
        liveOnly: true,
        ...(targetDeviceId ? { targetDeviceId } : {})
      }).catch(() => null);
      const reply = S.readDirectPcReply ? S.readDirectPcReply(runRes)?.reply : runRes?.out;
      const ok = Boolean(runRes && runRes.ok !== false && reply?.ok !== false);
      if (ok) {
        S.showToast(reply?.alreadyRunning ? 'Manufacturing top-up is already running…' : 'Started headless Manufacturing top-up…');
      } else {
        if (S.appState) {
          S.appState.mfgTopup = prevMt;
          renderPulseView();
        }
        S.showToast(String(reply?.error || runRes?.error || 'Could not start Manufacturing top-up on host'));
      }
    }
  }

  function computeProviderStandbyNotice({ antigravity, claude }) {
    if (antigravity > 1 && claude === 1) return /*parity:provider_standby_notice*/ 'claude';
    if (claude > 1 && antigravity === 1) return /*parity:provider_standby_notice*/ 'antigravity';
    return '';
  }

  function resolveFleetParityDue() {
    const candidates = [];
    if (S.appState?.parityDue && Number(S.appState.parityDue.dueCount || 0) > 0) {
      candidates.push(S.appState.parityDue);
    }
    const fleet = typeof S.getUnifiedFleetDevices === 'function' ? S.getUnifiedFleetDevices() : [];
    for (const d of fleet) {
      if (!d || (!d.online && !d.local)) continue;
      const pd = d.hostHealth?.parityDue;
      if (pd && Number(pd.dueCount || 0) > 0) candidates.push(pd);
    }
    if (!candidates.length) return null;
    candidates.sort(
      (a, b) =>
        Number(Boolean(b.blocking)) - Number(Boolean(a.blocking)) ||
        Number(a.minDays ?? 999) - Number(b.minDays ?? 999) ||
        Number(b.dueCount || 0) - Number(a.dueCount || 0)
    );
    return candidates[0];
  }

  function renderPulseParityDueCardHtml() {
    const pd = resolveFleetParityDue();
    if (!pd || !Number(pd.dueCount || 0)) return '';
    const items = Array.isArray(pd.items) ? pd.items : [];
    const tone = pd.blocking ? 'is-off' : 'is-partial';
    const itemsHtml = items
      .slice(0, 4)
      .map(
        (it) =>
          `<div class="ide-bg-row ide-rl-row ${it.days < 0 ? 'is-left' : 'is-amber'}">`
          + `<span class="ide-bg-copy"><span class="ide-bg-title">${S.esc(it.key || 'Parity item')}</span>`
          + `<span class="ide-bg-sub">${S.esc(it.label || it.date || '')}</span></span>`
          + `<span class="ide-bg-right tabular"><span class="ide-bg-age">${S.esc(it.date || '')}</span></span>`
          + `</div>`
      )
      .join('');
    return `
      <div class="pwa-ready-card pulse-release-card pulse-parity-due-card ${tone}" id="pulse-parity-due-card">
        <div class="pwa-ready-head">
          <span class="pwa-ready-head-main">
            <span class="pwa-ready-title">Parity · ${S.esc(pd.headline)}</span>
            <span class="meta-timestamp">Releases block once a due date passes.</span>
          </span>
        </div>
        ${itemsHtml ? `<div class="pwa-ready-body">${itemsHtml}</div>` : ''}
      </div>
    `;
  }

  // A PC holding its updates or reporting a bridge problem. The sidebar shows the same notices where it is on screen, so
  // the phone and the tablet read them here (css: .pulse-host-notice).
  function renderPulseHostNoticesHtml() {
    return S.collectHostNotices().map((n) => `
      <div class="pwa-ready-card pulse-release-card pulse-host-notice ${n.critical ? 'is-off' : 'is-partial'}" data-health-kind="${n.kind}">
        <div class="pwa-ready-head">
          <span class="pwa-ready-head-main">
            <span class="pwa-ready-title">${S.esc(n.title)}</span>
            <span class="meta-timestamp">${S.esc(n.text)}</span>
          </span>
        </div>
      </div>`).join('');
  }

  function renderPulseNotifBannerHtml() {
    const migHtml = S.renderTheoMigrationBannerHtml();
    if (
      !S.hasAnyPairingCredentials() &&
      S.connMode !== 'local' &&
      S.connMode !== 'edge' &&
      S.connMode !== 'cloud'
    ) {
      return `${migHtml}${S.renderQuickPairOnboardingCardHtml('pulse')}`;
    }
    const pulseNotices = `${migHtml}${renderPwaReadyPulseCardHtml()}${renderPulseHostNoticesHtml()}${renderPulseParityDueCardHtml()}${renderPulseReleaseLineCardHtml()}${S.browserWork.activityHtml('pulse')}${renderPulseReleaseTiersCardHtml()}${renderPulsePlansCardHtml()}${renderPulseMfgTopupCardHtml()}`;
    const nf = Object.assign({ ...S.DEFAULT_NOTIF }, S.prefs.notif || {});
    const perm = S.notifPerm();
    const active = Boolean(nf.enabled && S.pushSub && perm === 'granted');
    if (active || S.loadJson(S.STORAGE_KEYS.PUSH_HINT, 0)) return pulseNotices;
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    const ios = /iPhone|iPad|iPod/.test(ua);
    if (!S.pushSupported() && !ios) return pulseNotices;
    return `${pulseNotices}
      <div class="push-banner-card">
        <div class="push-banner-top">
          <strong>Push Notifications</strong>
        </div>
        <div class="meta-timestamp" style="color:var(--text-secondary);font-size:var(--fs-md)">
          Get lock-screen alerts for tool approvals, session completions, and quota warnings.
        </div>
        <div class="push-banner-actions">
          <button type="button" class="btn-brass-sm" data-push-act="enable">
            ${S.pushBusy ? 'Enabling…' : 'Enable Push Notifications'}
          </button>
          <button type="button" class="btn-ghost-sm" data-push-act="dismiss-hint">Not now</button>
        </div>
      </div>
    `;
  }

  function renderHourOptions(hoursMap, selectedVal) {
    return Object.entries(hoursMap)
      .map(
        ([k, lbl]) =>
          `<option value="${S.esc(k)}" ${String(k) === String(selectedVal) ? 'selected' : ''}>${S.esc(lbl)}</option>`
      )
      .join('');
  }

  function renderPushSettingsCardHtml() {
    const nf = Object.assign({ ...S.DEFAULT_NOTIF }, S.prefs.notif || {});
    const perm = S.notifPerm();
    const active = Boolean(nf.enabled && S.pushSub && perm === 'granted');
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    const iosNeedsInstall = /iPhone|iPad|iPod/.test(ua) && !S.isStandalone();
    const statusChip = active
      ? '<span class="pill-count emerald">Active on this device</span>'
      : perm === 'denied'
        ? '<span class="pill-count crimson">Blocked in browser settings</span>'
        : iosNeedsInstall
          ? '<span class="pill-count amber">Open from Home Screen</span>'
          : '<span class="pill-count steel">Off</span>';
    const amHours = {
      6: '06:00',
      7: '07:00',
      8: '08:30 / 08:00',
      9: '09:00',
      10: '10:00',
      11: '11:00',
      12: '12:00'
    };
    const pmHours = {
      18: '18:00',
      19: '19:00',
      20: '20:00',
      21: '21:30 / 21:00',
      22: '22:00'
    };
    const descText = iosNeedsInstall
      ? 'On iPhone, open THEO from your Home Screen icon to enable Web Push notifications.'
      : perm === 'denied'
        ? 'Notifications are blocked for this app. Open your phone Settings -> THEO -> Notifications and allow notifications.'
        : 'Encrypted RFC 8291 (aes128gcm) + VAPID ES256 alerts dispatch directly from your PC and THEO Edge Relay.';

    return `
      <div class="push-settings-card">
        <div class="section-head" style="margin-bottom:0">
          <div>
            <h2 class="section-title" style="font-size:var(--fs-xl);margin-top:2px">Push Notifications</h2>
            <div class="brass-rule-single"></div>
          </div>
          ${statusChip}
        </div>
        <div class="meta-timestamp" style="line-height:1.45">${S.esc(descText)}</div>
        ${sessionAlertChoices(nf)}
        <div class="push-pref-list">
          <div class="push-pref-row">
            <label class="push-pref-label">
              <input type="checkbox" data-nf="approvals" ${nf.approvals !== false ? 'checked' : ''}>
              <div class="push-pref-text">
                <strong>Tool approvals &amp; input requests</strong>
                <span>Alert when a selected session needs permission or input</span>
              </div>
            </label>
          </div>
          <div class="push-pref-row">
            <label class="push-pref-label">
              <input type="checkbox" data-nf="completed" ${nf.completed !== false ? 'checked' : ''}>
              <div class="push-pref-text">
                <strong>Session turn &amp; task completions</strong>
                <span>Alert when a running session finishes its turn while you are away</span>
              </div>
            </label>
          </div>
          <div class="push-pref-row">
            <label class="push-pref-label">
              <input type="checkbox" data-nf="quota" ${nf.quota !== false ? 'checked' : ''}>
              <div class="push-pref-text">
                <strong>Usage threshold (≥90%) &amp; stalled-task alerts</strong>
                <span>Alert when a quota window reaches 90% or a task stalls</span>
              </div>
            </label>
          </div>
          <div class="push-pref-row">
            <label class="push-pref-label">
              <input type="checkbox" data-nf="morning" ${nf.morning !== false ? 'checked' : ''}>
              <div class="push-pref-text">
                <strong>Morning Brief</strong>
                <span>Daily morning summary of pending approvals and active sessions</span>
              </div>
            </label>
            <select class="push-hour-select tabular" data-nf="morningHour" aria-label="Morning briefing time">
              ${renderHourOptions(amHours, nf.morningHour || 8)}
            </select>
          </div>
          <div class="push-pref-row">
            <label class="push-pref-label">
              <input type="checkbox" data-nf="evening" ${nf.evening !== false ? 'checked' : ''}>
              <div class="push-pref-text">
                <strong>Evening Digest</strong>
                <span>Evening summary of daily token usage and uncommitted git repos</span>
              </div>
            </label>
            <select class="push-hour-select tabular" data-nf="eveningHour" aria-label="Evening digest time">
              ${renderHourOptions(pmHours, nf.eveningHour || 21)}
            </select>
          </div>
        </div>
        <div class="push-banner-actions" style="margin-top:2px">
          ${
            active
              ? `
                <button type="button" class="btn-brass-sm" data-push-act="test">Send Test Push</button>
                <button type="button" class="btn-ghost-sm" data-push-act="reset" aria-label="Unsubscribe and mint a brand-new APNs push token">${S.pushBusy ? 'Re-pairing…' : 'Re-Pair Push'}</button>
                <button type="button" class="btn-ghost-sm" data-push-act="sync">↻ Refresh Schedule</button>
                <button type="button" class="btn-ghost-sm" data-push-act="disable">Turn Off</button>
              `
              : `
                <button type="button" class="btn-brass-sm" data-push-act="enable">${S.pushBusy ? 'Enabling…' : 'Enable Push Notifications'}</button>
                ${perm === 'granted' ? `<button type="button" class="btn-ghost-sm" data-push-act="test">Send Test Push</button>` : ''}
              `
          }
        </div>
      </div>
    `;
  }

  function getBgKindSvg(kind) {
    if (kind === 'subagent') {
      return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="4.5" r="2"/><circle cx="11.5" cy="11.5" r="2"/><path d="M5 6.5v2a2 2 0 0 0 2 2h2.5"/></svg>';
    }
    if (kind === 'timer') {
      return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8.5" r="5.5"/><path d="M8 5.5v3.2l2.1 1.3M6.2 1.8h3.6"/></svg>';
    }
    return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M4.5 6.2l2.3 1.8-2.3 1.8M8.4 9.8h3"/></svg>';
  }

  function getBgKindLabel(kind) {
    if (kind === 'subagent') return 'Subagent';
    if (kind === 'timer') return 'Timer';
    return 'Task';
  }

  // Silent-task cue (owner 2026-12-08, theo-hub store.js SILENT_TASK_FLOOR_SEC): the host marks a running command
  // whose log has said nothing for far longer than its own rhythm. silentSince is a fixed time (ms), so rows do not
  // change at every frame; the minutes are counted here and kept current by refreshSilentTaskAges, so a quiet frame
  // stream never leaves a stale count. Same steps as the VS Code sidebar: 25m, 2h, 1d.
  function formatSilentAge(sinceMs, nowMs = Date.now()) {
    const minutes = Math.floor(Math.max(0, nowMs - Number(sinceMs || 0)) / 60000);
    if (minutes < 1) return '';
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    return days ? `${days}d` : hours ? `${hours}h` : `${minutes}m`;
  }

  function formatSilentGap(sec) {
    const mins = Math.floor(Math.max(0, Number(sec) || 0) / 60);
    const hours = Math.floor(mins / 60);
    return hours ? `${hours}h ${mins % 60}m` : `${mins}m`;
  }

  // { since, age, why } for a running task the host marked silent, else null.
  function getBgTaskSilence(task, nowMs = Date.now()) {
    if (!task || String(task.state || '').toLowerCase() !== 'running') return null;
    const since = Number(task.silentSince || 0);
    if (!(since > 0)) return null;
    const age = formatSilentAge(since, nowMs);
    if (!age) return null;
    const gapSec = Number(task.silentGapSec || 0);
    return { since, age, why: gapSec >= 60 ? `longest gap before ${formatSilentGap(gapSec)}` : '' };
  }

  // Of a session's live tasks, the silence of the one silent the longest, with that task (null when none is).
  function getLongestBgSilence(tasks, nowMs = Date.now()) {
    let best = null;
    for (const t of Array.isArray(tasks) ? tasks : []) {
      const sil = getBgTaskSilence(t, nowMs);
      if (sil && (!best || sil.since < best.since)) best = { ...sil, task: t };
    }
    return best;
  }

  // The minutes of a silence, as a span the ticker keeps current.
  function silentAgeHtml(sil) {
    return sil
      ? `<span class="bg-silent-age tabular" data-silent-since="${Math.floor(sil.since)}">${S.esc(sil.age)}</span>`
      : '';
  }

  function refreshSilentTaskAges() {
    if (typeof document === 'undefined') return;
    // Reuse the visible-page age tick when no new host frames arrive.
    if (document.querySelector('.rl-progress')) {
      S.renderIdeReleaseLine();
      const card = S.$('pulse-release-line-card');
      if (S.prefs.activeTab === 'pulse' && card) {
        S.domPatch.runWhenPointerFree(card, 'release-progress', () => {
          const html = renderPulseReleaseLineCardHtml();
          if (html) S.domPatch.setOuterHtml(card, html);
          else card.remove();
        });
      }
    }
    const now = Date.now();
    document.querySelectorAll('[data-silent-since]').forEach((el) => {
      const age = formatSilentAge(Number(el.dataset.silentSince || 0), now);
      if (age && el.textContent !== age) el.textContent = age;
    });
  }

  // `labelHtml` is ready to place (a silent task's minutes tick); `label` is plain text.
  function getBgStateBadgeInfo(state, task = null) {
    const s = String(state || 'completed').toLowerCase();
    const plain = (label, cls) => ({ label, cls, labelHtml: S.esc(label) });
    if (s === 'running') {
      const sil = getBgTaskSilence(task);
      return sil
        ? { label: `Silent ${sil.age}`, cls: 'is-silent', labelHtml: `Silent ${silentAgeHtml(sil)}`, silence: sil }
        : plain('Running', 'is-running');
    }
    if (s === 'stalled') return plain('Stalled', 'is-stalled');
    if (s === 'interrupted') return plain('Interrupted', 'is-interrupted');
    if (s === 'failed') return plain('Failed', 'is-failed');
    if (s === 'cancelled') return plain('Stopped', '');
    return plain('Done', '');
  }

  function isRowHostOffline(row) {
    const devId = String(row?.deviceId || '').trim();
    if (!devId) return false;
    if (S.localWsDevice?.id && devId === S.localWsDevice.id) return false;
    if (
      S.appState?.device?.id &&
      devId === S.appState.device.id &&
      (S.connMode === 'local' || S.connMode === 'edge')
    ) {
      return false;
    }
    const fleet = typeof S.getUnifiedFleetDevices === 'function' ? S.getUnifiedFleetDevices() : [];
    const dev = Array.isArray(fleet) ? fleet.find((d) => d && d.id === devId) : null;
    if (!dev) return false;
    return dev.online === false && !dev.local;
  }

  function parseOneShotTimerSec(t) {
    if (!t || t.kind !== 'timer' || t.isDaemon) return 0;
    const direct = Number(t.durationSec || 0);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const txt = `${t.summary || ''} ${t.command || ''} ${t.desc || ''}`;
    const mSum = txt.match(/Scheduled timer \((\d+)s\)/i);
    if (mSum && Number(mSum[1]) > 0) return Number(mSum[1]);
    const mCmd = txt.match(/(?:^|\s)Timer:\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?(?=\s|,|$)/i);
    if (mCmd && (mCmd[1] || mCmd[2] || mCmd[3])) {
      const tot = Number(mCmd[1] || 0) * 3600 + Number(mCmd[2] || 0) * 60 + Number(mCmd[3] || 0);
      if (Number.isFinite(tot) && tot > 0) return tot;
    }
    return 0;
  }

  function isExpiredOneShotBgTimer(t, now = Date.now()) {
    if (!t || t.state !== 'running') return false;
    const durSec = parseOneShotTimerSec(t);
    const rawStart = Number(t.startedAt || 0);
    const startedMs = rawStart > 0 && rawStart < 1e12 ? rawStart * 1000 : rawStart;
    return Boolean(durSec > 0 && startedMs > 0 && now - startedMs > (durSec + 30) * 1000);
  }

  function getSessionBackgroundTasks(row, threadDetail) {
    const sid = String(row?.id || threadDetail?.id || '').trim();
    const now = Date.now();
    for (const [k, ts] of S.locallyCancelledBgTasks.entries()) {
      if (now - ts > 90000) S.locallyCancelledBgTasks.delete(k);
    }
    const rawDetail = Array.isArray(threadDetail?.backgroundTasks)
      ? threadDetail.backgroundTasks
      : [];
    const rawRow = [
      ...(Array.isArray(row?.bgTasks) ? row.bgTasks : []),
      ...(Array.isArray(row?.backgroundTasks) ? row.backgroundTasks : [])
    ];
    const byId = new Map();
    for (const item of rawDetail) {
      if (!item || !item.id) continue;
      byId.set(String(item.id), { ...item });
    }
    const liveRowIds = new Set();
    const liveRowRunningIds = new Set();
    for (const item of rawRow) {
      if (!item || !item.id) continue;
      const tid = String(item.id);
      liveRowIds.add(tid);
      const prev = byId.get(tid) || {};
      const keepPrevSettled =
        prev.state &&
        prev.state !== 'running' &&
        item.state === 'running' &&
        Number(prev.completedAt || 0) > Number(item.startedAt || 0);
      if (item.state === 'running' && !keepPrevSettled) liveRowRunningIds.add(tid);
      byId.set(tid, {
        ...prev,
        ...item,
        ...(prev.subagentRole && !item.subagentRole ? { subagentRole: prev.subagentRole } : {}),
        ...(prev.outputPreview && !item.outputPreview ? { outputPreview: prev.outputPreview } : {}),
        ...(keepPrevSettled ? { state: prev.state, completedAt: prev.completedAt } : {})
      });
    }
    const progressTasks = row?.waitWatch?.progressTasks;
    if (Array.isArray(progressTasks) && now - row.waitWatch.lastChange < 600000) {
      for (const id of progressTasks) {
        const task = byId.get(String(id));
        if (task) delete task.silentSince;
      }
    }
    const hasLiveRowSummary = Boolean(
      row && (Array.isArray(row.bgTasks) || Array.isArray(row.backgroundTasks) || typeof row.bgRunningCount === 'number')
    );
    const rowAt = Number(row?._snapAt || S.appState?.generatedAt || row?.updatedAtMs || row?.at || 0);
    const detailFetchedAt = Number(threadDetail?._fetchedAt || threadDetail?.updatedAtMs || 0);
    const rowAuthoritative = hasLiveRowSummary && !(detailFetchedAt > rowAt + 2000);
    const hostOffline = isRowHostOffline(row);
    const declaredRunning = hasLiveRowSummary
      ? typeof row.bgRunningCount === 'number'
        ? Math.max(0, Number(row.bgRunningCount))
        : liveRowRunningIds.size
      : -1;
    let localCancelledLiveRowCount = 0;
    for (const tid of liveRowRunningIds) {
      const tObj = byId.get(tid);
      const cancelKey = `${sid}:${tid}`;
      const cancelFullKey = tObj?.fullId ? `${sid}:${tObj.fullId}` : '';
      if (
        S.locallyCancelledBgTasks.has(cancelKey) ||
        (cancelFullKey && S.locallyCancelledBgTasks.has(cancelFullKey))
      ) {
        localCancelledLiveRowCount++;
      }
    }
    if (hostOffline || rowAuthoritative) {
      if (hostOffline) {
        for (const [tid, task] of byId.entries()) {
          if (task && task.state === 'running') {
            byId.set(tid, { ...task, state: 'interrupted' });
          }
        }
      } else if (declaredRunning === 0) {
        for (const [tid, task] of byId.entries()) {
          if (task && task.state === 'running') {
            byId.set(tid, { ...task, state: 'completed', completedAt: task.completedAt || rowAt || now });
          }
        }
      } else if (declaredRunning > 0 && liveRowIds.size > 0) {
        const isSliceCapped =
          rawRow.length >= 8 &&
          rawRow.every((t) =>
            ['running', 'stalled', 'interrupted'].includes(String(t?.state || '').toLowerCase())
          );
        const keepExtraRunning = isSliceCapped
          ? Math.max(0, declaredRunning - liveRowRunningIds.size)
          : 0;
        const staleRunning = [];
        for (const [tid, task] of byId.entries()) {
          if (task && task.state === 'running' && !liveRowIds.has(tid)) {
            staleRunning.push([tid, task]);
          }
        }
        if (staleRunning.length > keepExtraRunning) {
          staleRunning.sort((a, b) => Number(a[1]?.startedAt || 0) - Number(b[1]?.startedAt || 0));
          const evictCount = staleRunning.length - keepExtraRunning;
          for (let i = 0; i < evictCount; i++) {
            const [tid, task] = staleRunning[i];
            byId.set(tid, { ...task, state: 'completed', completedAt: task.completedAt || rowAt || now });
          }
        }
      }
    }
    if (Array.isArray(threadDetail?.messages)) {
      for (const m of threadDetail.messages) {
        if (!Array.isArray(m?.toolCalls)) continue;
        for (let idx = 0; idx < m.toolCalls.length; idx++) {
          const tc = m.toolCalls[idx];
          if (!tc || tc.kind !== 'subagent') continue;
          const synthId = String(
            tc.subagentConversationId || tc.id || `subagent-${m.id || 'turn'}-${idx}`
          );
          if (!byId.has(synthId)) {
            byId.set(synthId, {
              id: synthId,
              kind: 'subagent',
              state: 'completed',
              subagentRole: tc.subagentRole || '',
              subagentType: tc.subagentType || '',
              subagentConversationId: tc.subagentConversationId || '',
              summary: tc.subagentRole
                ? `${tc.subagentRole}${tc.subagentType ? ` (${tc.subagentType})` : ''}`
                : tc.summary || tc.label || 'Side Agent',
              command: tc.subagentPrompt || tc.command || '',
              outputPreview: tc.snippet || '',
              startedAt: m.createdAt ? Date.parse(m.createdAt) || 0 : 0
            });
          }
        }
      }
    }
    let clientSettledLiveTimerCount = 0;
    const allTasks = Array.from(byId.values()).map((t) => {
      const cancelKey = `${sid}:${t.id}`;
      const cancelFullKey = t.fullId ? `${sid}:${t.fullId}` : '';
      const isLocCancelled =
        S.locallyCancelledBgTasks.has(cancelKey) ||
        (cancelFullKey && S.locallyCancelledBgTasks.has(cancelFullKey));
      if (isLocCancelled && t.state === 'running') {
        return { ...t, state: 'cancelled', completedAt: now };
      }
      if (isExpiredOneShotBgTimer(t, now)) {
        const durSec = parseOneShotTimerSec(t);
        const rawStart = Number(t.startedAt || 0);
        const startedMs = rawStart > 0 && rawStart < 1e12 ? rawStart * 1000 : rawStart;
        if (liveRowRunningIds.has(String(t.id))) {
          clientSettledLiveTimerCount++;
        }
        return { ...t, state: 'completed', completedAt: startedMs + durSec * 1000 };
      }
      return t;
    });
    allTasks.sort((a, b) => {
      const aRun = a.state === 'running' ? 1 : 0;
      const bRun = b.state === 'running' ? 1 : 0;
      if (aRun !== bRun) return bRun - aRun;
      return Number(b.startedAt || 0) - Number(a.startedAt || 0);
    });
    const runningTasks = allTasks.filter((t) => t.state === 'running');
    const effectiveDeclaredRunning =
      !hostOffline && rowAuthoritative && typeof row?.bgRunningCount === 'number'
        ? Math.max(0, Number(row.bgRunningCount) - localCancelledLiveRowCount - clientSettledLiveTimerCount)
        : -1;
    const runningCount =
      effectiveDeclaredRunning >= 0
        ? Math.max(runningTasks.length, effectiveDeclaredRunning)
        : runningTasks.length;
    const totalCount = Math.max(allTasks.length, Number(row?.bgTotalCount || 0), runningCount);
    return { allTasks, runningTasks, totalCount, runningCount };
  }

  async function fetchBgTaskLiveLog(sessionId, taskId, provider = '') {
    if (S.isHeadlessBrowser || !sessionId || !taskId) return '';
    const cacheKey = `${sessionId}:${taskId}`;
    const matchedRow = (S.appState?.rows || []).find((r) => r && r.id === sessionId);
    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);

    if (S.connMode === 'local' && S.localBridgeBase && !isRemote) {
      try {
        const q = `id=${encodeURIComponent(sessionId)}&taskId=${encodeURIComponent(taskId)}&provider=${encodeURIComponent(provider)}`;
        const res = await S.authFetchLocal(`${S.localBridgeBase}/api/bg-task-log?${q}`);
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.output === 'string' && data.output.trim()) {
            S.bgTaskLogsCache.set(cacheKey, data.output);
            document
              .querySelectorAll(`[data-bg-log-key="${CSS.escape(cacheKey)}"]`)
              .forEach((preEl) => {
                preEl.textContent = data.output;
              });
            return data.output;
          }
        }
      } catch {}
    }

    if (S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
      try {
        const rpcOut = await S.sendWsRpc(
          S.edgeWs,
          {
            type: 'rpc_cmd',
            targetDeviceId,
            cmd: { type: 'getBgTaskLog', id: sessionId, taskId, provider }
          },
          6500
        );
        const outStr = rpcOut?.result?.output ?? rpcOut?.output ?? '';
        if (typeof outStr === 'string' && outStr.trim()) {
          S.bgTaskLogsCache.set(cacheKey, outStr);
          document
            .querySelectorAll(`[data-bg-log-key="${CSS.escape(cacheKey)}"]`)
            .forEach((preEl) => {
              preEl.textContent = outStr;
            });
          return outStr;
        }
      } catch {}
    }
    return S.bgTaskLogsCache.get(cacheKey) || '';
  }

  // The task hover card's last output line and its time (or when a timer is due), asked of the host on hover only and
  // kept a few seconds; none of it rides in the synced state. A host that was not reached answers `none`, so the card
  // never claims "No output yet" on its behalf. An older host ignores `peek` and sends the log: its last line is used.
  const bgTaskPeeks = new Map();
  const BG_PEEK_FRESH_MS = 4000;

  function lastBgLogLine(text) {
    const lines = String(text || '')
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
      .split('\n')
      .map((l) => l.split('\r').filter((part) => part.trim()).pop() || '')
      .map((l) => l.replace(/[\x00-\x08\x0b-\x1f]/g, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    return (lines.pop() || '').slice(0, 240);
  }

  function readBgPeekAnswer(data) {
    // A host that does not hold the task (found: false) has nothing to say about it: not "No output yet".
    if (!data || data.ok === false || data.found === false) return null;
    if (data.peek && typeof data.peek === 'object') {
      return {
        lastLine: String(data.peek.lastLine || '').slice(0, 240),
        lastOutputAt: Number(data.peek.lastOutputAt || 0),
        fireAt: Number(data.peek.fireAt || 0)
      };
    }
    if (typeof data.output === 'string') {
      // An older host may hand back the raw tail of a transcript: a JSON fragment is no output line.
      const line = lastBgLogLine(data.output);
      if (/^\{|^\[\{/.test(line) || /"[\w-]+"\s*:/.test(line)) return null;
      return { lastLine: line, lastOutputAt: 0, fireAt: 0 };
    }
    return null;
  }

  async function requestBgTaskPeek(row, taskId, provider) {
    const targetDeviceId = row.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    // Same base rule as a thread load (transport.js): the live local bridge, or a test harness's mock bridge.
    const allowMock = Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH || window.__THEO_ALLOW_MOCK_WS);
    const localBase = isRemote
      ? ''
      : S.connMode === 'local' && S.localBridgeBase
        ? S.localBridgeBase
        : allowMock && S.prefs?.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    if (localBase) {
      try {
        const q = `id=${encodeURIComponent(row.id)}&taskId=${encodeURIComponent(taskId)}&provider=${encodeURIComponent(provider)}&peek=1`;
        const res = await S.authFetchLocal(`${localBase}/api/bg-task-log?${q}`, {
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined
        });
        if (res.ok) {
          const ans = readBgPeekAnswer(await res.json());
          if (ans) return ans;
        }
      } catch {}
    }
    if (!S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
      try {
        const rpcOut = await S.sendWsRpc(
          S.edgeWs,
          { type: 'rpc_cmd', targetDeviceId, cmd: { type: 'getBgTaskLog', id: row.id, taskId, provider, peek: true } },
          6500
        );
        return readBgPeekAnswer(rpcOut?.result || rpcOut);
      } catch {}
    }
    return null;
  }

  function getBgTaskPeek(row, task) {
    if (!row?.id || !task?.id) return null;
    const key = `${row.id}:${task.id}`;
    const now = Date.now();
    let peek = bgTaskPeeks.get(key);
    // An answer taken while the task ran is not its last word once it has finished or failed.
    const stateChanged = Boolean(peek && peek.at) && peek.state !== task.state;
    const stale = !peek || !peek.at || stateChanged || (task.state === 'running' && now - peek.at > BG_PEEK_FRESH_MS);
    // One question at a time per task: a slow host (a peer PC through the relay) is not asked again until it answers,
    // the task changes state, or 7 s pass.
    const inFlight = Boolean(peek?.pending) && peek.reqState === task.state && now - Number(peek.reqAt || 0) < 7000;
    if (stale && !inFlight) {
      if (!peek) {
        peek = { at: 0 };
        if (bgTaskPeeks.size >= 80) bgTaskPeeks.delete(bgTaskPeeks.keys().next().value);
        bgTaskPeeks.set(key, peek);
      }
      const reqAt = now;
      const reqState = task.state;
      peek.reqAt = reqAt;
      peek.reqState = reqState;
      peek.pending = true;
      requestBgTaskPeek(row, task.id, S.liveProviderOf(row.provider)).then((ans) => {
        const cur = bgTaskPeeks.get(key);
        if (!cur) return;
        if (cur.reqAt === reqAt) cur.pending = false;
        // A late answer still counts unless a newer one is already in.
        if (Number(cur.answeredReqAt || 0) > reqAt) return;
        Object.assign(cur, {
          answeredReqAt: reqAt,
          state: reqState,
          at: Date.now(),
          none: !ans,
          lastLine: ans?.lastLine || '',
          lastOutputAt: ans?.lastOutputAt || 0,
          fireAt: ans?.fireAt || 0
        });
        S.reconcileBgHoverCard?.();
      }).catch(() => {});
    }
    return peek && peek.at ? peek : null;
  }

  // A stop is final only when the PC running the task answers that it stopped it. A refusal, a timeout, a missing
  // live link or a bare acknowledgement leaves the task as it was and says which. On a phone the command goes over a
  // live link or not at all, so it can never wait in a queue and stop work later.
  function bgStopOutcome(res, subAction) {
    if (res && res.ok !== false && res.mode === 'quarantined') return { ok: true };
    const { reply, answered } = S.readDirectPcReply ? S.readDirectPcReply(res) : { reply: {}, answered: false };
    if (res && res.ok !== false && answered && reply?.ok === true && reply.subAction === subAction &&
        reply.stopped !== false && !reply.skipped) return { ok: true };
    if (!res || res.ok === false) {
      if (res?.timedOut) return { ok: false, unconfirmed: true, mayArrive: Boolean(res.ownLimit) };
      if (res?.mode === 'no_live_link') return { ok: false, unreachable: true };
      return { ok: false, error: String(reply?.error || res?.error || '').trim().replace(/\.$/, '') };
    }
    if (reply?.skipped === 'live_only') return { ok: false, notSent: true };
    return { ok: false, unconfirmed: true, queued: res.mode === 'cloud' || res.mode === 'queued' || Boolean(reply?.queued) };
  }

  function bgStopFailureText(outcome, what) {
    if (outcome.unreachable) return `THEO could not confirm the stop of ${what} over a live link. Nothing was queued for later. Reconnect and refresh the task list to check before trying again.`;
    if (outcome.notSent) return `The stop of ${what} did not reach the PC over a live link, so nothing was stopped. Reconnect and try again.`;
    if (outcome.queued) return `The stop of ${what} is queued for the PC. It shows as stopped once the PC confirms.`;
    if (outcome.unconfirmed) return `The PC has not confirmed the stop of ${what}.${outcome.mayArrive ? ' It may still arrive.' : ''} Refresh the task list to check before trying again.`;
    return `Could not stop ${what}${outcome.error ? `: ${outcome.error}` : ''}. It is still listed as running.`;
  }

  // A stop waits at most this long for its answer: a live-only one 30 s, one that may still be queued 60 s. A later
  // answer is not lost: the next refresh shows the real state.
  async function dispatchBgStop(cmd) {
    let timer = 0;
    const testMs = S.isHeadlessBrowser ? Number(window.__THEO_TEST_STOP_ANSWER_MS) : 0;
    const waitMs = testMs > 0 ? testMs : cmd.liveOnly ? 30000 : 60000;
    try {
      return await Promise.race([
        S.dispatchRemoteCommand(cmd),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve({ ok: false, mode: 'ws_timeout', timedOut: true, ownLimit: true }), waitMs);
        })
      ]);
    } catch (err) {
      return { ok: false, error: String(err?.message || '') };
    } finally {
      clearTimeout(timer);
    }
  }

  // While a stop is on its way, its buttons cannot be pressed again. A redraw may bring them back; the shared guard in
  // app.js still refuses a second stop for the same conversation until this one is answered. The panel's own Stop All
  // belongs to the open conversation.
  function markBgStopBusy(sessionId, taskId, busy) {
    const ids = new Set([taskId, String(taskId || '').split('/').pop()].filter(Boolean));
    if (!busy) {
      for (const b of document.querySelectorAll('[data-stop-busy]')) {
        if (b.dataset.stopBusy !== sessionId) continue;
        b.disabled = false;
        delete b.dataset.stopBusy;
        b.removeAttribute('aria-busy');
      }
      return;
    }
    const buttons = [...document.querySelectorAll('[data-bg-act^="stop"][data-sess-id]')].filter((b) => b.dataset.sessId === sessionId &&
      (!taskId || (b.dataset.bgAct === 'stop-task' && ids.has(b.dataset.taskId))));
    const panelStopAll = S.$('btn-stop-all-bgtasks');
    if (panelStopAll && sessionId === S.prefs?.selectedThreadId) buttons.push(panelStopAll);
    for (const b of buttons) {
      if (b.disabled) continue;
      b.disabled = true;
      b.dataset.stopBusy = sessionId;
      b.setAttribute('aria-busy', 'true');
    }
  }

  function bgTaskLabel(row, taskId) {
    const shortId = String(taskId).split('/').pop();
    const lists = [row?.bgTasks, row?.backgroundTasks, S.threadsCache[row?.id]?.backgroundTasks];
    const task = lists.flatMap((l) => (Array.isArray(l) ? l : [])).find((t) => t && (t.id === taskId || t.fullId === taskId || t.id === shortId));
    const name = String(task?.summary || '').trim();
    return name ? `"${name.length > 60 ? `${name.slice(0, 59)}…` : name}"` : `background task ${shortId || taskId}`;
  }

  async function cancelSingleBgTask(sessionId, taskId, provider = '') {
    if (!sessionId || !taskId) return;
    const shortId = String(taskId).split('/').pop();
    const row = (S.appState?.rows || []).find((r) => r.id === sessionId);
    const what = bgTaskLabel(row, taskId);
    markBgStopBusy(sessionId, taskId, true);
    let res = null;
    try {
      res = await dispatchBgStop({
        type: 'sessionAction',
        action: 'cancelBgTask',
        subAction: 'cancelBgTask',
        id: sessionId,
        sessionId,
        taskId,
        provider: provider || row?.provider || 'antigravity',
        ...(row?.deviceId ? { targetDeviceId: row.deviceId } : {}),
        ...(S.isPhoneHome?.() ? { liveOnly: true } : {})
      });
    } finally {
      markBgStopBusy(sessionId, taskId, false);
    }
    const outcome = bgStopOutcome(res, 'cancelBgTask');
    if (!outcome.ok) {
      S.showToast(bgStopFailureText(outcome, what));
      return;
    }
    // The rows may have been replaced while the PC answered: mark the stopped task on the current ones.
    const now = Date.now();
    const cur = (S.appState?.rows || []).find((r) => r.id === sessionId) || row;
    S.locallyCancelledBgTasks.set(`${sessionId}:${taskId}`, now);
    if (shortId) S.locallyCancelledBgTasks.set(`${sessionId}:${shortId}`, now);
    for (const list of [cur?.bgTasks, cur?.backgroundTasks]) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (t && (t.id === taskId || t.fullId === taskId || t.id === shortId)) {
          t.state = 'cancelled';
        }
      }
    }
    if (cur) {
      const mergedList = [
        ...(Array.isArray(cur.bgTasks) ? cur.bgTasks : []),
        ...(Array.isArray(cur.backgroundTasks) ? cur.backgroundTasks : [])
      ];
      cur.bgRunningCount = mergedList.filter((t) => t && t.state === 'running').length;
    }
    const td = S.threadsCache[sessionId];
    if (td && Array.isArray(td.backgroundTasks)) {
      for (const t of td.backgroundTasks) {
        if (t && (t.id === taskId || t.fullId === taskId || t.id === shortId)) {
          t.state = 'cancelled';
        }
      }
    }
    S.persistCache();
    S.renderAll();
    S.showToast(`Stopped ${what}`);
  }

  async function cancelAllSessionBgTasks(sessionId, provider = '') {
    if (!sessionId) return;
    const row = (S.appState?.rows || []).find((r) => r.id === sessionId);
    const title = String(row?.title || '').trim();
    const what = `the running tasks in ${title ? `"${title.length > 60 ? `${title.slice(0, 59)}…` : title}"` : 'this conversation'}`;
    // Only the tasks running when the stop was sent are marked stopped. One that starts while the PC answers keeps
    // its Stop: the next refresh says whether the PC stopped it too.
    const runningIds = new Set();
    for (const list of [row?.bgTasks, row?.backgroundTasks, S.threadsCache[sessionId]?.backgroundTasks]) {
      for (const t of Array.isArray(list) ? list : []) {
        if (t && t.state === 'running') for (const k of [t.id, t.fullId]) if (k) runningIds.add(k);
      }
    }
    markBgStopBusy(sessionId, null, true);
    let res = null;
    try {
      res = await dispatchBgStop({
        type: 'sessionAction',
        action: 'cancelAllBgTasks',
        subAction: 'cancelAllBgTasks',
        id: sessionId,
        sessionId,
        provider: provider || row?.provider || 'antigravity',
        ...(row?.deviceId ? { targetDeviceId: row.deviceId } : {}),
        ...(S.isPhoneHome?.() ? { liveOnly: true } : {})
      });
    } finally {
      markBgStopBusy(sessionId, null, false);
    }
    const outcome = bgStopOutcome(res, 'cancelAllBgTasks');
    if (!outcome.ok) {
      S.showToast(bgStopFailureText(outcome, what));
      return;
    }
    const now = Date.now();
    const cur = (S.appState?.rows || []).find((r) => r.id === sessionId) || row;
    const td = S.threadsCache[sessionId];
    for (const list of [cur?.bgTasks, cur?.backgroundTasks, td?.backgroundTasks]) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (t && t.state === 'running' && (runningIds.has(t.id) || (t.fullId && runningIds.has(t.fullId)))) {
          t.state = 'cancelled';
          S.locallyCancelledBgTasks.set(`${sessionId}:${t.id}`, now);
          if (t.fullId) S.locallyCancelledBgTasks.set(`${sessionId}:${t.fullId}`, now);
        }
      }
    }
    if (cur) {
      cur.bgRunningCount = [
        ...(Array.isArray(cur.bgTasks) ? cur.bgTasks : []),
        ...(Array.isArray(cur.backgroundTasks) ? cur.backgroundTasks : [])
      ].filter((t) => t && t.state === 'running').length;
    }
    S.persistCache();
    S.renderAll();
    S.showToast(`Stopped ${what}`);
  }

  function renderPulseBgTasksSection() {
    const secEl = S.$('pulse-bgtasks-section');
    const pillEl = S.$('pulse-bgtasks-count-pill');
    const stopAllBtn = S.$('btn-pulse-stop-all-bg');
    const listEl = S.$('pulse-bgtasks-list');
    if (!secEl || !listEl) return;

    const devFilter =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? S.prefs.selectedDeviceFilter
        : '';
    const hideDesktop = typeof S.isClaudeDesktopHidden === 'function' ? S.isClaudeDesktopHidden() : false;
    const rows = (S.appState?.rows || []).filter(
      (r) =>
        r &&
        r.id &&
        !r.archived &&
        !isRowHostOffline(r) &&
        (!devFilter || !r.deviceId || r.deviceId === devFilter) &&
        (!hideDesktop || !S.isClaudeDesktopRow?.(r) || S.isSessionOpenTab?.(r))
    );
    const activeEntries = [];
    let cappedExtraRunning = 0;
    for (const r of rows) {
      const { allTasks, runningCount } = getSessionBackgroundTasks(r, S.threadsCache[r.id]);
      let rowRunningSeen = 0;
      for (const t of allTasks) {
        if (t.state === 'running' || t.state === 'stalled' || t.state === 'interrupted') {
          activeEntries.push({ row: r, task: t });
          if (t.state === 'running') rowRunningSeen++;
        }
      }
      cappedExtraRunning += Math.max(0, runningCount - rowRunningSeen);
    }

    if (activeEntries.length === 0 && cappedExtraRunning === 0) {
      secEl.hidden = true;
      listEl.innerHTML = '';
      if (stopAllBtn) stopAllBtn.hidden = true;
      return;
    }

    secEl.hidden = false;
    const runningOnlyCount =
      activeEntries.filter((e) => e.task.state === 'running').length + cappedExtraRunning;
    if (pillEl) {
      pillEl.textContent =
        runningOnlyCount > 0
          ? `${runningOnlyCount} Running`
          : `${activeEntries.length} Attention`;
      pillEl.className = `pill-count tabular ${runningOnlyCount > 0 ? 'emerald' : 'crimson'}`;
    }
    if (stopAllBtn) {
      stopAllBtn.hidden = runningOnlyCount < 2;
    }

    listEl.innerHTML = activeEntries
      .slice(0, 10)
      .map(({ row, task }) => {
        const provKey = S.providerOfFeature(row.provider, 'provider_ui_label');
        const stInfo = getBgStateBadgeInfo(task.state, task);
        const rawExpl = String(task.summary || task.command || task.id || '').trim();
        const expl = (rawExpl && S.redactSessionTitleSecrets ? S.redactSessionTitleSecrets(rawExpl) : rawExpl) || 'Background task';
        const safeCmd = task.command && S.redactSessionTitleSecrets ? S.redactSessionTitleSecrets(task.command) : task.command;
        const timeStr = task.startedAt ? S.timeAgo(task.startedAt) : 'Active';
        return `
          <div class="pulse-bgtask-card">
            <div class="pulse-bgtask-top">
              <span class="pulse-bgtask-sess" data-open-bgtasks="${S.esc(row.id)}" data-session-prov="${provKey}" data-focus-task="${S.esc(task.id)}">
                <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                <span class="pulse-bgtask-sess-title" dir="auto">${S.esc(S.getCanonicalSessionTitle ? S.getCanonicalSessionTitle(row, 'Session') : row.title || 'Session')}</span>
              </span>
              <span class="bg-kind-badge ${stInfo.cls}">
                ${getBgKindSvg(task.kind)}
                <span>${S.esc(getBgKindLabel(task.kind))} · ${stInfo.labelHtml}</span>
              </span>
            </div>
            <div class="pulse-bgtask-summary">${S.esc(expl)}</div>
            ${safeCmd ? `<div class="pulse-bgtask-cmd mono">${S.esc(safeCmd)}</div>` : ''}
            <div class="pulse-bgtask-foot">
              <span class="meta-timestamp tabular">${S.esc(task.id)} · ${S.esc(timeStr)}</span>
              <div class="pulse-bgtask-btns">
                <button type="button" class="btn-ghost-sm" data-open-bgtasks="${S.esc(row.id)}" data-session-prov="${provKey}" data-focus-task="${S.esc(task.id)}">Inspect Log</button>
                ${
                  task.state === 'running'
                    ? `<button type="button" class="btn-ghost-sm bg-stop-task-btn" data-bg-act="stop-task" data-sess-id="${S.esc(row.id)}" data-task-id="${S.esc(task.fullId || task.id)}" data-prov="${provKey}">■ Stop</button>`
                    : ''
                }
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // A separate cue preserves the session's unread state and the background task inspector.
  function waitWatchHtml(row, expanded = false) {
    if (!row || row.archived || S.isRowHostOffline?.(row)) return '';
    const reviews = Array.isArray(row.waitReviews) ? row.waitReviews : [];
    const watch = row.waitWatch;
    if (!watch && !reviews.length) return '';
    const labels = { waiting: 'Waiting', prolonged: 'Prolonged wait', loop: 'Possible loop', budget: 'Budget review', escalated: 'Escalated' };
    const clock = '<circle cx="8" cy="8" r="6.25"/><path d="M8 4v4l3 2"/>';
    const repeat = '<path d="M2 7V5a2 2 0 0 1 2-2h9l-2-2m2 2-2 2M14 9v2a2 2 0 0 1-2 2H3l2-2m-2 2 2 2"/>';
    const badge = (level, text, tip) => {
      const icon = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        (level === 'loop' ? repeat : level === 'escalated' ? '<path d="m3 8 5-5 5 5M8 3v11"/>' : clock) + '</svg>';
      return '<span class="wait-watch ww-' + level + '" aria-label="' + S.esc(tip) + '" data-micro-tip="' + S.esc(tip) + '">' + icon + '<span>' + S.esc(text) + '</span></span>';
    };
    const parts = [];
    if (watch && Object.hasOwn(labels, watch.level)) {
      const label = watch.browserQueued ? 'Browser queue' : labels[watch.level];
      const line = [label, Number(watch.minutes) + 'm waiting', Number(watch.count) + ' polls'];
      if (watch.browserQueued) line.push('Waiting for a shared browser slot');
      if (watch.sharedMonitor) line.push('Another session is watching the same process or log');
      if (watch.commandAt) line.push('Command ' + Math.max(0, Math.floor((Date.now() - watch.commandAt) / 60000)) + 'm');
      if (watch.lastCheck) line.push('Latest check ' + watch.lastCheck);
      if (watch.lastChange) line.push('Progress observed ' + (formatSilentAge(watch.lastChange) || '<1m') + ' ago');
      if (watch.budgetMinutes) line.push('Worker review due');
      if (watch.escalated) line.push('Escalated to parent');
      const tip = line.join(' \u00b7 ');
      parts.push(badge(watch.level, expanded ? tip : label + (watch.sharedMonitor ? ' · Shared monitor' : ''), tip));
    }
    if (reviews.length) {
      const details = reviews.map(w => {
        const child = S.appState?.rows?.find(r => r.id === w.id);
        const tip = 'Escalated for review \u00b7 ' + String(child?.title || w.id).slice(0, 72) +
          (w.browserQueued ? ' · Browser queue' : '') + (w.sharedMonitor ? ' · Shared monitor' : '') +
          ' \u00b7 ' + Number(w.minutes) + 'm waiting \u00b7 ' + Number(w.completedSteps) + ' steps done' +
          (w.lastCheck ? ' \u00b7 ' + w.lastCheck : '') + (w.budgetMinutes ? ' \u00b7 Worker review due' : '');
        if (!expanded) return tip;
        const pill = badge('escalated', tip, tip);
        return child ? '<button type="button" data-open-chat="' + S.esc(child.id) + '">' + pill + '</button>' : pill;
      });
      parts.unshift(expanded ? details.join('') : badge('escalated', 'Escalated ' + reviews.length, details.join(' / ')));
    }
    return parts.join('');
  }

  function activityWarning(row) {
    if (!row || row.archived || row.draft || S.isSurfaceOffline?.() || S.isRowHostOffline?.(row)) return '';
    if (!row.releaseContinuity && row.preflight?.state === 'stalled') return 'Release checks stopped';
    if ((S.hasUnresolvedCutOff?.(row) ?? row.cutOff) && row.status !== 'working') return 'Turn interrupted';
    // Ignore failed jobs from an older turn once a more recent task has run.
    const latest = row.bgTasks?.reduce((best, t) => !best || t?.startedAt > best.startedAt ? t : best, null);
    if (latest && ['stalled', 'interrupted'].includes(latest.state) && !latest.isDaemon &&
        !(latest.completedAt && latest.completedAt + 2000 < row.at && row.turnComplete)) {
      return latest.state === 'stalled' ? 'Background task stalled' : 'Background task interrupted';
    }
    return '';
  }

  function activityIcon(kind) {
    if (kind === 'stalled' || kind === 'completed') {
      const shape = kind === 'stalled'
        ? '<path d="M8 1.5 15 14H1Z"/><path d="M8 6v3m0 2.4v.1"/>'
        : '<circle cx="8" cy="8" r="6.5"/><path d="m5 8 2 2 4-4"/>';
      return '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.65">' + shape + '</svg>';
    }
    return '<i aria-hidden="true"></i>';
  }

  function activityBadge(row, showText = false) {
    const reason = activityWarning(row);
    const background = !row?.releaseContinuity && row?.preflight?.state === 'running' && !S.isRowHostOffline?.(row) && !S.isSurfaceOffline?.();
    if (!reason && !background) return '';
    const kind = reason ? 'stalled' : 'background';
    const label = reason ? 'Stalled' : 'Background';
    const tip = reason ? label + ' \u00b7 ' + reason : 'Release checks running in the background';
    return '<span class="activity-badge" data-kind="' + kind + '" role="img" aria-label="' + tip +
      '" data-micro-tip="' + tip + '">' + activityIcon(kind) + (showText ? label : '') + '</span>';
  }

  function sessionActivity(row, detail, now) {
    const state = (kind, label, operation = '', start = 0, update = 0) => ({kind, label, operation, start, update});
    if (S.isSurfaceOffline?.() || S.isRowHostOffline?.(row)) return state('idle', 'Offline', 'Live status unavailable');
    const frame = S.liveStreamsByThreadId?.get(row.id);
    const live = frame?.status === 'working' && now - frame.receivedAt < 45000;
    if (live ? frame.pendingPermissionCount > 0 : row.pendingQuestion || row.status === 'waiting') {
      return state('waiting', 'Needs input');
    }
    const run = S.appState?.activeDirectRuns?.find(r => r.threadId === row.id);
    const tasks = (row.bgRunningCount > 0 || row.bgTasks?.some(t => t.state === 'running'))
      ? S.getSessionBackgroundTasks?.(row, detail) : null;
    const bg = tasks?.runningCount > 0;
    const active = live || run || row.directStreaming || (row.status === 'working' && !bg);
    if (active && S.isSessionActivelyRunning(row.id, {foregroundOnly:true})) {
      const label = S.redactSessionTitleSecrets ? S.redactSessionTitleSecrets(row.statusLabel) : String(row.statusLabel || '').trim();
      const tool = (live && frame.activeTool) || run?.activeTool;
      const derived = S.hasModernTitleMeta?.(row) ? S.deriveSessionActivity?.(row)?.text || '' : '';
      const what = derived
        ? derived
        : tool
          ? 'Running ' + (S.redactSessionTitleSecrets ? S.redactSessionTitleSecrets(tool) : tool)
          : /^(running |browser |retry|reading |editing |writing |searching |testing |building |deploying )/i.test(label)
            ? label
            : row.waitWatch
              ? 'Waiting for progress'
              : 'In progress';
      const started = detail?.liveActivity?.startedAt;
      const begun = row.runStartedAt || run?.startedAt || (live && frame.startedAt) ||
        (typeof started === 'number' ? started : Date.parse(started));
      return state('working', 'Working', what, begun, Math.max(live ? frame.receivedAt : 0, run?.updatedAt || 0, row.at || 0));
    }
    const warning = activityWarning(row);
    if (warning) return state('stalled', 'Stalled', warning);
    const pf = row.releaseContinuity ? null : row.preflight;
    if (pf?.state === 'running') return state('background', 'Background', 'Release checks', pf.startedAt);
    if (pf) return state('idle', 'Unverified', 'Release process unconfirmed');
    if (bg) {
      const task = tasks.runningTasks[0];
      return state('background', 'Background', task?.summary || 'Task running', task?.startedAt, task?.silentSince || row.at);
    }
    const job = S.browserWork?.currentJob?.(row.id);
    if (job) return job.stale || job.offline ? state('idle', 'Unverified', 'Browser status unavailable')
      : state('background', 'Background', job.state === 'queued' ? 'Browser queued' : 'Browser check', job.startedAt, job.updatedAt);
    if (row.limitWait) return state('waiting', 'Waiting', 'Account limit');
    if (row.releaseHold) return state('waiting', 'Release', row.releaseMark?.text || 'In queue');
    if (row.statusLabel === 'Stopped') return state('idle', 'Stopped');
    if (row.turnComplete === true && row.lastAssistantText && !['not_live','not_done','working','question'].includes(row.turnOutcome)) {
      return state('completed', 'Completed', 'Assistant reply');
    }
    return state('idle', 'Idle', 'No active work reported');
  }

  function refreshSessionActivity(row, detail) {
    const el = S.$('session-activity');
    if (!el) return;
    if (arguments.length === 0) {
      if (el.hidden) return;
      const id = S.prefs.selectedThreadId;
      row = S.appState?.rows?.find(r => r.id === id);
      detail = S.threadsCache[id];
    }
    el.hidden = !row?.id || row.draft || row.archived || row.id.startsWith('__');
    if (el.hidden) return;
    // Reuse the space between Orchestrate and the account. Phones hide
    // that entire row, so keep their line in the visible composer dock.
    const desktop = !S.isPhoneHome?.() && S.$('btn-composer-orchestrate')?.parentElement;
    if (desktop && el.parentElement !== desktop) desktop.append(el);
    if (!desktop && el.parentElement !== S.$('chat-composer-dock')) S.$('chat-wait-watch')?.before(el);
    const now = Date.now();
    const {kind, label, operation, start, update} = sessionActivity(row, detail, now);
    const heading = el.querySelector('.activity-state');
    if (el.dataset.kind !== kind || heading.textContent !== label) {
      el.dataset.kind = kind;
      heading.innerHTML = activityIcon(kind) + S.esc(label);
    }
    const description = el.querySelector('.activity-operation');
    if (description.textContent !== operation) description.textContent = description.dataset.microTip = operation;
    const elapsed = ms => {
      const s = Math.max(0, Math.floor((now - ms) / 1000));
      return (s >= 60 ? Math.floor(s / 60) + 'm ' : '') + (s % 60) + 's';
    };
    const clocks = [];
    if (start > 0 && start <= now) clocks.push(elapsed(start));
    if (update > 0 && update <= now && (!clocks.length || now - update >= 10000)) clocks.push('Updated ' + elapsed(update) + ' ago');
    const clock = el.querySelector('.activity-clock');
    const time = clocks.join(' \u00b7 ');
    if (clock.textContent !== time) clock.textContent = time;
  }

  function renderChatBgTasks(activeRow, threadDetail, provKey, isNewDraft) {
    refreshSessionActivity(isNewDraft ? null : activeRow, threadDetail);
    S.browserWork.renderThread(activeRow, isNewDraft);
    S.releaseContinuity.renderThread(activeRow, isNewDraft);
    const strip = S.$('chat-wait-watch');
    if (strip) {
      const content = isNewDraft ? '' : waitWatchHtml(activeRow, true);
      if (strip._waitHtml !== content) {
        S.domPatch.setHtml(strip, content);
        strip._waitHtml = content;
      }
      strip.hidden = !content;
    }
    const pillBtn = S.$('btn-bg-tasks');
    const pillDot = S.$('bg-pill-dot');
    const pillLbl = S.$('bg-tasks-pill-label');
    const popEl = S.$('bg-tasks-popover');
    const popTitle = S.$('bg-popover-title');
    const popStopAll = S.$('btn-stop-all-bgtasks');
    const popList = S.$('bg-tasks-popover-list');
    const liveStrip = S.$('chat-live-bgtasks');

    if (isNewDraft || !activeRow?.id || activeRow.id === '__new__') {
      if (pillBtn) pillBtn.hidden = true;
      if (popEl) popEl.hidden = true;
      if (liveStrip) liveStrip.hidden = true;
      return;
    }

    const sid = activeRow.id;
    const { allTasks, runningTasks, totalCount, runningCount } = getSessionBackgroundTasks(
      activeRow,
      threadDetail
    );

    if (pillBtn) {
      if (totalCount === 0 && allTasks.length === 0) {
        pillBtn.hidden = true;
        if (popEl) popEl.hidden = true;
      } else {
        const chatSilence = runningCount > 0 ? getLongestBgSilence(runningTasks) : null;
        pillBtn.hidden = false;
        pillBtn.classList.toggle('has-running', runningCount > 0);
        pillBtn.classList.toggle('is-silent', Boolean(chatSilence));
        pillBtn.classList.toggle('active', Boolean(popEl && !popEl.hidden));
        pillBtn.setAttribute('aria-expanded', String(Boolean(popEl && !popEl.hidden)));
        if (pillDot) pillDot.hidden = runningCount === 0;
        if (pillLbl) {
          const lblHtml = chatSilence
            ? `${runningCount} Live · silent ${silentAgeHtml(chatSilence)}`
            : S.esc(runningCount > 0 ? `${runningCount} Live` : `${allTasks.length || totalCount}`);
          if (pillLbl.dataset.lblHtml !== lblHtml) {
            pillLbl.dataset.lblHtml = lblHtml;
            pillLbl.innerHTML = lblHtml;
          }
        }
      }
    }

    if (liveStrip) {
      if (runningCount === 0) {
        liveStrip.hidden = true;
        liveStrip.innerHTML = '';
      } else {
        const primary = runningTasks[0];
        const expl = primary?.summary || primary?.command || 'Background task running';
        const extra = runningCount > 1 ? ` (+${runningCount - 1} more)` : '';
        liveStrip.hidden = false;
        liveStrip.innerHTML = `
          <span class="bg-pill-dot"></span>
          <span class="chat-live-bg-text">${S.esc(expl)}${S.esc(extra)}</span>
          <div class="chat-live-bg-btns">
            <button type="button" class="btn-ghost-sm" data-bg-act="open-popover">Inspect (${runningCount})</button>
            <button type="button" class="bg-stop-task-btn" data-bg-act="${runningCount > 1 ? 'stop-session-all' : 'stop-task'}" data-sess-id="${S.esc(sid)}" data-task-id="${S.esc(primary?.fullId || primary?.id || '')}" data-prov="${provKey}">■ Stop${runningCount > 1 ? ' All' : ''}</button>
          </div>
        `;
      }
    }

    if (!popEl || !popList) return;
    if (popTitle) {
      popTitle.textContent =
        runningCount > 0
          ? `Background Tasks (${runningCount} running · ${totalCount} total)`
          : `Background Tasks (${totalCount})`;
    }
    if (popStopAll) {
      popStopAll.hidden = runningCount === 0;
      // The panel's Stop All waits only for a stop of the conversation it shows.
      if (popStopAll.dataset.stopBusy) popStopAll.disabled = popStopAll.dataset.stopBusy === sid;
    }

    const prevScroll = popList.scrollTop;
    if (allTasks.length === 0) {
      const isOff = Boolean(S.isSurfaceOffline?.());
      popList.innerHTML = S.renderSurfaceStateHtml({
        kind: isOff ? 'offline' : 'empty',
        title: isOff ? 'Offline · live task status unavailable.' : 'No background tasks or subagents recorded in this session.',
        ...(isOff ? { actionLabel: 'Reconnect', actionAttrs: 'data-ui-state-act="reconnect"' } : {})
      });
      return;
    }

    popList.innerHTML = allTasks
      .map((t) => {
        const cacheKey = `${sid}:${t.id}`;
        const isOpen = S.openBgTaskDetails.has(cacheKey);
        const stInfo = getBgStateBadgeInfo(t.state, t);
        const expl = t.summary || t.command || t.id || 'Background task';
        const liveOut =
          S.bgTaskLogsCache.get(cacheKey) ||
          t.outputPreview ||
          (t.state === 'running'
            ? 'Task is running — expand or tap Refresh Log to tail output.'
            : 'No console log output captured for this task.');
        const timeStr = t.startedAt ? S.timeAgo(t.startedAt) : '';
        return `
          <details class="bg-task-item ${t.state === 'running' ? 'is-running' : ''}" data-bg-detail-key="${S.esc(cacheKey)}" data-sess-id="${S.esc(sid)}" data-task-id="${S.esc(t.id)}" data-prov="${provKey}" ${isOpen ? 'open' : ''}>
            <summary class="bg-task-summary">
              <span class="bg-task-ico">${getBgKindSvg(t.kind)}</span>
              <span class="bg-task-main">
                <span class="bg-task-expl">${S.esc(expl)}</span>
                <span class="bg-task-meta tabular">
                  <span>${S.esc(getBgKindLabel(t.kind))}</span>
                  <span>·</span>
                  <span>${S.esc(t.id)}</span>
                  ${timeStr ? `<span>· ${S.esc(timeStr)}</span>` : ''}
                </span>
              </span>
              <span class="bg-task-right">
                <span class="bg-kind-badge ${stInfo.cls}">${stInfo.labelHtml}</span>
                ${
                  t.state === 'running'
                    ? `<button type="button" class="bg-stop-task-btn" data-bg-act="stop-task" data-sess-id="${S.esc(sid)}" data-task-id="${S.esc(t.fullId || t.id)}" data-prov="${provKey}" aria-label="Stop this background task">■ Stop</button>`
                    : ''
                }
              </span>
            </summary>
            <div class="bg-task-detail-body">
              ${
                t.command
                  ? `
                <div class="bg-detail-label-row">
                  <span>${t.kind === 'subagent' ? 'Subagent Prompt' : t.kind === 'timer' ? 'Timer Wakeup Prompt' : 'Command Line'}</span>
                </div>
                <pre class="bg-detail-pre mono">${S.esc(t.command)}</pre>
              `
                  : ''
              }
              <div class="bg-detail-label-row">
                <span>Live Output / Trace</span>
                <button type="button" class="btn-ghost-sm" style="padding:2px 8px;font-size:var(--fs-xs)" data-bg-act="refresh-log" data-sess-id="${S.esc(sid)}" data-task-id="${S.esc(t.id)}" data-prov="${provKey}">↻ Refresh Log</button>
              </div>
              <pre class="bg-detail-pre mono" data-bg-log-key="${S.esc(cacheKey)}">${S.esc(liveOut)}</pre>
            </div>
          </details>
        `;
      })
      .join('');
    popList.scrollTop = prevScroll;
  }

  function syncPulseNavBadges() {
    const fleetDevices = S.getUnifiedFleetDevices();
    if (
      S.prefs.selectedDeviceFilter &&
      S.prefs.selectedDeviceFilter !== 'all' &&
      fleetDevices.length > 0 &&
      !fleetDevices.some((d) => d.id === S.prefs.selectedDeviceFilter)
    ) {
      S.prefs.selectedDeviceFilter = 'all';
    }
    const allRows = S.appState?.rows || [];
    const rows =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? allRows.filter((r) => !r.deviceId || r.deviceId === S.prefs.selectedDeviceFilter)
        : allRows;
    const approvals =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? (S.appState?.approvals || []).filter(
            (a) => !a.deviceId || a.deviceId === S.prefs.selectedDeviceFilter
          )
        : S.appState?.approvals || [];
    const activeTotal = rows.filter((r) => r.id && !r.archived).length;
    const waitingCount = approvals.length;

    const badgePulse = S.$('badge-pulse');
    const dockPulse = S.$('dock-badge-pulse');
    if (badgePulse) {
      badgePulse.hidden = waitingCount === 0;
      badgePulse.textContent = String(waitingCount);
    }
    if (dockPulse) {
      dockPulse.hidden = waitingCount === 0;
    }
    const badgeSessions = S.$('badge-sessions');
    if (badgeSessions) {
      badgeSessions.textContent = String(activeTotal);
    }
    const dockSessions = S.$('dock-badge-sessions');
    if (dockSessions) {
      dockSessions.hidden = activeTotal === 0;
      dockSessions.textContent = String(activeTotal);
    }
    const dirtyRepoCount = (S.appState?.workspaces || []).filter((w) => Number(w?.dirtyCount || 0) > 0).length;
    const badgeWorkspaces = S.$('badge-workspaces');
    if (badgeWorkspaces) {
      badgeWorkspaces.hidden = dirtyRepoCount === 0;
      badgeWorkspaces.textContent = String(dirtyRepoCount);
    }
    return { fleetDevices, allRows, rows, approvals, activeTotal, waitingCount };
  }

  function buildFleetStripInnerHtml(fleetDevices, allRows) {
    const activeTotalAll = allRows.filter((r) => r.id && !r.archived).length;
    const transportHtml = S.localWsAuthed
      ? `<span class="fleet-latency-badge tabular">${S.localWsRttMs || 2}ms Direct WS</span>`
      : S.edgeWsAuthed
        ? `<span class="fleet-latency-badge tabular">${S.edgeWsRttMs || 18}ms Edge WS</span>`
        : `<span class="fleet-latency-badge cloud-mode tabular">Cloud Relay</span>`;
    return `
      <span class="fleet-strip-head">Connected Fleet</span>
      <button type="button" class="fleet-chip ${S.prefs.selectedDeviceFilter === 'all' ? 'active' : ''}" data-fleet-filter="all">
        <span>All Hosts</span>
        <span class="fleet-chip-meta tabular">${activeTotalAll}</span>
      </button>
      ${fleetDevices
        .map((d) => {
          const cnt = allRows.filter((r) => !r.archived && r.deviceId === d.id).length || Number(d.sessionCount || 0);
          const isAct = S.prefs.selectedDeviceFilter === d.id;
          const stWtCnt = S.getFleetStalledWtCount(d);
          const pwrTxt = S.formatHostPowerBadge ? S.formatHostPowerBadge(d) : '';
          const isOnBatt = Boolean(d.hostPower?.onBattery);
          const isQuiet = Boolean(d.hostPower?.quietHost);
          return `
            <span class="fleet-host-group">
              <button type="button" class="fleet-chip ${isAct ? 'active' : ''}" data-fleet-filter="${S.esc(d.id)}" aria-label="${S.esc(d.hostname || d.name || d.id)} · ${d.online ? 'Live WebSocket / Bridge' : 'Synced via Cloud Relay'}">
                <span class="fleet-chip-dot ${d.online ? 'online' : 'synced'}"></span>
                <span>${S.esc(d.name || d.id)}</span>
                ${pwrTxt ? `<span class="fleet-power-badge tabular ${isOnBatt ? 'is-battery' : 'is-ac'}">${S.esc(pwrTxt)}</span>` : ''}
                ${stWtCnt > 0 ? `<span class="fleet-chip-stalled tabular">⎇ ${stWtCnt} wt/*</span>` : ''}
                <span class="fleet-chip-meta tabular">${cnt}</span>
              </button>
              <button type="button" class="fleet-quiet-pill tabular ${isQuiet ? 'active' : ''}" data-quiet-toggle="${S.esc(d.id)}" aria-pressed="${isQuiet ? 'true' : 'false'}" aria-label="${S.esc(S.quietPillAria ? S.quietPillAria(d) : `${isQuiet ? 'Disable' : 'Enable'} Quiet Host for ${d.name || d.id}`)}">${S.esc(S.quietPillLabel ? S.quietPillLabel(d, 'strip') : 'Quiet')}</button>
            </span>
          `;
        })
        .join('')}
      ${transportHtml}
    `;
  }

  // VIEW 1: Render Pulse
  function renderPulseView() {
    let pulseMeta = null;
    try {
      pulseMeta = syncPulseNavBadges();
    } catch (err) {
      console.warn('[THEO] Pulse badge sync error:', err?.message || err);
    }
    if (S.prefs.activeTab !== 'pulse') return;
    return S.runViewBoundary('pulse', 'Pulse', { elId: 'view-pulse', mode: 'prepend' }, () => {
    const { fleetDevices, allRows, rows, approvals, activeTotal, waitingCount } =
      pulseMeta || syncPulseNavBadges();
    const bannerEl = S.$('pulse-notif-banner');
    if (bannerEl && !S.isFocusInsideContainerInputs(bannerEl)) {
      bannerEl.innerHTML = renderPulseNotifBannerHtml();
    }

    const fleetEl = S.$('pulse-fleet-strip');
    if (fleetEl) {
      if (fleetDevices.length === 0 && !S.localWsAuthed && !S.edgeWsAuthed) {
        fleetEl.hidden = true;
      } else {
        fleetEl.hidden = false;
        fleetEl.innerHTML = buildFleetStripInnerHtml(fleetDevices, allRows);
      }
    }

    const workingCount = rows.filter((r) => !r.archived && !isRowHostOffline(r) && r.status === 'working').length;
    const unreadCount = rows.filter(S.isUnreadConversation).length;
    const openCount = rows.filter((r) => r.open && !r.archived).length;

    const kpisEl = S.$('pulse-kpis');
    if (kpisEl) {
      kpisEl.innerHTML = `
        <div class="kpi-tile tabular">
          <span class="kpi-val ${waitingCount > 0 ? 'amber' : ''}">${waitingCount}</span>
          <span class="kpi-lbl">Needs Input</span>
        </div>
        <div class="kpi-tile tabular">
          <span class="kpi-val ${workingCount > 0 ? 'emerald' : ''}">${workingCount}</span>
          <span class="kpi-lbl">Running Now</span>
        </div>
        <div class="kpi-tile tabular">
          <span class="kpi-val steel">${unreadCount}</span>
          <span class="kpi-lbl">Unread</span>
        </div>
        <div class="kpi-tile tabular">
          <span class="kpi-val brass">${openCount}</span>
          <span class="kpi-lbl">Open Tabs</span>
        </div>
      `;
    }

    S.renderIdePendingLoginBanner?.();

    // Approvals Queue
    const pillEl = S.$('approvals-count-pill');
    const listEl = S.$('approvals-list');
    if (pillEl) {
      pillEl.textContent = waitingCount > 0 ? `${waitingCount} Pending` : 'All Clear';
      pillEl.className = `pill-count tabular ${waitingCount > 0 ? 'amber' : 'emerald'}`;
    }
    if (listEl) {
      const focusedWriteIn =
        document.activeElement &&
        listEl.contains(document.activeElement) &&
        document.activeElement.matches('[data-q-writein-input]');
      if (!focusedWriteIn) {
        if (approvals.length === 0) {
          listEl.innerHTML = `
            <div class="approval-card clear-state">
              <div>
                <div class="approval-title">Zero Blocked Sessions</div>
                <div class="meta-timestamp">No Antigravity or Claude Code tool permissions are waiting on confirmation.</div>
              </div>
              <span class="pill-count emerald">✓ Ready</span>
            </div>
          `;
        } else {
          listEl.innerHTML = approvals
            .map((a) => {
              const provKey = S.providerOfFeature(a.provider, 'headless_approvals');
              const isQuestionApproval =
                a.kind === 'question' ||
                Boolean(a.isToolPermission) ||
                Boolean(a.isDialog) ||
                /question/i.test(String(a.toolName || '')) ||
                (Array.isArray(a.questions) && a.questions.length > 0) ||
                (Array.isArray(a.options) && a.options.length > 0);
              if (isQuestionApproval) {
                const sessMsgs = S.coalesceThreadMessages(S.threadsCache[a.sessionId]?.messages || []);
                const qList = S.questionsForRequest(a, sessMsgs);
                if (qList.length > 0) {
                  const qRow = (S.appState?.rows || []).find((x) => x && x.id === a.sessionId);
                  const safeQTitle = qRow && S.getCanonicalSessionTitle
                    ? S.getCanonicalSessionTitle(qRow, 'Untitled Session')
                    : S.cleanSafeSessionTitle
                      ? S.cleanSafeSessionTitle(a.title, 'Untitled Session')
                      : a.title || 'Untitled Session';
                  // One card per request, keyed by its own id: two requests of one session (parallel agents) each keep
                  // their own picks and are each answered under their own id (backlog 2026-12-10).
                  return S.renderInteractiveQuestionCardHtml({
                    cardKey: `q-pulse-${a.sessionId || ''}-${a.approvalId || a.id}`,
                    sessionId: a.sessionId,
                    provider: provKey,
                    approvalId: a.approvalId || a.sessionId,
                    selector: a.selector || '',
                    previewImagePath: a.previewImagePath || '',
                    sessionTitle: safeQTitle,
                    showInspectBtn: true,
                    fromRequest: true,
                    questions: qList
                  });
                }
              }
              const appRow = (S.appState?.rows || []).find((x) => x && x.id === a.sessionId);
              const safeApprovalTitle = appRow && S.getCanonicalSessionTitle
                ? S.getCanonicalSessionTitle(appRow, 'Untitled Session')
                : S.cleanSafeSessionTitle
                  ? S.cleanSafeSessionTitle(a.title, 'Untitled Session')
                  : a.title || 'Untitled Session';
              return `
                <div class="approval-card" data-approval-id="${S.esc(a.id)}">
                  <div class="approval-top">
                    <span class="approval-prov">
                      <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                      <span>${/*parity:provider_ui_label*/ provKey === 'claude' ? 'Claude Code' : provKey === 'codex' ? 'Codex' : 'Antigravity'}</span>
                    </span>
                    <span class="approval-tool-badge tabular">${S.esc(a.toolName || 'Permission')}</span>
                  </div>
                  <div class="approval-title">${S.formatTurnMarkdown(safeApprovalTitle, { inline: true })}</div>
                  <div class="approval-detail mono">${S.esc(a.detail || '')}</div>
                  <div class="approval-actions">
                    ${
                      a.kind === 'waiting_session'
                        ? `<button type="button" class="btn-approve" data-open-chat="${S.esc(a.sessionId)}">Open &amp; Reply →</button>`
                        : `
                          <button type="button" class="btn-approve" data-approve-act="approve" data-app-id="${S.esc(a.approvalId)}" data-sess-id="${S.esc(a.sessionId)}" data-prov="${provKey}" data-sel="${S.esc(a.selector || '')}" data-lbl="${S.esc(a.toolName || 'Accept')}">✓ Approve</button>
                          <button type="button" class="btn-reject" data-approve-act="reject" data-app-id="${S.esc(a.approvalId)}" data-sess-id="${S.esc(a.sessionId)}" data-prov="${provKey}" data-sel="${S.esc(a.selector || '')}">✕ Deny</button>
                          <button type="button" class="btn-inspect" data-open-chat="${S.esc(a.sessionId)}">Inspect</button>
                        `
                    }
                  </div>
                </div>
              `;
            })
            .join('');
        }
        S.hydrateChatInlineImages?.(listEl);
      }
    }

    renderPulseBgTasksSection();

    // Quota Cards
    const quotaGrid = S.$('pulse-quota-grid');
    const updatedLbl = S.$('quota-updated-at');
    const toggle3pBtn = S.$('btn-toggle-3p-quota');
    const hide3pPulse = S.isThirdPartyQuotaHidden();
    const has3pPulse = S.hasAnyAntigravityThirdPartyBars();
    if (toggle3pBtn) {
      toggle3pBtn.hidden = !(has3pPulse || hide3pPulse);
      toggle3pBtn.setAttribute('data-toggle-3p-quota', hide3pPulse ? 'show' : 'hide');
      toggle3pBtn.textContent = hide3pPulse ? 'Show Claude & GPT' : 'Hide Claude & GPT';
      toggle3pBtn.setAttribute('aria-pressed', hide3pPulse ? 'true' : 'false');
    }
    const { ordered, sortByHeadroom, hasMultiPerProvider } = getOrderedPulseQuotaCards();
    S.$('pulse-acct-order-btn').hidden = !canEditAccountOrder(ordered);
    const sortAcctBtn = S.$('btn-toggle-acct-sort');
    if (sortAcctBtn) {
      sortAcctBtn.hidden = !(hasMultiPerProvider || sortByHeadroom);
      sortAcctBtn.setAttribute('aria-pressed', sortByHeadroom ? 'true' : 'false');
      sortAcctBtn.classList.toggle('active', sortByHeadroom);
      sortAcctBtn.textContent = 'By headroom';
      sortAcctBtn.setAttribute(
        'aria-label',
        sortByHeadroom ? 'Sorted by headroom (click for manual order)' : 'Sort accounts by remaining quota headroom'
      );
    }
    if (updatedLbl) {
      updatedLbl.textContent = S.appState?.generatedAt
        ? `Synced ${S.timeAgo(S.appState.generatedAt)}`
        : 'Live telemetry';
    }
    if (quotaGrid && !(S.activeInlineAcctEdit && document.activeElement && quotaGrid.contains(document.activeElement) && document.activeElement.matches('.ide-acct-inline-edit'))) {
      const phone = window.matchMedia('(max-width: 760px)').matches;
      if (S.phoneAccount && (!phone || S.phoneAccount.host !== S.getContextualProviders({ surface: 'accounts' }).deviceId ||
          !ordered.some(({acct, provKey}) => (acct.id || `${provKey}:default`) === S.phoneAccount.id && isSignedInQuotaCard(acct)))) {
        S.phoneAccount = null;
      }
      const htmlCards = ordered.map(({ acct, provKey, isArraySource, snapshotStale, snapshotAt }, index) => {
        const sameProvEntries = ordered.filter((x) => x.provKey === provKey);
        const sameCnt = sameProvEntries.length;
        const header = ordered[index - 1]?.provKey !== provKey ? accountGroupHeader(provKey, sameCnt) : '';
        if (S.prefs.foldedAccountProviders.includes(provKey)) return header;
        return header + renderQuotaCardHtml(acct, provKey, sameCnt || 1, {
          index,
          phone,
          totalCards: ordered.length,
          sortByHeadroom,
          sameProvCards: sameProvEntries.map((x) => x.acct),
          isArraySource,
          snapshotStale,
          snapshotAt
        });
      });
      const previous = document.activeElement;
      const focusCard = previous?.closest?.('#pulse-quota-grid [data-quota-card-id]')?.dataset.quotaCardId;
      const focusKey = ['data-refresh-usage', 'data-quota-collapse'].find(key => previous?.hasAttribute(key));
      S.domPatch.setHtml(quotaGrid, htmlCards.join(''));
      if (focusCard && focusKey && !previous.isConnected) {
        Array.from(quotaGrid.children).find(c => c.dataset.quotaCardId === focusCard)
          ?.querySelector(`[${focusKey}]`)?.focus({ preventScroll: true });
      }
    }

    if (S.isPhoneHome()) renderTelemetry();
    // Repo Quick Launchers
    const repoGrid = S.$('pulse-repo-launchers');
    if (repoGrid) {
      const workspaces = S.appState?.workspaces || [];
      repoGrid.innerHTML = workspaces
        .slice(0, 8)
        .map(
          (w) => `
          <button type="button" class="repo-launch-tile" data-launch-repo="${S.esc(w.id)}" data-launch-name="${S.esc(w.name)}">
            <div class="repo-tile-top">
              <span class="repo-tile-group">${S.esc(w.group || 'BHFIRMS')}</span>
              <span class="tag-pill tabular">${S.esc(w.branch || 'main')}</span>
            </div>
            <div class="repo-tile-name">${S.esc(w.name)}</div>
            <div class="repo-tile-meta tabular">
              <span>${w.dirtyCount > 0 ? `${w.dirtyCount} modified` : 'Clean tree'}</span>
              <span>Prompt →</span>
            </div>
          </button>
        `
        )
        .join('');
    }

    // Recent Sessions
    const recentEl = S.$('pulse-recent-sessions');
    if (recentEl) {
      const topRows = rows.filter((r) => !r.archived).slice(0, 6);
      recentEl.innerHTML = topRows.map((r) => renderSessionCardHtml(r)).join('');
    }
    });
  }

  function isSignedInQuotaCard(provInfo) {
    if (typeof S.isAccountEntrySignedIn === 'function') {
      return S.isAccountEntrySignedIn(provInfo);
    }
    if (!provInfo || provInfo.signedOut || provInfo.signedIn === false || provInfo.signInNeeded || provInfo.available === false) {
      return false;
    }
    const a = provInfo.account;
    if (a) {
      if (a.signedOut || a.available === false) return false;
      return Boolean(a.available || a.email);
    }
    return Boolean(provInfo.email || provInfo.available || provInfo.signedIn);
  }

  function hasSignedInProviderRemote(provKey) {
    const ctx =
      typeof S.getContextualProviders === 'function'
        ? S.getContextualProviders({ surface: 'composer' })
        : { providers: S.appState?.providers || null };
    if (!ctx.providers) return !S.hasProvidersHydrated;
    const prov = S.accountProviderOf(provKey);
    const raw = ctx.providers[prov];
    if (!raw) return false;
    const list = Array.isArray(raw?.accounts) && raw.accounts.length ? raw.accounts : [raw];
    return list.some(isSignedInQuotaCard);
  }

  // Can a new session be started for this provider? A signed-in account for it; and for Codex, a PC that runs Codex
  // (a PC on an older build signs in to Codex but starts nothing, so no button is offered for it). The rule is
  // models.js stateCanStartProvider, read here from the live state; a live provider keeps its own reading (true until
  // the first PC state arrives).
  // The PC the owner chose for new sessions (the composer's PC picker, else the PC filter), '' when none: where a
  // new session is sent (transport.js dispatchRemoteCommand reads the same two).
  function chosenNewSessionDevice() {
    const pick = (v, none) => {
      const s = String(v || '').trim();
      return s && s !== none ? s : '';
    };
    return pick(S.prefs?.composerTargetDevice, 'auto') || pick(S.prefs?.selectedDeviceFilter, 'all');
  }

  function canStartProviderSession(provKey) {
    const prov = S.sessionProviderOf(provKey);
    if (prov === S.REFUSED_PROVIDER) return false;
    if (S.LIVE_PROVIDERS.includes(prov)) return hasSignedInProviderRemote(prov);
    // A connected PC that runs it: the chosen one when one is chosen (a new session goes there).
    return S.stateCanStartProvider(S.appState, prov, chosenNewSessionDevice());
  }

  // Why + Codex is not offered, in the owner's words.
  function codexStartBlockedNote() {
    if (!S.stateFleetRunsProvider(S.appState, 'codex')) return 'No connected PC runs Codex sessions: update THEO on the PC and apply the Codex engine setup step.';
    if (!S.stateFleetRunsProvider(S.appState, 'codex', chosenNewSessionDevice())) {
      // The control that chose the PC: the message box's PC picker, else the list's PC filter.
      const picker = String(S.prefs?.composerTargetDevice || '').trim();
      return picker && picker !== 'auto'
        ? 'The PC chosen for new sessions does not run Codex: choose Auto, or a PC that does.'
        : 'The PC the list is filtered to does not run Codex: show all PCs, or one that does.';
    }
    return 'Sign in to Codex first: Accounts & Usage, + Add, Codex.';
  }

  // The provider + New Session opens: the kept draft's, else the one used last, else the first signed in. A
  // provider only some PCs run (Codex) counts only where a session of it can start now.
  function resolveDefaultNewSessionProvider(leavingLinkedDraft = false) {
    const usable = (raw) => {
      const name = String(raw || '').trim();
      if (!name) return '';
      const prov = S.sessionProviderOf(name);
      if (prov === S.REFUSED_PROVIDER) return '';
      if (S.LIVE_PROVIDERS.includes(prov)) return !S.hasProvidersHydrated || hasSignedInProviderRemote(prov) ? prov : '';
      return canStartProviderSession(prov) ? prov : '';
    };
    S.flushComposerDraftSave?.();
    const inNewView = Boolean(S.isNewSessionMode?.());
    const splitHasNew = Boolean(
      !inNewView &&
        S.isSplitViewLayoutActive?.() &&
        (S.prefs?.splitLeftThreadId === '__new__' || S.prefs?.splitRightThreadId === '__new__')
    );
    const peek = S.peekNewSessionDraft?.();
    const hasDraft = peek
      ? Boolean(String(peek.text || '').trim() || Number(peek.atts) > 0)
      : Boolean(
          (inNewView && String(S.$('composer-input')?.value || '').trim()) ||
            S.sessionHasComposerDraft?.('__new__')
        );
    const parkedRaw = typeof S.getParkedNewDraftProv === 'function' ? S.getParkedNewDraftProv() : '';
    const draftProv = hasDraft && !leavingLinkedDraft
      ? inNewView
        ? S.newSessionProviderOfMode(S.prefs?.composerMode)
        : splitHasNew
          ? S.newSessionProviderOfMode(S.prefs?.splitNewPaneMode) || String(S.prefs?.newDraftTabProv || '').trim()
          : parkedRaw ||
            String(S.prefs?.newDraftTabProv || '').trim() ||
            String(S.getSavedNewDraftLinkMeta?.()?.modelOverride?.provider || '').trim()
      : '';
    // A draft typed for a provider only some PCs run (Codex) stays that provider's: + New Session opens it as
    // itself, or is refused in words when no PC can start it now (sidebar.js enterNewSessionMode). It is never opened
    // as another provider's draft with the same text (red-team 2026-12-13).
    if (draftProv && S.SESSION_PROVIDERS.includes(draftProv) && !S.LIVE_PROVIDERS.includes(draftProv)) {
      return draftProv;
    }
    const kept = leavingLinkedDraft ? '' : usable(draftProv || parkedRaw);
    if (kept) return kept;
    const savedLast = usable(S.prefs?.lastNewSessionProvider);
    // Older clients also remembered a linked provider as the default. If the two
    // match, prefer the chat we came from when leaving that draft.
    if (leavingLinkedDraft && (!savedLast || savedLast === S.prefs.newDraftTabProv)) {
      const sourceId = inNewView ? S.prefs.lastReplyThreadId : S.prefs.selectedThreadId;
      const source = usable(S.appState?.rows?.find(row => row?.id === sourceId)?.provider);
      if (source) return source;
    }
    if (savedLast) return savedLast;
    if (hasSignedInProviderRemote('antigravity')) return 'antigravity';
    if (hasSignedInProviderRemote('claude')) return 'claude';
    // (Neither is signed in and a Codex session can start: that one.)
    if (S.hasProvidersHydrated && canStartProviderSession('codex')) return 'codex';
    return 'antigravity';
  }

  function syncProviderNewSessionButtons() {
    const hasAgy = hasSignedInProviderRemote('antigravity');
    const hasClaude = hasSignedInProviderRemote('claude');
    const hasCodex = canStartProviderSession('codex');
    const hasAnyLive = hasAgy || hasClaude || hasCodex;
    const railWrap = document.querySelector('.rail-launchers');
    const railNewBtn = S.$('rail-new-session');
    if (railNewBtn) railNewBtn.hidden = !hasAnyLive;
    if (railWrap) {
      railWrap.hidden = !hasAnyLive;
      railWrap.style.gridTemplateColumns = 'minmax(0, 1fr)';
    }
    const sessRow = S.$('sess-new-btns') || document.querySelector('#view-sessions .toolbar-new-btns');
    const sessNewBtn = S.$('btn-sess-new-session') || document.querySelector('#view-sessions [data-quick-new]');
    if (sessNewBtn) sessNewBtn.hidden = !hasAnyLive;
    if (sessRow) {
      sessRow.classList.toggle('single-prov', hasAnyLive);
      sessRow.classList.toggle('no-prov', !hasAnyLive);
    }
    const compPills = S.$('composer-mode-pills') || document.querySelector('.composer-mode-pills');
    const compAgyBtn = S.$('comp-mode-new-agy');
    const compClaudeBtn = S.$('comp-mode-new-claude');
    if (compAgyBtn) compAgyBtn.hidden = !hasAgy;
    if (compClaudeBtn) compClaudeBtn.hidden = !hasClaude;
    if (compPills) {
      compPills.classList.toggle('single-prov', (hasAgy && !hasClaude) || (!hasAgy && hasClaude));
      compPills.classList.toggle('no-prov', !hasAgy && !hasClaude);
    }
    // Only downgrade explicit new-session mode if live provider telemetry has hydrated (#29)
    if (S.hasProvidersHydrated && !S.hasExplicitBootUrlNav) {
      // The session filter can show a different PC from the one that owns this chat.
      // Keep the chosen provider through a refresh. The owning PC checks availability on send.
      const linkedChat = S.prefs.selectedThreadId === '__new__' &&
        S.prefs.newSessionParentId && S.prefs.newSessionLinkedMode === 'chat';
      if (!linkedChat && S.prefs.composerMode === 'new-claude' && !hasClaude) {
        S.prefs.composerMode = hasAgy ? 'new-antigravity' : 'reply';
      } else if (!linkedChat && S.prefs.composerMode === 'new-antigravity' && !hasAgy) {
        S.prefs.composerMode = hasClaude ? 'new-claude' : 'reply';
      } else if (S.prefs.composerMode === 'new-codex' && !hasCodex && codexStartWasOffered) {
        // A Codex draft whose PC went away keeps its tab and its text: it is never turned into another provider's
        // new session, nor into a reply to another chat (text typed next would go there). Its send is refused in
        // words until a PC can start it again (chat.js submitComposerPrompt); said once when it happens.
        S.showToast?.(`${codexStartBlockedNote()} Your draft is kept.`);
      }
    }
    codexStartWasOffered = hasCodex;
  }
  // Whether + Codex was offered at the last look (the notice above is given on the change, not on every render).
  let codexStartWasOffered = false;

  function getAccountHeadroomMetrics(acct, nowMs = Date.now(), opts = {}) {
    if (!isSignedInQuotaCard(acct)) {
      return { known: false, bucket: 1, headroomPct: -1, secondaryHeadroomPct: -1 };
    }
    if (
      typeof S.isAccountUsageStale === 'function' &&
      S.isAccountUsageStale(acct, nowMs, {
        snapshotStale: Boolean(opts.snapshotStale),
        snapshotAt: Number(opts.snapshotAt || 0)
      })
    ) {
      return { known: false, bucket: 1, headroomPct: -1, secondaryHeadroomPct: -1 };
    }
    const limits = acct?.usage?.limits?.length ? acct.usage.limits : acct?.usage?.allLimits || [];
    const ownLimits = limits.filter((l) => l && !S.isThirdPartyQuotaBar(l));
    const mainWindows = (ownLimits.length ? ownLimits : limits).filter(bar =>
      !/(?:^|[-_ ])(?:fable|sonnet|opus|extra[-_ ]usage)(?:$|[-_ ])/i.test(String(bar.key || bar.bucketId || '')));
    const keyWindows = mainWindows.slice(0, 2);
    const usedList = [];
    for (const bar of keyWindows) {
      const raw = bar?.pct ?? bar?.usedPercent;
      if (!bar || bar.known === false || bar.stale || bar.usageStale ||
          S.resolveQuotaBarReset(bar, nowMs).expired || !Number.isFinite(raw) || raw < 0 ||
          S.isAccountUsageStale({ usage: { at: bar.at ?? bar.updatedAt } }, nowMs)) continue;
      usedList.push(bar.remainingUnits === 0 && bar.unit ? 100 : Math.min(100, Math.round(raw)));
    }
    if (!usedList.length || acct.usage?.known === false || acct.usage?.available === false ||
        (usedList.length !== keyWindows.length && !usedList.includes(100))) {
      return { known: false, bucket: 1, headroomPct: -1, secondaryHeadroomPct: -1 };
    }
    const worstUsed = Math.max(...usedList);
    const bestUsed = Math.min(...usedList);
    const headroomPct = 100 - worstUsed;
    const secondaryHeadroomPct = 100 - bestUsed;
    return {
      known: true,
      bucket: headroomPct > 0 ? 0 : 2,
      headroomPct,
      secondaryHeadroomPct
    };
  }

  let frozenHeadroomOrderIds = null;
  let acctOrderDirtyWhileFrozen = false;
  let acctFreezeListenersAttached = false;
  const acctSurfaceIds = ['ide-sidebar-accounts', 'pulse-quota-grid'];
  function isAcctSurfaceBusy() {
    const docFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    for (const id of acctSurfaceIds) {
      const el = S.$(id);
      if (!el) continue;
      const hasKbdFocus = Boolean(
        docFocused &&
          document.activeElement &&
          el.contains(document.activeElement) &&
          document.activeElement.matches?.(':focus-visible')
      );
      if (el.matches?.(':hover') || hasKbdFocus || S.domPatch?.isPointerHeldWithin?.(el)) {
        return true;
      }
    }
    return false;
  }
  function clearFrozenAccountOrder() {
    frozenHeadroomOrderIds = null;
    acctOrderDirtyWhileFrozen = false;
  }
  function ensureAcctOrderFreezeListeners() {
    if (acctFreezeListenersAttached) return;
    acctFreezeListenersAttached = true;
    const maybeFlush = () => {
      setTimeout(() => {
        if (!acctOrderDirtyWhileFrozen || isAcctSurfaceBusy()) return;
        acctOrderDirtyWhileFrozen = false;
        renderPulseView();
        S.renderIdeSidebar?.();
      }, 0);
    };
    for (const id of acctSurfaceIds) {
      const el = S.$(id);
      if (!el) continue;
      el.addEventListener('pointerleave', maybeFlush);
      el.addEventListener('focusout', maybeFlush);
    }
  }

  // A streamed turn can change the Sessions count before the next account snapshot.
  // Use the same foreground predicate, and only attribute a turn to an exact login on this PC.
  function codexCardsWithLiveCounts(cards, deviceId) {
    const rows = S.appState?.rows;
    if (!cards.length || !Array.isArray(rows) || !S.isRunningSession) return cards;
    const onHost = r => !deviceId || (r.deviceId || S.appState?.device?.id || deviceId) === deviceId;
    const runs = new Map();
    for (const run of Array.isArray(S.appState.activeDirectRuns) ? S.appState.activeDirectRuns : []) {
      if (/*parity:session_account_pill*/ run?.provider === 'codex' && run.status === 'working' && onHost(run) && run.threadId && run.runAccountId)
        runs.set(run.threadId, run.runAccountId);
    }
    const counts = new Map();
    let hasBindings = false;
    for (const row of rows) {
      if (/*parity:session_account_pill*/ row?.provider !== 'codex' || !onHost(row)) continue;
      const id = row.accountMark?.exact ? row.accountMark.accountId : runs.get(row.id);
      if (!id) continue;
      hasBindings = true;
      if (S.isRunningSession(row)) counts.set(id, (counts.get(id) || 0) + 1);
    }
    // Older hosts can send totals without any account bindings.
    return hasBindings ? cards.map(a => ({ ...a, runningCount: counts.get(a.id) || 0 })) : cards;
  }

  function accountGroupHeader(provider, count) {
    const open = !S.prefs.foldedAccountProviders.includes(provider);
    return `<button type="button" class="acct-group" aria-label="${S.esc(S.providerLabel(provider))} accounts (${count})" data-acct-group="${S.esc(provider)}" aria-expanded="${open}">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span class="prov-glyph">${S.PROVIDER_ICONS[provider]}</span><span>${S.esc(S.providerLabel(provider))}</span>
      <span class="tabular">${count}</span><span>${open ? 'Used' : ''}</span>
    </button>`;
  }

  // Keep time windows in fixed slots. A model pool can fill an unused top slot.
  function compactAccount(info) {
    const [primary, ...extra] = info.pools;
    const stale = primary?.stale || info.accountUsageStale;
    const status = !info.eligible || !primary?.eligible ? 'Off'
      : info.quotaNotice === 'Refresh failed' ? info.quotaNotice
      : stale ? (/*parity:provider_quota_bars*/ info.provKey === 'codex' ? 'Usage delayed' : 'Stale')
      : primary.resetPassed ? 'Idle' : info.quotaNotice ? 'Waiting' : '';
    const windows = new Map();
    for (const {raw, label, windowLabel, known, stale, pct} of primary?.bars || []) {
      if (status || !known || stale || !Number.isFinite(pct) || raw.available === false || raw.eligible === false) continue;
      // A primary Codex window can be weekly. Never infer duration from position.
      const hint = [raw.key, raw.bucketId, raw.window, label].join(' ');
      const name = raw.windowKind ? windowLabel
        : /\b(?:5\s*h(?:r|rs|ours?)?|five[_ -]hours?)\b/i.test(hint) || raw.windowMinutes === 300 ? 'Short'
        : /\b(?:weekly|7\s*d(?:ays?)?|seven[_ -]days?)\b/i.test(hint) || raw.windowMinutes === 10080 ? 'Weekly' : '';
      if (name) windows.set(name, Math.max(windows.get(name) ?? 0, pct));
    }
    const model = !status && !windows.has('Short') && extra.find(p =>
      !p.isThirdParty && p.eligible && !p.stale && Number.isFinite(p.usedPct));
    const limits = info.quotaNotice || info.accountUsageStale ? [] : extra.filter(p => p !== model && p.exhausted && !p.stale && p.eligible);
    const warning = [!info.allPoolsEligible && info.eligibilityLabel,
      ...limits.map(p => `${p.shortLabel} limit reached`)].filter(Boolean).join(' · ');
    const reading = (name, pct) => `<span class="acct-window"><span>${S.esc(name)}</span> <b class="ide-acct-worst${pct >= 90 ? ' crit' : pct >= 78 ? ' warn' : ''}">${pct == null ? '—' : pct + '%'}</b></span>`;
    const top = windows.has('Short') ? reading('Short', windows.get('Short'))
      : model ? reading(model.shortLabel, model.usedPct)
      : !status && !windows.size && Number.isFinite(primary.usedPct) ? reading('Used', primary.usedPct) : '';
    const state = status ? `<span class="acct-state ide-acct-worst${stale ? ' is-stale' : ''}">${S.esc(status)}</span>`
      : top;
    const weekly = reading('Weekly', windows.get('Weekly'));
    // Keep the distinguishing suffix when long logins share a prefix.
    const name = info.identityShort || info.providerLabel;
    const chars = Array.from(name);
    const nameHtml = chars.length > 14
      ? `<span>${S.esc(chars.slice(0, -5).join(''))}</span><span>${S.esc(chars.slice(-5).join(''))}</span>`
      : S.esc(name);
    const html = `<span class="acct-summary">
      <span class="acct-name">
        <span class="ide-acct-role"><span class="ide-acct-role-text">${nameHtml}</span></span>
        ${warning ? `<span class="acct-alert" title="${S.esc(warning)}" aria-label="${S.esc(warning)}">⚠</span>` : ''}
      </span>
      <span class="acct-meta"><span class="ide-acct-plan">${S.esc(info.shortPlan)}</span>
        ${info.runningCount ? `<span data-acct-badge="running">${info.runningCount} running</span>` : ''}
      </span>
      <span class="acct-usage tabular">${state}${weekly}</span>
    </span>`;
    const description = [info.nickname, info.identityFull, info.shortPlan,
      info.runningCount && `${info.runningCount} running`, warning, info.freshnessLabel || status,
      ...info.pools.map(p => `${p.shortLabel}: ${p.summaryText}${!p.eligible ? ` (${p.ineligibleReason || 'Ineligible'})` : ''}`)].filter(Boolean).join(' · ');
    return {html, warning, description};
  }

  // Every account card in the owner's order: Antigravity, Claude Code and, from a PC that sends providers.codex
  // (Codex plan Phase 3), Codex. A PC on an older build sends none, so no Codex card is drawn at all.
  function getOrderedPulseQuotaCards(opts = {}) {
    ensureAcctOrderFreezeListeners();
    const ctx =
      typeof S.getContextualProviders === 'function'
        ? S.getContextualProviders({ surface: 'accounts', deviceId: opts?.deviceId || '' })
        : {
            deviceId: String(S.appState?.device?.id || ''),
            providers: S.appState?.providers || null,
            accountOrder: S.appState?.accountOrder || [],
            snapshotStale: false
          };
    const provs = ctx.providers || {};
    const agy = provs.antigravity;
    const claude = provs.claude;
    const codex = provs.codex;
    const agyIsArray = Array.isArray(agy?.accounts);
    const claudeIsArray = Array.isArray(claude?.accounts);
    const codexIsArray = Array.isArray(codex?.accounts);
    const agyList = agyIsArray && agy.accounts.length ? agy.accounts : [agy || {}];
    const claudeList = claudeIsArray && claude.accounts.length ? claude.accounts : [claude || {}];
    const codexList =
      codex && typeof codex === 'object' ? (codexIsArray && codex.accounts.length ? codex.accounts : [codex]) : [];
    const agySignedIn = agyList.filter(isSignedInQuotaCard);
    const claudeSignedIn = claudeList.filter(isSignedInQuotaCard);
    const codexSignedIn = codexList.filter(isSignedInQuotaCard);
    const totalSignedIn = agySignedIn.length + claudeSignedIn.length + codexSignedIn.length;
    const keepConfiguredOrSignedIn = (list, pk) =>
      totalSignedIn > 0
        ? list.filter(
            (a) =>
              isSignedInQuotaCard(a) ||
              (typeof S.hasConfiguredAccountIdentity === 'function' && S.hasConfiguredAccountIdentity(a, pk))
          )
        : list;
    const visAgy = keepConfiguredOrSignedIn(agyList, 'antigravity');
    const visClaude = keepConfiguredOrSignedIn(claudeList, 'claude');
    const visCodex = codexCardsWithLiveCounts(keepConfiguredOrSignedIn(codexList, 'codex'), ctx.deviceId);
    const combined = [
      ...visAgy.map((acct) => ({
        acct,
        provKey: 'antigravity',
        id: acct?.id || 'antigravity:default',
        isArraySource: agyIsArray,
        snapshotStale: ctx.snapshotStale,
        snapshotAt: ctx.snapshotAt || 0
      })),
      ...visClaude.map((acct) => ({
        acct,
        provKey: 'claude',
        id: acct?.id || 'claude:default',
        isArraySource: claudeIsArray,
        snapshotStale: ctx.snapshotStale,
        snapshotAt: ctx.snapshotAt || 0
      })),
      ...visCodex.map((acct) => ({
        acct,
        provKey: 'codex',
        id: acct?.id || 'codex:default',
        isArraySource: codexIsArray,
        snapshotStale: ctx.snapshotStale,
        snapshotAt: ctx.snapshotAt || 0
      }))
    ];
    const orderSource =
      Array.isArray(ctx.accountOrder) && ctx.accountOrder.length
        ? ctx.accountOrder
        : Array.isArray(S.appState?.accountOrder) && S.appState.accountOrder.length
          ? S.appState.accountOrder
          : Array.isArray(S.prefs.accountOrder)
            ? S.prefs.accountOrder
            : [];
    const orderMap = new Map();
    orderSource.forEach((id, idx) => {
      if (id && !orderMap.has(id)) orderMap.set(id, idx);
    });
    const manualOrdered = combined
      .map((entry, fallbackIdx) => ({ entry, fallbackIdx }))
      .sort((a, b) => {
        const ia = orderMap.has(a.entry.id)
          ? orderMap.get(a.entry.id)
          : Number.isFinite(Number(a.entry.acct?.sortOrder))
            ? 1000 + Number(a.entry.acct.sortOrder)
            : 2000 + a.fallbackIdx;
        const ib = orderMap.has(b.entry.id)
          ? orderMap.get(b.entry.id)
          : Number.isFinite(Number(b.entry.acct?.sortOrder))
            ? 1000 + Number(b.entry.acct.sortOrder)
            : 2000 + b.fallbackIdx;
        return ia - ib;
      })
      .map((x) => x.entry);
    const sameProvCounts = {
      antigravity: visAgy.length,
      claude: visClaude.length,
      codex: visCodex.length
    };
    const hasMultiPerProvider =
      (totalSignedIn > 0 || combined.some((e) => S.hasConfiguredAccountIdentity?.(e.acct, e.provKey))) &&
      Object.values(sameProvCounts).some((n) => n > 1);
    const sortByHeadroom = opts?.ignoreSortMode ? false : Boolean(S.prefs?.accountSortByHeadroom);
    // Keep one section per provider, preserving first appearance and manual order within it.
    const providers = [...new Set(manualOrdered.map(entry => entry.provKey))];
    let ordered = providers.flatMap(provider => manualOrdered.filter(entry => entry.provKey === provider));
    if (!sortByHeadroom) {
      clearFrozenAccountOrder();
    } else if (totalSignedIn > 0) {
      const nowMs = Date.now();
      const providerOrder = [];
      const byProvider = new Map();
      manualOrdered.forEach((entry, manualIdx) => {
        const pk = entry.provKey;
        if (!byProvider.has(pk)) {
          providerOrder.push(pk);
          byProvider.set(pk, []);
        }
        byProvider.get(pk).push({
          entry,
          manualIdx,
          signedIn: isSignedInQuotaCard(entry.acct),
          metrics: getAccountHeadroomMetrics(entry.acct, nowMs, {
            provKey: pk,
            isArraySource: entry.isArraySource,
            snapshotStale: entry.snapshotStale,
            snapshotAt: entry.snapshotAt || 0
          })
        });
      });
      const freshOrdered = [];
      for (const pk of providerOrder) {
        const bucket = byProvider.get(pk) || [];
        bucket.sort((a, b) => {
          if (a.signedIn !== b.signedIn) return a.signedIn ? -1 : 1;
          if (a.metrics.bucket !== b.metrics.bucket) return a.metrics.bucket - b.metrics.bucket;
          if (b.metrics.headroomPct !== a.metrics.headroomPct) return b.metrics.headroomPct - a.metrics.headroomPct;
          if (b.metrics.secondaryHeadroomPct !== a.metrics.secondaryHeadroomPct) {
            return b.metrics.secondaryHeadroomPct - a.metrics.secondaryHeadroomPct;
          }
          return a.manualIdx - b.manualIdx;
        });
        for (const item of bucket) freshOrdered.push(item.entry);
      }
      if (!opts?.ignoreFreeze && isAcctSurfaceBusy() && Array.isArray(frozenHeadroomOrderIds) && frozenHeadroomOrderIds.length) {
        const frozenPos = new Map(frozenHeadroomOrderIds.map((id, idx) => [id, idx]));
        const freshRank = new Map(freshOrdered.map((entry, idx) => [entry.id, idx]));
        const frozenOrdered = [];
        for (const pk of providerOrder) {
          const bucket = freshOrdered.filter((entry) => entry.provKey === pk);
          bucket.sort((a, b) => {
            const fa = frozenPos.has(a.id) ? frozenPos.get(a.id) : 10000 + (freshRank.get(a.id) ?? 0);
            const fb = frozenPos.has(b.id) ? frozenPos.get(b.id) : 10000 + (freshRank.get(b.id) ?? 0);
            return fa - fb;
          });
          for (const entry of bucket) frozenOrdered.push(entry);
        }
        const changed = frozenOrdered.some((e, i) => freshOrdered[i]?.id !== e.id);
        if (changed) acctOrderDirtyWhileFrozen = true;
        ordered = frozenOrdered;
      } else {
        frozenHeadroomOrderIds = freshOrdered.map((x) => x.id);
        acctOrderDirtyWhileFrozen = false;
        ordered = freshOrdered;
      }
    }
    return {
      deviceId: ctx.deviceId,
      ordered,
      sameProvCounts,
      sortByHeadroom,
      hasMultiPerProvider
    };
  }

  function canEditAccountOrder(ordered) {
    return ordered.length > 1 && ordered.every(({ acct, provKey }) =>
      isSignedInQuotaCard(acct) || S.hasConfiguredAccountIdentity?.(acct, provKey));
  }

  function openAccountOrder() {
    const dialog = S.$('account-order');
    const list = S.$('account-order-list');
    const { ordered, deviceId, sortByHeadroom } = getOrderedPulseQuotaCards();
    if (dialog.open || S.isPinLocked() || !canEditAccountOrder(ordered)) return;
    const groups = [];
    for (const entry of ordered) {
      const provider = entry.provKey;
      if (groups.at(-1)?.provider !== provider) groups.push({ provider, rows: [] });
      groups.at(-1).rows.push(entry);
    }
    S.$('account-order-sort').hidden = !sortByHeadroom;
    const controls = (name, i, count) => count < 2 ? '' : ['up', 'down'].map((dir, j) =>
      `<button type="button" data-order-step="${j ? 1 : -1}" aria-label="Move ${S.esc(name)} ${dir}"${i === (j ? count - 1 : 0) ? ' disabled' : ''}>${j ? S.UI_ICONS.arrowDown : S.UI_ICONS.arrowUp}</button>`
    ).join('');
    const ids = () => groups.flatMap(group => group.rows.map(entry => entry.id));
    const draw = () => {
      S.domPatch.setHtml(list, groups.map(({ provider, rows }, g) => {
        const name = S.providerLabel(provider);
        const peers = rows.map(entry => entry.acct);
        return `<section data-order-group="${g}">
          <div class="order-provider"><span class="prov-glyph">${S.PROVIDER_ICONS[provider]}</span>
            <strong>${S.esc(name)}</strong>${controls(name, g, groups.length)}</div>
          ${rows.map(({ acct }, i) => {
            const info = S.inspectAccountUsageCard(acct, provider, { sameProvCards: peers });
            const label = info.identityShort || info.identityFull;
            return `<div class="order-login" data-order-row="${i}">
              <span class="tabular">${i + 1}</span>
              <div><strong>${S.esc(label)}</strong><small>${S.esc(info.shortPlan)}</small></div>
              ${controls(label, i, rows.length)}</div>`;
          }).join('')}
        </section>`;
      }).join(''));
      dialog.querySelector('[data-order-save]').disabled = !sortByHeadroom && ids().every((id, i) => id === ordered[i].id);
    };
    dialog.onkeydown = e => e.stopPropagation();
    dialog.onclose = () => {
      if (dialog.open) return;
      dialog.onclick = null;
      S.domPatch.setHtml(list, '');
    };
    dialog.onclick = e => {
      e.stopPropagation();
      const button = e.target.closest('button');
      if (!button || S.isPinLocked()) return;
      if (button.hasAttribute('data-order-cancel')) return dialog.close();
      if (button.hasAttribute('data-order-save')) {
        const current = getOrderedPulseQuotaCards();
        const nextIds = ids();
        dialog.close();
        if (current.deviceId !== deviceId || current.ordered.length !== ordered.length ||
            current.ordered.some(entry => !nextIds.includes(entry.id))) {
          S.showToast('The account list changed. Reopen Reorder to review it.');
          return;
        }
        if (current.sortByHeadroom) S.setAccountSortByHeadroom(false);
        const moved = getOrderedPulseQuotaCards().ordered.find((entry, i) => entry.id !== nextIds[i]);
        if (moved) void saveAccountOrder(deviceId, nextIds, moved.id, { provider: moved.provKey });
        return;
      }
      const g = Number(button.closest('[data-order-group]').dataset.orderGroup);
      const row = button.closest('[data-order-row]');
      const target = row ? groups[g].rows : groups;
      const index = row ? Number(row.dataset.orderRow) : g;
      const next = index + Number(button.dataset.orderStep);
      if (!target[next]) return;
      [target[index], target[next]] = [target[next], target[index]];
      const step = button.dataset.orderStep;
      draw();
      const selector = row ? `[data-order-group="${g}"] [data-order-row="${next}"]` : `[data-order-group="${next}"] .order-provider`;
      const moved = list.querySelector(selector);
      (moved.querySelector(`[data-order-step="${step}"]:enabled`) || moved.querySelector('button:enabled'))?.focus();
      moved.scrollIntoView({ block: 'nearest' });
    };
    draw();
    dialog.showModal();
  }

  async function reorderPulseQuotaCard(accountId, opts = {}) {
    if (!accountId || S.prefs?.accountSortByHeadroom) return;
    const { ordered, deviceId } = getOrderedPulseQuotaCards();
    const ids = ordered.map((x) => x.id).filter(Boolean);
    const fromIdx = ids.indexOf(accountId);
    if (fromIdx === -1) return;
    const nextIds = [...ids];
    if (opts.targetAccountId && opts.targetAccountId !== accountId) {
      nextIds.splice(fromIdx, 1);
      const targetIdx = nextIds.indexOf(opts.targetAccountId);
      if (targetIdx === -1) return;
      const insertAt = opts.position === 'after' ? targetIdx + 1 : targetIdx;
      nextIds.splice(insertAt, 0, accountId);
    } else {
      const delta = opts.direction === 'up' ? -1 : opts.direction === 'down' ? 1 : 0;
      const toIdx = fromIdx + delta;
      if (!delta || toIdx < 0 || toIdx >= nextIds.length) return;
      const [moved] = nextIds.splice(fromIdx, 1);
      nextIds.splice(toIdx, 0, moved);
    }
    return saveAccountOrder(deviceId, nextIds, accountId, opts);
  }

  async function saveAccountOrder(deviceId, nextIds, accountId, opts) {
    const ctxSnap =
      deviceId &&
      (S.hostSnapshotsByDevice?.get?.(deviceId) ||
        (S.appState?.hostSnapshotsByDevice && typeof S.appState.hostSnapshotsByDevice === 'object'
          ? S.appState.hostSnapshotsByDevice[deviceId]
          : null));
    const baseOrder = Array.isArray(ctxSnap?.accountOrder)
      ? ctxSnap.accountOrder
      : Array.isArray(S.prefs?.accountOrder) && S.prefs.accountOrder.length
        ? S.prefs.accountOrder
        : Array.isArray(S.appState?.accountOrder)
          ? S.appState.accountOrder
          : [];
    const existingExtra = baseOrder.filter((id) => id && !nextIds.includes(id));
    const fullOrder = [...nextIds, ...existingExtra];
    const prevPrefOrder = Array.isArray(S.prefs?.accountOrder) ? S.prefs.accountOrder : [];
    const preservedForeignIds = prevPrefOrder.filter((id) => id && !fullOrder.includes(id));
    S.prefs.accountOrder = [...fullOrder, ...preservedForeignIds];
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    const sortProvs = (provsObj) => {
      if (!provsObj || typeof provsObj !== 'object') return;
      for (const pk of S.ACCOUNT_PROVIDERS) {
        const list = provsObj[pk]?.accounts;
        if (Array.isArray(list)) {
          list.sort((a, b) => {
            const ia = fullOrder.indexOf(a?.id);
            const ib = fullOrder.indexOf(b?.id);
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
          });
          list.forEach((item, idx) => {
            if (item) item.sortOrder = idx;
          });
        }
      }
    };
    if (ctxSnap && typeof ctxSnap === 'object') {
      ctxSnap.accountOrder = fullOrder;
      sortProvs(ctxSnap.providers);
    }
    const stateDevId = String(S.appState?.device?.id || S.appState?.hostId || '').trim();
    if (S.appState && (!deviceId || !stateDevId || stateDevId === deviceId)) {
      S.appState.accountOrder = fullOrder;
      sortProvs(S.appState.providers);
      S.persistCache();
    } else if (ctxSnap) {
      S.persistCache();
    }
    renderPulseView();
    S.renderIdeSidebar?.();
    const result = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'accountReorder',
      subAction: 'accountReorder',
      accountId,
      provider: opts.provider || S.providerOfAccountId(accountId),
      direction: opts.direction || '',
      targetAccountId: opts.targetAccountId || '',
      position: opts.position || '',
      orderedIds: fullOrder,
      ...(deviceId ? { targetDeviceId: deviceId } : {})
    }).catch(() => null);
    if (!result || (result.ok === false && !result.queued)) {
      S.showToast('Order updated locally. Could not confirm the change on the host.');
    }
  }

  function renderQuotaCardHtml(provInfo, key, sameProvCount = 1, orderCtx = null) {
    const nowMs = Date.now();
    const hide3p = /*parity:third_party_quota_toggle*/ key === 'antigravity' && S.isThirdPartyQuotaHidden();
    const info = S.inspectAccountUsageCard(provInfo, key, {
      nowMs,
      hide3p,
      sameProvCards: orderCtx?.sameProvCards || [],
      isArraySource: orderCtx?.isArraySource !== false,
      snapshotStale: Boolean(orderCtx?.snapshotStale),
      snapshotAt: Number(orderCtx?.snapshotAt || 0)
    });
    const acctId = info.id;
    const label = info.providerLabel || S.providerLabel(key);
    const multi = sameProvCount > 1;
    if (!info.signedIn) {
      if (info.hasIdentity) {
        const signedOutNickHtml = info.identityShort
          ? `<span class="quota-nick-pill${/*parity:provider_ui_label*/ /*codex:none*/ key === 'claude' ? ' claude' : ''}"><span class="quota-nick-text">${S.esc(info.identityShort)}</span></span>`
          : '';
        const runChipHtml =
          info.runningCount > 0
            ? `<span class="quota-status-chip is-running tabular" data-acct-badge="running">Running ${info.runningCount}</span>`
            : '';
        return `
          <div class="quota-card is-secondary is-signed-out${multi ? ' multi' : ''}" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${key}">
            <div class="quota-card-head">
              <div class="quota-prov-title">
                <span class="prov-glyph">${S.PROVIDER_ICONS[key]}</span>
                <div class="quota-title-stack">
                  <div class="quota-title-line"><span class="quota-title-name">${S.esc(label)}</span>${signedOutNickHtml}<span class="quota-status-chip is-ineligible" data-acct-badge="eligibility">${S.esc(info.recoverLogin ? 'Signed out' : info.eligibilityLabel)}</span>${runChipHtml}</div>
                  <div class="meta-timestamp">${S.esc(info.identityFull)} · Not signed in</div>
                </div>
              </div>
              <div class="quota-head-actions">
                <button type="button" class="quota-switch-btn" data-account-add-remote="${key}" ${info.recoverLogin ? 'data-recover-login="1"' : ''}>${info.recoverLogin ? 'Sign in again' : '+ Sign in'}</button>
                <button type="button" class="quota-nick-btn" data-account-remove="${S.esc(acctId)}" data-account-prov="${key}" data-account-email="${S.esc(info.email || info.identityFull)}" aria-label="Remove account">${S.UI_ICONS.close}</button>
              </div>
            </div>
          </div>
        `;
      }
      return `
        <div class="quota-card is-secondary" data-quota-card-id="${S.esc(acctId)}">
          <div class="quota-card-head">
            <div class="quota-prov-title">
              <span class="prov-glyph">${S.PROVIDER_ICONS[key]}</span>
              <div>
                <div class="quota-title-line"><span class="quota-title-name">${S.esc(label)}</span></div>
                <div class="meta-timestamp">Not signed in</div>
              </div>
            </div>
            <div class="quota-head-actions">
              <button type="button" class="quota-switch-btn" data-account-add-remote="${key}">+ Sign in</button>
            </div>
          </div>
        </div>
      `;
    }

    const email = info.email;
    const nick = info.nickname;
    const isActive = info.isDefault;
    const collapseKey = multi ? acctId : key;
    const phone = orderCtx?.phone;
    const isCollapsed = phone ? S.phoneAccount?.id !== acctId : S.isQuotaCardCollapsed(collapseKey, acctId, multi, isActive);
    const cardIndex = typeof orderCtx?.index === 'number' ? orderCtx.index : 0;
    const totalCards = typeof orderCtx?.totalCards === 'number' ? orderCtx.totalCards : sameProvCount;
    const canReorder = !orderCtx?.sortByHeadroom && totalCards > 1;
    const canMoveUp = canReorder && cardIndex > 0;
    const canMoveDown = canReorder && cardIndex < totalCards - 1;
    const limits = info.limits;

    const primary = info.pools[0];
    const allStale = info.pools.length > 0 && info.pools.every((p) => p.stale);
    const sorted = orderCtx?.sortByHeadroom ? getAccountHeadroomMetrics(provInfo, nowMs, {
      provKey: key, isArraySource: orderCtx.isArraySource !== false,
      snapshotStale: Boolean(orderCtx.snapshotStale), snapshotAt: Number(orderCtx.snapshotAt || 0)
    }) : null;
    const peakPct = sorted ? (sorted.known ? 100 - sorted.headroomPct : null)
      : !info.accountUsageStale && primary?.eligible && !primary.stale ? primary.usedPct : null;
    const miniPctCls = peakPct !== null ? (peakPct >= 90 ? 'crit' : peakPct >= 78 ? 'warn' : '') : '';
    const collapsedPctHtml = isCollapsed && !info.quotaNotice
      ? peakPct !== null
        ? `<span class="ide-acct-mini-pct${miniPctCls ? ` ${miniPctCls}` : ''} tabular">${peakPct}% used</span>`
        : info.accountUsageStale
          ? '<span class="quota-status-chip is-stale">Stale</span>'
          : '<span class="quota-status-chip is-unknown">Unknown</span>'
      : '';

    const renderPoolStateChip = (pool) => {
      if (!pool) return '';
      if (!pool.eligible) {
        return `<span class="quota-pool-badge is-ineligible" data-pool-status="${S.esc(pool.key)}:ineligible">${S.esc(pool.ineligibleReason || 'Ineligible')}</span>`;
      }
      if (pool.stale) {
        return `<span class="quota-pool-badge is-stale" data-pool-status="${S.esc(pool.key)}:stale">${S.esc(pool.staleLabel)}</span>`;
      }
      if (pool.unknown) {
        return `<span class="quota-pool-badge is-unknown" data-pool-status="${S.esc(pool.key)}:unknown">Unknown</span>`;
      }
      if (pool.resetPassed) {
        return `<span class="quota-pool-badge is-reset" data-pool-status="${S.esc(pool.key)}:reset">Window idle</span>`;
      }
      if (pool.exhausted) {
        return `<span class="quota-pool-badge is-crit" data-pool-status="${S.esc(pool.key)}:exhausted">Exhausted</span>`;
      }
      return `<span class="quota-pool-badge is-fresh" data-pool-status="${S.esc(pool.key)}:fresh">Eligible</span>`;
    };

    const refresh = S.getUsageRefresh?.(acctId);
    const renderPulseBar = (bEval, isThirdParty) => {
      const l = bEval.raw || bEval;
      const passed = bEval.resetPassed;
      const known = bEval.known;
      const pct = passed || !known ? 0 : bEval.pct ?? 0;
      const pctTxt = known && !bEval.stale ? `${pct}% used` : '—';
      const cls = bEval.stale
        ? 'stale'
        : pct >= 90
          ? 'crit'
          : pct >= 78
            ? 'warn'
            : isThirdParty
              ? 'third-party'
              : /*parity:provider_quota_bars*/ (key === 'claude' ? 'claude' : key === 'codex' ? 'codex' : '');
      const renewal = !refresh?.failed && bEval.renewalText;
      const resetTxt = renewal ? '' : bEval.resetText;
      const staleTxt = bEval.stale && known ? `<span class="q-stale-tag">Last reading ${pct}%</span>` : '';
      return `
        <div class="q-bar-row tabular${bEval.stale ? ' is-stale' : ''}">
          <div class="q-bar-labels">
            <span>${S.esc(l.label || bEval.label)}</span>
            <span class="q-bar-meta">${staleTxt}${resetTxt ? `<span class="q-reset">${S.esc(resetTxt)}</span>` : ''}<span class="q-pct">${pctTxt}</span></span>
          </div>
          ${known && !bEval.stale ? `<div class="q-track"><div class="q-fill ${cls}" style="width:${pct}%"></div></div>` : ''}
          ${renewal ? `<span class="q-reset">${S.esc(renewal)}</span>` : ''}
        </div>
      `;
    };

    let barsHtml = '';
    if (!limits.length && info.pools.every((p) => !p.bars.length && p.eligible)) {
      const emptyMsg = info.accountUsageStale
        ? `${info.freshnessLabel || 'Stale'} · Refresh required`
        : provInfo?.usageMessage || 'Usage unknown';
      barsHtml = `<div class="meta-timestamp">${S.esc(emptyMsg)}</div>`;
    } else if (/*parity:third_party_quota_toggle*/ key === 'antigravity') {
      const gemPool = info.pools.find((p) => p.key === 'gemini') || null;
      const tpPool = info.pools.find((p) => p.key === '3p') || null;
      const rawTpBars = limits.filter((l) => S.isThirdPartyQuotaBar(l));
      if (hide3p) {
        barsHtml =
          gemPool && gemPool.bars.length
            ? `<div class="q-pool-group" data-quota-pool="gemini"><div class="q-pool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderPoolStateChip(gemPool)}</div>${gemPool.bars.map((b) => renderPulseBar(b, false)).join('')}</div>`
            : rawTpBars.length
              ? `<div class="q-pool-hidden-note"><span>Claude &amp; GPT pool hidden</span><button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="show" aria-label="Show Claude and GPT quota bars">Show</button></div>`
              : `<div class="meta-timestamp">${S.esc(info.freshnessLabel || provInfo?.usageMessage || 'Usage unknown')}</div>`;
      } else if (tpPool) {
        const gemBody =
          gemPool && gemPool.bars.length
            ? gemPool.bars.map((b) => renderPulseBar(b, false)).join('')
            : `<div class="meta-timestamp">${S.esc(gemPool?.summaryText || 'Usage unknown')}</div>`;
        const tpBody = tpPool.bars.length
          ? tpPool.bars.map((b) => renderPulseBar(b, true)).join('')
          : `<div class="meta-timestamp">${S.esc(tpPool.summaryText || 'Usage unknown')}</div>`;
        const gemHtml = `<div class="q-pool-group" data-quota-pool="gemini"><div class="q-pool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderPoolStateChip(gemPool)}</div>${gemBody}</div>`;
        const tpHtml = `<div class="q-pool-3p" data-quota-pool="3p"><div class="q-pool-head"><span class="q-pool-dot third-party"></span><span class="q-pool-title">Claude &amp; GPT pool</span>${renderPoolStateChip(tpPool)}<button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="hide" aria-label="Hide Claude and GPT quota bars">Hide</button></div>${tpBody}</div>`;
        barsHtml = gemHtml + tpHtml;
      } else {
        barsHtml =
          gemPool && gemPool.bars.length
            ? `<div class="q-pool-group" data-quota-pool="gemini"><div class="q-pool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderPoolStateChip(gemPool)}</div>${gemPool.bars.map((b) => renderPulseBar(b, false)).join('')}</div>`
            : `<div class="meta-timestamp">${S.esc(gemPool?.summaryText || 'Usage unknown')}</div>`;
      }
    } else if (info.pools.length > 1) {
      barsHtml = info.pools
        .map((pool) => {
          const pBars = pool.bars.length
            ? pool.bars.map((b) => renderPulseBar(b, false)).join('')
            : `<div class="meta-timestamp">${S.esc(pool.summaryText)}</div>`;
          return `<div class="q-pool-group" data-quota-pool="${S.esc(pool.key)}"><div class="q-pool-head"><span class="q-pool-title">${S.esc(pool.label)}</span>${renderPoolStateChip(pool)}</div>${pBars}</div>`;
        })
        .join('');
    } else {
      const onlyPool = info.pools[0] || null;
      barsHtml =
        onlyPool && onlyPool.bars.length
          ? onlyPool.bars.map((b) => renderPulseBar(b, false)).join('')
          : `<div class="meta-timestamp">${S.esc(onlyPool?.summaryText || 'Usage unknown')}</div>`;
    }

    const shortPlan = info.shortPlan;
    const nickText = info.identityShort;
    const nickActive = Boolean(multi && isActive && nickText);
    const headerNickHtml = nickText
      ? `<span class="quota-nick-pill${/*parity:provider_ui_label*/ /*codex:none*/ key === 'claude' ? ' claude' : ''}${nickActive ? ' is-active' : ''}"${isActive ? ` aria-label="Default login · ${S.esc(nickText)}"` : ''}>${nickActive ? '<span class="quota-active-dot"></span>' : ''}<span class="quota-nick-text">${S.esc(nickText)}</span></span>`
      : '';

    const defaultBadgeHtml = isActive
      ? '<span class="quota-status-chip is-default" data-acct-badge="default" aria-label="Provider default login">Default</span>'
      : '';
    const runningBadgeHtml =
      info.runningCount > 0
        ? `<span class="quota-status-chip is-running tabular" data-acct-badge="running">Running ${info.runningCount}</span>`
        : '';
    const eligBadgeHtml = info.eligible && info.allPoolsEligible ? '' : `<span class="quota-status-chip ${info.eligible ? (info.allPoolsEligible ? 'is-eligible' : 'is-warn') : 'is-ineligible'}" data-acct-badge="eligibility">${S.esc(info.eligibilityLabel)}</span>`;
    const noticeHtml = info.quotaNotice
      ? `<span class="quota-status-chip is-warn">${S.esc(info.quotaNotice)}</span>` : '';
    const headBadgesHtml = `<span class="quota-head-badges">${defaultBadgeHtml}${runningBadgeHtml}${phone && !isCollapsed ? eligBadgeHtml : noticeHtml || eligBadgeHtml}</span>`;

    const statusControlHtml = !isActive
      ? `<button type="button" class="quota-switch-btn" data-account-switch="${S.esc(acctId)}" data-account-prov="${key}" aria-label="Set default ${S.esc(label)} login to ${S.esc(info.identityFull)}">${S.UI_ICONS.swap}<span>Set default</span></button>`
      : '';

    const compact = phone && isCollapsed ? compactAccount(info) : null;
    const collapsedPoolsSummaryHtml = isCollapsed && !phone && !info.quotaNotice
      ? `<div class="quota-collapsed-summary tabular"><span class="quota-collapsed-ident">${S.esc(info.identityFull)}</span><span class="quota-collapsed-pools">${info.pools
          .map((p) => {
            const sumClean = String(p.summaryText || '').toLowerCase().startsWith(`${p.shortLabel.toLowerCase()} `)
              ? String(p.summaryText).slice(p.shortLabel.length + 1).trim()
              : p.summaryText;
            return `<span class="quota-pool-mini${!p.eligible ? ' is-ineligible' : p.stale ? ' is-stale' : p.unknown ? ' is-unknown' : p.exhausted ? ' is-crit' : ''}" data-pool-summary="${S.esc(p.key)}">${S.esc(`${p.shortLabel}: ${sumClean}`)}</span>`;
          })
          .join('')}</span></div>`
      : '';

    const moveBtnsHtml = canReorder && (canMoveUp || canMoveDown)
      ? `<span class="ide-acct-move-group${canMoveUp && canMoveDown ? ' dual' : ''}">${
          canMoveUp ? `<button type="button" class="quota-nick-btn ide-acct-move-btn" data-account-move="up" data-account-id="${S.esc(acctId)}" data-account-prov="${key}" aria-label="Move account up">${S.UI_ICONS.arrowUp}</button>` : ''
        }${
          canMoveDown ? `<button type="button" class="quota-nick-btn ide-acct-move-btn" data-account-move="down" data-account-id="${S.esc(acctId)}" data-account-prov="${key}" aria-label="Move account down">${S.UI_ICONS.arrowDown}</button>` : ''
        }</span>`
      : '';

    const subMetaParts = [info.identityFull, phone || (info.accountUsageStale && !allStale) ? '' : info.freshnessLabel].filter(Boolean);
    const reading = phone ? `<div class="acct-reading"><span role="status">${S.esc(refresh?.busy ? 'Refreshing…' :
      refresh?.failed ? 'Refresh failed' : info.freshnessLabel || (allStale ? 'Stale' : ''))}</span>
      <button type="button" data-refresh-usage="${S.esc(acctId)}" data-account-prov="${key}" aria-disabled="${Boolean(refresh?.busy)}">${refresh?.failed ? 'Retry' : 'Refresh'}</button></div>` : '';

    return `
      <div class="quota-card${phone ? isCollapsed ? ' phone-row' : ' phone-detail' : ''}${allStale ? ' all-stale' : ''}${isCollapsed ? ' collapsed' : ''}${isActive ? ' is-active' : ' is-secondary'}${multi ? ' multi' : ''}${info.accountUsageStale ? ' is-stale' : ''}${!info.eligible ? ' is-ineligible' : ''}" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${key}" ${canReorder ? 'draggable="true"' : ''}>
        <div class="quota-card-head">
          <button type="button" class="quota-card-toggle" data-quota-collapse="${S.esc(collapseKey)}" aria-expanded="${!isCollapsed}" aria-label="${isCollapsed ? 'Show' : phone ? 'All accounts, close' : 'Hide'} ${S.esc(compact ? compact.description : info.identityFull || label)} usage">
            ${compact ? compact.html : `${phone ? '<span class="phone-back">‹ All accounts</span>' : ''}
            <div class="quota-prov-title">
              <svg class="quota-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>
              <span class="prov-glyph">${S.PROVIDER_ICONS[key]}</span>
              <div class="quota-title-stack">
                <div class="quota-title-line"><span class="quota-title-name">${S.esc(phone ? nickText || label : label)}</span>${phone ? '' : headerNickHtml}</div>
                ${headBadgesHtml}
                ${phone ? `<span class="phone-plan">${S.esc(isCollapsed ? shortPlan : label)}</span>` : ''}
                ${collapsedPoolsSummaryHtml}
              </div>
            </div>`}
          </button>
          <div class="quota-head-actions">
            ${collapsedPctHtml}
            ${statusControlHtml}
            ${isCollapsed ? `<span class="plan-pill">${S.esc(shortPlan)}</span>` : ''}
            ${moveBtnsHtml}
            <button type="button" class="quota-nick-btn" data-account-label="${S.esc(acctId)}" data-account-prov="${key}" data-account-nick="${S.esc(nick)}" aria-label="${nick ? 'Edit account label' : 'Set account label (e.g. Friend, Work)'}">${S.UI_ICONS.pencil}</button>
            <button type="button" class="quota-nick-btn" data-account-remove="${S.esc(acctId)}" data-account-prov="${key}" data-account-email="${S.esc(email || info.identityFull)}" aria-label="${multi ? 'Disconnect account' : 'Sign out account'}">${S.UI_ICONS.close}</button>
          </div>
        </div>
        ${
          isCollapsed
            ? ''
            : `${
                S.activeInlineAcctEdit && S.activeInlineAcctEdit.accountId === acctId && S.activeInlineAcctEdit.surface === 'pulse'
                  ? `<form class="ide-acct-edit-row" data-acct-label-form="${S.esc(acctId)}" data-acct-prov="${key}"><input type="text" class="ide-acct-inline-edit" value="${S.esc(S.activeInlineAcctEdit.value ?? nick)}" placeholder="Nickname (e.g. Work, Personal)" maxlength="32" autocomplete="off"><button type="submit" class="ide-link-pill">Save</button><button type="button" class="ide-link-pill" data-acct-label-cancel="1">Cancel</button></form>`
                  : ''
              }<div class="quota-sub-line"><span class="meta-timestamp">${S.esc(subMetaParts.join(' · '))}</span><span class="plan-pill">${S.esc(shortPlan)}</span></div>${reading}<div class="quota-bars-stack">${barsHtml}</div>`
        }
      </div>
    `;
  }

  // A Sessions card's status, read by its left border and its dot: '' while idle.
  function sessionCardStatusClass(r) {
    const rcDisplaces = isReleaseContinuityDisplacingRunning(r);
    return S.tabNeedsAnswer(r)
      ? 'waiting'
      : !rcDisplaces && r.status === 'working'
        ? 'working'
        : r.limitWait && !r.archived
          ? 'limit'
          : S.hasUnresolvedCutOff(r) && !r.archived
            ? 'cutoff'
            : r.unread
              ? 'unread'
              : '';
  }

  // The card's dot (owner 2026-12-12: "the tabs that are closed arent visually showing closed on the phone"): an idle
  // session shows the desktop row's light, a gray dot while its tab is open and none once the tab is closed (css keeps
  // the dot's place, so titles stay in line). The phone's Mentioned hits read it here, as their session's card would.
  function sessionCardDotClass(r, statusCls = sessionCardStatusClass(r), isOpenTab = Boolean(r?.id && S.isSessionOpenTab(r))) {
    return statusCls || (isOpenTab ? 'open' : 'closed');
  }

  function resolveSessionCardSummary(r) {
    const provKey = S.providerOfFeature(r?.provider, 'provider_ui_label');
    const groups = Array.isArray(S.appState?.groups) ? S.appState.groups : [];
    const grpObj = r?.group ? groups.find((g) => g && g.id === r.group) : null;
    const td = r?.id ? S.threadsCache[r.id] : null;
    const ctxW = td?.contextWindow;
    // The card names the model the session ran on (owner 2026-12-12: a card read Opus on a session whose every reply
    // came from Fable): the PC's transcript word, ranModel (theo-hub data.js), since the PC's row `model` shows a pick
    // until a newer reply. A model picked for the next message shows beside it as "Next" when it is another model:
    // this page's standing pick (models.js savedSessionModelPick, which the composer and the send follow), else one
    // the PC reports from another device.
    const savedCardPick = r?.id ? S.savedSessionModelPick(r, provKey) : null;
    const cardCfg = savedCardPick ? S.getEffectiveSessionModelConfig(r, provKey, false) : null;
    const pickLaid = Boolean(savedCardPick || r?.hostModel);
    const modelNameOf = (raw) =>
      String(S.normalizeDisplayModel(raw, provKey) || '')
        .replace(/\s*\((?:Low|Medium|High|XHigh|Max)\)$/i, '')
        .trim();
    // An orchestrator session (launched on Orchestrator (Carbon)) keeps the orchestrator as its model and shows the
    // sub-model Antigravity recorded on its replies only as "Ran on: …", with no Neon warning pill.
    const activeOrchModel =
      /*parity:neon_default_model_guard*/ provKey === 'antigravity'
        ? (r?.orchestratorModel && S.isOrchestratorModelRaw(r.orchestratorModel) ? r.orchestratorModel : '') ||
          (savedCardPick?.orchestratorLaunched && cardCfg && S.isOrchestratorModelRaw(cardCfg.displayLabel)
            ? cardCfg.displayLabel
            : '')
        : '';
    // The session's history names its model in more detail, but the list is newer once the PC has dated a later reply
    // (a card for a session not opened since would name the model of its last visit).
    const rowModelNewer = Boolean(r?.model) && Number(r?.modelUpdatedAt || 0) > Number(td?.modelUpdatedAt || 0);
    const rawCardModel = activeOrchModel
      ? activeOrchModel
      : r?.ranModel
        ? r.ranModel
        : pickLaid
          ? S.rowRanModel(r) || ctxW?.modelLabel || ctxW?.modelName || td?.model || ''
          : rowModelNewer
            ? r.model
            : ctxW?.modelLabel || ctxW?.modelName || td?.model || r?.model || '';
    const displayModel = S.normalizeDisplayModel(rawCardModel, provKey);
    const rawReplyForOrch = activeOrchModel
      ? r?.ranModel || (savedCardPick?.orchestratorLaunched ? S.rowRanModel(r) : '') || ''
      : '';
    const ranOnNorm =
      rawReplyForOrch && !S.isOrchestratorModelRaw(rawReplyForOrch) && !/^gemini$/i.test(rawReplyForOrch)
        ? S.normalizeDisplayModel(rawReplyForOrch, provKey)
        : '';
    const ranOnModelLabel =
      ranOnNorm && modelNameOf(ranOnNorm).toLowerCase() !== modelNameOf(activeOrchModel).toLowerCase()
        ? modelNameOf(ranOnNorm)
        : '';
    const forwardModel = cardCfg
      ? cardCfg.modelEntry?.label || cardCfg.displayLabel || ''
      : activeOrchModel || r?.ranModel
        ? S.rowPcModel(r)
        : '';
    const forwardName = forwardModel ? modelNameOf(forwardModel) : '';
    const nextModelLabel =
      forwardName && forwardName.toLowerCase() !== modelNameOf(rawCardModel).toLowerCase() ? forwardName : '';
    const rawUsedTok = ctxW?.usedTokens ?? r?.usedTokens ?? r?.contextTokens ?? 0;
    const rawLimTok = pickLaid || nextModelLabel
      ? S.inferDefaultContextLimit(provKey, displayModel)
      : ctxW?.limitTokens || ctxW?.maxContextTokens || r?.limitTokens || r?.contextLimit || 0;
    const {
      usedTokens: safeUsed,
      limitTokens: limTok,
      pct: ctxPct
    } = S.resolveDisplayContextMetrics(provKey, rawCardModel || displayModel, rawUsedTok, rawLimTok, false);
    const devEntry = r?.deviceId ? S.fleetDevicesMap.get(r.deviceId) : null;
    const devLabel = r?.deviceName || devEntry?.name || '';
    return {
      provKey,
      grpObj,
      td,
      cardCfg,
      forwardModel,
      displayModel,
      ranOnNorm,
      ranOnModelLabel,
      nextModelLabel,
      safeUsed,
      limTok,
      ctxPct,
      devEntry,
      devLabel
    };
  }

  let sessSelectMode = false;
  const sessSelectedIds = new Set();

  function isSessionSelectMode() {
    return Boolean(sessSelectMode);
  }

  function getSelectedSessionIds() {
    return Array.from(sessSelectedIds);
  }

  function getVisibleSelectableSessionIds() {
    const cards = document.querySelectorAll('#sessions-full-list .session-card[data-session-id]');
    const ids = [];
    for (const card of cards) {
      const id = String(card.dataset.sessionId || '').trim();
      if (!id || id === '__new__' || id.startsWith('draft-')) continue;
      if (card.closest('.session-group-block.collapsed') && !card.hasAttribute('data-keep-visible')) continue;
      ids.push(id);
    }
    return ids;
  }

  function syncCardSelectDomState(card, checked) {
    if (!card) return;
    card.classList.toggle('is-selected', checked);
    card.setAttribute('aria-selected', checked ? 'true' : 'false');
    const chk = card.querySelector('[data-sess-select-check]');
    if (chk) {
      chk.classList.toggle('is-checked', checked);
      chk.setAttribute('aria-checked', checked ? 'true' : 'false');
    }
  }

  function syncSessionSelectUi() {
    const viewEl = S.$('view-sessions');
    if (viewEl) viewEl.classList.toggle('is-select-mode', sessSelectMode);
    const toggleBtn = S.$('btn-sess-select-toggle');
    if (toggleBtn) {
      toggleBtn.classList.toggle('active', sessSelectMode);
      toggleBtn.setAttribute('aria-pressed', sessSelectMode ? 'true' : 'false');
      toggleBtn.setAttribute('aria-label', sessSelectMode ? 'Exit selection mode' : 'Select sessions');
    }
    const toggleLbl = S.$('sess-select-toggle-label');
    if (toggleLbl) toggleLbl.textContent = sessSelectMode ? 'Done' : 'Select';
    const bulkBar = S.$('sess-bulk-bar');
    if (!bulkBar) return;
    const onSessions = S.prefs.activeTab === 'sessions';
    bulkBar.hidden = !(sessSelectMode && onSessions);
    if (bulkBar.hidden) return;

    const visibleIds = getVisibleSelectableSessionIds();
    const visibleSet = new Set(visibleIds);
    if (sessSelectedIds.size > 0) {
      for (const sid of Array.from(sessSelectedIds)) {
        if (!visibleSet.has(sid)) sessSelectedIds.delete(sid);
      }
      for (const card of document.querySelectorAll('#sessions-full-list .session-card.is-selected[data-session-id]')) {
        const sid = String(card.dataset.sessionId || '').trim();
        if (!sid || !sessSelectedIds.has(sid)) syncCardSelectDomState(card, false);
      }
    }
    const allRows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const selectedRows = allRows.filter((r) => r && r.id && sessSelectedIds.has(r.id));
    const countEl = S.$('sess-bulk-count');
    if (countEl) {
      countEl.textContent = selectedRows.length ? `${selectedRows.length} selected` : 'Select sessions';
    }
    const allVisibleSelected =
      visibleIds.length > 0 && visibleIds.every((id) => sessSelectedIds.has(id));
    const allBtn = S.$('btn-sess-bulk-all');
    if (allBtn) {
      allBtn.textContent = allVisibleSelected ? 'Clear' : 'Select all';
      allBtn.disabled = visibleIds.length === 0 && sessSelectedIds.size === 0;
    }
    const readBtn = S.$('btn-sess-bulk-read');
    if (readBtn) {
      readBtn.disabled = !selectedRows.some((r) => !r.archived && r.unread);
    }
    const closeBtn = S.$('btn-sess-bulk-close');
    if (closeBtn) {
      closeBtn.disabled = !selectedRows.some((r) => !r.archived && S.isSessionOpenTab(r));
    }
    const groupBtn = S.$('btn-sess-bulk-group');
    if (groupBtn) {
      groupBtn.disabled = !selectedRows.some((r) => !r.archived);
    }
    const archiveBtn = S.$('btn-sess-bulk-archive');
    if (archiveBtn) {
      const restoreMode =
        S.prefs.sessStatus === 'archived' ||
        (selectedRows.length > 0 && selectedRows.every((r) => r.archived));
      archiveBtn.textContent = restoreMode ? 'Move to recent' : 'Move to history';
      archiveBtn.classList.toggle('is-danger', !restoreMode);
      archiveBtn.dataset.bulkArchiveVal = restoreMode ? 'false' : 'true';
      archiveBtn.disabled = selectedRows.length === 0;
    }
  }

  function setSessionSelectMode(on, opts = {}) {
    const next = Boolean(on);
    if (sessSelectMode === next && (next || sessSelectedIds.size === 0)) {
      syncSessionSelectUi();
      return;
    }
    sessSelectMode = next;
    if (!next) {
      sessSelectedIds.clear();
      const menuEl = S.$('ide-context-menu');
      if (menuEl && !menuEl.hidden && menuEl.querySelector('[data-bulk-group-pick]')) {
        S.closeIdeContextMenu?.();
      }
    }
    syncSessionSelectUi();
    if (!opts?.skipRender) renderSessionsView();
  }

  function toggleSessionSelected(id) {
    const sid = String(id || '').trim();
    if (!sid || sid === '__new__' || sid.startsWith('draft-')) return false;
    const next = !sessSelectedIds.has(sid);
    if (next) sessSelectedIds.add(sid);
    else sessSelectedIds.delete(sid);
    const cards = document.querySelectorAll('#sessions-full-list .session-card[data-session-id]');
    for (const card of cards) {
      if (card.dataset.sessionId === sid) syncCardSelectDomState(card, next);
    }
    syncSessionSelectUi();
    return next;
  }

  function toggleSelectAllVisibleSessions() {
    const visibleIds = getVisibleSelectableSessionIds();
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => sessSelectedIds.has(id));
    sessSelectedIds.clear();
    if (!allSelected) {
      for (const id of visibleIds) {
        S.useHistoryRow(id);
        sessSelectedIds.add(id);
      }
    }
    const cards = document.querySelectorAll('#sessions-full-list .session-card[data-session-id]');
    for (const card of cards) {
      const sid = String(card.dataset.sessionId || '').trim();
      syncCardSelectDomState(card, Boolean(sid && sessSelectedIds.has(sid)));
    }
    syncSessionSelectUi();
    return !allSelected;
  }

  // Keep one set of controls and handlers across phone rotation and desktop resizing.
  const phoneMedia = matchMedia('(max-width: 699px), (max-width: 1024px) and (max-height: 540px) and (orientation: landscape)');
  S.isPhoneHome = () => phoneMedia.matches;
  let phoneAnchor;
  let phoneFocus = false;
  let beforeSearch;
  function resetPhoneSearch() {
    beforeSearch = null;
    S.$('phone-toolbar').classList.remove('is-searching');
  }

  function phoneSheetHead(title, label) {
    return `<div class="ctx-sheet-head">
      <div class="ctx-sheet-handle" aria-hidden="true"></div>
      <div class="ctx-sheet-title-row">
        <div class="ctx-sheet-title">${S.esc(title)}</div>
        <button type="button" class="ctx-sheet-close" data-ctx-sheet-close aria-label="Close ${label}">${S.UI_ICONS.close}</button>
      </div>
    </div>`;
  }

  function showPhoneListSheet(menu, label) {
    menu.classList.add('session-menu', 'is-phone-sheet');
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-modal', 'true');
    menu.setAttribute('aria-label', label);
    menu.style.left = menu.style.top = '';
    S.$('ide-context-sheet-backdrop').hidden = false;
    menu.hidden = false;
    menu.scrollTop = 0;
  }

  function openPhoneSessionActions(btn, quick = false) {
    const id = btn.dataset.sessCtxMenu;
    S.openSessionContextMenu(id, 0, 0, quick);
    const menu = S.$('ide-context-menu');
    const main = menu.querySelector('#session-main');
    const row = S.appState?.rows?.find(r => r.id === id);
    if (menu.hidden || !main || !row) return;
    const summary = resolveSessionCardSummary(row);
    // Phone home also covers widths 641–699 and short landscape beyond the sidebar breakpoint.
    if (!menu.classList.contains('is-phone-sheet')) {
      menu.querySelectorAll('[data-ctx-menu-act="open-to-side"], [data-ctx-menu-act="pin-bg"], .meta-timestamp').forEach(el => el.remove());
      menu.querySelectorAll('[role="menuitem"]').forEach(el => el.removeAttribute('role'));
      const headTitle = S.getCanonicalSessionTitle ? S.getCanonicalSessionTitle(row, 'Untitled Session') : (row.title || 'Untitled Session');
      menu.insertAdjacentHTML('afterbegin', phoneSheetHead(headTitle, 'session actions'));
      showPhoneListSheet(menu, 'Session actions');
    }
    const head = menu.querySelector('.ctx-sheet-head');
    const meta = head.querySelector('.ctx-sheet-meta') || head.appendChild(document.createElement('div'));
    meta.className = 'ctx-sheet-meta tabular';
    const account = S.getSessionAccountMark(row);
    const { devLabel, devEntry, grpObj, displayModel, ranOnModelLabel, nextModelLabel, safeUsed, limTok, ctxPct } = summary;
    meta.textContent = [
      // What a hover card says on the PC: why the session waits, then where and on what it runs.
      S.getSessionLimitMark?.(row)?.line, S.getSessionCutOffMark?.(row)?.line,
      S.isClaudeDesktopRow(row) && 'Claude Desktop chat',
      devLabel || row.deviceId, devEntry?.online === false && 'Offline', account?.label, grpObj && 'Group: ' + grpObj.name,
      row.folder, row.branch && '⎇ ' + row.branch,
      displayModel, ranOnModelLabel && 'Ran on: ' + ranOnModelLabel, nextModelLabel && 'Next: ' + nextModelLabel,
      safeUsed > 0 && `${S.fmtCompact(safeUsed)} / ${S.fmtCompact(limTok)} · ${ctxPct}%`,
      S.timeAgo(S.getRowLastWorkedMs(row))
    ].filter(Boolean).join(' · ');
    const stop = main.querySelector('[data-sess-act="stop"]');
    if (stop) {
      if (S.isReadOnlySessionRecord(row)) stop.remove();
      else main.querySelector('.session-actions').append(stop);
    }
  }

  function openPhoneListActions(btn) {
    const group = btn.closest('.session-group-block');
    const draft = btn.hasAttribute('data-phone-draft-menu');
    const title = draft ? btn.closest('.session-card').querySelector('.sess-title').textContent
      : group.querySelector('.group-title').textContent;
    const label = draft ? 'Linked draft actions' : 'Group actions';
    const id = btn.dataset.phoneGroupMenu;
    const groupAttrs = `data-group-id="${S.esc(id || '')}" data-group-name="${S.esc(title)}"`;
    const item = (attrs, text, icon, danger = false) =>
      `<button type="button" class="ctx-menu-item${danger ? ' danger' : ''}" ${attrs}>
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS[icon]}</span><span>${text}</span></span>
      </button>`;
    const actions = [];
    if (draft) {
      actions.push(item('data-ctx-menu-act="close-tab" data-id="__new__"', 'Close linked draft', 'close', true));
    } else if (btn.hasAttribute('data-custom-group')) {
      const add = (act, text, icon, danger) => actions.push(item(`data-group-act="${act}" ${groupAttrs}`, text, icon, danger));
      add('new-in-group', 'New in group', 'plus');
      if (btn.hasAttribute('data-move-up')) add('move-up', 'Move up', 'arrowUp');
      if (btn.hasAttribute('data-move-down')) add('move-down', 'Move down', 'arrowDown');
      add('rename', 'Rename group', 'pencil');
      add('delete', 'Delete group', 'trash', true);
    } else {
      const folded = group.classList.contains('collapsed');
      actions.push(item('data-phone-fold', folded ? 'Expand group' : 'Collapse group', folded ? 'arrowDown' : 'arrowUp'));
      const ids = btn.dataset.archiveIds;
      if (ids) actions.push(item(`data-group-act="archive-closed" data-archive-ids="${S.esc(ids)}"`,
        `Move ${ids.split(',').length} closed to history`, 'history'));
    }
    S.closeIdeContextMenu();
    const menu = S.$('ide-context-menu');
    S.domPatch.setHtml(menu, phoneSheetHead(title, label) + `<div class="session-actions">${actions.join('')}</div>`);
    showPhoneListSheet(menu, label);
    const controls = [...menu.querySelectorAll('button')];
    const dismiss = () => {
      S.closeIdeContextMenu();
      btn.focus({ preventScroll:true });
    };
    menu.onkeydown = e => {
      const index = controls.indexOf(e.target);
      if (e.key === 'Escape') dismiss();
      else if (['Tab', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        const step = e.shiftKey || e.key === 'ArrowUp' ? -1 : 1;
        controls[(index + step + controls.length) % controls.length].focus();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    menu.onclick = e => {
      const action = e.target.closest('button');
      if (!action) return;
      const act = action.dataset.groupAct;
      if (action.hasAttribute('data-ctx-sheet-close')) dismiss();
      else if (action.hasAttribute('data-phone-fold')) {
        dismiss();
        group.querySelector('.session-group-toggle').click();
      } else if (act === 'move-up' || act === 'move-down') {
        dismiss();
        S.handleGroupMoveAct(btn, act, id);
      } else if (act === 'rename') {
        // The shared inline editor lives in the hidden desktop tree.
        dismiss();
        const name = prompt('Rename session group:', title)?.trim();
        const current = S.appState?.groups?.find(g => g.id === id);
        if (name && current && name !== current.name) {
          S.noteGroupOverride(id, { op:'rename', name });
          current.name = name;
          S.persistCache();
          S.renderSessionsView();
          S.renderIdeSidebar();
          S.dispatchRemoteCommand({ type:'sessionAction', action:'groupRename', subAction:'groupRename', group:id, name }).catch(() => {});
          S.showToast(`Renamed group to "${name}"`);
        }
      } else return; // Shared New, Delete, history and tab handlers retain their safeguards.
      e.stopPropagation();
    };
    controls[draft ? 0 : 1].focus({ preventScroll:true });
  }

  // Touch browsers can hit-test the synthesized click after the pointerup
  // redraw. Keep the row under the finger until click, or until the tap expires.
  let phoneTapTimer = 0;
  let phoneListDirty = false;
  function bindPhoneTapEnd(list) {
    function finish() {
      clearTimeout(phoneTapTimer);
      phoneTapTimer = 0;
      if (phoneListDirty) {
        phoneListDirty = false;
        requestAnimationFrame(renderSessionsView);
      }
    }
    list.addEventListener('pointerup', event => {
      if (event.pointerType !== 'touch' || !phoneMedia.matches) return;
      clearTimeout(phoneTapTimer);
      phoneTapTimer = setTimeout(finish, 450);
    }, true);
    list.addEventListener('click', finish, true);
    list.addEventListener('pointercancel', finish, true);
    window.addEventListener('blur', finish);
  }

  function bindPhoneSwipes(list) {
    let start;
    list.addEventListener('touchstart', e => {
      start = null;
      if (!phoneMedia.matches || sessSelectMode || e.touches.length !== 1 ||
          S.isShellNavigationBlocked() || e.target.closest('button, input, a, [contenteditable]')) return;
      const card = e.target.closest('.session-card[data-session-id]');
      const t = e.touches[0];
      if (!card?.querySelector('[data-sess-ctx-menu]') || t.clientX < 30 || t.clientX > innerWidth - 30) return;
      start = {card, x:t.clientX, y:t.clientY, top:S.$('view-container').scrollTop, time:Date.now()};
    }, {passive:true});
    list.addEventListener('touchmove', e => {
      if (start && (e.touches.length !== 1 || Math.abs(e.touches[0].clientY - start.y) > 26)) start = null;
    }, {passive:true});
    list.addEventListener('touchcancel', () => { start = null; });
    list.addEventListener('touchend', e => {
      const from = start;
      start = null;
      if (!from || !from.card.isConnected || !phoneMedia.matches || sessSelectMode ||
          S.prefs.activeTab !== 'sessions' || S.isShellNavigationBlocked() || Date.now() - from.time > 700 ||
          Math.abs(S.$('view-container').scrollTop - from.top) > 3 || e.touches.length) return;
      const t = e.changedTouches[0];
      if (!t || from.x - t.clientX < 60 || Math.abs(t.clientY - from.y) > 26) return;
      if (e.cancelable) e.preventDefault();
      S.haptic(8);
      openPhoneSessionActions(from.card.querySelector('[data-sess-ctx-menu]'), true);
    }, {passive:false});
  }

  function bindPhoneHome() {
    bindPhoneTapEnd(S.$('sessions-full-list'));
    bindPhoneSwipes(S.$('sessions-full-list'));
    S.$('sessions-full-list').addEventListener('keydown', e => {
      if (!phoneMedia.matches || !e.target.matches('.sess-title[role=button]') ||
          (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) e.target.click();
    });
    S.$('phone-delivery').onclick = () => {
      if (!S.isShellNavigationBlocked()) S.syncData({force:true, toast:true}).catch(() => {});
    };
    const filters = S.$('phone-filters');
    const menu = S.$('phone-menu');
    const switcher = S.$('phone-switcher');
    const index = S.$('phone-index');
    const review = S.$('phone-review');
    const body = S.$('phone-review-body');
    let reviewing;
    const signature = it => {
      const row = S.appState?.rows?.find(r => r.id === it.sessionId);
      return JSON.stringify([it.sessionId, it.key, it.provider, it.deviceId, it.meta, it.approval,
        row?.provider, row?.deviceId, row?.folder, row?.archived]);
    };
    review.addEventListener('close', () => {
      if (review.open) return;
      settleNotifHistoryAfterNav('phone-review');
      body.replaceChildren();
      reviewing = null;
    });
    review.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('[data-q-writein-input]')) e.stopPropagation();
    });
    review.addEventListener('click', e => {
      const submit = e.target.closest('[data-q-submit],[data-approve-act],[data-q-skip]');
      if (!submit) return;
      const live = reviewing && S.collectInboxItems().find(it => it.key === reviewing.key && it.sessionId === reviewing.sessionId);
      if (!review.open || !live || !canReviewOnPhone(live) || signature(live) !== reviewing.signature || S.isShellNavigationBlocked() ||
          stalePhoneRequest(live.sessionId)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        review.close();
        S.showToast('Request changed or disconnected. Refresh before answering.');
        return;
      }
      if (submit.hasAttribute('data-q-submit')) {
        const draft = S.getQuestionDraft(live.meta.cardKey);
        if (!draft.selectedByQ[0]?.size && !draft.writeInByQ[0]?.trim()) {
          e.stopImmediatePropagation();
          S.showToast('Choose an answer first.');
          return;
        }
      }
      // Let the existing document handler send once, using the original request id.
      reviewing = null;
      review.close();
    }, true);
    S.$('phone-index-open').onclick = () => {
      if (S.isShellNavigationBlocked() || S.isNewSessionMode()) return;
      S.closeFloatingUiMenus();
      S.outlineRail.openPhoneIndex(index);
    };
    const thread = S.$('phone-thread');
    thread.addEventListener('keydown', e => {
      if (e.target === thread && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        thread.click();
      }
    });
    const closeOnLock = new MutationObserver(() => {
      if (S.isShellNavigationBlocked()) {
        filters.close();
        menu.close();
        switcher.close();
        index.close();
        review.close();
      }
    });
    for (const gate of [S.$('pin-overlay'), S.$('auth-first-gate')]) {
      if (gate) closeOnLock.observe(gate, {attributes:true, attributeFilter:['hidden']});
    }
    const toolbar = S.$('phone-toolbar');
    S.$('sessions-full-list').addEventListener('toggle', e => {
      const group = e.target;
      if (!group.isConnected || !group.matches('.sess-passed-checks')) return;
      const key = group.dataset.checkGroup;
      if (group.open) expandedCheckGroups.add(key);
      else expandedCheckGroups.delete(key);
    }, true);
    const search = S.$('sess-search-input');
    const cancel = S.$('phone-search-cancel');
    const list = S.$('view-container');
    // Native keyboard dismissal and leaving a result both keep this search alive.
    // Only Cancel or Escape restores the pre-search list.
    function startSearch() {
      if (!phoneMedia.matches || beforeSearch) return;
      const {phoneProject, phoneScopes, sessProvider, selectedDeviceFilter, sessStatus,
        sessDraftsOnly, sessActiveOnly} = S.prefs;
      beforeSearch = {scroll: list.scrollTop, prefs: {phoneProject, phoneScopes, sessProvider,
        selectedDeviceFilter, sessStatus, sessDraftsOnly, sessActiveOnly}};
      toolbar.classList.add('is-searching');
    }
    function endSearch() {
      if (!beforeSearch) return;
      const {scroll, prefs} = beforeSearch;
      resetPhoneSearch();
      search.blur();
      search.value = '';
      Object.assign(S.prefs, prefs);
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.scheduleTranscriptSearch('', {immediate:true, provider:prefs.sessProvider || 'all'});
      S.renderSessionsView();
      list.scrollTop = scroll;
    }
    search.addEventListener('focus', startSearch);
    // An empty, untouched search can return to New on Done. Preserve the
    // snapshot when there is still a query or a filter change to undo.
    function leaveEmptySearch() {
      if (!beforeSearch || search.value) return;
      if (Object.entries(beforeSearch.prefs).every(([key, value]) => S.prefs[key] === value)) resetPhoneSearch();
    }
    search.addEventListener('blur', e => {
      if (e.relatedTarget !== cancel) leaveEmptySearch();
    });
    cancel.addEventListener('pointerdown', e => e.preventDefault());
    search.addEventListener('keydown', e => {
      // Restore New before the browser chooses the next tab stop.
      if (e.key === 'Tab' && !e.shiftKey) leaveEmptySearch();
      if (e.key === 'Escape' && beforeSearch && !e.isComposing) {
        e.preventDefault();
        endSearch();
      }
    });
    cancel.addEventListener('click', endSearch);
    S.$('sess-search-clear').addEventListener('pointerdown', e => {
      if (phoneMedia.matches) e.preventDefault();
    });
    S.bindEditorTabTouchRename(S.$('phone-thread'));
    const moves = [
      [S.$('chat-session-title'), S.$('phone-thread').querySelector('small')],
      [toolbar, S.$('sess-bulk-bar')],
      [S.$('sess-provider-seg'), S.$('phone-provider-end')],
      [S.$('sess-status-chips'), S.$('phone-status-end')],
      [S.$('btn-sess-active-toggle'), S.$('phone-status-end')],
      [S.$('btn-sess-drafts-toggle'), S.$('phone-status-end')],
      [S.$('sess-device-sec-lbl'), S.$('phone-status-end')],
      [S.$('sess-device-chips'), S.$('phone-status-end')],
      [document.querySelector('.sess-search-actions'), S.$('phone-organize-end')],
      [S.$('history-phone'), null],
      [S.$('telemetry-prov-seg'), S.$('phone-usage-end')],
      [S.$('telemetry-kpi-grid'), S.$('phone-usage-end')],
      [S.$('telemetry-chart-stage').closest('.section-block'), S.$('phone-usage-end')],
      [S.$('telemetry-top-table').closest('.section-block'), S.$('phone-usage-end')],
      [S.$('pulse-bgtasks-section'), S.$('phone-job-end')]
    ].map(([node, before]) => {
      const slot = document.createComment(node.id || node.className);
      node.before(slot);
      return { node, before, slot };
    });
    function layout() {
      const phone = phoneMedia.matches;
      document.documentElement.classList.toggle('phone-home', phone);
      menu.close();
      filters.close();
      switcher.close();
      index.close();
      review.close();
      for (const {node, before, slot} of moves) {
        if (!phone) slot.after(node);
        else if (before) before.before(node);
        else filters.append(node);
      }
      // Keep keyboard and screen reader order aligned with the visible controls.
      const split = toolbar.querySelector('.sess-top-split');
      const newButton = S.$('btn-sess-new-session');
      if (phone) {
        toolbar.append(split);
        newButton.setAttribute('aria-label', 'New session');
        if (search.value) startSearch();
        else resetPhoneSearch();
      } else {
        toolbar.prepend(split);
        newButton.removeAttribute('aria-label');
        if (!search.value) resetPhoneSearch();
      }
      search.placeholder = phone ? 'Search sessions' : 'Search all sessions';
      S.$('btn-sess-new-session').querySelector('span').textContent = phone ? 'New' : 'New Session';
    }
    layout();
    phoneMedia.addEventListener('change', () => {
      layout();
      if (phoneMedia.matches) phoneNavigate(S.prefs.activeTab, S.prefs.activeTab);
      S.renderAll();
    });
    function changeProject(e) {
      const p = S.prefs;
      const name = e.target.value;
      const previous = p.phoneProject || '';
      const saved = Array.isArray(p.phoneScopes) ? p.phoneScopes.filter(x => x?.name !== previous) : [];
      if (previous) saved.unshift({name:previous, provider:p.sessProvider, host:p.selectedDeviceFilter,
        status:p.sessStatus, drafts:p.sessDraftsOnly, active:p.sessActiveOnly});
      p.phoneScopes = saved.filter(x => x.name !== name).slice(0, 25);
      p.phoneProject = name;
      const scope = saved.find(x => x.name === name);
      // Unread is a cross-project queue. A saved project scope must not
      // silently replace it or add a drafts-only or host restriction.
      if (p.sessStatus !== 'unread' && (scope || previous)) {
        p.sessProvider = scope?.provider || 'all';
        p.selectedDeviceFilter = scope?.host || 'all';
        p.sessStatus = scope?.status || 'all';
        p.sessDraftsOnly = Boolean(scope?.drafts);
        p.sessActiveOnly = Boolean(scope?.active);
      }
      S.saveJson(S.STORAGE_KEYS.PREFS, p);
      S.$('view-container').scrollTop = 0;
      S.renderSessionsView();
      const query = S.$('sess-search-input').value;
      if (query.trim().length >= 3) S.scheduleTranscriptSearch(query, {immediate:true, provider:p.sessProvider});
    }
    S.$('phone-project').onchange = changeProject;
    S.$('phone-project-quick').onchange = changeProject;
    const groups = S.$('phone-groups');
    const groupButtons = () => [...S.$('sessions-full-list').querySelectorAll('.session-group-toggle[data-group-id]')];
    for (const sheet of [menu, filters, switcher, index, review, groups]) {
      sheet.addEventListener('click', e => {
        if (e.target === sheet) {
          const r = sheet.getBoundingClientRect();
          if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) sheet.close();
        }
      });
    }
    document.addEventListener('click', e => {
      if (!phoneMedia.matches || S.isShellNavigationBlocked()) return;
      if (thread.contains(e.target) && !S.activeIdeRename && !e.target.isContentEditable) {
        S.closeFloatingUiMenus();
        if (S.canSwitchPhoneSession()) showPhoneSwitcher(switcher);
        return;
      }
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.matches('[data-phone-group-menu], [data-phone-draft-menu], .sess-more-btn[data-sess-ctx-menu]')) {
        if (sessSelectMode && btn.closest('#sessions-full-list .session-card')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (btn.dataset.sessCtxMenu) openPhoneSessionActions(btn);
        else openPhoneListActions(btn);
        return;
      }
      const sheet = btn.closest('.phone-sheet');
      if (sheet === filters && !btn.hasAttribute('data-phone-close')) S.$('view-container').scrollTop = 0;
      if (btn.dataset.phoneLayout) {
        phoneFocus = btn.dataset.phoneLayout === 'focus';
        for (const choice of S.$('phone-layout').querySelectorAll('button')) {
          choice.setAttribute('aria-pressed', String(choice.dataset.phoneLayout === btn.dataset.phoneLayout));
        }
        list.scrollTop = 0;
        S.renderSessionsView();
        return;
      }
      if (btn.dataset.reviewRequest) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const it = S.collectInboxItems().find(item => item.key === btn.dataset.reviewRequest &&
          item.sessionId === btn.closest('[data-session-id]')?.dataset.sessionId);
        if (sessSelectMode || !it || !canReviewOnPhone(it)) { S.renderSessionsView(); return; }
        if (stalePhoneRequest(it.sessionId)) return;
        reviewing = {key:it.key, sessionId:it.sessionId, signature:signature(it)};
        S.$('phone-review-title').textContent = it.title;
        const html = it.kind === 'approval' ? S.inboxApprovalCardHtml(it) :
          S.renderInteractiveQuestionCardHtml({...it.meta, sessionTitle:'', isLastTurn:true});
        const card = S.domPatch.elementFromHtml(html.trim());
        const row = S.appState?.rows?.find(r => r.id === it.sessionId);
        const context = document.createElement('p');
        context.className = 'phone-review-context';
        context.textContent = [row?.folder, row?.deviceName || S.fleetDevicesMap.get(it.deviceId)?.name,
          it.kind === 'approval' ? 'Approve lets the agent proceed with this action. Deny refuses it.' :
            'Submit sends your answer to this session.'].filter(Boolean).join(' · ');
        body.replaceChildren(context, card);
        review.showModal();
        S.pushUiHistoryState('phone-review');
        body.scrollTop = 0;
        return;
      }
      if (btn.dataset.switchSession && sheet === switcher) {
        switcher.close();
        if (btn.dataset.switchSession === '__new__') {
          S.flushComposerDraftSave?.();
          S.switchPhoneThread('__new__');
          return;
        }
        const row = phoneSwitchRows().find(r => r.id === btn.dataset.switchSession);
        if (!row) { S.switchTab('sessions'); return; }
        S.noteOwnerNavigation?.();
        S.clearChatSearchHighlight?.();
        S.clearHistoricalThreadWindow?.(row.id);
        S.switchPhoneThread(row.id);
        return;
      }
      if (btn.matches('[data-approve-act]') && stalePhoneRequest(btn.dataset.sessId)) {
        if (review.open && review.contains(btn)) review.close();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (btn.matches('.phone-menu-trigger')) {
        // Alerts is in the menu on every phone view, with its count. Reconnect is offered only while there is a
        // connection problem to act on: offline, or messages still queued on this device. Manual Sync is under Settings.
        const offline = navigator.onLine === false || Boolean(S.isSurfaceOffline?.() && S.hasAnyPairingCredentials?.());
        const queued = S.outbox?.length || 0;
        const reconnect = S.$('phone-menu-reconnect');
        reconnect.hidden = !offline && !queued;
        reconnect.textContent = offline ? (queued ? `Reconnect · ${queued} queued` : 'Reconnect') : `Sync now · ${queued} queued`;
        S.closeFloatingUiMenus();
        if (isCommandPaletteOpen()) closeCommandPalette();
        menu.showModal();
      } else if (btn.id === 'phone-jump') {
        const buttons = groupButtons().map(toggle => {
          const jump = document.createElement('button');
          jump.dataset.jumpGroup = toggle.dataset.groupId;
          jump.append(toggle.querySelector('.group-title').cloneNode(true), toggle.querySelector('.group-count-pill').cloneNode(true));
          return jump;
        });
        groups.replaceChildren(groups.querySelector('header'), ...buttons);
        groups.showModal();
      } else if (sheet === groups && btn.hasAttribute('data-jump-group')) {
        groups.close();
        // A live refresh or unfolding a group can replace every row.
        const find = () => groupButtons().find(toggle => toggle.dataset.groupId === btn.dataset.jumpGroup);
        if (find()?.getAttribute('aria-expanded') === 'false') find().click();
        requestAnimationFrame(() => {
          const toggle = find();
          if (!toggle) return S.showToast('This group is no longer visible');
          toggle.focus({ preventScroll: true });
          S.$('view-container').scrollTop += toggle.getBoundingClientRect().top - S.$('phone-scope').getBoundingClientRect().bottom - 6;
        });
      } else if (btn.id === 'phone-more') {
        filters.showModal();
      } else if (btn.hasAttribute('data-phone-close')) {
        sheet.close();
      } else if (btn.hasAttribute('data-phone-speed')) {
        menu.close();
        S.pwaAudit.open('', [...document.querySelectorAll('.phone-menu-trigger')].find(el => el.offsetWidth));
      } else if (btn.dataset.phoneAction) {
        sheet?.close();
        S.closeFloatingUiMenus();
        S.$(btn.dataset.phoneAction)?.click();
      } else if (btn.hasAttribute('data-phone-back')) {
        if (S.prefs.inspectorOpen) { S.setInspectorOpen(false); return; }
        if (!S.$('chat-more-menu').hidden) { S.closeFloatingUiMenus(); return; }
        S.noteOwnerNavigation?.();
        if (history.state?.phoneFrom && !history.state.overlay) history.back();
        else S.switchTab('sessions');
      } else if (btn.dataset.phoneGo) {
        sheet.close();
        S.switchTab(btn.dataset.phoneGo);
      } else if (btn.id === 'phone-git') {
        S.closeFloatingUiMenus();
      } else if (btn.dataset.phoneStatus || btn.id === 'phone-clear') {
        const status = btn.id === 'phone-unread' && S.prefs.sessStatus === 'unread' ? 'all' : btn.dataset.phoneStatus || 'all';
        if (btn.id === 'phone-clear') {
          S.prefs.sessProvider = 'all';
          S.prefs.selectedDeviceFilter = 'all';
          S.prefs.phoneProject = '';
        }
        S.prefs.sessStatus = status;
        S.prefs.sessActiveOnly = S.prefs.sessDraftsOnly = false;
        // Clear is explicit. Cancel can still undo later edits without resurrecting the cleared filters.
        if (beforeSearch && btn.id === 'phone-clear') {
          beforeSearch.scroll = 0;
          for (const key of Object.keys(beforeSearch.prefs)) beforeSearch.prefs[key] = S.prefs[key];
        }
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        S.$('view-container').scrollTop = 0;
        S.renderSessionsView();
        const query = S.$('sess-search-input').value;
        if (query.trim().length >= 3) S.scheduleTranscriptSearch(query, { immediate: true, provider: S.prefs.sessProvider });
      } else if (sheet && btn.matches('[data-toggle-sess-select],[data-group-act],[data-session-storage],[data-history-toggle],[data-history-title-preview]:not(:disabled),[data-history-title-undo]:not(:disabled),[data-status-filter],#btn-sess-drafts-toggle,#btn-sess-active-toggle')) {
        sheet.close();
      }
    }, true);
  }

  function phoneNavigate(from, to) {
    if (!phoneMedia.matches) return;
    const list = S.$('view-container');
    if (from === 'sessions' && to !== from && S.$('view-sessions').classList.contains('active')) {
      const top = list.getBoundingClientRect().top;
      const scopeBottom = S.$('phone-scope').getBoundingClientRect().bottom;
      const card = Array.from(S.$('sessions-full-list').querySelectorAll('.session-card[data-session-id], .mobile-search-hit-card'))
        .find(el => el.getBoundingClientRect().bottom > Math.max(top, scopeBottom));
      // `row` is the session being opened: Back returns focus to its row in the same filtered list. `rowY` is where
      // that row (or the row of the pressed control) was, for when opening it moves it out of sight.
      const row = to === 'chat' ? String(S.prefs.selectedThreadId || '') : '';
      const left = (row && S.$('sessions-full-list').querySelector('.session-card[data-session-id="' + CSS.escape(row) + '"]')) ||
        document.activeElement?.closest?.('#sessions-full-list .session-card[data-session-id]');
      phoneAnchor = { id: card?.dataset.sessionId || card?.dataset.openSearchHit, y: card?.getBoundingClientRect().top, scroll: list.scrollTop,
        focus: document.activeElement, row, rowY: left?.getBoundingClientRect().top };
    }
    S.$('phone-review').close();
    S.$('phone-index').close();
    S.$('phone-groups').close();
    S.$('phone-switcher').close();
    S.$('phone-menu').close();
    S.$('phone-filters').close();
    S.$('phone-heading').textContent = ({sessions:'Sessions', pulse:'Accounts', analytics:'Settings', workspaces:'Git'})[to] || '';
    if (from === 'chat' && to !== from) S.flushComposerDraftSave?.();
    if (to !== from) list.scrollTop = 0;
    if (to === 'sessions' && from === 'chat') S.clearPinnedNav?.();
    if (to === 'sessions' && from !== to && phoneAnchor) {
      const anchor = phoneAnchor;
      requestAnimationFrame(() => {
        if (S.prefs.activeTab !== 'sessions') return;
        const result = id => id && S.$('sessions-full-list').querySelector(
          `.session-card[data-session-id="${CSS.escape(id)}"], .mobile-search-hit-card[data-open-search-hit="${CSS.escape(id)}"]`);
        const card = result(anchor.id);
        list.scrollTop = card?.offsetHeight ? list.scrollTop + card.getBoundingClientRect().top - anchor.y : anchor.scroll;
        // Focus goes back to the control that was pressed when it is still there, else to the row that was opened,
        // whichever shows in full. Opening a session can move its row out of sight (above the list's window, behind
        // the filters): focus then takes the fully shown row nearest to where that row was. Never with a scroll: the
        // list is already where it was.
        const rows = S.$('sessions-full-list');
        const listBox = list.getBoundingClientRect();
        const bar = S.$('phone-toolbar');
        const shownTop = Math.max(listBox.top, S.$('phone-scope').getBoundingClientRect().bottom);
        const shownBottom = Math.min(listBox.bottom, window.innerHeight, bar?.offsetHeight ? bar.getBoundingClientRect().top : Infinity);
        const inFull = el => {
          if (!el?.isConnected) return false;
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          return rows.contains(el) ? r.top >= shownTop - 0.5 && r.bottom <= shownBottom + 0.5 : r.top >= 0 && r.bottom <= window.innerHeight;
        };
        const opened = result(anchor.row);
        const pressed = anchor.focus?.tagName === 'BUTTON' ? anchor.focus : null;
        let target = [pressed, opened].find(inFull);
        if (!target) {
          const was = Number.isFinite(anchor.rowY) ? anchor.rowY : Number.isFinite(anchor.y) ? anchor.y : shownTop;
          let gap = Infinity;
          for (const el of rows.querySelectorAll('.session-card[data-session-id], .mobile-search-hit-card')) {
            if (!inFull(el)) continue;
            const d = Math.abs(el.getBoundingClientRect().top - was);
            if (d < gap) { gap = d; target = el; }
          }
        }
        if (!target) return;
        if (target.tagName !== 'BUTTON') target.tabIndex = -1;
        target.focus({preventScroll:true});
      });
    }
  }
  function closePhoneSheet() {
    const sheet = document.querySelector('.phone-sheet[open]');
    if (!sheet) return false;
    sheet.close();
    if (history.state?.theoTab !== S.prefs.activeTab) S.pushUiHistoryState('', history.state?.theoTab);
    return true;
  }

  function routePhoneInbox(isInboxNav, threadId) {
    if (!phoneMedia.matches || !isInboxNav || threadId) return false;
    resetPhoneSearch();
    S.prefs.phoneProject = '';
    S.$('sess-search-input').value = '';
    Object.assign(S.prefs, {sessStatus:'needs_input', sessProvider:'all', selectedDeviceFilter:'all', sessDraftsOnly:false, sessActiveOnly:false});
    S.switchTab('sessions');
    S.syncData({ force:true }).catch(() => {});
    return true;
  }

  function phoneStartTab(tab) {
    if (!phoneMedia.matches) return tab;
    const id = S.prefs.selectedThreadId;
    const empty = tab === 'chat' && !S.isNewSessionMode() &&
      (!id || id === '__home__' || id === '__inbox__' ||
        (S.appState?.rows?.length && !S.appState.rows.some(r => r.id === id) &&
          !S.threadsCache?.[id] && !String(id).startsWith('draft-new-')));
    if (tab !== 'pulse' && !empty) return tab;
    Object.assign(S.prefs, {
      activeTab:'sessions', sessStatus:tab === 'chat' && id === '__inbox__' ? 'needs_input' : 'all',
      sessProvider:'all', selectedDeviceFilter:'all', sessDraftsOnly:false, sessActiveOnly:false
    });
    return 'sessions';
  }

  function stalePhoneRequest(id) {
    if (!phoneMedia.matches) return false;
    const row = S.appState?.rows?.find(r => r.id === id);
    if (row && !row.archived && !S.isSurfaceOffline() && !isRowHostOffline(row)) return false;
    S.showToast('Reconnect and refresh this request before answering.');
    S.syncData({ force:true }).catch(() => {});
    return true;
  }

  function phoneSwitchFilter() {
    const hideDesktop = S.isClaudeDesktopHidden?.();
    const current = S.$('phone-thread').dataset.thread;
    return r => r?.id && !r.archived && !r.draft &&
      r.id !== current && !(hideDesktop && S.isClaudeDesktopRow(r));
  }

  // An unbound New has a local transcript and receipt, but no PC session row yet.
  function phonePendingThreads() {
    const current = S.$('phone-thread').dataset.thread;
    return (S.prefs.openEditorTabs || []).filter(id => id !== current && String(id).startsWith('draft-new-'))
      .map(id => S.threadsCache?.[id]).filter(thread => thread?.cloudSend?.message);
  }

  function phoneSwitchRows() {
    const rows = (S.appState?.rows || []).filter(phoneSwitchFilter());
    for (const thread of phonePendingThreads()) {
      if (!rows.some(r => r.id === thread.id)) rows.push(thread);
    }
    return rows;
  }

  S.canSwitchPhoneSession = () => (S.appState?.rows || []).some(phoneSwitchFilter()) ||
    Boolean(!S.isNewSessionMode() && S.getParkedNewDraftProv()) || phonePendingThreads().length > 0;

  // Snapshot order while the sheet is open so a live update can't move a target under a finger.
  function showPhoneSwitcher(sheet) {
    const list = S.$('phone-switch-list');
    const requests = collectPhoneRequests();
    const groups = new Map(['Linked', 'Needs you', 'Unsent drafts', 'Delivery', 'Open tabs', 'Running', 'Recent'].map(name => [name, []]));
    const parked = !S.isNewSessionMode() && S.getParkedNewDraftProv();
    if (parked) groups.get('Unsent drafts').push({id:'__new__', title:'New session', provider:parked});
    // The parent and the sessions linked with this one come first, as the PC's linked-session menu lists them.
    const family = S.getOpenChatFamily?.() || [];
    const familyRank = new Map(family.map((id, i) => [id, i]));
    for (const row of phoneSwitchRows().sort((a,b) => S.getRowLastWorkedMs(b) - S.getRowLastWorkedMs(a))) {
      const group = familyRank.has(row.id) ? 'Linked' : requests.has(row.id) ? 'Needs you' : S.deliverySummary?.(row.id) ? 'Delivery' :
        S.sessionHasComposerDraft?.(row.id) ? 'Unsent drafts' :
        S.isSessionOpenTab(row) ? 'Open tabs' : phoneRunning(row) ? 'Running' : 'Recent';
      groups.get(group).push(row);
    }
    groups.get('Linked').sort((a, b) => familyRank.get(a.id) - familyRank.get(b.id));
    list.replaceChildren();
    for (const [label, rows] of groups) {
      if (!rows.length) continue;
      const heading = document.createElement('h3');
      heading.textContent = label;
      list.append(heading);
      for (const r of label === 'Recent' ? rows.slice(0, 5) : rows) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.switchSession = r.id;
        const title = document.createElement('strong');
        title.dir = 'auto';
        title.textContent =
          r.id === '__new__'
            ? r.title || 'New session'
            : S.getCanonicalSessionTitle
              ? S.getCanonicalSessionTitle(r, 'Untitled session')
              : r.title || 'Untitled session';
        const detail = document.createElement('small');
        const delivery = r.id !== '__new__' && S.deliverySummary?.(r.id);
        const swState = r.id === '__new__' || (delivery && !requests.has(r.id)) ? '' : phoneState(r, requests);
        detail.textContent = r.id === '__new__' ? S.providerLabel(parked) : [label === 'Linked' && r.id === family[0] && 'Parent', label === 'Linked' && S.sessionHasComposerDraft?.(r.id) && 'Draft', delivery?.label, r.folder, r.deviceName, S.providerLabel(r.provider), swState,
          S.shortSidebarAge(S.getRowLastWorkedMs(r))].filter(Boolean).join(' · ');
        btn.append(title, detail);
        list.append(btn);
      }
    }
    if (!list.childElementCount) list.textContent = 'No other sessions yet.';
    sheet.showModal();
    list.scrollTop = 0;
  }

  function canReviewOnPhone(it) {
    if (it.kind === 'approval') return Boolean(it.approval?.approvalId && String(it.approval.detail || '').trim() &&
      S.appState?.approvals?.filter(a => a?.approvalId === it.approval.approvalId).length === 1);
    const q = it.meta?.questions?.[0];
    return it.kind === 'question' && it.meta.fromRequest && it.meta.questions.length === 1 &&
      q?.options?.length > 0 && !q.previewImagePath && !S.isColdGateTotpQuestion(q);
  }

  function collectPhoneRequests() {
    const requests = new Map();
    for (const item of S.collectInboxItems()) {
      if (!requests.has(item.sessionId)) requests.set(item.sessionId, {kind:item.kind, items:[]});
      const current = requests.get(item.sessionId);
      if (current.items.some(it => it.key === item.key)) continue;
      current.count = current.items.push(item);
    }
    return requests;
  }

  // A PC can send a request before its session appears in the same snapshot.
  // Keep its own text visible, but never create a selectable or actionable row.
  function phonePendingSessions(rows, project, device) {
    if (project) return [];
    const present = new Set(rows.filter(r => !r.archived).map(r => r.id));
    const pending = [];
    for (const [id, request] of phoneRequests) {
      if (present.has(id)) continue;
      const first = request.items[0];
      if (device && first.deviceId && first.deviceId !== device) continue;
      if (!S.rowInProviderScope(first, S.prefs.sessProvider || 'all')) continue;
      pending.push(`<div class="phone-pending-session"><strong>${S.esc(first.title)}</strong>
        ${request.items.map(it => `<div>${S.esc(it.prompt)}</div>`).join('')}
        <small>Waiting for session details. Refresh before answering.</small></div>`);
    }
    return pending;
  }
  function phoneRunning(r) {
    if (isReleaseContinuityDisplacingRunning(r)) return false;
    return !r.archived && !isRowHostOffline(r) && (r.status === 'working' || S.isSessionActivelyRunning?.(r.id) ||
      getSessionBackgroundTasks(r, S.threadsCache?.[r.id]).runningCount > 0);
  }
  let phoneRequests = new Map();
  function keepPhoneRow(r) {
    return phoneRequests.has(r.id) || r.status === 'waiting' || r.pendingQuestion ||
      /^(needs_input|error|failed|interrupted|unverified)$/i.test(r.status) || S.hasUnresolvedCutOff?.(r) ||
      (/^Read-only link check\b/i.test(r.title) && !isVerifiedLinkCheck(r, phoneRequests));
  }

  function phoneRequestHtml(request, subject) {
    if (!request || sessSelectMode) return '';
    return request.items.map(it => {
      const review = canReviewOnPhone(it);
      const prompt = it.kind === 'waiting' ? '' : String(it.prompt || '').slice(0, 300);
      const action = review ? `data-review-request="${S.esc(it.key)}" aria-haspopup="dialog"` : '';
      // Unsupported cards (including typed replies) use the normal session
      // click route. Only a supported, live request opens the review dialog.
      return `<div class="phone-request">
        ${prompt ? `<span class="phone-prompt" dir="auto">${S.esc(prompt)}</span>` : ''}
        <button type="button" class="phone-review-btn" ${action}
          aria-label="Review ${S.esc(it.kind)} request from ${S.esc(subject)}${review ? '' : ' in chat'}">${review ? 'Review' : 'Review in chat'}</button>
      </div>`;
    }).join('');
  }
  function phoneState(r, requests, running = phoneRunning(r)) {
    const request = requests.get(r.id);
    if (request) return request.count > 1 ? request.count + ' requests' :
      ({pc:'Answer on PC', question:'Question', approval:'Approval', permission:'Permission', waiting:'Reply needed'})[request.kind] || 'Needs you';
    const rcView = !r.archived ? getReleaseContinuityView(r) : null;
    if (rcView) return rcView.badgeText;
    if (isRowHostOffline(r) || S.isSurfaceOffline?.()) return 'Offline';
    if (S.hasModernTitleMeta?.(r)) {
      const derived = S.deriveSessionActivity?.(r);
      if (derived?.text) {
        if (S.isPhoneHome() && (derived.text === 'Failed' || derived.text === 'Interrupted') && r.unread) {
          return derived.text + ' · Unread';
        }
        return derived.text;
      }
      if (r.unread) return 'Unread';
      if (r.status === 'completed' || r.status === 'done') return 'Done';
      return 'Idle';
    }
    if (running || (!isReleaseContinuityDisplacingRunning(r) && r.status === 'working')) return 'Running';
    if (S.isPhoneHome() && /^(failed|error|interrupted)$/i.test(r.status)) {
      const outcome = String(r.status).toLowerCase() === 'interrupted' ? 'Interrupted' : 'Failed';
      return outcome + (r.unread ? ' · Unread' : '');
    }
    if (r.unread) return 'Unread';
    if (r.status === 'completed') return 'Done';
    const fallbackStatus = String(r.statusLabel || r.status || '').trim();
    return fallbackStatus && S.cleanSafeSessionTitle
      ? S.cleanSafeSessionTitle(fallbackStatus, '')
      : fallbackStatus;
  }

  // The Hub may shorten a generated link mid-UUID. Only unwrap this known
  // whole-title envelope. Keep the original for search, rename and export.
  function phoneSessionTitle(row) {
    if (!row || typeof row !== 'object') return 'Untitled Session';
    if (S.hasModernTitleMeta?.(row) || S.isRowTitleLocked?.(row) || row.titleSource === 'generated') {
      return S.getCanonicalSessionTitle ? S.getCanonicalSessionTitle(row, 'Untitled Session') : (row.customTitle || row.title || 'Untitled Session');
    }
    const raw = row.customTitle || row.title || 'Untitled Session';
    if (row.customTitle || row.titleSource === 'user') {
      return S.cleanSafeSessionTitle ? S.cleanSafeSessionTitle(raw, 'Untitled Session') : raw;
    }
    const attachment = /\s*\[Attached Files saved on workstation\]:\s*-/i.exec(raw);
    if (S.isPhoneHome() && attachment) {
      const head = raw.slice(0, attachment.index).trim();
      return (S.cleanSafeSessionTitle ? S.cleanSafeSessionTitle(head, '') : head) || 'Attached files';
    }
    if (S.isPhoneHome() && /^Read-only link check\. Verify you can read the current workspace\./i.test(raw)) return 'Read-only link check';
    const match = /^Context:\s*\[(?:Plan:\s*)?([^\]\n]+)\]\(conversation:\/\/(.+)$/i.exec(raw);
    if (!match || !match[1].trim()) {
      return S.cleanSafeSessionTitle ? S.cleanSafeSessionTitle(raw, 'Untitled Session') : raw;
    }
    const subject = match[1].trim();
    const target = match[2];
    // The 120-character preview can cut off even the first UUID component.
    if (/^[a-f0-9]{7,8}[-a-f0-9]*(?:…|\.{3})$/i.test(target)) {
      return S.cleanSafeSessionTitle ? S.cleanSafeSessionTitle(subject, 'Untitled Session') : subject;
    }
    const complete = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\)(?:\s+(.+))?$/i.exec(target);
    if (!complete) {
      return S.cleanSafeSessionTitle ? S.cleanSafeSessionTitle(raw, 'Untitled Session') : raw;
    }
    const joined = complete[1] ? subject + ' · ' + complete[1] : subject;
    return S.cleanSafeSessionTitle ? S.cleanSafeSessionTitle(joined, 'Untitled Session') : joined;
  }

  // Resolve collisions once per filtered list, including rows split across groups.
  function phoneTitleHints(rows) {
    const titles = new Map();
    const hints = new Map();
    for (const row of rows) {
      const key = phoneSessionTitle(row).trim().replace(/\s+/g, ' ').toLowerCase();
      if (!titles.has(key)) titles.set(key, []);
      titles.get(key).push(row);
    }
    for (const matches of titles.values()) {
      if (matches.length < 2) continue;
      const folders = matches.map(r => r.folder || '');
      const hosts = matches.map(r => r.deviceName || S.fleetDevicesMap.get(r.deviceId)?.name || r.deviceId || '');
      const unique = values => values.every(Boolean) && new Set(values).size === matches.length;
      const providers = matches.map(r => S.providerLabel(S.providerOfFeature(r.provider, 'provider_ui_label')));
      const labels = unique(folders) ? folders : unique(hosts) ? hosts : unique(providers) ? providers :
        matches.map((_, i) => [folders[i], hosts[i]].filter(Boolean).join(' · '));
      const counts = new Map();
      for (const label of labels) counts.set(label, (counts.get(label) || 0) + 1);
      const suffixes = matches.map(r => String(r.id).slice(-4));
      const distinct = unique(suffixes);
      const ranks = distinct ? null : new Map(matches.map(r => r.id).sort().map((id, i) => [id, i + 1]));
      matches.forEach((r, i) => {
        const hint = counts.get(labels[i]) > 1 ? '#' + (distinct ? suffixes[i] : ranks.get(r.id)) : labels[i];
        hints.set(r.id, hint);
      });
    }
    return hints;
  }

  function renderSessionCardHtml(r, subMeta = null, titleHint = '') {
    if (subMeta?.missingParent) return S.missingParentHtml(r, subMeta);
    const phone = S.isPhoneHome();
    if (r.isLinkedDraft || r.id === '__new__') {
      const provKeyDraft = S.providerOfFeature(r.provider, 'provider_ui_label');
      const provLabel = S.providerLabel(provKeyDraft);
      const isSubCardDraft = subMeta ? Boolean(subMeta.isSubRow) : true;
      return `
      <div class="session-card${isSubCardDraft ? ' is-sub-card' : ''} is-linked-draft" data-session-id="__new__" data-session-prov="${provKeyDraft}">
        <div class="sess-main-row">
          <div class="sess-left">
            <span class="sess-status-dot open" aria-label="draft"></span>
            ${phone ? '' : `<span class="prov-glyph">${S.PROVIDER_ICONS[provKeyDraft]}</span>`}
            <div class="sess-title-row">
              <span class="ide-draft-mark" role="img" aria-label="Unsent draft" data-micro-tip="Unsent draft">${S.UI_ICONS.pencil}</span>
              <span class="sess-title">${S.esc(r.title || 'New linked session')}</span>
              ${
                subMeta?.orphanParentTitle
                  ? `<span class="ide-orphan-parent-pill">↳ ${S.esc(subMeta.orphanParentTitle)}</span>`
                  : ''
              }
            </div>
          </div>
          <div class="sess-right">
            ${phone
              ? `<button type="button" class="sess-icon-btn sess-more-btn" data-phone-draft-menu aria-haspopup="dialog" aria-label="Linked draft actions">${S.UI_ICONS.more}</button>`
              : `<button type="button" class="sess-icon-btn sess-close-tab-btn" data-close-editor-tab="__new__" aria-label="Close linked draft">${S.UI_ICONS.close}</button>`}
          </div>
        </div>
        <div class="sess-sub-row tabular">
          <span class="sess-meta-text">${phone ? '' : `<span class="sess-meta-item">${S.esc(provLabel)}</span>`}<span class="sess-meta-item${phone ? ' phone-state' : ''}">Unsent linked draft</span></span>
        </div>
      </div>
    `;
    }
    const {
      provKey,
      grpObj,
      td,
      displayModel,
      ranOnNorm,
      ranOnModelLabel,
      nextModelLabel,
      safeUsed,
      limTok,
      ctxPct,
      devEntry,
      devLabel
    } = resolveSessionCardSummary(r);
    const showNeonCardPill = S.shouldShowSessionNeonPill(r, provKey);
    const statusCls = sessionCardStatusClass(r);
    const isOpenTabCard = Boolean(r.id && S.isSessionOpenTab(r));
    const { runningTasks: sessBgRunningTasks, runningCount: sessBgRunning } =
      getSessionBackgroundTasks(r, td);
    // A live command gone silent turns the pill amber and names that command (getLongestBgSilence).
    const sessBgSilence = sessBgRunning > 0 ? getLongestBgSilence(sessBgRunningTasks) : null;
    const sessBgLead = sessBgSilence?.task || sessBgRunningTasks[0];
    const safeBgSummary =
      sessBgLead?.summary && S.redactSessionTitleSecrets
        ? S.redactSessionTitleSecrets(sessBgLead.summary)
        : sessBgLead?.summary || '';
    const bgPillHtml =
      sessBgRunning > 0
        ? `<button type="button" class="sess-bgtask-pill tabular is-running${sessBgSilence ? ' is-silent' : ''}" data-open-bgtasks="${S.esc(r.id || '')}" data-session-prov="${provKey}" aria-label="${sessBgSilence ? `Inspect running background tasks, one silent for ${S.esc(sessBgSilence.age)}` : 'Inspect running background tasks'}">${getBgKindSvg(sessBgLead?.kind || 'task')}<span class="sess-bgtask-pill-txt">${sessBgRunning} live${sessBgSilence ? ` · silent ${silentAgeHtml(sessBgSilence)}` : ''}${safeBgSummary && (!phone || safeBgSummary !== (S.getCanonicalSessionTitle ? S.getCanonicalSessionTitle(r, '') : r.title)) ? ` · ${S.esc(safeBgSummary)}` : ''}</span></button>`
        : '';
    const fleetCount = phone ? 0 : typeof S.getUnifiedFleetDevices === 'function'
      ? S.getUnifiedFleetDevices().length
      : S.fleetDevicesMap.size;
    const showHostOnCard = Boolean(
      devLabel &&
      fleetCount > 1 &&
      (!S.prefs.selectedDeviceFilter || S.prefs.selectedDeviceFilter === 'all')
    );
    const devBadgeHtml = showHostOnCard
      ? `<span class="sess-device-badge ${devEntry?.online ? 'is-online' : ''}" aria-label="Host machine: ${S.esc(devLabel)}">${devEntry?.online ? '●' : '◐'} ${S.esc(devLabel)}</span>`
      : '';
    const isPinnedCard = S.isRowPinned(r);
    const rcView = !r.archived ? getReleaseContinuityView(r) : null;
    const rcDisplaces = Boolean(rcView && isReleaseContinuityDisplacingRunning(r, td));
    const relMark = !r.archived && !rcView && typeof S.getSessionReleaseMark === 'function' ? S.getSessionReleaseMark(r) : null;
    const isSubCard = Boolean(subMeta?.isSubRow);
    const subCount = subMeta?.forceVisible ? 0 : Number(subMeta?.subCount || 0);
    const subCollapsed = Boolean(subMeta?.subCollapsed);
    const waitingWorkers = subMeta?.subInput || 0;
    const toggleVerb = subCollapsed ? 'Show' : 'Hide';
    const workerLabel = phone && subCount
      ? `${toggleVerb} ${subCount} worker${subCount === 1 ? '' : 's'} of ${phoneSessionTitle(r)}${waitingWorkers ? ', ' + waitingWorkers + ' waiting' : ''}`
      : `${toggleVerb} ${subCount} linked sessions`;
    const subToggleHtml =
      subCount > 0
        ? `<button type="button" class="sess-sub-toggle tabular${subCollapsed ? ' is-collapsed' : ''}"
            data-sub-toggle="${S.esc(r.id || '')}" aria-expanded="${!subCollapsed}" ${phone ? `data-workers="${subCount}"` : ''}
            aria-label="${S.esc(workerLabel)}"><span>${subCollapsed ? '▸' : '▾'} ${subCount}</span></button>`
        : '';
    // (Never for a session THEO cannot send to: a Codex turn running in a terminal is stopped there.)
    const isRunningOrLimit =
      !rcDisplaces &&
      !S.isReadOnlySessionRecord(r) &&
      (r.status === 'working' ||
        r.dot === 'running' ||
        sessBgRunning > 0 ||
        (r.bgTask?.state === 'running' &&
          !isExpiredOneShotBgTimer(r.bgTask) &&
          (!Array.isArray(r.bgTasks) || r.bgTasks.length === 0)));
    const stopBtnHtml = phone ? '' : isRunningOrLimit
      ? `<button type="button" class="sess-act-btn stop-btn" data-sess-act="stop" data-id="${S.esc(r.id || '')}" aria-label="Stop / interrupt running session">■ Stop</button>`
      : typeof S.isLimitPausedRow === 'function' && S.isLimitPausedRow(r)
        ? `<button type="button" class="sess-act-btn stop-btn" data-sess-act="stop" data-id="${S.esc(r.id)}" aria-label="${S.esc(S.LIMIT_STOP_TIP || 'Stop: cancel the automatic resume')}">■ Stop</button>`
        : '';
    const nonDefaultBranch =
      r.branch && !/^(main|master)$/i.test(String(r.branch).trim()) ? String(r.branch).trim() : '';
    const ctxToneCls = ctxPct >= 90 ? ' is-crit' : ctxPct >= 75 ? ' is-warn' : '';
    const ctxMetricHtml = !phone && safeUsed > 0
      ? `<span class="sess-meta-item sess-ctx-metric tabular${ctxToneCls}" aria-label="Context window usage"><span class="sess-ctx-ratio">${S.fmtCompact(safeUsed)} / ${S.fmtCompact(limTok)} · </span>${ctxPct}%</span>`
      : '';
    const ageStr =
      typeof S.shortSidebarAge === 'function'
        ? S.shortSidebarAge(S.getRowLastWorkedMs(r))
        : S.timeAgo(S.getRowLastWorkedMs(r));
    const modernMeta = Boolean(S.hasModernTitleMeta?.(r));
    const compactRows = Boolean(S.isCompactRowsEnabled?.());
    const isLocked = Boolean(S.isRowTitleLocked?.(r));
    const derivedAct = modernMeta ? S.deriveSessionActivity?.(r) : null;
    const request = phone && phoneRequests.get(r.id);
    const activity = modernMeta
      ? phone && !request && !rcDisplaces && derivedAct?.kind === 'working'
        ? derivedAct.text
        : ''
      : phone && !request && !rcDisplaces && r.status === 'working' && !isRowHostOffline(r) &&
        !S.isSurfaceOffline() && /^(?:running |browser |retry|reading |editing |writing |searching |testing |building |deploying )/i.test(String(r.statusLabel || '').trim()) &&
        String(r.statusLabel || '').trim().slice(0, 60);
    const wait = activityBadge(r, true) + waitWatchHtml(r);
    // One status per row, the most useful one (Wave 4): a request leads (phoneState), then a prompt that did not
    // go out or is still on this device, then live activity, then an unsent draft, then the routine state.
    const delivery = phone && !request ? S.deliverySummary?.(r.id) : null;
    const pendingState = delivery?.stage === 'attention' ? delivery.label
      : delivery?.stage === 'saved' ? 'Queued on this phone' : '';
    const draftState = phone && !request && r.id && S.sessionHasComposerDraft?.(r.id) ? 'Draft' : '';
    const routineState = phone && (modernMeta
      ? isRowHostOffline(r) || S.isSurfaceOffline()
        ? 'Offline'
        : request
          ? phoneState(r, phoneRequests, false)
          : derivedAct?.text
            ? derivedAct.text
            : r.unread
              ? 'Unread'
              : 'Idle'
      : phoneState(r, phoneRequests, !rcDisplaces && (sessBgRunning > 0 || S.isSessionActivelyRunning?.(r.id))));
    const state = phone && (pendingState || activity ||
      (draftState && !/^(running|offline)$/i.test(String(routineState || '')) && !request && !rcView ? draftState : routineState) || 'Idle');
    const subject = modernMeta || isLocked || r.titleSource === 'generated'
      ? S.getCanonicalSessionTitle(r, 'Untitled Session')
      : phone
        ? isVerifiedLinkCheck(r, phoneRequests)
          ? 'Workspace link check'
          : phoneSessionTitle(r)
        : S.cleanSafeSessionTitle
          ? S.cleanSafeSessionTitle(r.title, 'Untitled Session')
          : r.title || 'Untitled Session';
    const parent = subMeta?.parentTitle || subMeta?.orphanParentTitle;
    const context = [titleHint, r.folder && !titleHint?.includes(r.folder) && r.folder,
      parent ? 'Linked to ' + parent : isSubCard && 'Linked'].filter(Boolean).join(' · ');
    const rcPhoneMeta = phone && !request && !pendingState && rcView ? S.esc(`${rcView.verifiedText} · ${rcView.nextText}`) : '';
    const statusText = rcPhoneMeta || (context && !subMeta?.inheritedSection && /^(idle|done|completed)$/i.test(state) ? '' : S.esc(state || ''));
    const tone = !request && !pendingState && !wait && !rcPhoneMeta &&
      (state === 'Unread' ? 'unread' : activity || state === 'Running' || (modernMeta && derivedAct?.kind === 'working') ? 'running' : '');
    const statusLabel = tone ? '<strong class="phone-' + tone + '-label">' + statusText + '</strong>' : statusText;
    const phoneMeta = phone && (rcPhoneMeta
      ? [rcPhoneMeta, wait && !request ? wait : '', context && S.esc(context)]
      : [wait && !request ? wait : statusLabel, context && S.esc(context)]
    ).filter(Boolean).join(' · ');
    const ageHtml = ageStr ? `<span class="sess-meta-item sess-age">${S.esc(ageStr)}</span>` : '';
    const desktopModernActHtml =
      !phone && modernMeta && !compactRows && derivedAct?.text
        ? `<span class="sess-meta-item sess-modern-act is-${S.esc(derivedAct.kind || 'working')}">${S.esc(derivedAct.text)}</span>`
        : '';
    const metaItems = phone ? [
      `<span class="sess-meta-item phone-state${request ? ' is-request' : ''}${delivery?.stage === 'attention' || (modernMeta && derivedAct?.kind === 'error') ? ' is-attention' : ''}">${phoneMeta}</span>`
    ] : [
      desktopModernActHtml,
      r.folder ? `<span class="sess-meta-item">${S.esc(r.folder)}</span>` : '',
      nonDefaultBranch ? `<span class="sess-meta-item">⎇ ${S.esc(nonDefaultBranch)}</span>` : '',
      displayModel ? `<span class="sess-meta-item">${S.esc(displayModel)}</span>` : '',
      ctxMetricHtml,
      ageHtml
    ].filter(Boolean);
    const metaTextHtml = metaItems.length ? `<span class="sess-meta-text">${metaItems.join('')}</span>` : '';
    const searchInChatPillHtml = (() => {
      const qCur = (S.$('sess-search-input')?.value || '').trim().toLowerCase();
      const hit =
        qCur.length >= 3 &&
        String(S.transcriptSearchState?.query || '').trim().toLowerCase() === qCur
          ? S.transcriptSearchState?.hitBySessionId?.get?.(r.id)
          : null;
      return hit && hit.matchCount > 0
        ? `<button type="button" class="search-in-chat-pill tabular" data-open-search-hit="${S.esc(r.id)}">${hit.matchCount} in chat</button>`
        : '';
    })();
    const exceptionPillsHtml = [
      !phone || request ? wait : '',
      devBadgeHtml,
      !phone && grpObj ? `<span class="tag-pill sess-group-pill">${S.esc(grpObj.name)}</span>` : '',
      !r.archived && typeof S.renderLimitPillHtml === 'function' ? S.renderLimitPillHtml(r) : '',
      !r.archived && typeof S.renderCutOffPillHtml === 'function' ? S.renderCutOffPillHtml(r) : '',
      rcView
        ? renderReleaseContinuityPillHtml(rcView)
        : relMark
          ? S.renderReleasePillHtml(relMark.cardText ? { ...relMark, text: relMark.cardText } : relMark)
          : '',
      !phone && S.isClaudeDesktopRow(r) ? `<span class="session-origin-pill">Desktop</span>` : '',
      !phone && !r.archived && typeof S.renderAccountPillHtml === 'function' ? S.renderAccountPillHtml(S.getSessionAccountMark?.(r)) : '',
      !phone && ranOnModelLabel
        ? `<span class="tag-pill sess-ran-model" data-micro-tip="Replies recorded as ${S.esc(ranOnNorm)}" aria-label="Replies ran on ${S.esc(ranOnNorm)}">Ran on: ${S.esc(ranOnModelLabel)}</span>`
        : '',
      !phone && nextModelLabel
        ? `<span class="tag-pill sess-next-model" data-micro-tip="Your next message here runs on ${S.esc(nextModelLabel)}" aria-label="Next message runs on ${S.esc(nextModelLabel)}">Next: ${S.esc(nextModelLabel)}</span>`
        : '',
      showNeonCardPill && r.id
        ? `<button type="button" class="session-neon-pill" data-switch-neon-carbon="${S.esc(r.id)}" data-micro-tip="Switch session from Neon to Carbon" aria-label="Neon model active — switch to Carbon">Neon</button>`
        : '',
      bgPillHtml,
      phone && subCount && waitingWorkers ? `<span class="phone-worker-wait">${waitingWorkers} waiting</span>` : '',
      subToggleHtml
    ].filter(Boolean).join('');
    const isSelectedCard = Boolean(sessSelectMode && r.id && sessSelectedIds.has(r.id));
    const selectCheckHtml =
      sessSelectMode && r.id
        ? `<span class="sess-select-check${isSelectedCard ? ' is-checked' : ''}" data-sess-select-check="1" role="checkbox" aria-checked="${isSelectedCard ? 'true' : 'false'}" aria-label="Select ${S.esc(subject || 'session')}">${S.UI_ICONS.check}</span>`
        : '';
    const srTitleAttr =
      (modernMeta || compactRows || isLocked) && S.buildSessionAccessibleLabel
        ? ` aria-label="${S.esc(S.buildSessionAccessibleLabel(r, provKey, derivedAct || S.deriveSessionActivity?.(r), ageStr))}"`
        : '';
    return `
      <div class="session-card ${statusCls}${isPinnedCard ? ' is-pinned' : ''}${isSubCard ? ' is-sub-card' : ''}${isSelectedCard ? ' is-selected' : ''}${modernMeta ? ' has-modern-title' : ''}${compactRows ? ' is-compact-card' : ''}${isLocked ? ' is-title-locked' : ''}" data-session-id="${S.esc(r.id || '')}" data-session-prov="${provKey}"${isOpenTabCard ? ' data-open-tab="1"' : ''}${sessSelectMode && r.id ? ` aria-selected="${isSelectedCard ? 'true' : 'false'}"` : ''}${phone && keepPhoneRow(r) ? ' data-keep-visible' : ''}>
        <div class="sess-main-row">
          <div class="sess-left">
            ${selectCheckHtml}
            <span class="sess-status-dot ${sessionCardDotClass(r, statusCls, isOpenTabCard)}" aria-label="${S.esc(r.status || 'idle')}"></span>
            ${phone ? '' : `<span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>`}
            <div class="sess-title-row">
              ${isPinnedCard ? `<span class="sess-pin-glyph" aria-label="Pinned chat">${S.PIN_FILLED_SVG}</span>` : ''}
              ${isLocked && (modernMeta || r.titleLocked) ? `<span class="sess-lock-glyph" aria-hidden="true" data-micro-tip="Manual title locked">${S.UI_ICONS.lock || ''}</span>` : ''}
              ${r.id && S.sessionHasComposerDraft?.(r.id) ? `<span class="ide-draft-mark" role="img" aria-label="Unsent draft" data-micro-tip="Unsent draft">${S.UI_ICONS.pencil}</span>` : ''}
              <span class="sess-title" dir="auto"${phone ? ` role="button" tabindex="0"${srTitleAttr}` : srTitleAttr}>${S.esc(subject)}</span>
              ${
                !phone && subMeta?.orphanParentTitle
                  ? `<span class="ide-orphan-parent-pill">↳ ${S.esc(subMeta.orphanParentTitle)}</span>`
                  : ''
              }
              ${searchInChatPillHtml}
            </div>
          </div>
          <div class="sess-right">
            ${phone ? ageHtml : stopBtnHtml}
            ${
              !phone && !r.archived && isOpenTabCard
                ? `<button type="button" class="sess-icon-btn sess-close-tab-btn" data-close-editor-tab="${S.esc(r.id)}" aria-label="Close session tab">${S.UI_ICONS.close}</button>`
                : ''
            }
            ${
              !phone && r.archived && r.id
                ? `<button type="button" class="sess-act-btn sess-restore-btn" data-sess-act="archive" data-id="${S.esc(r.id)}" data-val="false">Move to recent</button>`
                : ''
            }
            ${
              r.id
                ? `<button type="button" class="sess-icon-btn sess-more-btn" data-sess-ctx-menu="${S.esc(r.id)}" ${phone ? `aria-haspopup="dialog" aria-label="Actions for ${S.esc([subject, titleHint].filter(Boolean).join(', '))}"` : 'aria-label="Session actions"'}>${S.UI_ICONS.more}</button>`
                : ''
            }
          </div>
        </div>
        <div class="sess-sub-row tabular">
          ${metaTextHtml}
          ${exceptionPillsHtml}
        </div>
        ${phoneRequestHtml(request, subject)}
      </div>
    `;
  }

  function isSessionGroupCollapsed(groupId, defaultCollapsed = false) {
    if (
      S.prefs.collapsedSessionGroups &&
      typeof S.prefs.collapsedSessionGroups === 'object' &&
      groupId in S.prefs.collapsedSessionGroups
    ) {
      return Boolean(S.prefs.collapsedSessionGroups[groupId]);
    }
    return Boolean(defaultCollapsed);
  }

  const expandedCheckGroups = new Set();

  function renderPhoneFocus(items, titleHints, linkedDraftRow, includeOrphanLinkedDraft, runningIds) {
    const resume = r => r.id === S.prefs.selectedThreadId || r.id === '__new__' ||
      S.sessionHasComposerDraft?.(r.id) || ['attention', 'saved'].includes(S.deliverySummary?.(r.id)?.stage);
    const org = S.organizeSectionRowsOneLevel(items, {
      linkedDraftRow, includeOrphanLinkedDraft, requests: phoneRequests,
      keepVisible: r => keepPhoneRow(r) || resume(r) || runningIds.has(r.id) || r.unread || S.isRowPinned(r)
    });
    const sections = new Map(['Needs you', 'Pick up again', 'Pinned', 'Running', 'Check status', 'Unread', 'Recent']
      .map(name => [name, {cards: [], count: 0}]));
    const family = new Map();
    for (const row of org.rows) {
      const meta = org.metaById.get(row.id);
      const own = phoneRequests.has(row.id) ? 'Needs you' :
        S.isRowPinned(row) ? 'Pinned' : resume(row) ? 'Pick up again' :
        runningIds.has(row.id) ? 'Running' : keepPhoneRow(row) || isRowHostOffline(row) ? 'Check status' :
        S.isUnreadConversation(row) ? 'Unread' : '';
      // Keep routine workers beside their parent without counting a finished
      // worker as running, pinned or unread when its family expands.
      const section = own || family.get(meta?.parentId) || 'Recent';
      if (section !== 'Needs you') family.set(row.id, section);
      const group = sections.get(section);
      const inherited = !own && section !== 'Recent';
      if (!inherited) group.count++;
      group.cards.push(renderSessionCardHtml(row, inherited ? {...meta, inheritedSection: true} : meta, titleHints.get(row.id)));
    }
    return Array.from(sections, ([name, {cards, count}]) => cards.length
      ? `<section class="phone-focus-section"><h2>${name} <span class="tabular">${count}</span></h2>${cards.join('')}</section>`
      : '').join('');
  }

  function renderSessionGroupSectionHtml({
    id,
    name,
    titleHints,
    color = 'brass',
    items = [],
    isCollapsed = false,
    isCustomGroup = false,
    canMoveUp = false,
    canMoveDown = false,
    archivableIds = [],
    forceExpandSubs = false,
    linkedDraftRow = null,
    includeOrphanLinkedDraft = false
  }) {
    const phone = S.isPhoneHome();
    const org = typeof S.organizeSectionRowsOneLevel === 'function'
      ? S.organizeSectionRowsOneLevel(items, { forceExpand: forceExpandSubs, linkedDraftRow, includeOrphanLinkedDraft,
          keepVisible: phone ? keepPhoneRow : null, requests: phone ? phoneRequests : null })
      : { rows: items, metaById: null };
    let bodyHtml = '';
    if (org.rows.length) {
      const renderRow = r => renderSessionCardHtml(r, org.metaById?.get(r.id), titleHints?.get(r.id));
      // Keep pinned work, whole families and pending actions at their usual positions.
      // Filtering and direct queries use the flat list and never fold a matching row.
      const passed = phone && !S.isSessionSelectMode?.() && id !== 'recent:pinned'
        ? org.rows.filter(r => {
            const meta = org.metaById?.get(r.id);
            return !r.pinned && !r.draft && !meta?.subCount && !meta?.isSubRow && !meta?.missingParent &&
              isVerifiedLinkCheck(r, phoneRequests);
          })
        : [];
      if (passed.length < 2) bodyHtml = org.rows.map(renderRow).join('');
      else {
        const checks = new Set(passed);
        bodyHtml = org.rows.filter(r => !checks.has(r)).map(renderRow).join('') +
          '<details class="sess-passed-checks" data-check-group="' + S.esc(id) + '"' +
          (expandedCheckGroups.has(id) ? ' open' : '') + '><summary>' + passed.length +
          ' link checks passed <span>Show all</span><span>Hide</span></summary>' +
          passed.map(renderRow).join('') + '</details>';
      }
    } else {
      bodyHtml = `<div class="meta-timestamp" style="padding:8px 10px">No sessions in <strong>${S.esc(name)}</strong> yet. Open <strong>⋯</strong> on any session to move it here.</div>`;
    }

    const moveUpBtnHtml = !phone && canMoveUp
      ? `<button type="button" class="group-act-btn group-move-btn" data-group-act="move-up" data-group-id="${S.esc(id)}" data-micro-tip="Move group up" aria-label="Move ${S.esc(name)} up">${S.UI_ICONS.arrowUp}</button>`
      : '';
    const moveDownBtnHtml = !phone && canMoveDown
      ? `<button type="button" class="group-act-btn group-move-btn" data-group-act="move-down" data-group-id="${S.esc(id)}" data-micro-tip="Move group down" aria-label="Move ${S.esc(name)} down">${S.UI_ICONS.arrowDown}</button>`
      : '';
    const actionsHtml = phone
      ? `<button type="button" class="group-act-btn" data-phone-group-menu="${S.esc(id)}"
          ${isCustomGroup ? 'data-custom-group' : ''} ${canMoveUp ? 'data-move-up' : ''} ${canMoveDown ? 'data-move-down' : ''}
          ${archivableIds.length ? `data-archive-ids="${S.esc(archivableIds.join(','))}"` : ''}
          aria-haspopup="dialog" aria-label="Actions for ${S.esc(name)}">${S.UI_ICONS.more}</button>`
      : isCustomGroup
      ? `
        ${moveUpBtnHtml}
        ${moveDownBtnHtml}
        <button type="button" class="group-act-btn" data-group-act="new-in-group" data-group-id="${S.esc(id)}" data-micro-tip="Start new session in group" aria-label="Start new session">+ New</button>
        <button type="button" class="group-act-btn" data-group-act="rename" data-group-id="${S.esc(id)}" data-group-name="${S.esc(name)}" data-micro-tip="Rename group" aria-label="Rename group">✎</button>
        <button type="button" class="group-act-btn" data-group-act="delete" data-group-id="${S.esc(id)}" data-group-name="${S.esc(name)}" data-micro-tip="Delete group" aria-label="Delete group">✕</button>
      `
      : archivableIds.length > 0
        ? `<button type="button" class="group-act-btn" data-group-act="archive-closed" data-archive-ids="${S.esc(archivableIds.join(','))}" data-micro-tip="Move ${archivableIds.length} closed idle sessions to history" aria-label="Move ${archivableIds.length} closed idle sessions to history">Move to history (${archivableIds.length})</button>`
        : '';

    const workBadgeHtml = S.renderCollapsedGroupWorkingBadgeHtml(
      items,
      isCollapsed,
      'group-work-badge',
      'group-work-dot',
      id
    );
    const inputBadgeHtml = S.renderCollapsedGroupInputBadgeHtml?.(
      items,
      isCollapsed,
      'group-input-badge',
      id
    ) || '';
    const unreadBadgeHtml = S.renderCollapsedGroupUnreadBadgeHtml(
      items,
      isCollapsed,
      'group-unread-badge',
      'group-unread-dot',
      id
    );
    const draftBadgeHtml = S.renderCollapsedGroupDraftBadgeHtml
      ? S.renderCollapsedGroupDraftBadgeHtml(items, isCollapsed, 'group-draft-badge', id)
      : '';
    const pinBadgeHtml = S.renderCollapsedGroupPinBadgeHtml(items, isCollapsed, 'group-pin-badge');

    return `
      <div class="session-group-block ${isCollapsed ? 'collapsed' : ''}" data-session-group="${S.esc(id)}">
        <div class="session-group-header">
          <button type="button" class="session-group-toggle" data-group-act="toggle" data-group-id="${S.esc(id)}" aria-expanded="${!isCollapsed}">
            <svg class="group-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>
            <span class="group-color-dot ${S.esc(color)}"></span>
            <span class="group-title">${S.esc(name)}</span>
            ${workBadgeHtml}${inputBadgeHtml}${unreadBadgeHtml}${draftBadgeHtml}${pinBadgeHtml}<span class="group-count-pill tabular">${items.length}</span>
          </button>
          <div class="session-group-actions">
            ${actionsHtml}
          </div>
        </div>
        <div class="session-group-body">
          ${bodyHtml}
        </div>
      </div>
    `;
  }

  // Keep the list steady when Close Tab dismisses the phone sheet. Open tabs sort first, so the
  // just-closed row would otherwise move under the next tap. Its tab state changes immediately.
  const PHONE_CLOSE_HOLD_MS = 1500;
  const phoneCloseHeldIds = new Set();
  let phoneCloseHoldTimer = 0;
  let phoneCloseHoldPressHooked = false;

  // Called before the tab closes: the priority set it holds (getPrioritySessionIds) still has that card.
  function holdSessionCardOrder() {
    for (const id of S.getPrioritySessionIds()) phoneCloseHeldIds.add(id);
    restartSessionCardHold();
    if (!phoneCloseHoldPressHooked) {
      phoneCloseHoldPressHooked = true;
      // Red-team round 2: any press in the list while the order is held (Pin, the start of a scroll) restarts the wait,
      // so the release never lands while the owner is still working the list.
      document.addEventListener(
        'pointerdown',
        (e) => {
          if (phoneCloseHeldIds.size && e.target?.closest?.('#sessions-full-list')) restartSessionCardHold();
        },
        true
      );
    }
  }

  function restartSessionCardHold() {
    clearTimeout(phoneCloseHoldTimer);
    phoneCloseHoldTimer = setTimeout(releaseSessionCardOrder, PHONE_CLOSE_HOLD_MS);
  }

  function releaseSessionCardOrder() {
    const list = S.$('sessions-full-list');
    if (list && S.domPatch?.isPointerHeldWithin?.(list)) {
      phoneCloseHoldTimer = setTimeout(releaseSessionCardOrder, 300);
      return;
    }
    phoneCloseHoldTimer = 0;
    if (!phoneCloseHeldIds.size) return;
    phoneCloseHeldIds.clear();
    renderSessionsView();
  }

  // While held, the held set alone: a tab opened meanwhile must not lift its card under the finger either (red-team
  // round 2; closing the last tab opened the first session never closed here until removeEditorTabIds stopped it).
  function getSessionCardPriorityIds() {
    return phoneCloseHeldIds.size ? new Set(phoneCloseHeldIds) : S.getPrioritySessionIds();
  }

  // VIEW 2: Render Sessions List
  function renderSessionsView() {
    const list = S.$('sessions-full-list');
    if (phoneTapTimer && S.isPhoneHome()) {
      phoneListDirty = true;
      return;
    }
    if (S.isPhoneHome() && S.domPatch?.isPointerHeldWithin(list)) {
      S.domPatch.runWhenPointerFree(list, 'phone-sessions', renderSessionsView);
      return;
    }
    S.domPatch?.cancelDeferred('phone-sessions');
    // Leaving a chat for this list marks an unread session read before its card is drawn (js/sidebar.js).
    S.syncLeftSessionRead?.();
    try {
      syncProviderNewSessionButtons();
    } catch (err) {
      console.warn('[THEO] Provider button sync error:', err?.message || err);
    }
    if (S.prefs.activeTab !== 'sessions') return;
    return S.runViewBoundary('sessions', 'Sessions', { elId: 'sessions-full-list', mode: 'replace' }, () => {
    const container = S.$('sessions-full-list');
    if (!container) return;
    const hideDesktop = S.isClaudeDesktopHidden();
    const historyQuery = (S.$('sess-search-input')?.value || '').trim().toLowerCase();
    const phone = S.isPhoneHome();
    const project = phone ? S.$('phone-project') : null;
    if (phone) {
      phoneRequests = collectPhoneRequests();
      document.querySelectorAll('[data-phone-status]').forEach(btn =>
        btn.setAttribute('aria-pressed', String(btn.dataset.phoneStatus === S.prefs.sessStatus)));
      if (S.prefs.sessStatus === 'working') renderPulseBgTasksSection();
      const jobs = S.$('phone-jobs');
      jobs.hidden = S.prefs.sessStatus !== 'working' || S.$('pulse-bgtasks-section').hidden;
      if (!jobs.hidden) S.$('phone-job-count').textContent = S.$('pulse-bgtasks-count-pill').textContent;
    }
    const seen = phone ? new Set() : null;
    const available = S.withLinkedGroups(S.historySource(true, historyQuery).filter(r => {
      if (!r.id || (hideDesktop && S.isClaudeDesktopRow(r)) || seen?.has(r.id)) return false;
      seen?.add(r.id);
      return true;
    }));
    const focus = phone && phoneFocus;
    if (phone) {
      const folders = Array.from(new Set(available.map(r => r.folder).filter(Boolean))).sort();
      const selected = S.prefs.phoneProject || '';
      if (selected && !folders.includes(selected)) folders.unshift(selected);
      const choices = JSON.stringify(folders);
      for (const picker of [project, S.$('phone-project-quick')]) {
        if (picker.dataset.folders !== choices) {
          picker.dataset.folders = choices;
          picker.replaceChildren(new Option('All projects',''), ...folders.map(name => new Option(name,name)));
        }
        if (picker.value !== selected) picker.value = selected;
      }
    }
    // Only live requests change the date bucket. A closed family's exceptions
    // stay in their original group without promoting history above Today.
    const dates = S.recentSections(available, Date.now(), phone ? r => phoneRequests.has(r.id) : null);
    const historyMode = S.prefs.sessStatus === 'archived';
    const recentOnly = !historyQuery && S.prefs.sessStatus === 'all' && !S.prefs.sessDraftsOnly && !S.prefs.sessActiveOnly;
    const rows = historyMode ? available.filter(r => dates.get(r.id) === 'archived').map(r => r.archived ? r : {...r, archived:true})
      : recentOnly ? available.filter(r => dates.get(r.id) !== 'archived') : available;
    const groups = Array.isArray(S.appState?.groups) ? S.appState.groups : [];
    const groupIds = new Set(groups.map((g) => g.id));
    const q = (S.$('sess-search-input')?.value || '').trim().toLowerCase();
    const qClearBtn = S.$('sess-search-clear');
    if (qClearBtn) qClearBtn.hidden = !q;
    qClearBtn?.closest('.sess-search-wrap')?.classList.toggle('has-query', Boolean(q));

    const activeTotalAll = rows.filter((r) => !r.archived).length;
    const runningIds = phone ? new Set(available.filter(phoneRunning).map(r => r.id)) : null;
    const isWorkingRow = phone ? r => runningIds.has(r.id) : r => !r.archived && !isRowHostOffline(r) && !isReleaseContinuityDisplacingRunning(r) && r.status === 'working';
    const isLiveReleaseHold = (r) => {
      if (r?.releaseContinuity != null) return true;
      const mark = S.getRawSessionReleaseMark?.(r);
      if (!mark) return false;
      if (mark.cls === 'rel-live') return false;
      return mark.cls !== 'rel-stale';
    };
    const isActiveSessRow = (r) =>
      Boolean(
        r &&
        !r.archived &&
        !r.draft &&
        (isWorkingRow(r) ||
          r.status === 'waiting' ||
          Boolean(r.pendingQuestion) ||
          Boolean(r.releaseHold) ||
          getSessionBackgroundTasks(r, S.threadsCache?.[r.id]).runningCount > 0 ||
          S.isSessionActivelyRunning?.(r.id) ||
          isLiveReleaseHold(r))
      );
    const runningNowCount = rows.filter(isWorkingRow).length;
    const sumPill = S.$('sess-header-summary-pill');
    if (sumPill) {
      const runPart = runningNowCount > 0 ? `${runningNowCount} Running · ` : '';
      const grpPart =
        groups.length > 0 ? ` · ${groups.length} Group${groups.length === 1 ? '' : 's'}` : '';
      sumPill.textContent = `${runPart}${activeTotalAll} Sessions${grpPart}`;
    }
    const sessSmartFoldOn = Boolean(S.isSmartFoldEnabled?.());
    const sessSmartFoldBtn = S.$('btn-sess-smart-fold');
    if (sessSmartFoldBtn) {
      sessSmartFoldBtn.hidden = false;
      sessSmartFoldBtn.classList.toggle('active', sessSmartFoldOn);
      sessSmartFoldBtn.setAttribute('aria-pressed', sessSmartFoldOn ? 'true' : 'false');
      sessSmartFoldBtn.dataset.microTip = sessSmartFoldOn
        ? 'Smart Fold on: showing open tab chats only'
        : 'Smart Fold: hide chats not open in a tab';
      const compactOn = Boolean(S.isCompactRowsEnabled?.());
      let sessCompactBtn = S.$('btn-sess-compact-rows');
      if (!sessCompactBtn && sessSmartFoldBtn.parentElement) {
        sessCompactBtn = document.createElement('button');
        sessCompactBtn.type = 'button';
        sessCompactBtn.id = 'btn-sess-compact-rows';
        sessCompactBtn.className = 'sess-action-btn sess-compact-rows-btn';
        sessCompactBtn.dataset.toggleCompactRows = '1';
        S.domPatch.setHtml(sessCompactBtn, `${S.UI_ICONS.compactRows || ''}<span class="sess-compact-rows-lbl">Compact rows</span>`);
        sessSmartFoldBtn.before(sessCompactBtn);
      }
      if (sessCompactBtn) {
        sessCompactBtn.classList.toggle('active', compactOn);
        sessCompactBtn.setAttribute('aria-pressed', compactOn ? 'true' : 'false');
        const cTip = compactOn ? 'Compact rows on: one-line session cards' : 'Compact rows: one-line session cards';
        sessCompactBtn.dataset.microTip = cTip;
        sessCompactBtn.setAttribute('aria-label', 'Compact session rows');
      }
    }
    S.syncHistoryBarTitleControls?.(S.$('history-phone'));

    // Sync active state & live counts on provider segmented buttons
    // Rows per provider (Codex rows since Codex Phase 4); a saved filter for a provider with no rows reads All.
    const provCounts = S.countRowsByProvider(historyMode || historyQuery ? rows : rows.filter((r) => !r.archived));
    const keptProv = S.providerScopeFor(S.prefs.sessProvider, provCounts);
    if (keptProv !== (S.prefs.sessProvider || 'all')) {
      S.prefs.sessProvider = keptProv;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    const provSegEl = S.$('sess-provider-seg');
    if (provSegEl) {
      // Shown when two providers or more have sessions; each provider's button only when it has some.
      provSegEl.hidden = S.providersWithRows(provCounts).length < 2;
    }
    document.querySelectorAll('#sess-provider-seg .seg-btn').forEach((b) => {
      const p = b.dataset.prov;
      b.classList.toggle('active', p === S.prefs.sessProvider);
      const cnt = provCounts[p] ?? 0;
      if (p === 'all') {
        b.innerHTML = `<span>All</span><span class="seg-count tabular">${cnt}</span>`;
      } else if (S.PROVIDERS.includes(p)) {
        const shortName = S.providerLabel(p).replace(/ Code$/, '');
        b.innerHTML = `<span class="prov-glyph">${S.PROVIDER_ICONS[p] || ''}</span><span>${S.esc(shortName)}</span><span class="seg-count tabular">${cnt}</span>`;
        b.hidden = cnt === 0;
      }
    });

    const provOnlyRows = rows.filter((r) => (!project?.value || r.folder === project.value) && S.rowInProviderScope(r, S.prefs.sessProvider || 'all'));
    const fleetDevices = S.getUnifiedFleetDevices();
    const devSecLbl = S.$('sess-device-sec-lbl');
    if (devSecLbl) devSecLbl.hidden = fleetDevices.length <= 1;
    const devChipsEl = S.$('sess-device-chips');
    if (devChipsEl) {
      if (fleetDevices.length <= 1) {
        devChipsEl.hidden = true;
      } else {
        devChipsEl.hidden = false;
        const allDevCnt = provOnlyRows.filter((r) => !r.archived).length;
        devChipsEl.innerHTML =
          `<button type="button" class="chip ${S.prefs.selectedDeviceFilter === 'all' ? 'active' : ''}" data-fleet-filter="all"><span class="chip-label">All Hosts</span><span class="chip-count tabular">${allDevCnt}</span></button>` +
          fleetDevices
            .map((d) => {
              const cnt = provOnlyRows.filter((r) => !r.archived && r.deviceId === d.id).length;
              return `<button type="button" class="chip ${S.prefs.selectedDeviceFilter === d.id ? 'active' : ''}" data-fleet-filter="${S.esc(d.id)}"><span class="chip-label">${d.online ? '● ' : ''}${S.esc(d.name || d.id)}</span><span class="chip-count tabular">${cnt}</span></button>`;
            })
            .join('');
      }
    }

    const provRows =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? provOnlyRows.filter((r) => !r.deviceId || r.deviceId === S.prefs.selectedDeviceFilter)
        : provOnlyRows;
    const activeChipCount = provRows.filter(isActiveSessRow).length;
    const activeCntEl = S.$('sess-active-count');
    if (activeCntEl) activeCntEl.textContent = String(activeChipCount);
    const activeToggleBtn = S.$('btn-sess-active-toggle');
    if (activeToggleBtn) {
      const activeOn = Boolean(S.prefs.sessActiveOnly);
      activeToggleBtn.classList.toggle('active', activeOn);
      activeToggleBtn.setAttribute('aria-pressed', activeOn ? 'true' : 'false');
    }
    // Drafts · N (v149): shown while a chat other than the open one holds an unsent draft, or while the filter is
    // on; N counts every chat the filter lists. The filter ends by itself with the last draft in the whole list,
    // counted across providers, hosts and hidden Desktop chats so a narrower view never switches it off for good
    // (kept while rows have not arrived yet).
    const hasDeviceFilter = Boolean(S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all');
    const devFilterVal = hasDeviceFilter ? S.prefs.selectedDeviceFilter : '';
    const linkedDraftBase = S.getLinkedNewDraftRow?.(project?.value ? rows.filter(r => r.folder === project.value) : rows) || null;
    const linkedDraftDevMatch = Boolean(
      linkedDraftBase && (!devFilterVal || !linkedDraftBase.deviceId || linkedDraftBase.deviceId === devFilterVal)
    );
    const linkedDraftInProv = Boolean(
      linkedDraftDevMatch && S.rowInProviderScope(linkedDraftBase, S.prefs.sessProvider || 'all')
    );
    const hasLinkedNewDraft = Boolean(S.sessionHasComposerDraft?.('__new__'));
    const isDraftSessRow = (r) => Boolean(r && r.id && !r.archived && S.sessionHasComposerDraft?.(r.id));
    const draftChipCount = provRows.filter(isDraftSessRow).length + (linkedDraftInProv && hasLinkedNewDraft ? 1 : 0);
    const leftBehindDraftCount =
      provRows.filter((r) => isDraftSessRow(r) && S.isLeftBehindDraft?.(r.id)).length +
      (linkedDraftInProv && hasLinkedNewDraft && S.isLeftBehindDraft?.('__new__') ? 1 : 0);
    const everyLiveSessRow = (S.appState?.rows || []).filter((r) => r && r.id && !r.archived);
    const linkedDraftAllLive = S.getLinkedNewDraftRow?.(everyLiveSessRow) || null;
    const sessDraftsAnywhere = everyLiveSessRow.some(isDraftSessRow) || Boolean(linkedDraftAllLive && hasLinkedNewDraft);
    if (S.prefs.sessDraftsOnly && everyLiveSessRow.length > 0 && !sessDraftsAnywhere) {
      S.prefs.sessDraftsOnly = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    const draftsToggleBtn = S.$('btn-sess-drafts-toggle');
    if (draftsToggleBtn) {
      const draftsOn = Boolean(S.prefs.sessDraftsOnly);
      draftsToggleBtn.hidden = !(leftBehindDraftCount > 0 || draftsOn);
      draftsToggleBtn.classList.toggle('active', draftsOn);
      draftsToggleBtn.setAttribute('aria-pressed', draftsOn ? 'true' : 'false');
      draftsToggleBtn.dataset.microTip = draftsOn
        ? 'Show all chats'
        : draftChipCount === 1
          ? 'Show the chat with an unsent draft'
          : `Show the ${draftChipCount} chats with unsent drafts`;
      const draftsCntEl = S.$('sess-drafts-count');
      if (draftsCntEl) draftsCntEl.textContent = String(draftChipCount);
    }
    const filterBtnEl = S.$('btn-sess-filter');
    if (filterBtnEl) {
      const hasStatusOrHost =
        S.prefs.sessStatus !== 'all' ||
        Boolean(S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all');
      filterBtnEl.classList.toggle('is-active', hasStatusOrHost);
    }
    const pendingSessions = phone ? phonePendingSessions(available, project.value, devFilterVal) : [];
    if (phone) {
      // Count the scope each button will open, including work outside the recent list.
      const scoped = available.filter(r => !r.archived && (!project.value || r.folder === project.value) &&
        (!devFilterVal || !r.deviceId || r.deviceId === devFilterVal) && S.rowInProviderScope(r, S.prefs.sessProvider || 'all'));
      S.$('phone-waiting').textContent = scoped.filter(r => phoneRequests.has(r.id)).length + pendingSessions.length || '';
      S.$('phone-running').textContent = scoped.filter(isWorkingRow).length || '';
      const unread = scoped.filter(S.isUnreadConversation).length;
      S.$('phone-unread-count').textContent = unread > 99 ? '99+' : unread;
      S.$('phone-unread').setAttribute('aria-label', 'Unread sessions, ' + unread);
      const filters = [
        project.value, S.prefs.sessProvider !== 'all' && S.providerLabel(S.prefs.sessProvider),
        devFilterVal && (fleetDevices.find(d => d.id === devFilterVal)?.name || 'Host'),
        S.prefs.sessActiveOnly && 'Active', S.prefs.sessDraftsOnly && 'Drafts',
        ({open:'Open tabs', unread:'Unread', archived:'History'})[S.prefs.sessStatus]
      ].filter(Boolean);
      const clear = S.$('phone-clear');
      clear.hidden = !filters.length;
      clear.textContent = filters.join(' / ') + '  \u00b7  Clear filters \u00d7';
      // The Filters button says how many are on, in figures and in its name
      const filterCount = S.$('phone-filter-count');
      filterCount.hidden = !filters.length;
      filterCount.textContent = filters.length ? String(filters.length) : '';
      S.$('phone-more').setAttribute('aria-label', filters.length ? `Filters, ${filters.length} on` : 'Filters');
    }
    const chipCounts = {
      all: provRows.filter((r) => !r.archived).length,
      needs_input: provRows.filter((r) => !r.archived && r.status === 'waiting').length,
      working: provRows.filter(isWorkingRow).length,
      unread: provRows.filter(S.isUnreadConversation).length,
      open: provRows.filter((r) => !r.archived && S.isSessionOpenTab(r)).length
    };
    const chipLabels = {
      all: 'All Sessions',
      needs_input: 'Needs Input',
      working: 'Running Now',
      unread: 'Unread',
      open: 'Open Tabs',
      archived: 'History'
    };
    document.querySelectorAll('#sess-status-chips .chip').forEach((c) => {
      const k = c.dataset.statusFilter;
      c.classList.toggle('active', k === S.prefs.sessStatus);
      if (chipLabels[k] !== undefined) {
        const count = k === 'archived' ? '' : `<span class="chip-count tabular">${chipCounts[k] ?? 0}</span>`;
        c.innerHTML = `<span class="chip-label">${S.esc(chipLabels[k])}</span>${count}`;
      }
    });

    const smartFoldActive = Boolean(S.isSmartFoldEnabled?.()) && recentOnly && !focus;
    const linkedDraftAllowOrphan = Boolean(
      !q &&
        linkedDraftInProv &&
        (S.prefs.sessStatus === 'all' || S.prefs.sessStatus === 'open') &&
        !S.prefs.sessActiveOnly &&
        (!S.prefs.sessDraftsOnly || hasLinkedNewDraft || S.isNewSessionMode?.())
    );
    const linkedDraftParentId =
      S.prefs.sessStatus !== 'archived' && linkedDraftInProv ? linkedDraftBase?.parentId || '' : '';
    // Keep transcript matches inside the same explicit phone filters as title matches.
    const searchScope = phone && q && (project.value || S.prefs.sessStatus !== 'all' ||
      S.prefs.sessActiveOnly || S.prefs.sessDraftsOnly) ? new Set() : null;
    const contextParents = new Set();
    let rawFiltered = provRows.filter((r) => {
      if (S.prefs.sessStatus === 'archived') {
        if (!r.archived) return false;
      } else {
        if (r.archived && !(q && S.prefs.sessStatus === 'all')) return false;
        if (S.prefs.sessStatus === 'needs_input' && (phone ? !phoneRequests.has(r.id) : r.status !== 'waiting')) return false;
        if (S.prefs.sessStatus === 'working' && !isWorkingRow(r)) return false;
        if (S.prefs.sessStatus === 'unread' && !S.isUnreadConversation(r)) return false;
        if (S.prefs.sessStatus === 'open' && !S.isSessionOpenTab(r) && !(linkedDraftAllowOrphan && r.id === linkedDraftParentId)) return false;
        if (S.prefs.sessActiveOnly && !isActiveSessRow(r)) return false;
        if (S.prefs.sessDraftsOnly && !isDraftSessRow(r)) return false;
      }
      searchScope?.add(r.id);
      if (q) {
        const grpName = r.group ? groups.find((g) => g.id === r.group)?.name || '' : '';
        const aliases = (S.getSafeSessionAliases?.(r) || []).join(' ');
        const canon = S.getCanonicalSessionTitle ? S.getCanonicalSessionTitle(r, '') : '';
        const hay = `${canon} ${aliases} ${r.folder || ''} ${r.branch || ''} ${r.model || ''} ${r.provider || ''} ${r.deviceName || ''} ${grpName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (smartFoldActive) {
      rawFiltered = S.smartFoldRows(rawFiltered, dates, linkedDraftAllowOrphan ? linkedDraftParentId : '',
        groupIds, { contextParents, keep: phone ? keepPhoneRow : null, skipDates: project?.value || hasDeviceFilter });
    }
    const priorityIds = q ? null : getSessionCardPriorityIds();
    const filtered = q ? rawFiltered : rawFiltered.sort(S.makeSessionListComparator(priorityIds));
    if (historyMode && !q) filtered.sort((a,b) => S.getRowLastWorkedMs(b) - S.getRowLastWorkedMs(a));
    const linkedDraftParentVisible = Boolean(
      linkedDraftBase &&
        linkedDraftInProv &&
        S.prefs.sessStatus !== 'archived' &&
        filtered.some((r) => r && r.id === linkedDraftBase.parentId)
    );
    const linkedDraftRow = linkedDraftParentVisible || linkedDraftAllowOrphan ? linkedDraftBase : null;

    if (S.isFocusInsideContainerInputs(container)) return;
    if (sessSelectMode && sessSelectedIds.size > 0) {
      const validIds = new Set(
        filtered
          .map((r) => r && r.id)
          .filter((id) => id && id !== '__new__' && !String(id).startsWith('draft-'))
      );
      for (const sid of Array.from(sessSelectedIds)) {
        if (!validIds.has(sid)) sessSelectedIds.delete(sid);
      }
    }
    const pendingHtml = !q && !S.prefs.sessDraftsOnly && !S.prefs.sessActiveOnly &&
      ['all','needs_input'].includes(S.prefs.sessStatus) ? pendingSessions.join('') : '';
    const unpairedBannerHtml =
      !S.hasAnyPairingCredentials() &&
      S.connMode !== 'local' &&
      S.connMode !== 'edge' &&
      S.connMode !== 'cloud'
        ? S.renderQuickPairOnboardingCardHtml('sessions')
        : '';

    if ((!rows.length && unpairedBannerHtml) || (pendingHtml && !filtered.length && !linkedDraftRow)) {
      container.innerHTML = pendingHtml + unpairedBannerHtml;
      S.reconcileIdeMicroTip();
      syncSessionSelectUi();
      return;
    }

    const nameMatchIds = new Set(filtered.map((r) => r.id).filter(Boolean));
    const showContentSearch = q.length >= 3;
    const contentHits = showContentSearch
      ? S.getFilteredTranscriptHits({
          query: q,
          providerFilter: S.prefs.sessProvider || 'all',
          deviceFilter: S.prefs.selectedDeviceFilter || 'all',
          excludeIds: nameMatchIds
        }).filter(hit => !searchScope || searchScope.has(hit.sessionId))
      : [];
    const tsState = S.transcriptSearchState || {};
    const searchIsLoading = Boolean(
      showContentSearch &&
        tsState.loading &&
        String(tsState.query || '').trim().toLowerCase() === q
    );

    const sessFilterActive = Boolean(
      q || project?.value ||
        S.prefs.sessStatus !== 'all' ||
        Boolean(S.prefs.sessActiveOnly) ||
        Boolean(S.prefs.sessDraftsOnly) ||
        hasDeviceFilter
    );
    const hasVisibleSmartFoldEmptyGroup = Boolean(
      !q && !(phone && sessFilterActive) &&
        S.prefs.sessStatus !== 'archived' &&
        groups.some((g) => g && S.isSessionCreatedGroup?.(g.id))
    );

    if (
      filtered.length === 0 &&
      !linkedDraftRow &&
      !hasVisibleSmartFoldEmptyGroup &&
      !contentHits.length &&
      !searchIsLoading &&
      (sessFilterActive || smartFoldActive || groups.length === 0)
    ) {
      const hasActiveFilters = Boolean(S.prefs.sessProvider !== 'all' || sessFilterActive);
      const emptyLabel = phone && !q && S.prefs.sessStatus === 'needs_input' && !phoneRequests.size ? 'You are caught up.' :
        historyMode && !q ? 'No sessions in history.' :
        rows.length === 0
          ? 'Syncing live sessions from your PC…'
          : showContentSearch
            ? tsState.partial
              ? 'No matches in the sessions searched so far.'
              : tsState.includeOutput
                ? 'No matches in session titles or conversations.'
                : 'No matches in session titles or messages.'
            : smartFoldActive && S.prefs.sessStatus === 'all' && !S.prefs.sessActiveOnly && !S.prefs.sessDraftsOnly && !q
              ? 'No open session tabs.'
              : S.prefs.sessActiveOnly && S.prefs.sessStatus === 'all' && !q
                ? 'No active sessions right now.'
                : S.prefs.sessDraftsOnly && S.prefs.sessStatus === 'all' && !q
                  ? sessDraftsAnywhere
                    ? 'No unsent drafts here · Other providers, hosts or hidden Desktop chats hold some.'
                    : 'No unsent drafts.'
                  : 'No sessions match the current filter.';
      const footerOnlyHtml = showContentSearch
        ? `<div class="mobile-search-band">${S.buildSearchFooterHtml(q, [])}</div>`
        : '';
      const totalOpenCount = rows.filter((r) => !r.archived).length;
      const isOffSess = Boolean(rows.length === 0 && S.isSurfaceOffline?.());
      const isLoadSess = !S.appState && !isOffSess;
      const emptyBlockHtml = isOffSess
        ? S.renderSurfaceStateHtml({
            kind: 'offline',
            title: 'Bridge offline',
            detail: 'Reconnect to sync live sessions from your PC.',
            actionLabel: 'Reconnect',
            actionAttrs: 'id="btn-empty-sync-now" data-ui-state-act="reconnect"'
          })
        : isLoadSess
          ? S.renderSurfaceStateHtml({
              kind: 'loading',
              skeletonRows: 4,
              title: 'Syncing live sessions from your PC...'
            })
          : S.renderSurfaceStateHtml({
              kind: 'empty',
              title: emptyLabel,
              ...(smartFoldActive
                ? {
                    actionLabel: `Turn Off Smart Fold (Show All ${totalOpenCount} Sessions)`,
                    actionAttrs: 'data-toggle-smart-fold="1"'
                  }
                : hasActiveFilters
                  ? {
                      actionLabel: `Reset Filters (Show All ${totalOpenCount} Sessions)`,
                      actionAttrs: 'id="btn-reset-sess-filters"'
                    }
                  : {
                      actionLabel: 'Sync now',
                      actionAttrs: 'id="btn-empty-sync-now"'
                    })
            });
      container.innerHTML = `${pendingHtml}${unpairedBannerHtml}
        <div class="ledger-panel sess-empty-panel">${emptyBlockHtml}</div>
        ${footerOnlyHtml}
      `;
      S.reconcileIdeMicroTip();
      syncSessionSelectUi();
      return;
    }

    const commitSessionsListHtml = (html) => {
      const viewEl = S.$('view-container');
      const prevViewScroll = viewEl ? viewEl.scrollTop : 0;
      const prevListScroll = container.scrollTop;
      const activeEl = document.activeElement;
      let focusRestore = null;
      if (activeEl && container.contains(activeEl)) {
        const cardEl = activeEl.closest('[data-session-id]');
        if (cardEl?.dataset.sessionId) {
          focusRestore = {
            sid: cardEl.dataset.sessionId,
            sel: activeEl.matches('[data-sess-ctx-menu]')
              ? '[data-sess-ctx-menu]'
              : activeEl.matches('.sess-title')
                ? '.sess-title'
                : activeEl.matches('[data-sub-toggle]')
                  ? '[data-sub-toggle]'
                  : activeEl.dataset?.sessAct
                    ? `[data-sess-act="${CSS.escape(activeEl.dataset.sessAct)}"]`
                    : ''
          };
        }
      }
      container.innerHTML = html;
      container.scrollTop = prevListScroll;
      if (viewEl && viewEl.scrollTop !== prevViewScroll) viewEl.scrollTop = prevViewScroll;
      if (focusRestore && (document.activeElement === document.body || !container.contains(document.activeElement))) {
        const nextCard = container.querySelector(`.session-card[data-session-id="${CSS.escape(focusRestore.sid)}"]`);
        const target = (focusRestore.sel ? nextCard?.querySelector(focusRestore.sel) : null) || nextCard;
        target?.focus?.({ preventScroll: true });
      }
    };

    const titleHints = phone ? phoneTitleHints(filtered) : null;
    if (focus && recentOnly) {
      commitSessionsListHtml(pendingHtml + unpairedBannerHtml + renderPhoneFocus(filtered, titleHints, linkedDraftRow, linkedDraftAllowOrphan, runningIds));
      S.reconcileIdeMicroTip();
      syncSessionSelectUi();
      return;
    }
    // Keep focused queues flat so a group header never separates a request from the next one.
    if (!q && S.prefs.sessStatus !== 'archived' && !(phone && sessFilterActive)) {
      const groupPalette = ['blue', 'green', 'amber', 'purple', 'steel'];
      let sectionsHtml = '';
      const linkedDraftGroupKey = linkedDraftRow
        ? linkedDraftRow.group && groupIds.has(linkedDraftRow.group)
          ? linkedDraftRow.group
          : 'ungrouped'
        : '';
      const orderedGroups = S.sortGroupsByOrder ? S.sortGroupsByOrder(groups, S.prefs.groupOrder) : groups;
      const visibleCustomGroups = [];
      orderedGroups.forEach((g, idx) => {
        const gItems = filtered.filter((r) => r.group === g.id);
        if (
          (sessFilterActive || smartFoldActive) &&
          gItems.length === 0 &&
          linkedDraftGroupKey !== g.id &&
          !S.isSessionCreatedGroup?.(g.id)
        ) {
          return;
        }
        visibleCustomGroups.push({ g, gItems, origIdx: idx });
      });
      const mobileSmartFoldScope = Boolean(!q && S.prefs.sessStatus !== 'archived');
      visibleCustomGroups.forEach(({ g, gItems, origIdx }, gi) => {
        const manualCollapsed =
          sessFilterActive
            ? false
            : isSessionGroupCollapsed(g.id, gItems.length === 0 && linkedDraftGroupKey !== g.id ? true : Boolean(g.collapsed));
        const isCollapsed = sessFilterActive
          ? false
          : S.resolveSmartFoldCollapsed
            ? S.resolveSmartFoldCollapsed(g.id, manualCollapsed, gItems, {
                groupId: g.id,
                smartFoldScope: mobileSmartFoldScope,
                allowHoverFreeze: false
              })
            : manualCollapsed;
        sectionsHtml += renderSessionGroupSectionHtml({
          id: g.id,
          titleHints,
          name: g.name || 'Group',
          color: g.color || groupPalette[origIdx % groupPalette.length],
          items: gItems,
          isCollapsed,
          isCustomGroup: true,
          canMoveUp: gi > 0,
          canMoveDown: gi < visibleCustomGroups.length - 1,
          forceExpandSubs: sessFilterActive,
          linkedDraftRow: linkedDraftGroupKey === g.id ? linkedDraftRow : null,
          includeOrphanLinkedDraft: Boolean(linkedDraftAllowOrphan && linkedDraftGroupKey === g.id)
        });
      });

      const free = filtered.filter(r => !r.group || !groupIds.has(r.group));
      for (const section of S.dateGroups(free, dates, linkedDraftGroupKey === 'ungrouped' ? linkedDraftRow : null, sessFilterActive)) {
        const { key, name, items, linked, collapsed } = section;
        const html = renderSessionGroupSectionHtml({
          id: key, name, items, titleHints, color:'brass', isCollapsed:collapsed,
          archivableIds:S.filterArchivableUngroupedRows(items).filter(id => !contextParents.has(id)),
          forceExpandSubs:sessFilterActive, linkedDraftRow:linked,
          includeOrphanLinkedDraft:Boolean(linked && linkedDraftAllowOrphan)
        });
        if (key === 'recent:pinned') sectionsHtml = html + sectionsHtml;
        else sectionsHtml += html;
      }
      commitSessionsListHtml(pendingHtml + unpairedBannerHtml + sectionsHtml);
      S.reconcileIdeMicroTip();
      syncSessionSelectUi();
      return;
    }

    const historyBannerHtml = historyMode && S.renderHistoryTitleBannerHtml ? S.renderHistoryTitleBannerHtml() : '';
    const searchBandHtml = showContentSearch
      ? `<div class="mobile-search-band">${S.buildSearchFooterHtml(q, contentHits)}</div>`
      : '';
    const orgFlat = q
      ? S.organizeSessionSearch(filtered, contentHits, linkedDraftRow, 'mobile')
      : S.organizeSectionRowsOneLevel(filtered, {
          // Keep project browsing foldable. Status queues expose every
          // matching worker and must not offer an ineffective fold button.
          forceExpand: sessFilterActive && !(phone && recentOnly),
          keepVisible: phone ? keepPhoneRow : null,
          requests: phone ? phoneRequests : null,
          linkedDraftRow,
          includeOrphanLinkedDraft: Boolean(linkedDraftAllowOrphan && linkedDraftRow)
        });
    const flatBodyHtml = orgFlat.rows.map((r) => {
      const meta = orgFlat.metaById.get(r.id);
      return meta?.hitHtml || renderSessionCardHtml(r, meta, titleHints?.get(r.id));
    }).join('');
    commitSessionsListHtml(
      pendingHtml + unpairedBannerHtml +
      historyBannerHtml +
      flatBodyHtml +
      searchBandHtml
    );
    S.reconcileIdeMicroTip();
    syncSessionSelectUi();
    });
  }
  const UW_VISIBLE_ROWS = 8;
  function fmtUnsavedIdle(h) {
    if (h == null || !Number.isFinite(Number(h))) return 'idle ?';
    const n = Number(h);
    if (n < 1) return 'idle <1 h';
    if (n < 48) return `idle ${Math.round(n)} h`;
    return `idle ${Math.round(n / 24)} d`;
  }
  function fmtStalledAge(h) {
    if (h == null || !Number.isFinite(Number(h))) return '? h old';
    const n = Number(h);
    if (n < 1) return '<1 h old';
    if (n < 48) return `${Math.round(n)} h old`;
    return `${Math.round(n / 24)} d old`;
  }
  function buildUnsavedWorkPanelHtml(now = Date.now()) {
    const pcs = S.getUnifiedFleetDevices()
      .map((d) => ({ d, uw: d && d.unsavedWork ? S.sanitizeFleetUnsavedWork(d.unsavedWork, now, { age: true }) : null }))
      .filter((x) => x.uw);
    if (!pcs.length) return '';
    pcs.sort(
      (a, b) =>
        b.uw.staleCount - a.uw.staleCount ||
        b.uw.unsavedCount - a.uw.unsavedCount ||
        String(a.d.name || a.d.id).localeCompare(String(b.d.name || b.d.id))
    );
    // Collect and deduplicate unshipped remote origin/wt/* branches across all hosts (shared GitHub remote).
    const stalledMap = new Map();
    let maxCutoffHours = 24;
    for (const { d, uw } of pcs) {
      const sw = uw && uw.stalledWt;
      if (!sw || !Array.isArray(sw.items)) continue;
      if (Number.isFinite(sw.cutoffHours)) maxCutoffHours = Math.max(maxCutoffHours, sw.cutoffHours);
      const checked = Number(sw.checkedAt || uw.checkedAt || 0);
      const reporter = String(d.name || d.hostname || d.id || 'PC');
      for (const it of sw.items) {
        const key = `${it.repo}::${it.branch}`;
        const prev = stalledMap.get(key);
        if (!prev) {
          stalledMap.set(key, { ...it, checkedAt: checked, reporters: [reporter] });
        } else {
          const reps = prev.reporters.includes(reporter) ? prev.reporters : prev.reporters.concat(reporter);
          if (checked > prev.checkedAt || (checked === prev.checkedAt && Number(it.ageHours || 0) > Number(prev.ageHours || 0))) {
            stalledMap.set(key, { ...it, checkedAt: checked, reporters: reps });
          } else {
            prev.reporters = reps;
          }
        }
      }
    }
    const stalledItems = Array.from(stalledMap.values()).sort(
      (a, b) => Number(b.ageHours || 0) - Number(a.ageHours || 0) || a.repo.localeCompare(b.repo) || a.branch.localeCompare(b.branch)
    );
    const totalUnsaved = pcs.reduce((s, x) => s + x.uw.unsavedCount, 0);
    const totalStale = pcs.reduce((s, x) => s + x.uw.staleCount, 0);
    const pcsWithWork = pcs.filter((x) => x.uw.unsavedCount > 0).length;
    const thr = Math.round(pcs[0].uw.staleHours || 24);
    const stalledHeadSuffix = stalledItems.length > 0 ? ` · ${stalledItems.length} stalled wt/*` : '';
    const headTxt =
      totalUnsaved === 0
        ? `All saved on ${pcs.length} PC${pcs.length === 1 ? '' : 's'}${stalledHeadSuffix}`
        : `${totalUnsaved} folder${totalUnsaved === 1 ? '' : 's'} on ${pcsWithWork} PC${pcsWithWork === 1 ? '' : 's'}` +
          (totalStale > 0 ? ` · ${totalStale} idle ${thr} h+` : '') +
          stalledHeadSuffix;
    const itemHtml = (it, hrs) => `
      <li class="uw-item${it.stale ? ' is-stale' : ''}">
        <div class="uw-line1">
          <span class="uw-repo">${S.esc(it.repo)}</span>
          <span class="uw-branch mono">⎇ ${S.esc(it.branch)}</span>
          ${it.stale ? `<span class="uw-stale-pill tabular">${hrs} h+</span>` : ''}
          <span class="uw-idle tabular">${S.esc(fmtUnsavedIdle(it.idleHours))}</span>
        </div>
        <div class="uw-line2">${S.esc(it.where || 'owner unknown')}${it.why ? ` · ${S.esc(it.why)}` : ''}</div>
        ${it.path ? `<div class="uw-path mono">${S.esc(it.path)}</div>` : ''}
      </li>`;
    const pcHtml = pcs
      .map(({ d, uw }) => {
        const pcId = String(d.id || '');
        const name = String(d.name || d.hostname || d.id || 'PC');
        const hrs = Math.round(uw.staleHours || 24);
        const ageMs = Math.max(0, now - uw.checkedAt);
        const old = ageMs > S.UNSAVED_WORK_OLD_AFTER_MS;
        const checkedHtml = old
          ? `<span class="uw-checked is-old tabular">last checked ${S.esc(S.timeAgo(uw.checkedAt))}</span>`
          : '';
        const uncheckedTxt = uw.unchecked > 0 ? ` · ${uw.unchecked} not checked` : '';
        if (uw.unsavedCount === 0) {
          return `
          <div class="uw-pc is-clean" data-uw-pc="${S.esc(pcId)}">
            <div class="uw-pc-head">
              <span class="uw-pc-name">${S.esc(name)}</span>
              <span class="uw-pc-meta">all saved${S.esc(uncheckedTxt)}</span>
              ${checkedHtml}
            </div>
          </div>`;
        }
        const shown = uw.items.slice(0, UW_VISIBLE_ROWS);
        const rest = uw.items.slice(UW_VISIBLE_ROWS);
        const notSent = Math.max(0, uw.unsavedCount - uw.items.length);
        const meta =
          `${uw.unsavedCount} unsaved` + (uw.staleCount > 0 ? ` · ${uw.staleCount} idle ${hrs} h+` : '') + uncheckedTxt;
        return `
          <div class="uw-pc${uw.staleCount > 0 ? ' has-stale' : ''}" data-uw-pc="${S.esc(pcId)}">
            <div class="uw-pc-head">
              <span class="uw-pc-name">${S.esc(name)}</span>
              <span class="uw-pc-meta tabular">${S.esc(meta)}</span>
              ${checkedHtml}
            </div>
            <ul class="uw-list">${shown.map((it) => itemHtml(it, hrs)).join('')}</ul>
            ${
              rest.length
                ? `<details class="uw-more" data-uw-more="${S.esc(pcId)}"${S.uwExpandedPcs.has(pcId) ? ' open' : ''}>
                    <summary class="uw-more-sum">Show ${rest.length} more</summary>
                    <ul class="uw-list">${rest.map((it) => itemHtml(it, hrs)).join('')}</ul>
                  </details>`
                : ''
            }
            ${notSent > 0 ? `<div class="uw-overflow tabular">+${notSent} more on ${S.esc(name)} (not listed)</div>` : ''}
          </div>`;
      })
      .join('');
    const stalledItemHtml = (it) => `
      <li class="uw-item is-stale uw-stalled-item">
        <div class="uw-line1">
          <span class="uw-repo">${S.esc(it.repo)}</span>
          <span class="uw-branch mono">⎇ ${S.esc(it.branch)}</span>
          ${it.ahead > 0 ? `<span class="uw-stale-pill uw-ahead tabular" aria-label="${it.ahead} commits not shipped">+${it.ahead}</span>` : ''}
          <span class="uw-idle tabular">${S.esc(fmtStalledAge(it.ageHours))}</span>
        </div>
        <div class="uw-line2">${it.sha ? `<span class="mono">${S.esc(it.sha)}</span> · ` : ''}${S.esc(it.subject || 'unshipped commits')}</div>
      </li>`;
    const stalledShown = stalledItems.slice(0, UW_VISIBLE_ROWS);
    const stalledRest = stalledItems.slice(UW_VISIBLE_ROWS);
    const stalledSectionHtml = stalledItems.length
      ? `
      <div class="uw-stalled" id="uw-stalled-section">
        <div class="uw-stalled-head">
          <span class="eyebrow">Stalled wt/* Branches</span>
          <span class="uw-pc-meta tabular">${stalledItems.length} unshipped · ${Math.round(maxCutoffHours)} h+</span>
        </div>
        <ul class="uw-list">${stalledShown.map(stalledItemHtml).join('')}</ul>
        ${
          stalledRest.length
            ? `<details class="uw-more" data-uw-more="__stalled_wt__"${S.uwExpandedPcs.has('__stalled_wt__') ? ' open' : ''}>
                <summary class="uw-more-sum">Show ${stalledRest.length} more</summary>
                <ul class="uw-list">${stalledRest.map(stalledItemHtml).join('')}</ul>
              </details>`
            : ''
        }
      </div>`
      : '';
    return `
      <div class="uw-head">
        <span class="eyebrow">Unsaved Work</span>
        <span class="uw-total tabular">${S.esc(headTxt)}</span>
      </div>
      <div class="uw-pcs">${pcHtml}</div>${stalledSectionHtml}`;
  }
  function renderUnsavedWorkPanel() {
    const el = S.$('unsaved-work-panel');
    if (!el) return;
    const html = buildUnsavedWorkPanelHtml();
    if (!html) {
      el.hidden = true;
      if (el.__uwHtml) {
        el.innerHTML = '';
        el.__uwHtml = '';
      }
      return;
    }
    el.hidden = false;
    // Patch only when the content changed, so an open "Show N more" and the scroll position survive syncs.
    if (el.__uwHtml !== html) {
      el.innerHTML = html;
      el.__uwHtml = html;
    }
    if (!el.__uwBound) {
      el.__uwBound = true;
      el.addEventListener(
        'toggle',
        (ev) => {
          const det = ev.target;
          const id = det && det.dataset ? det.dataset.uwMore : '';
          if (!id) return;
          if (det.open) S.uwExpandedPcs.add(id);
          else S.uwExpandedPcs.delete(id);
          el.__uwHtml = '';
        },
        true
      );
    }
  }

  // VIEW 4: Render Workspaces & Git Inspector
  function renderWorkspacesView() {
    return S.runViewBoundary('workspaces', 'Repositories & Git', { elId: 'view-workspaces', mode: 'prepend' }, async () => {
    const listEl = S.$('repo-selector-list');
    const detailEl = S.$('repo-detail-panel');
    renderUnsavedWorkPanel();
    if (!listEl || !detailEl) return;

    const workspaces = S.appState?.workspaces || [];
    if (!workspaces.length) {
      const isOffRepo = Boolean(S.isSurfaceOffline?.());
      const repoEmptyHtml = isOffRepo
        ? S.renderSurfaceStateHtml({
            kind: 'offline',
            title: 'Bridge offline',
            detail: 'Reconnect to load connected repositories.',
            actionLabel: 'Reconnect',
            actionAttrs: 'data-ui-state-act="reconnect"'
          })
        : !S.appState
          ? S.renderSurfaceStateHtml({ kind: 'loading', skeletonRows: 3, title: 'Loading repositories...' })
          : S.renderSurfaceStateHtml({
              kind: 'empty',
              title: 'No repositories reported yet.',
              actionLabel: 'Reconnect',
              actionAttrs: 'data-ui-state-act="reconnect"'
            });
      S.domPatch.setHtml(listEl, repoEmptyHtml);
      return;
    }

    if (!workspaces.some((w) => w.id === S.prefs.selectedRepoId)) {
      const preferredDefault =
        workspaces.find((w) => w && !w.retired && !S.RETIRED_WORKSPACE_IDS.has(w.id)) || workspaces[0];
      S.prefs.selectedRepoId = preferredDefault.id;
    }

    S.domPatch.setHtml(
      listEl,
      workspaces
        .map(
          (w) => `
        <button type="button" class="repo-item-btn ${w.id === S.prefs.selectedRepoId ? 'active' : ''}" data-select-repo="${S.esc(w.id)}">
          <div>
            <div style="font-weight:700;font-size:var(--fs-md)">${S.esc(w.name)}</div>
            <div class="meta-timestamp tabular">⎇ ${S.esc(w.branch || 'main')}</div>
          </div>
          <span class="tag-pill tabular" style="color:${w.dirtyCount > 0 ? 'var(--amber)' : 'var(--emerald)'}">
            ${w.dirtyCount > 0 ? `${w.dirtyCount}Δ` : 'Clean'}
          </span>
        </button>
      `
        )
        .join('')
    );

    const reqSeq = ++S.wsRenderSeq;
    const requestedRepoId = S.prefs.selectedRepoId;
    const fetched = await S.fetchWorkspaceDetail(requestedRepoId);
    if (reqSeq !== S.wsRenderSeq || S.prefs.selectedRepoId !== requestedRepoId) return;
    const repo =
      fetched?.workspace ||
      S.workspacesDetailCache[requestedRepoId] ||
      workspaces.find((w) => w.id === requestedRepoId);

    if (!repo) return;

    const modFiles = repo.modifiedFiles || [];
    const commits = repo.recentCommits || [];
    const diffHtml = formatGitDiffHtml(repo.diffPatch || '');

    detailEl.innerHTML = `
      <div class="section-head">
        <div>
          <div class="eyebrow">${S.esc(repo.group || 'Repository')}</div>
          <h2 class="section-title" style="font-size:var(--fs-2xl)">${S.esc(repo.name)} <span class="tag-pill tabular">⎇ ${S.esc(repo.branch)}</span></h2>
          <div class="meta-timestamp mono">${S.esc(repo.path || '')}</div>
        </div>
        <button type="button" class="btn-brass-sm" data-launch-repo="${S.esc(repo.id)}" data-launch-name="${S.esc(repo.name)}">
          + Prompt in Repo
        </button>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:14px;margin:14px 0">
        <div class="pairing-card">
          <div class="eyebrow" style="margin-bottom:6px">Working Tree (${modFiles.length} modified)</div>
          ${
            modFiles.length === 0
              ? `<div class="meta-timestamp">Working tree is clean.</div>`
              : modFiles
                  .slice(0, 12)
                  .map(
                    (f) =>
                      `<div class="mono" style="font-size:var(--fs-sm);padding:3px 0;display:flex;justify-content:space-between"><span>${S.esc(f.path)}</span><strong style="color:var(--amber)">${S.esc(f.status)}</strong></div>`
                  )
                  .join('')
          }
        </div>
        <div class="pairing-card">
          <div class="eyebrow" style="margin-bottom:6px">Recent Commits</div>
          ${commits
            .slice(0, 5)
            .map(
              (c) =>
                `<div style="font-size:var(--fs-sm);padding:4px 0;border-bottom:1px solid var(--border-subtle)"><code style="color:var(--brass)">${S.esc(c.hash)}</code> ${S.esc(c.subject)} <span class="meta-timestamp">(${S.esc(c.relativeTime)})</span></div>`
            )
            .join('')}
        </div>
      </div>

      <div class="eyebrow" style="margin:14px 0 6px">Git Diff Inspector</div>
      <div class="diff-viewer mono">${diffHtml || 'No uncommitted diff lines in working tree.'}</div>
    `;
    });
  }

  function formatGitDiffHtml(patch, filePath = '') {
    if (!patch) return '';
    if (typeof S.renderUnifiedDiffHtml === 'function') {
      return S.renderUnifiedDiffHtml(patch, filePath);
    }
    return patch
      .split(/\r?\n/)
      .slice(0, 260)
      .map((line) => {
        if (line.startsWith('+') && !line.startsWith('+++')) {
          return `<span class="diff-line-add">${S.esc(line)}</span>`;
        }
        if (line.startsWith('-') && !line.startsWith('---')) {
          return `<span class="diff-line-del">${S.esc(line)}</span>`;
        }
        if (line.startsWith('@@') || line.startsWith('diff --git')) {
          return `<span class="diff-line-hdr">${S.esc(line)}</span>`;
        }
        return S.esc(line);
      })
      .join('\n');
  }

  // VIEW 5: Render Telemetry & Pairing
  function isWcoActive() {
    try {
      return Boolean(window.matchMedia?.('(display-mode: window-controls-overlay)').matches);
    } catch {
      return false;
    }
  }

  function isInstalledAppWindow() {
    try {
      return Boolean(
        (window.navigator && window.navigator.standalone) ||
          window.matchMedia?.('(display-mode: standalone)').matches ||
          isWcoActive() ||
          S.appInstalledInSession
      );
    } catch {
      return Boolean(S.appInstalledInSession);
    }
  }

  function renderHomePaneIfActive() {
    if (
      S.prefs.activeTab === 'chat' &&
      !S.isNewSessionMode?.() &&
      !S.isInboxActive?.() &&
      (!S.prefs.selectedThreadId || S.prefs.selectedThreadId === '__home__')
    ) {
      S.renderChatView?.(false);
    }
  }

  async function triggerInstallTheo() {
    const promptEv = S.deferredInstallPrompt;
    if (promptEv && typeof promptEv.prompt === 'function') {
      S.deferredInstallPrompt = null;
      try {
        await promptEv.prompt();
        const choice = await promptEv.userChoice?.catch?.(() => null);
        if (choice?.outcome === 'accepted') {
          S.appInstalledInSession = true;
          S.prefs.installCardDismissed = true;
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      } catch {}
      renderHomePaneIfActive();
      if (S.prefs.activeTab === 'analytics') renderAnalyticsView();
      return true;
    }
    if (S.isPhoneHome()) {
      S.showToast('Open Share or your browser menu and choose Add to Home Screen.');
      return false;
    }
    S.showToast?.('Use your browser menu (Apps > Install THEO) to open in its own window, then click the chevron beside the window buttons.');
    return false;
  }

  function dismissInstallCard() {
    S.prefs.installCardDismissed = true;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    renderHomePaneIfActive();
  }

  function syncSettingsInstallBlock() {
    const block = S.$('settings-install-app');
    if (!block) return;
    const titleEl = S.$('settings-install-title');
    const subEl = S.$('settings-install-sub');
    const btnEl = S.$('btn-settings-install');
    if (S.isPhoneHome()) {
      block.hidden = isInstalledAppWindow();
      titleEl.textContent = 'Install THEO';
      subEl.textContent = 'Add THEO to your home screen for quick access.';
      btnEl.hidden = false;
      return;
    }
    if (isWcoActive()) {
      block.hidden = true;
      return;
    }
    block.hidden = false;
    if (isInstalledAppWindow()) {
      if (titleEl) titleEl.textContent = 'Compact title bar';
      if (subEl) {
        subEl.textContent =
          'Click the chevron beside the window buttons to merge search and live session counts into the title bar.';
      }
      if (btnEl) btnEl.hidden = true;
    } else {
      if (titleEl) titleEl.textContent = 'Install THEO';
      if (subEl) {
        subEl.textContent =
          'Open THEO in its own window, then click the chevron beside the window buttons to turn on the compact title bar.';
      }
      if (btnEl) btnEl.hidden = false;
    }
  }


  function renderHomeWorkbenchStream(streamEl, { provKey = 'antigravity', modelCfg = null } = {}) {
    if (!streamEl) return;
    const DP = S.domPatch;
    if (!streamEl.querySelector(':scope > #wb-home')) {
      delete streamEl.__dpHtml;
      DP.setHtml(
        streamEl,
        `
          <div class="wb-home" id="wb-home" data-dp-key="wb-home">
            <div class="fleet-strip wb-home-fleet" id="home-fleet-strip" data-home-section="fleet" hidden></div>
            <div class="wb-home-install" id="home-install-card" data-home-section="install" hidden></div>
            <div class="wb-home-state" id="home-state-banner" data-home-section="state" hidden></div>
            <div class="wb-home-grid">
              <section class="wb-home-sec" id="home-needs-sec" data-home-section="needs-you" hidden>
                <div class="wb-home-sec-head">
                  <div class="wb-home-sec-title-wrap">
                    <span class="wb-home-sec-title">Needs you</span>
                    <span class="ide-side-count amber tabular" id="home-needs-count">0</span>
                  </div>
                  <button type="button" class="ide-link-pill desktop-only-btn" data-open-inbox="1">Open Inbox</button>
                </div>
                <div class="wb-home-list" id="home-needs-list"></div>
              </section>
              <section class="wb-home-sec" id="home-running-sec" data-home-section="running" hidden>
                <div class="wb-home-sec-head">
                  <div class="wb-home-sec-title-wrap">
                    <span class="wb-home-sec-title">Running now</span>
                    <span class="ide-side-count emerald tabular" id="home-running-count">0</span>
                  </div>
                </div>
                <div class="wb-home-list" id="home-running-list"></div>
              </section>
              <section class="wb-home-sec" id="home-finished-sec" data-home-section="finished" hidden>
                <div class="wb-home-sec-head">
                  <div class="wb-home-sec-title-wrap">
                    <span class="wb-home-sec-title">Finished since you were last here</span>
                    <span class="ide-side-count tabular" id="home-finished-count">0</span>
                  </div>
                </div>
                <div class="wb-home-list" id="home-finished-list"></div>
              </section>
              <section class="wb-home-sec" id="home-plans-sec" data-home-section="upcoming-phases" hidden>
                <div class="wb-home-sec-head">
                  <div class="wb-home-sec-title-wrap">
                    <span class="wb-home-sec-title">Upcoming phases</span>
                    <span class="ide-side-count tabular" id="home-plans-count">0</span>
                  </div>
                </div>
                <div class="wb-home-list" id="home-plans-list"></div>
              </section>
            </div>
            <section class="wb-home-launchpad-sec" id="home-launchpad-sec" data-home-section="launchpad">
              <div id="home-launchpad-slot"></div>
            </section>
          </div>
        `
      );
    }

    const homeEl = streamEl.querySelector(':scope > #wb-home');
    if (!homeEl) return;
    DP.runWhenPointerFree(homeEl, 'wb-home', () => {
      const hideDesktop = Boolean(S.isClaudeDesktopHidden?.());
      const allRows = (S.appState?.rows || []).filter(
        (r) => r && r.id && !r.archived && !r.draft && !(hideDesktop && S.isClaudeDesktopRow?.(r))
      );
      const fleetDevices = S.getUnifiedFleetDevices?.() || [];
      const rowWorkedMs = (r) =>
        typeof S.getRowLastWorkedMs === 'function'
          ? S.getRowLastWorkedMs(r)
          : Math.max(Number(r.at || 0), Number(r.lastWorkedAt || 0));

      const fleetEl = homeEl.querySelector('#home-fleet-strip');
      if (fleetEl) {
        if (fleetDevices.length === 0 && !S.localWsAuthed && !S.edgeWsAuthed) {
          fleetEl.hidden = true;
        } else {
          fleetEl.hidden = false;
          DP.setHtml(fleetEl, buildFleetStripInnerHtml(fleetDevices, allRows));
        }
      }

      const installEl = homeEl.querySelector('#home-install-card');
      if (installEl) {
        const showInstall = !isInstalledAppWindow() && !S.prefs.installCardDismissed;
        installEl.hidden = !showInstall;
        if (showInstall) {
          DP.setHtml(
            installEl,
            `
              <div class="wb-home-install-copy">
                <strong>Install THEO</strong>
                <span>Open THEO in its own window, then click the chevron beside the window buttons to turn on the compact title bar.</span>
              </div>
              <div class="wb-home-install-acts">
                <button type="button" class="btn-brass-sm" data-install-theo="1">Install THEO</button>
                <button type="button" class="btn-ghost-sm" data-dismiss-install-card="1">Dismiss</button>
              </div>
            `
          );
        }
      }

      const inboxItems = S.collectInboxItems?.() || [];
      const needsSec = homeEl.querySelector('#home-needs-sec');
      const needsList = homeEl.querySelector('#home-needs-list');
      const needsCnt = homeEl.querySelector('#home-needs-count');
      if (needsSec && needsList) {
        needsSec.hidden = inboxItems.length === 0;
        if (needsCnt && needsCnt.textContent !== String(inboxItems.length)) {
          needsCnt.textContent = String(inboxItems.length);
        }
        DP.patchKeyed(needsList, inboxItems.slice(0, 3), {
          key: (it) => it.key,
          create: () => document.createElement('button'),
          update: (el, it) => {
            const age = it.at ? S.timeAgo(it.at) : '';
            // Model text through the excerpt path; an approval's line is its command, shown verbatim.
            const excerpt = it.kind === 'waiting'
              ? S.esc(it.prompt || 'Waiting for your reply')
              : it.kind === 'approval' || it.kind === 'permission'
                ? `<span class="mono">${S.esc((() => { const t = String(it.prompt || '').replace(/\r?\n/g, ' ↵ ').replace(/[ \t\r]+/g, ' ').trim(); return t.length > 140 ? `${t.slice(0, 139).trimEnd()}…` : t; })())}</span>`
                : S.formatMarkdownExcerpt(it.prompt, { max: 140 });
            return DP.setOuterHtml(
              el,
              `<button type="button" class="wb-home-row" data-home-inbox-key="${S.esc(it.key)}" data-session-id="${S.esc(it.sessionId)}" data-session-prov="${S.esc(it.provider)}">
                <span class="ide-dot waiting" aria-hidden="true"></span>
                <span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS[it.provider] || ''}</span>
                <span class="wb-home-row-copy">
                  <span class="wb-home-row-title">${S.esc(it.title || 'Untitled Session')}</span>
                  <span class="wb-home-row-sub">${excerpt}</span>
                </span>
                <span class="wb-home-row-age tabular">${S.esc(age)}</span>
              </button>`.trim()
            );
          }
        });
      }

      const runningRows = allRows
        .filter(S.isRunningSession)
        .sort((a, b) => rowWorkedMs(b) - rowWorkedMs(a));
      const runSec = homeEl.querySelector('#home-running-sec');
      const runList = homeEl.querySelector('#home-running-list');
      const runCnt = homeEl.querySelector('#home-running-count');
      if (runSec && runList) {
        runSec.hidden = runningRows.length === 0;
        if (runCnt && runCnt.textContent !== String(runningRows.length)) {
          runCnt.textContent = String(runningRows.length);
        }
        DP.patchKeyed(runList, runningRows.slice(0, 6), {
          key: (r) => r.id,
          create: () => document.createElement('button'),
          update: (el, r) => {
            const prov = S.providerOfFeature(r.provider, 'provider_ui_label');
            const folder = String(r.folder || '').trim();
            const bgInfo = getSessionBackgroundTasks(r, S.threadsCache?.[r.id]);
            const subParts = [folder, bgInfo.runningCount > 0 ? `${bgInfo.runningCount} task${bgInfo.runningCount === 1 ? '' : 's'}` : r.orchestratorModel || S.rowRanModel(r)]
              .filter(Boolean);
            const age = r.at ? S.timeAgo(r.at) : '';
            return DP.setOuterHtml(
              el,
              `<button type="button" class="wb-home-row" data-ide-open-session="${S.esc(r.id)}" data-session-prov="${prov}">
                <span class="ide-dot working" aria-hidden="true"></span>
                <span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS[prov] || ''}</span>
                <span class="wb-home-row-copy">
                  <span class="wb-home-row-title">${S.esc(r.title || 'Untitled Session')}</span>
                  <span class="wb-home-row-sub">${S.esc(subParts.join(' · ') || 'Running')}</span>
                </span>
                <span class="wb-home-row-age tabular">${S.esc(age)}</span>
              </button>`.trim()
            );
          }
        });
      }

      const awayAt = Number(S.prefs.homeLastAwayAt || 0);
      const finishedRows = allRows
        .filter(
          (r) =>
            r.status !== 'working' &&
            r.status !== 'waiting' &&
            !S.isSessionActivelyRunning?.(r.id) &&
            (Boolean(r.unread) || (awayAt > 0 && rowWorkedMs(r) > awayAt))
        )
        .sort((a, b) => Number(Boolean(b.unread)) - Number(Boolean(a.unread)) || rowWorkedMs(b) - rowWorkedMs(a));
      const finSec = homeEl.querySelector('#home-finished-sec');
      const finList = homeEl.querySelector('#home-finished-list');
      const finCnt = homeEl.querySelector('#home-finished-count');
      if (finSec && finList) {
        finSec.hidden = finishedRows.length === 0;
        if (finCnt && finCnt.textContent !== String(finishedRows.length)) {
          finCnt.textContent = String(finishedRows.length);
        }
        DP.patchKeyed(finList, finishedRows.slice(0, 6), {
          key: (r) => r.id,
          create: () => document.createElement('button'),
          update: (el, r) => {
            const prov = S.providerOfFeature(r.provider, 'provider_ui_label');
            // The reply's last words through the same markdown path as the transcript (no literal ** or backticks).
            const subHtml = r.lastAssistantText
              ? S.formatMarkdownExcerpt(r.lastAssistantText, { max: 96 })
              : S.esc(String(r.folder || 'Finished'));
            const age = r.at ? S.timeAgo(r.at) : '';
            return DP.setOuterHtml(
              el,
              `<button type="button" class="wb-home-row" data-ide-open-session="${S.esc(r.id)}" data-session-prov="${prov}">
                <span class="ide-dot ${r.unread ? 'unread' : 'open'}" aria-hidden="true"></span>
                <span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS[prov] || ''}</span>
                <span class="wb-home-row-copy">
                  <span class="wb-home-row-title">${S.esc(r.title || 'Untitled Session')}</span>
                  <span class="wb-home-row-sub">${subHtml}</span>
                </span>
                <span class="wb-home-row-age tabular">${S.esc(age)}</span>
              </button>`.trim()
            );
          }
        });
      }

      const planRows = allRows
        .filter(
          (r) =>
            !r.claudeDesktopScratch &&
            r.phasePlan &&
            typeof r.phasePlan === 'object' &&
            r.phasePlan.next &&
            r.phasePlan.next.id &&
            !S.isPhasePlanDismissed?.(r.id, r.phasePlan)
        )
        .sort(
          (a, b) =>
            Number(!a.phasePlan.current && a.status !== 'working') -
              Number(!b.phasePlan.current && b.status !== 'working') || rowWorkedMs(b) - rowWorkedMs(a)
        );
      const plansSec = homeEl.querySelector('#home-plans-sec');
      const plansList = homeEl.querySelector('#home-plans-list');
      const plansCnt = homeEl.querySelector('#home-plans-count');
      if (plansSec && plansList) {
        plansSec.hidden = planRows.length === 0;
        if (plansCnt && plansCnt.textContent !== String(planRows.length)) {
          plansCnt.textContent = String(planRows.length);
        }
        const unitName = (p, u) => `${p.label || 'Phase'} ${u.id}`;
        DP.patchKeyed(plansList, planRows.slice(0, 6), {
          key: (r) => r.id,
          create: () => document.createElement('div'),
          update: (el, r) => {
            const p = r.phasePlan;
            const prov = S.providerOfFeature(r.provider, 'provider_ui_label');
            const total = Math.max(0, Number(p.total) || 0);
            const finished = Math.min(total, Math.max(0, Number(p.finished) || 0));
            const nextTxt = `Up next: ${unitName(p, p.next)}${p.next.title ? ` · ${p.next.title}` : ''}`;
            const sub = p.current ? `Now ${unitName(p, p.current)} · ${nextTxt}` : nextTxt;
            const right = r.status === 'working' ? 'Running' : r.at ? S.timeAgo(r.at) : '';
            return DP.setOuterHtml(
              el,
              `<div class="wb-home-row wb-home-plan-row" role="button" tabindex="0" data-ide-open-session="${S.esc(r.id)}" data-session-prov="${prov}">
                <span class="plan-pill tabular" aria-hidden="true">${finished}/${total}</span>
                <span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS[prov] || ''}</span>
                <span class="wb-home-row-copy">
                  <span class="wb-home-row-title">${S.esc(r.title || 'Untitled Session')}</span>
                  <span class="wb-home-row-sub">${S.esc(sub)}</span>
                </span>
                <span class="wb-home-row-age tabular">${S.esc(right)}</span>
                <button type="button" class="plan-row-dismiss" data-plan-dismiss-row="${S.esc(r.id)}" aria-label="${S.esc(`Hide ${unitName(p, p.next)} reminder`)}">${PLAN_ROW_DISMISS_SVG}</button>
              </div>`.trim()
            );
          }
        });
      }

      const stateBannerEl = homeEl.querySelector('#home-state-banner');
      if (stateBannerEl) {
        const isOffHome = Boolean(S.isSurfaceOffline?.());
        if (!S.appState && !isOffHome) {
          stateBannerEl.hidden = false;
          DP.setHtml(
            stateBannerEl,
            S.renderSurfaceStateHtml({ kind: 'loading', skeletonRows: 3, title: 'Loading workbench overview...' })
          );
        } else if (isOffHome && allRows.length === 0) {
          stateBannerEl.hidden = false;
          DP.setHtml(
            stateBannerEl,
            S.renderSurfaceStateHtml({
              kind: 'offline',
              title: 'Bridge offline',
              detail: 'Reconnect to load active sessions and requests from your PC.',
              actionLabel: 'Reconnect',
              actionAttrs: 'data-ui-state-act="reconnect"'
            })
          );
        } else if (
          allRows.length === 0 &&
          inboxItems.length === 0 &&
          runningRows.length === 0 &&
          finishedRows.length === 0 &&
          planRows.length === 0
        ) {
          stateBannerEl.hidden = false;
          DP.setHtml(
            stateBannerEl,
            S.renderSurfaceStateHtml({
              kind: 'empty',
              title: 'All quiet across your hosts',
              detail: 'Start a session below when you are ready.'
            })
          );
        } else {
          stateBannerEl.hidden = true;
          DP.clear(stateBannerEl);
        }
      }

      const lpSec = homeEl.querySelector('#home-launchpad-sec');
      const lpSlot = homeEl.querySelector('#home-launchpad-slot');
      if (lpSlot) DP.clear(lpSlot);
      if (lpSec) lpSec.hidden = true;
    });
  }

  function openShortcutsModal() {
    const modal = S.$('shortcuts-modal');
    const body = S.$('shortcuts-modal-body');
    if (!modal || !body) return;
    const mod = S.MOD_KEY || 'Ctrl+';
    const groups = [
      {
        title: 'Workbench & Tabs',
        rows: [
          [`${mod}K`, 'Search sessions and commands'],
          [`${mod}B`, 'Toggle explorer sidebar'],
          [`${mod}I`, 'Toggle Split Inspector'],
          ['Alt+1..9', 'Switch to open tab 1..8 or last (9)'],
          ['Ctrl+Tab / Alt+`', 'Switch to most recent tab'],
          ['Alt+Shift+T', 'Reopen last closed tab'],
          ['?', 'Show or hide keyboard shortcuts'],
          ['Esc', 'Close menu, dialog, or find bar']
        ]
      },
      {
        title: 'Inbox & Requests',
        rows: [
          ['J / K or ↑ / ↓', 'Move between waiting requests'],
          ['1..9', 'Pick option 1..9 (1 Approve, 2 Deny)'],
          ['Enter', 'Submit picked answer in Inbox']
        ]
      },
      {
        title: 'Conversation & Composer',
        rows: [
          ['Enter / Shift+Enter', 'Send prompt / insert new line'],
          ['Tab', 'Accept suggested follow-up or next phase'],
          ['↑', 'Edit last sent message (empty composer)'],
          [`${mod}F`, 'Find in active thread'],
          ['F2', 'Rename active session'],
          ['← / →', 'Previous or next deliverable page']
        ]
      },
      {
        title: 'Sidebar Tree',
        rows: [
          ['↑ / ↓', 'Move across sessions and groups'],
          ['Enter', 'Open selected session or toggle group'],
          ['Alt+L', 'Start new linked session'],
          ['Alt+↑ / Alt+↓', 'Move custom group up or down']
        ]
      }
    ];
    const html = `<div class="shortcuts-grid">${groups
      .map(
        (g) => `
          <div class="shortcuts-group">
            <h3 class="shortcuts-group-title">${S.esc(g.title)}</h3>
            ${g.rows
              .map(
                ([keys, desc]) => `
                  <div class="shortcuts-row">
                    <span class="shortcuts-desc">${S.esc(desc)}</span>
                    <kbd class="shortcuts-kbd tabular">${S.esc(keys)}</kbd>
                  </div>
                `
              )
              .join('')}
          </div>
        `
      )
      .join('')}</div>`;
    S.domPatch.setHtml(body, html);
    modal.hidden = false;
    S.$('shortcuts-modal-close')?.focus?.();
  }

  function closeShortcutsModal() {
    const modal = S.$('shortcuts-modal');
    if (modal) modal.hidden = true;
  }

  function toggleShortcutsModal() {
    const modal = S.$('shortcuts-modal');
    if (!modal) return;
    if (modal.hidden) openShortcutsModal();
    else closeShortcutsModal();
  }

  function renderTelemetry() {
    const prov = S.prefs.telemetryProv || 'all';
    const summaryObj = S.appState?.summaryByProvider?.[prov] || S.appState?.summary || {
      today: { tokens: 0, turns: 0, sessions: 0, input: 0, cached: 0, output: 0 },
      week: { tokens: 0, turns: 0, sessions: 0, input: 0, cached: 0, output: 0 },
      days: []
    };

    const kpiGrid = S.$('telemetry-kpi-grid');
    if (kpiGrid) {
      kpiGrid.innerHTML = `
        <div class="ledger-panel">
          <div class="eyebrow">Today (5-Hour / Daily)</div>
          <div class="hero-headline" style="color:var(--brass)">${S.fmtCompact(summaryObj.today?.tokens)} <span style="font-size:var(--fs-md);color:var(--text-muted)">tokens</span></div>
          <div class="meta-timestamp">${S.fmtInt(summaryObj.today?.turns)} turns · ${S.fmtInt(summaryObj.today?.sessions)} sessions</div>
          <div class="meta-timestamp" style="margin-top:6px">In: ${S.fmtCompact(summaryObj.today?.input)} · Cache: ${S.fmtCompact(summaryObj.today?.cached)} · Out: ${S.fmtCompact(summaryObj.today?.output)}</div>
        </div>
        <div class="ledger-panel">
          <div class="eyebrow">7-Day Usage</div>
          <div class="hero-headline" style="color:var(--steel)">${S.fmtCompact(summaryObj.week?.tokens)} <span style="font-size:var(--fs-md);color:var(--text-muted)">tokens</span></div>
          <div class="meta-timestamp">${S.fmtInt(summaryObj.week?.turns)} turns · ${S.fmtInt(summaryObj.week?.sessions)} active sessions</div>
          <div class="meta-timestamp" style="margin-top:6px">In: ${S.fmtCompact(summaryObj.week?.input)} · Cache: ${S.fmtCompact(summaryObj.week?.cached)} · Out: ${S.fmtCompact(summaryObj.week?.output)}</div>
        </div>
      `;
    }

    // 7-Day Bar Chart
    const days = Array.isArray(summaryObj.days) ? summaryObj.days : [];
    const maxTok = Math.max(1, ...days.map((d) => Number(d.tokens || 0)));
    const chartStage = S.$('telemetry-chart-stage');
    const chartLbl = S.$('chart-total-label');
    if (chartLbl) {
      chartLbl.textContent = `Peak day: ${S.fmtCompact(maxTok)} tokens`;
    }
    if (chartStage) {
      chartStage.innerHTML = `
        <div class="chart-bars tabular">
          ${days
            .map((d) => {
              const hPct = Math.max(5, Math.round((Number(d.tokens || 0) / maxTok) * 100));
              return `
                <div class="chart-col">
                  <span class="meta-timestamp" style="font-size:var(--fs-xs)">${S.fmtCompact(d.tokens)}</span>
                  <div class="chart-bar-wrap">
                    <div class="chart-bar-fill" style="height:${hPct}%"></div>
                  </div>
                  <span style="font-size:var(--fs-xs);font-weight:600">${S.esc(d.label || d.key)}</span>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }

    // Top Sessions Ledger Table
    const topTable = S.$('telemetry-top-table');
    if (topTable) {
      const topList = (
        Array.isArray(S.appState?.topSessions) && S.appState.topSessions.length
          ? S.appState.topSessions
          : S.appState?.rows || []
      ).slice(0, 8);
      topTable.innerHTML = `
        <table class="ledger-table">
          <thead>
            <tr>
              <th>Session</th>
              <th>Provider</th>
              <th>Workspace</th>
              <th style="text-align:right">Activity</th>
            </tr>
          </thead>
          <tbody>
            ${topList
              .slice(0, 8)
              .map(
                (t) => `
                <tr data-open-chat="${S.esc(t.id || '')}" style="cursor:pointer">
                  <td><strong>${S.esc(t.title || 'Session')}</strong></td>
                  <td>${/*parity:provider_ui_label*/ t.provider === 'claude' ? 'Claude Code' : t.provider === 'codex' ? 'Codex' : 'Antigravity'}</td>
                  <td>${S.esc(t.workspaceLabel || t.folder || 'BHFIRMS')}</td>
                  <td style="text-align:right">${t.totalTokens ? S.fmtCompact(t.totalTokens) + ' tok' : S.timeAgo(t.at || (t.updatedAt ? t.updatedAt * 1000 : 0))}</td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      `;
    }

  }

  // Settings opens on where things stand (docs/premium-experience.md Wave 3): the account each provider is using,
  // the capacity it has left and anything restricting it, then the connection and the permission scope, each beside
  // the step that changes it. Quotas open in Accounts & usage and the device detail below opens on demand. Sign-in,
  // pairing and recovery stay reachable from here with nothing connected. A provider with no signed-in account has
  // no line, and the access line explains where to change a session.
  let settingsSummaryBound = false;
  function renderSettingsSummary() {
    const box = S.$('settings-summary');
    if (!box) return;
    const paired = Boolean(S.hasAnyPairingCredentials());
    const offline = navigator.onLine === false || Boolean(S.isSurfaceOffline?.());
    const devices = (S.getUnifiedFleetDevices() || []).filter((d) => d && d.id);
    const online = devices.filter((d) => d.online);
    const provCtx = S.getContextualProviders?.({ surface: 'accounts' }) || {};
    const rows = [];
    for (const prov of Object.keys(provCtx.providers || {})) {
      const opts = { surface: 'accounts' };
      const accounts = /*parity:provider_account_vault*/ prov === 'codex'
        ? S.getSignedInCodexPreviewAccounts(opts)
        : S.getSignedInProviderAccounts(prov, opts);
      const acct = accounts.find((a) => a.active) || accounts[0];
      if (!acct) continue;
      const m = getAccountHeadroomMetrics(acct.raw, Date.now(), { snapshotStale: provCtx.snapshotStale, snapshotAt: provCtx.snapshotAt });
      const capacity = !m.known ? 'Usage not current' : m.headroomPct > 0 ? `${m.headroomPct}% left` : 'At its limit';
      const restriction = acct.eligible === false ? String(acct.ineligibleReason || 'Cannot start sessions') : '';
      rows.push(`
        <div class="settings-summary-row${!m.known || m.headroomPct <= 0 || restriction ? ' is-warn' : ''}" data-summary-prov="${S.esc(prov)}">
          <span class="settings-summary-copy">
            <span class="settings-appearance-title">${S.esc(S.providerLabel(prov))} · ${S.esc(acct.nickname || acct.displayName || 'Account')}</span>
            <span class="settings-appearance-sub">${S.esc([capacity, restriction, accounts.length > 1 ? `${accounts.length - 1} more account${accounts.length === 2 ? '' : 's'}` : ''].filter(Boolean).join(' · '))}</span>
          </span>
        </div>`);
    }
    const connText = !paired
      ? 'This browser is not paired with a computer'
      : offline
        ? 'Offline. Showing what this device already has'
        : devices.length
          ? `${online.length} of ${devices.length} computer${devices.length === 1 ? '' : 's'} online`
          : 'Looking for your computers';
    // Pairing stays one press away whenever nothing is connected, paired before or not
    const connAct = (paired && offline
      ? '<button type="button" class="btn-brass-sm" id="settings-reconnect" data-settings-act="reconnect">Reconnect</button>'
      : '') + (!paired || offline
      ? `<button type="button" class="${paired ? 'btn-ghost-sm' : 'btn-brass-sm'}" id="settings-pair" data-settings-act="pair">Pair</button>`
      : '');


    S.domPatch.setHtml(box, `
      <div class="settings-summary-row is-head">
        <span class="settings-summary-copy">
          <span class="settings-appearance-title">Accounts</span>
          <span class="settings-appearance-sub">${rows.length ? 'In use now, with the capacity left' : paired ? 'No account is signed in on a connected computer' : 'Pair a computer to see its accounts'}</span>
        </span>
        <button type="button" class="btn-ghost-sm" id="settings-accounts" data-tab="pulse">${rows.length ? 'Accounts &amp; usage' : 'Sign in'}</button>
      </div>
      ${rows.join('')}
      <div class="settings-summary-row${!paired || offline ? ' is-warn' : ''}" id="settings-connection">
        <span class="settings-summary-copy">
          <span class="settings-appearance-title">Connection</span>
          <span class="settings-appearance-sub">${S.esc(connText)}</span>
        </span>
        <span class="settings-summary-acts">${connAct}</span>
      </div>
      <div class="settings-summary-row" id="settings-permission">
        <span class="settings-summary-copy">
          <span class="settings-appearance-title">Session access</span>
          <span class="settings-appearance-sub">Choose access beside the model in each chat. On a phone, open Setup.</span>
        </span>
      </div>`);
    const detail = S.$('settings-devices');
    if (detail) {
      // Open where there is room, and whenever pairing or the connection needs attention; otherwise on demand
      if (!detail.dataset.init) {
        detail.dataset.init = '1';
        detail.open = !S.isPhoneHome() || !paired || offline;
      } else if (!paired) detail.open = true;
      const state = S.$('settings-devices-state');
      const stateText = !paired ? 'Not paired' : devices.length ? `${devices.length} computer${devices.length === 1 ? '' : 's'} · ${online.length} online` : '';
      if (state && state.textContent !== stateText) state.textContent = stateText;
    }
    if (settingsSummaryBound) return;
    settingsSummaryBound = true;
    box.addEventListener('click', (e) => {
      const act = e.target.closest('[data-settings-act]')?.dataset.settingsAct;
      if (!act || S.isShellNavigationBlocked()) return;
      if (act === 'reconnect') {
        S.syncData({ force: true, toast: true }).catch(() => {});
        return;
      }
      const open = S.$('settings-devices');
      if (open) open.open = true;
      const target = S.$('input-pair-six-code');
      target?.scrollIntoView({ block: 'center' });
      target?.focus({ preventScroll: true });
    });
  }

  function renderAnalyticsView() {
    return S.runViewBoundary('analytics', 'Analytics & Settings', { elId: 'view-analytics', mode: 'prepend' }, () => {
    syncSettingsInstallBlock();
    renderSettingsSummary();
    if (!S.isPhoneHome()) renderTelemetry();
    // Web Push Notifications Settings Card
    const pushPanel = S.$('push-settings-panel');
    if (pushPanel) {
      pushPanel.innerHTML = renderPushSettingsCardHtml();
    }

    // Pairing & Security Configuration (#16, #17.5, #30.2)
    const pairingGrid = S.$('pairing-grid');
    if (
      pairingGrid &&
      !(document.activeElement && pairingGrid.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))
    ) {
      if (S.localBridgeBase && !S.cachedPairingInfo) {
        S.fetchPairingInfoFromBridge().then((info) => {
          if (info && S.prefs.activeTab === 'analytics') renderAnalyticsView();
        });
      }
      const conn = S.appState?.connection || {};
      const lanUrl = conn.lanUrl || `http://127.0.0.1:${S.cloudCfg.port}/`;
      const pwaUrl = conn.pwaUrl || 'https://theo.husseinbdeir.workers.dev/';
      const hasPin = Boolean(
        localStorage.getItem(S.STORAGE_KEYS.PIN_HASH) || localStorage.getItem(S.STORAGE_KEYS.PIN)
      );
      const isPaired = S.hasAnyPairingCredentials();

      const fleetDevices = S.getUnifiedFleetDevices();
      const effectiveEdgeUrl = S.prefs.edgeRelayUrl || S.discoveredEdgeUrl || '';
      const liveCode =
        S.activeGeneratedPairCode && Number(S.activeGeneratedPairCode.expiresAt || 0) > Date.now()
          ? S.activeGeneratedPairCode
          : null;

      const hide3pSettings = S.isThirdPartyQuotaHidden();
      // A provider's own controls show only where that provider is signed in (docs/premium-experience.md Wave 3)
      const showAgyControls = hasSignedInProviderRemote('antigravity');
      pairingGrid.innerHTML = `
        <div class="pairing-card" id="settings-agy-3p-quota-card"${showAgyControls ? '' : ' hidden'}>
          <div class="eyebrow">Antigravity Quota Display</div>
          <p class="meta-timestamp" style="margin:6px 0">Show Gemini models together with the separate Claude &amp; GPT third-party quota pool, or hide the third-party pool across all THEO views.</p>
          <div class="claude-mode-seg is-wide" role="group" aria-label="Antigravity third-party quota visibility">
            <button type="button" class="claude-mode-seg-btn${!hide3pSettings ? ' is-active' : ''}" data-toggle-3p-quota="show" aria-pressed="${!hide3pSettings ? 'true' : 'false'}">Gemini + Claude &amp; GPT</button>
            <button type="button" class="claude-mode-seg-btn${hide3pSettings ? ' is-active' : ''}" data-toggle-3p-quota="hide" aria-pressed="${hide3pSettings ? 'true' : 'false'}">Gemini Only</button>
          </div>
        </div>

        <div class="pairing-card">
          <div class="eyebrow">Fleet &amp; Device Pairing</div>
          <p class="meta-timestamp" style="margin:6px 0">Zero secrets in git/bundle. Pair iOS Home Screen apps via 6-digit code, browsers via 1-tap hash link, or new PCs via the visual <strong>Set Up This PC</strong> app.</p>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">
            ${
              fleetDevices.length > 0
                ? fleetDevices
                    .map(
                      (d) =>
                        `<span class="sess-device-badge ${d.online ? 'is-online' : ''}">${d.online ? '●' : '◐'} ${S.esc(d.name || d.id)}${d.sessionCount ? ` (${d.sessionCount})` : ''}${S.renderFleetPcSetupPillHtml(d)}${S.renderFleetStalledWtPillHtml(d)}</span>`
                    )
                    .join('')
                : `<span class="meta-timestamp">${isPaired ? 'Probing connected hosts…' : 'Not paired yet: enter 6-digit code or paste Pair Link below'}</span>`
            }
          </div>
          ${
            liveCode
              ? `<div class="pair-code-live-banner mono">6-Digit Fleet Code: <strong>${S.esc(liveCode.formatted)}</strong> <span class="meta-timestamp">(10m single-use)</span></div>`
              : ''
          }
          ${S.renderFleetPcSetupSettingsHtml()}
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="btn-brass-sm" id="btn-gen-pair-code" aria-label="Generate 6-digit pairing code for iPhone or PC">6-Digit Pair Code</button>
            <button type="button" class="btn-ghost-sm" id="btn-download-pc-setup" data-download-pc-setup="1" aria-label="Download double-clickable Windows PC Setup app with single-use 6-digit code">Download PC Setup</button>
            <button type="button" class="btn-ghost-sm" id="btn-copy-mobile-pair" aria-label="Copy 1-tap mobile pairing URL">Copy Mobile Pair URL</button>
          </div>
          <label style="display:block;font-size:var(--fs-sm);margin-top:10px;color:var(--text-muted)">
            Pair via 6-Digit Code (from PC):
            <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
              <input type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="24" class="input-field mono" id="input-pair-six-code" style="flex:1;min-width:140px" value="" placeholder="e.g. 482-917">
              <button type="button" class="btn-brass-sm" id="btn-claim-six-code">Connect Code</button>
            </div>
          </label>
          <label style="display:block;font-size:var(--fs-sm);margin-top:10px;color:var(--text-muted)">
            Or Paste <code>#pair=...</code> URL / Access Key:
            <input type="text" class="input-field mono pin-masked" id="input-pair-token" value="" placeholder="${isPaired ? 'Paired (paste new link to rotate)' : 'Paste #pair=... link or 64-hex key'}" autocomplete="off" spellcheck="false">
          </label>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="btn-ghost-sm" id="btn-apply-pair-token">Apply Pair Token</button>
            <button type="button" class="btn-ghost-sm" id="btn-copy-edge-deploy" aria-label="Copy Cloudflare Worker deploy command">Copy Edge Deploy Cmd</button>
          </div>
          <label style="display:block;font-size:var(--fs-sm);margin-top:10px;color:var(--text-muted)">
            Cloudflare Edge Relay URL (<code>wss://...</code>):
            <input type="url" class="input-field mono" id="input-edge-relay-url" value="${S.esc(effectiveEdgeUrl)}" placeholder="wss://theo-edge-relay.husseinbdeir.workers.dev/ws">
          </label>
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="btn-ghost-sm" id="btn-save-edge-relay">Save Edge URL</button>
          </div>
        </div>

        <div class="pairing-card" id="fleet-auth-qr-card">
          <div class="eyebrow">Authenticator App (Permanent 6-Digit Sign-In)</div>
          <p class="meta-timestamp" style="margin:6px 0">Replace temporary pairing codes across <strong>THEO</strong>, <strong>Planner</strong>, <strong>Memory Vault</strong>, and <strong>Fitness</strong> with 1-scan permanent SHA-256 authenticator codes &amp; your <code>Private/</code> E2EE key.</p>
          ${(() => {
            const st = S.fleetTotpStatus || {};
            const apps = st.apps && typeof st.apps === 'object' ? st.apps : {};
            const labels = [
              ['theo', 'THEO Remote'],
              ['planner', 'Planner'],
              ['memory', 'Memory Vault'],
              ['fitness', 'Fitness']
            ];
            return `<div class="fleet-totp-grid">${labels
              .map(([k, lbl]) => {
                const info = apps[k];
                const on = Boolean(info && info.enrolled);
                return `<span class="fleet-totp-pill ${on ? 'is-enrolled' : ''}">${on ? '●' : '○'} ${lbl}${on ? ` · v${Number(info.enrollGen || 1)}` : ''}</span>`;
              })
              .join('')}<span class="fleet-totp-pill ${Number(st.browserEpoch || 1) > 1 ? 'is-enrolled' : ''}">Browser Epoch · v${Math.max(1, Number(st.browserEpoch || 1))}</span></div>`;
          })()}
          ${
            S.fleetTotpStatus?.loaded && S.fleetTotpStatus?.fitnessReady === false
              ? `<p class="meta-timestamp" style="color:var(--amber);margin:4px 0">Note: <code>FITNESS_KEY</code> is not configured on this Edge Relay yet (Fitness TOTP stays skipped until deployed).</p>`
              : ''
          }
          ${
            S.fleetTotpStatus?.error
              ? `<p class="meta-timestamp" style="color:var(--crimson);margin:4px 0">${S.esc(S.fleetTotpStatus.error)}</p>`
              : ''
          }
          <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="btn-brass-sm" id="btn-gen-fleet-qr" ${!isPaired || S.fleetTotpBusy ? 'disabled' : ''}>${S.fleetTotpBusy ? 'Working…' : S.fleetTotpStatus?.enrolled ? 'Rotate Fleet Setup QR' : 'Generate Fleet Setup QR'}</button>
            ${
              isPaired
                ? `<button type="button" class="btn-ghost-sm" id="btn-revoke-fleet-browsers" ${S.fleetTotpBusy ? 'disabled' : ''}>Revoke Trusted Browsers</button>`
                : ''
            }
            ${
              S.fleetTotpStatus?.enrolled
                ? `<button type="button" class="btn-ghost-sm" id="btn-revoke-fleet-totp" ${S.fleetTotpBusy ? 'disabled' : ''}>Revoke All</button>`
                : ''
            }
          </div>
          ${
            S.activeFleetSetupQr
              ? `<div class="fleet-qr-panel">
                  <div class="fleet-qr-frame">${S.activeFleetSetupQr.svg}</div>
                  <div class="fleet-passcode-box">
                    <span class="fleet-passcode-lbl">6-Digit Setup Passcode</span>
                    <span class="fleet-passcode-val" id="fleet-setup-passcode">${S.esc(S.activeFleetSetupQr.passcodeFormatted)}</span>
                  </div>
                  <p class="meta-timestamp" style="margin:0">Open <strong>Authenticator</strong> → <strong>+ Add</strong> → Scan QR (or paste URI), then enter this passcode. Auto-hides in 2 minutes.</p>
                  <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
                    <button type="button" class="btn-ghost-sm" id="btn-copy-fleet-uri">Copy Encrypted Setup URI</button>
                    <button type="button" class="btn-ghost-sm" id="btn-hide-fleet-qr">Hide QR</button>
                  </div>
                </div>`
              : ''
          }
        </div>

        <div class="pairing-card">
          <div class="eyebrow">Bridge Endpoints</div>
          <p class="meta-timestamp" style="margin:6px 0">Loopback WebSocket (<code>127.0.0.1:4318/ws</code>), Cloudflare Edge WS, and Cloud Relay backstop.</p>
          <div class="mono" style="font-size:var(--fs-sm);margin-top:8px">
            <div><strong>Hosted PWA:</strong> ${S.esc(pwaUrl)}</div>
            <div style="margin-top:4px"><strong>Local Bridge:</strong> ${S.esc(lanUrl)}</div>
          </div>
          <label style="display:block;font-size:var(--fs-sm);margin-top:10px;color:var(--text-muted)">
            Custom Direct Bridge URL (optional opt-in LAN / Tunnel):
            <input type="url" class="input-field mono" id="input-custom-bridge" value="${S.esc(S.prefs.customBridgeUrl || '')}" placeholder="http://127.0.0.1:4318">
          </label>
          <button type="button" class="btn-brass-sm" id="btn-save-bridge" style="margin-top:8px">Save &amp; Probe Bridge</button>
        </div>

        <div class="pairing-card">
          <div class="eyebrow">Security &amp; Cache</div>
          <p class="meta-timestamp" style="margin:6px 0">Protect remote mobile access with a SHA-256 4-digit PIN lock on launch.</p>
          <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
            <button type="button" class="btn-ghost-sm" id="btn-set-pin">${hasPin ? 'Change / Clear 4-Digit PIN' : 'Enable 4-Digit PIN Lock'}</button>
            <a href="reset.html" class="btn-ghost-sm" data-reset-theo-cache="1" style="text-decoration:none;display:inline-flex;align-items:center">Reset PWA Cache</a>
          </div>
          <div id="pin-inline-editor" class="pin-inline-editor" hidden>
            ${
              hasPin
                ? `<label style="font-size:var(--fs-sm);color:var(--text-muted)">Current 4-digit PIN (required):<input type="text" inputmode="numeric" maxlength="4" class="input-field pin-masked" id="input-pin-current" placeholder="••••" autocomplete="off"></label>`
                : ''
            }
            <label style="font-size:var(--fs-sm);color:var(--text-muted)">New 4-digit PIN ${hasPin ? '(leave empty to disable PIN)' : ''}:<input type="text" inputmode="numeric" maxlength="4" class="input-field pin-masked" id="input-pin-next" placeholder="4 digits" autocomplete="off"></label>
            <div class="pin-editor-row">
              <button type="button" class="btn-brass-sm" id="btn-pin-editor-save">Save PIN</button>
              <button type="button" class="btn-ghost-sm" id="btn-pin-editor-cancel">Cancel</button>
            </div>
          </div>
        </div>
      `;
    }
    });
  }

  // Search THEO (⌘K; docs/premium-experience.md Wave 3). One sheet finds sessions and tools.
  //   - Nothing typed: the most recent conversations by time, then "All commands". No pinned routes.
  //   - Typed: exact titles, then sessions, then commands; a query that names a command, a leading ">" or "/", or the
  //     All commands list puts commands first. Old command wording still matches (aliases).
  //   - What was said (three characters or more) merges into the session's own row: one count and a jump to the text.
  //   - Focus stays in the input. The selected row is cmdActiveKey, kept by key when results arrive late, so a late
  //     reply never moves the selection and a phone keeps its keyboard.
  //   - Enter opens a session or a place at once. A command that changes something runs only when it was chosen (a
  //     press, or arrows then Enter); one that reaches other computers states its scope in #cmd-confirm first.
  let cmdPaletteMode = 'default'; // 'default' | 'commands' | 'repo-file'
  let cmdModeEntered = false; // "All commands" was opened from the search: Escape and Back return to it
  let cmdOpener = null; // what had focus when the sheet opened
  let cmdActiveKey = '';
  let cmdActiveExplicit = false; // the row was chosen with the arrow keys, or armed by a first Enter
  let cmdChecksOpen = false;
  let cmdConfirm = null; // { key, text } while a scope confirmation is showing
  let cmdArmedNote = '';
  let cmdSlow = { query: '', since: 0, timer: 0 };
  let cmdBound = false;

  function isCommandPaletteOpen() {
    const modal = S.$('cmd-modal');
    return Boolean(modal && !modal.hidden);
  }

  // The search is laid out inside the visible viewport, wherever the page has panned to, and never under an
  // on-screen keyboard: a sheet resting on the keys on a phone, the centred dialog on a tablet or a short window
  // (css/theo.css reads --cmd-vv-top and --cmd-vv-h while #cmd-modal.is-vv-fit).
  function fitCommandPalette() {
    const modal = S.$('cmd-modal');
    if (!modal || modal.hidden) return;
    const vv = window.visualViewport;
    const height = vv ? Math.round(Number(vv.height) || 0) : 0;
    modal.classList.toggle('is-vv-fit', height > 0);
    if (!height) {
      modal.style.removeProperty('--cmd-vv-top');
      modal.style.removeProperty('--cmd-vv-h');
      return;
    }
    modal.style.setProperty('--cmd-vv-top', Math.max(0, Math.round(Number(vv.offsetTop) || 0)) + 'px');
    modal.style.setProperty('--cmd-vv-h', Math.max(160, height) + 'px');
  }

  function bindCommandPalette() {
    if (cmdBound) return;
    const modal = S.$('cmd-modal');
    if (!modal) return;
    cmdBound = true;
    window.addEventListener('resize', fitCommandPalette);
    window.addEventListener('orientationchange', fitCommandPalette);
    if (window.visualViewport?.addEventListener) {
      window.visualViewport.addEventListener('resize', fitCommandPalette);
      window.visualViewport.addEventListener('scroll', fitCommandPalette);
    }
    // A press on a result never takes focus from the input: the keyboard stays where it is while the press lands,
    // so the row under the finger is the row that opens.
    const keepFocus = (ev) => {
      if (document.activeElement === S.$('cmd-input') && ev.target?.closest?.('#cmd-results button, #cmd-status button')) ev.preventDefault();
    };
    modal.addEventListener('pointerdown', keepFocus);
    modal.addEventListener('mousedown', keepFocus);
    modal.addEventListener('click', onCommandPaletteClick, true);
  }

  function openCommandPalette(opener, mode) {
    if (S.isPinLocked()) return;
    const modal = S.$('cmd-modal');
    const input = S.$('cmd-input');
    if (!modal || !input) return;
    bindCommandPalette();
    const from = opener && typeof opener === 'object' && 'currentTarget' in opener ? opener.currentTarget : opener;
    const wasHidden = modal.hidden;
    if (wasHidden) {
      // One layer at a time: a sheet or menu that led here closes before this opens
      document.querySelectorAll('dialog.phone-sheet[open]').forEach((sheet) => sheet.close());
      S.closeFloatingUiMenus?.();
      const active = document.activeElement;
      cmdOpener = (from && from.isConnected && from.offsetWidth ? from : null) ||
        (active && active !== document.body && active.offsetWidth ? active : null);
    }
    cmdPaletteMode = mode === 'repo-file' || mode === 'commands' ? mode : 'default';
    cmdModeEntered = false;
    cmdActiveKey = '';
    cmdActiveExplicit = false;
    cmdChecksOpen = false;
    cmdConfirm = null;
    cmdArmedNote = '';
    modal.hidden = false;
    if (wasHidden) S.pushUiHistoryState('cmd-modal');
    input.value = '';
    renderCommandPaletteResults('');
    fitCommandPalette();
    // Inside the opening press, so a phone raises its keyboard; once more for a press that settles focus late
    input.focus({ preventScroll: true });
    setTimeout(() => {
      if (isCommandPaletteOpen() && !cmdConfirm && !modal.contains(document.activeElement)) input.focus({ preventScroll: true });
    }, 30);
  }

  function closeCommandPalette(opts) {
    const modal = S.$('cmd-modal');
    const wasOpen = Boolean(modal && !modal.hidden);
    if (modal) modal.hidden = true;
    // Opening took a history entry so Back closes the sheet. Any other close steps back off it, as the notifications
    // panel does: no dead Back press is left behind, and whatever the chosen result pushes is made after the step.
    if (wasOpen && opts?.fromBack !== true && history.state?.overlay === 'cmd-modal' && !notifHistoryStepPending) {
      startNotifHistoryStep();
    }
    cmdPaletteMode = 'default';
    cmdModeEntered = false;
    cmdConfirm = null;
    cmdArmedNote = '';
    clearTimeout(cmdSlow.timer);
    cmdSlow = { query: '', since: 0, timer: 0 };
    if (wasOpen) {
      // Focus goes back to what opened the sheet; whatever the chosen result opens may then take it
      const heldFocus = document.activeElement === document.body || modal.contains(document.activeElement);
      const back = cmdOpener && cmdOpener.isConnected && cmdOpener.offsetWidth
        ? cmdOpener
        : S.isPhoneHome() ? [...document.querySelectorAll('.phone-menu-trigger')].find((el) => el.offsetWidth) : null;
      cmdOpener = null;
      if (heldFocus && back) back.focus({ preventScroll: true });
      const visibleQ =
        S.prefs.activeTab === 'sessions'
          ? S.$('sess-search-input')?.value || ''
          : S.$('ide-sidebar-search')?.value || '';
      const visibleProv =
        S.prefs.activeTab === 'sessions'
          ? S.prefs.sessProvider || 'all'
          : S.prefs.sidebarProvider || 'all';
      if (visibleQ.trim().length >= 3) {
        if (
          String(S.transcriptSearchState?.query || '').trim().toLowerCase() !==
          visibleQ.trim().toLowerCase()
        ) {
          S.scheduleTranscriptSearch?.(visibleQ, {
            immediate: true,
            includeOutput: false,
            provider: visibleProv
          });
        }
      } else if (S.transcriptSearchState?.query) {
        S.scheduleTranscriptSearch?.('', { immediate: true });
      }
    }
  }

  function setCommandPaletteMode(mode, entered = false) {
    const input = S.$('cmd-input');
    cmdPaletteMode = mode;
    cmdModeEntered = Boolean(entered);
    cmdActiveKey = '';
    cmdActiveExplicit = false;
    cmdConfirm = null;
    cmdArmedNote = '';
    if (input) input.value = '';
    if (S.transcriptSearchState?.query) S.scheduleTranscriptSearch?.('', { immediate: true });
    renderCommandPaletteResults('');
    S.$('cmd-results').scrollTop = 0;
    input?.focus({ preventScroll: true });
  }

  // One layer back: a scope confirmation, then the All commands list opened from the search, then the sheet itself.
  // Returns true while the sheet stays open.
  function dismissCommandPaletteLayer(fromBack = false) {
    if (!isCommandPaletteOpen()) return false;
    if (cmdConfirm) {
      closeCommandConfirm(true);
      return true;
    }
    if (cmdPaletteMode === 'commands' && cmdModeEntered) {
      setCommandPaletteMode('default');
      return true;
    }
    closeCommandPalette({ fromBack });
    return false;
  }

  // Back (popstate, js/app.js) has already used the sheet's history entry: a layer that stays open takes a new one.
  function backOutOfCommandPalette() {
    if (dismissCommandPaletteLayer(true)) S.pushUiHistoryState('cmd-modal');
  }

  // Typing (js/app.js input listener). What was said is searched only by the plain search: the All commands list,
  // a ">" or "/" query and the file picker never send a transcript query.
  function handleCommandPaletteInput(value) {
    const text = String(value || '');
    const plain = cmdPaletteMode === 'default' && !/^\s*[>/]/.test(text);
    if (plain) S.scheduleTranscriptSearch(text, { provider: 'all' });
    else if (S.transcriptSearchState?.query) S.scheduleTranscriptSearch('', { immediate: true });
    // New words are a new question: the selection starts over. Results that arrive late for the same words keep it.
    cmdActiveKey = '';
    cmdActiveExplicit = false;
    cmdArmedNote = '';
    renderCommandPaletteResults(text);
  }

  // A background link check that verifiably passed: its prompt names a token, its own last reply is exactly that
  // token, and nothing about it is waiting, running or failed. The wording of a prompt alone never qualifies a row: a
  // check whose token is missing (a title cut short with no saved prompt to read it from) or differs from the reply
  // stays its own line, as does a row the owner named. Nothing in the saved history is changed.
  function isVerifiedLinkCheck(row, requests) {
    if (!row || row.archived || row.customTitle || row.titleLocked || row.titleSource === 'user' || row.titleSource === 'generated' || row.releaseContinuity != null) return false;
    const reply = String(row.lastAssistantText || '').trim();
    if (!/^THEO-OK-[a-f0-9]{16,64}$/i.test(reply)) return false;
    const title = String(row.title || '');
    if (!/^Read-only link check\b/i.test(title)) return false;
    const token = /THEO-OK-[a-f0-9]{16,64}(?![a-f0-9])/i;
    const saved = (S.threadsCache?.[row.id]?.messages || []).find((m) => m && m.role === 'user');
    const asked = token.exec(title) || token.exec(String(saved?.text || ''));
    if (!asked || asked[0].toLowerCase() !== reply.toLowerCase()) return false;
    if (requests.has(row.id) || phoneRunning(row)) return false;
    return !/^(working|waiting|needs_input|error|failed|interrupted)$/i.test(String(row.status || ''));
  }

  function commandPaletteOffline() {
    return navigator.onLine === false || Boolean(S.isSurfaceOffline?.() && S.hasAnyPairingCredentials?.());
  }

  function commandPaletteSessions(includeArchived) {
    const hideDesktop = S.isClaudeDesktopHidden?.();
    return (S.appState?.rows || []).filter((r) => r?.id && !r.draft && (includeArchived || !r.archived) &&
      !(hideDesktop && S.isClaudeDesktopRow(r) && !r.open));
  }

  // Every command, by short verb and noun. `aliases` keep the wording these rows had before, so a phrase the owner
  // learned still finds them. guard: '' opens or shows something, 'state' changes something here, 'scope' changes
  // something on other computers and is confirmed with its reach. `local` acts run in this file.
  function commandPaletteItems() {
    const phone = S.isPhoneHome();
    const tid = S.cleanTargetThreadId?.(S.prefs.selectedThreadId) || '';
    const inThread = Boolean(S.prefs.activeTab === 'chat' && tid && !S.isNewSessionMode());
    const pf = S.getUnifiedFleetDevices?.() || [];
    const quietTarget =
      (S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? pf.find((d) => d && d.id === S.prefs.selectedDeviceFilter)
        : null) ||
      pf.find((d) => d && d.online) ||
      pf[0] ||
      null;
    const quietOn = Boolean(
      quietTarget &&
        (S.getEffectiveQuietHostInfo
          ? S.getEffectiveQuietHostInfo(quietTarget).quietHost
          : quietTarget.hostPower?.quietHost)
    );
    const quietPower = quietTarget && S.formatHostPowerBadge ? S.formatHostPowerBadge(quietTarget) : '';
    const quietLeft = quietOn && quietTarget && S.getEffectiveQuietHostInfo
      ? (() => {
          const end = Number(S.getEffectiveQuietHostInfo(quietTarget).quietExpiresAt || 0);
          return end > 0 && S.quietHostLeftText
            ? S.quietHostLeftText({ hostPower: { quietHost: true, quietExpiresAt: end } })
            : '';
        })()
      : '';
    const quietName = quietTarget ? quietTarget.name || quietTarget.id : '';
    const items = [
      { act: 'new-session', local: true, title: 'New session', sub: 'Start writing', aliases: ['new chat', 'new draft', 'start session'] },
      ...(hasSignedInProviderRemote('antigravity')
        ? [{ act: 'new-agy', title: 'New Antigravity session', sub: '', aliases: ['+ New Google Antigravity Session', 'gemini'] }]
        : []),
      ...(hasSignedInProviderRemote('claude')
        ? [{ act: 'new-claude', title: 'New Claude Code session', sub: '', aliases: ['+ New Claude Code Session'] }]
        : []),
      ...(canStartProviderSession('codex') ? [{ act: 'new-codex', title: 'New Codex session', sub: '', aliases: ['+ New Codex Session', 'chatgpt'] }] : []),
      ...(inThread ? [{ act: 'find-in-chat', local: true, title: 'Find in this chat', sub: phone ? '' : `${S.MOD_KEY}F`, aliases: ['Find in Thread', 'search this conversation'] }] : []),
      { act: 'tab-sessions', title: 'Sessions', sub: 'Filter, search and history', aliases: ['Open All Sessions (Filter, Search & History)', 'all sessions', 'history'] },
      { act: 'tab-workspaces', title: 'Repositories', sub: 'Git and unsaved work', aliases: ['Open Repos & Git Inspector', 'repos', 'git inspector'] },
      { act: 'tab-pulse', title: 'Accounts & usage', sub: 'Approvals, accounts and quotas', aliases: ['Open Pulse Overview (Approvals, Accounts & Quotas)', 'pulse', 'quota'] },
      { act: 'tab-analytics', title: 'Settings & devices', sub: 'Pairing, appearance and diagnostics', aliases: ['Open Settings & Fleet Pairing', 'fleet pairing', 'devices'] },
      ...(S.inboxFitsWidth?.()
        ? [{ act: 'open-inbox', title: 'Inbox', sub: 'Requests waiting on you', aliases: ['Open Inbox (Needs You)', 'needs you'] }]
        : []),
      ...(phone ? [] : [{ act: 'open-home', title: 'Home', sub: 'Workbench overview', aliases: ['Open Home Tab'] }]),
      ...(S.getReopenableClosedTabId?.()
        ? [{ act: 'reopen-closed-tab', title: 'Reopen closed tab', sub: phone ? '' : 'Alt+Shift+T', aliases: ['Reopen Closed Tab'] }]
        : []),
      { act: 'attach-file', title: 'Attach photo or file', sub: 'To the message', aliases: ['Attach File or Photo to Prompt', 'upload'] },
      { act: 'pick-repo-file', title: 'Attach workspace or changed file', sub: 'To the message', aliases: ['Attach Workspace / Modified Git File (@Repo)', '@repo', 'mention repo'] },
      { act: 'inspector', title: 'Files & Preview', sub: phone ? 'Files, Git and tasks' : `Inspector · ${S.MOD_KEY}I`, aliases: ['Toggle Split Inspector (Files & Preview, Git, Tasks & Outline)', 'inspector', 'outline'] },
      { act: 'bgtasks', title: 'Background tasks', sub: 'Running tasks and subagents', aliases: ['Inspect Background Tasks & Subagents', 'subagents'] },
      { act: 'recommend', title: 'Recommend account and model', sub: 'For the message being written', aliases: ['Recommend Account & Model for Prompt', 'pool advisor'] },
      { act: 'opus-audit', guard: 'state', title: 'Opus route: cross-check a diff or spec', sub: 'Sets the draft to the Opus pool', aliases: ['Opus 5.5: Cross-Check Diff / Spec (Free Pool)'] },
      { act: 'opus-propagate', guard: 'state', title: 'Opus route: propagate across 5 verticals', sub: 'Sets the draft to the Opus pool', aliases: ['Opus 5.5: Propagate Across 5 Verticals'] },
      { act: 'opus-prose', guard: 'state', title: 'Opus route: trilingual copy and documents', sub: 'Sets the draft to the Opus pool', aliases: ['Opus 5.5: Trilingual Copy & Executive Docs'] },
      ...(inThread
        ? [
            { act: 'compact', guard: 'state', title: 'Compact this session', sub: 'Frees context window', aliases: ['Run /compact on Active Session', '/compact'] },
            { act: 'pin-chat', guard: 'state', title: 'Pin or unpin this chat', sub: 'In the session list', aliases: ['Pin / Unpin Active Chat in Session List'] }
          ]
        : []),
      ...(quietTarget
        ? [{
            act: 'toggle-quiet-host',
            guard: 'scope',
            title: quietOn ? 'Turn off Quiet Host' : 'Turn on Quiet Host for 2 hours',
            sub: `${quietName}${quietPower ? ` · ${quietPower}` : ''}${quietLeft ? ` · ends in ${quietLeft}` : ''} · one lane at a time`,
            confirm: quietOn ? `Turn off Quiet Host on ${quietName}?` : `Turn on Quiet Host for 2 hours on ${quietName}? It runs one lane at a time.`,
            aliases: ['Enable Quiet Host for 2h (1-Lane Desk Mode)', 'Disable Quiet Host (1-Lane Desk Mode)', 'desk mode', 'host power']
          }]
        : []),
      { act: 'toggle-smart-fold', guard: 'state', title: `${S.isSmartFoldEnabled?.() ? 'Turn off' : 'Turn on'} Smart Fold`, sub: 'List only chats open in a tab', aliases: ['Enable Smart Fold Sidebar Mode (Open Tab Chats Only)', 'Disable Smart Fold Sidebar Mode (Open Tab Chats Only)'] },
      { act: 'toggle-compact-rows', guard: 'state', title: `${S.isCompactRowsEnabled?.() ? 'Turn off' : 'Turn on'} Compact session rows`, sub: 'One-line sidebar and session list', aliases: ['compact mode', 'one-line session titles', 'row height'] },
      ...(S.getTitleUpgradeScope?.()?.supported
        ? [
            { act: 'review-history-titles', title: 'Review older session titles', sub: 'Preview and selectively apply title upgrades', aliases: ['history title preview', 'upgrade titles'] },
            ...(S.getLastTitleUndoBatch?.()?.batchId
              ? [{ act: 'undo-history-titles', guard: 'state', title: 'Undo last session title apply', sub: 'Restore previous titles', aliases: ['undo title changes'] }]
              : [])
          ]
        : []),
      { act: 'toggle-3p-quota', guard: 'state', title: `${S.isThirdPartyQuotaHidden() ? 'Show' : 'Hide'} Antigravity Claude & GPT quota`, sub: 'Quota display', aliases: ['Show Antigravity Claude & GPT Quota Pool', 'Hide Antigravity Claude & GPT Quota Pool'] },
      { act: 'palette', title: 'Colour palette', sub: 'Graphite, Velvet, Espresso, Daylight', aliases: ['Switch Color Palette (Graphite · Velvet · Espresso · Daylight)', 'appearance', 'color'] },
      { act: 'theme', guard: 'state', title: 'Switch dark or daylight theme', sub: 'Appearance', aliases: ['Switch Dark / Daylight Theme', 'light mode', 'dark mode'] },
      { act: 'push-test', guard: 'state', title: 'Send a test notification', sub: 'Turns notifications on if they are off', aliases: ['Enable / Test Web Push Notifications', 'push'] },
      { act: 'sync', guard: 'state', title: 'Sync now', sub: 'With the PC and Cloud Relay', aliases: ['Sync with the PC & Cloud Relay Now', 'reconnect', 'refresh'] },
      { act: 'pwa-speed', title: 'PWA Speed', sub: 'Diagnostics', aliases: ['Settings · Automatic checks, app performance and reports', 'performance'] },
      { act: 'open-memory-vault', title: 'Memory Vault ↗', sub: 'Opens outside THEO', aliases: ['Open THEO Memory Vault (Reports, Notes & Docs)', 'reports', 'notes'] },
      ...(phone ? [] : [{ act: 'shortcuts', title: 'Keyboard shortcuts', sub: '?', aliases: ['Keyboard Shortcuts', 'help'] }])
    ];
    for (const it of items) {
      it.key = 'c:' + it.act;
      it.hay = [it.title, it.sub, ...(it.aliases || [])].join(' \n ').toLowerCase();
    }
    return items;
  }

  // How well a command answers the words typed: 3 its title or an alias exactly, 2 a title or alias that starts with
  // them (a command query: it leads the results), 1 mentioned somewhere in its wording, 0 not at all.
  function commandMatchScore(it, q) {
    if (!q) return 1;
    const names = [it.title, ...(it.aliases || [])].map((s) => String(s).toLowerCase());
    if (names.includes(q)) return 3;
    if (q.length >= 2 && names.some((n) => n.startsWith(q) || n.replace(/^[^a-z0-9]+/, '').startsWith(q))) return 2;
    return it.hay.includes(q) ? 1 : 0;
  }

  function commandRowHtml(it) {
    return `
      <button type="button" class="cmd-item cmd-command${it.current ? ' is-current' : ''}" role="option" tabindex="-1" data-cmd-key="${S.esc(it.key)}" data-cmd-kind="command"${it.local ? ` data-cmd-local="${S.esc(it.act)}"` : ` data-cmd-act="${S.esc(it.act)}"`}${it.guard ? ` data-cmd-guard="${it.guard}"` : ''}${it.confirm ? ` data-cmd-confirm-text="${S.esc(it.confirm)}"` : ''}>
        <strong>${it.current ? '<span class="cmd-check" aria-hidden="true">✓</span>' : ''}${S.esc(it.title)}</strong>
        ${it.sub ? `<span class="meta-timestamp">${S.esc(it.sub)}</span>` : ''}
      </button>`;
  }

  function sessionRowHtml(r, ctx, extra = '') {
    const title = isVerifiedLinkCheck(r, ctx.requests) ? 'Workspace link check' : phoneSessionTitle(r);
    const hint = ctx.hints.get(r.id) || '';
    const host = ctx.multiHost ? r.deviceName || S.fleetDevicesMap.get(r.deviceId)?.name || '' : '';
    const detail = [...new Set([
      r.folder || '',
      hint,
      host,
      S.providerLabel(S.providerOfFeature(r.provider, 'provider_ui_label')),
      r.archived ? 'History' : String(phoneState(r, ctx.requests)).replace(/^idle$/i, ''),
      S.shortSidebarAge(S.getRowLastWorkedMs(r))
    ].filter(Boolean))].join(' · ');
    const hit = ctx.hitById ? ctx.hitById.get(r.id) : null;
    const count = Number(hit?.matchCount || 0);
    const jump = count > 0
      ? `<button type="button" class="cmd-hit-jump tabular" tabindex="-1" data-open-search-hit="${S.esc(r.id)}" aria-label="Jump to ${count} match${count === 1 ? '' : 'es'} in ${S.esc(title)}">${count} in chat ›</button>`
      : '';
    return `
      <div class="cmd-row${jump ? ' has-jump' : ''}" role="presentation">
        <button type="button" class="cmd-item cmd-session${r.archived ? ' is-archived' : ''}" role="option" tabindex="-1" data-cmd-key="s:${S.esc(r.id)}" data-cmd-kind="session" data-cmd-act="" data-cmd-thread="${S.esc(r.id)}"${extra}>
          <strong>${S.esc(title)}</strong>
          <span class="meta-timestamp">${S.esc(detail)}</span>
        </button>${jump}
      </div>`;
  }

  function renderCommandPaletteResults(query) {
    const resEl = S.$('cmd-results');
    const modal = S.$('cmd-modal');
    if (!resEl) return;
    const rawQ = String(query || '').trim().toLowerCase();
    const input = S.$('cmd-input');
    const titleEl = S.$('cmd-title');
    const modeTitle = cmdPaletteMode === 'repo-file' ? 'Attach workspace or file' : cmdPaletteMode === 'commands' ? 'All commands' : 'Search THEO';
    const modeHint = cmdPaletteMode === 'repo-file' ? 'Filter workspaces and changed files…' : cmdPaletteMode === 'commands' ? 'Filter commands…' : 'Search sessions and tools…';
    if (modal && modal.dataset.cmdMode !== cmdPaletteMode) modal.dataset.cmdMode = cmdPaletteMode;
    if (titleEl && titleEl.textContent !== modeTitle) titleEl.textContent = modeTitle;
    if (input && input.placeholder !== modeHint) input.placeholder = modeHint;
    const paint = (html, status = '', statusAct = '') => {
      const keepTop = resEl.scrollTop;
      resEl.innerHTML = html;
      resEl.scrollTop = keepTop;
      const options = [...resEl.querySelectorAll('.cmd-item')];
      // aria-activedescendant needs an id on every row; a row that has its own (All commands, Back, the checks
      // group) keeps it
      options.forEach((el, i) => { if (!el.id) el.id = 'cmd-opt-' + i; });
      if (cmdActiveKey && !options.some((el) => el.dataset.cmdKey === cmdActiveKey)) {
        cmdActiveKey = '';
        cmdActiveExplicit = false;
        cmdArmedNote = '';
      }
      paintCommandPaletteActive();
      const statusEl = S.$('cmd-status');
      if (statusEl) {
        const text = cmdArmedNote || status;
        const sig = text + '|' + (cmdArmedNote ? '' : statusAct);
        if (statusEl.dataset.sig !== sig) {
          statusEl.dataset.sig = sig;
          statusEl.replaceChildren(document.createTextNode(text));
          if (statusAct && !cmdArmedNote) {
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.id = 'cmd-retry';
            retry.textContent = statusAct;
            statusEl.append(' ', retry);
          }
        }
        statusEl.hidden = !text;
      }
      syncCommandConfirm();
    };

    if (cmdPaletteMode === 'repo-file') {
      const q = rawQ;
      const repoItems = [];
      for (const w of S.appState?.workspaces || []) {
        repoItems.push({
          title: `[${w.name}] Workspace Root`,
          sub: `${w.group || 'BHFIRMS'} · ⎇ ${w.branch || 'main'}${w.dirtyCount ? ` · ${w.dirtyCount} modified` : ''}`,
          repoLabel: `[${w.name}]`,
          repoPath: w.path || w.name
        });
        const det = S.workspacesDetailCache[w.id];
        if (det && Array.isArray(det.files)) {
          for (const f of det.files.slice(0, 20)) {
            const fPath = f.path || f.file || '';
            if (fPath) {
              repoItems.push({
                title: `[${w.name}] ${fPath}`,
                sub: `Modified (${f.status || 'M'}) · ⎇ ${w.branch || 'main'}`,
                repoLabel: `[${w.name}] ${fPath}`,
                repoPath: `${w.path ? w.path + '/' : ''}${fPath}`
              });
            }
          }
        }
      }
      const rawMatchedRepos = repoItems.filter(
        (it) => !q || `${it.title} ${it.sub}`.toLowerCase().includes(q)
      );
      const matchedRepos = S.rankByFreq(
        rawMatchedRepos,
        'repos',
        (it) => String(it.repoLabel || '').replace(/^[\[]|[\]]$/g, '').split(' ')[0]
      );
      paint(
        matchedRepos
          .slice(0, 16)
          .map(
            (it) => `
          <button type="button" class="cmd-item" role="option" tabindex="-1" data-cmd-key="r:${S.esc(it.repoLabel)}" data-cmd-kind="repo" data-cmd-attach-repo="${S.esc(it.repoLabel)}" data-cmd-repo-path="${S.esc(it.repoPath)}">
            <strong>${S.esc(it.title)}</strong>
            <span class="meta-timestamp">${S.esc(it.sub)}</span>
          </button>
        `
          )
          .join('') || `<div class="cmd-empty">${q ? 'No workspace or changed file matches.' : 'No workspaces are listed for this computer yet.'}</div>`
      );
      return;
    }

    // A leading ">" or "/" asks for commands by name, as the All commands list does
    const prefixed = cmdPaletteMode === 'default' && /^[>/]/.test(rawQ);
    const q = prefixed ? rawQ.replace(/^[>/]\s*/, '') : rawQ;
    const commandsFirst = prefixed || cmdPaletteMode === 'commands';
    const items = commandPaletteItems();
    const requests = collectPhoneRequests();
    const multiHost = (S.getUnifiedFleetDevices?.() || []).length > 1;
    const byRecent = (a, b) => S.getRowLastWorkedMs(b) - S.getRowLastWorkedMs(a);
    const section = (id, label, count = '') =>
      `<div class="cmd-section" role="presentation" data-cmd-section="${id}"><span>${label}</span>${count ? `<span class="ide-group-pill tabular">${count}</span>` : ''}</div>`;
    const backRow = cmdPaletteMode === 'commands' && cmdModeEntered
      ? `<button type="button" class="cmd-item cmd-nav" role="option" tabindex="-1" id="cmd-back" data-cmd-key="nav:back" data-cmd-kind="back"><strong>‹ Search sessions</strong></button>`
      : '';

    if (cmdPaletteMode === 'commands') {
      const scored = items.map((it) => ({ it, score: commandMatchScore(it, q) })).filter((x) => x.score > 0);
      const ranked = q
        ? scored.sort((a, b) => b.score - a.score).map((x) => x.it)
        : S.rankByFreq(scored.map((x) => x.it), 'commands', (it) => it.act);
      paint(
        backRow + (ranked.length
          ? section('commands', 'Commands', String(ranked.length)) + ranked.map(commandRowHtml).join('')
          : `<div class="cmd-empty">No command matches “${S.esc(q)}”.</div>`)
      );
      return;
    }

    if (!q) {
      const recent = commandPaletteSessions(false).sort(byRecent);
      const more = `<button type="button" class="cmd-item cmd-nav" role="option" tabindex="-1" id="cmd-all-commands" data-cmd-key="nav:commands" data-cmd-kind="more"><strong>All commands</strong><span class="cmd-chev" aria-hidden="true">›</span></button>`;
      if (!recent.length || prefixed) {
        // No history to resume (or commands asked for by name): New session leads, then every command
        const ranked = S.rankByFreq(items.filter((it) => it.act !== 'new-session'), 'commands', (it) => it.act);
        const lead = items.find((it) => it.act === 'new-session');
        paint(
          (prefixed ? '' : `<div class="cmd-empty">No conversations yet.</div>`) +
            section('commands', 'Commands') + [lead, ...ranked].filter(Boolean).map(commandRowHtml).join('')
        );
        return;
      }
      const pool = recent.slice(0, 40);
      const checks = pool.filter((r) => isVerifiedLinkCheck(r, requests));
      const grouped = checks.length >= 2 ? new Set(checks.map((r) => r.id)) : new Set();
      const shown = pool.filter((r) => !grouped.has(r.id)).slice(0, 8);
      const ctx = { requests, multiHost, hitById: null, hints: phoneTitleHints(cmdChecksOpen ? [...shown, ...checks] : shown) };
      const firstCheck = checks[0];
      const groupHtml = grouped.size
        ? `<button type="button" class="cmd-item cmd-nav cmd-checks" role="option" tabindex="-1" id="cmd-checks-toggle" data-cmd-key="nav:checks" data-cmd-kind="checks" aria-expanded="${cmdChecksOpen ? 'true' : 'false'}">
            <strong>${grouped.size} link checks passed</strong>
            <span class="meta-timestamp">${S.esc(S.shortSidebarAge(S.getRowLastWorkedMs(firstCheck)))} · ${cmdChecksOpen ? 'Hide' : 'Show all'}</span>
          </button>${cmdChecksOpen ? checks.map((r) => sessionRowHtml(r, ctx, ' data-cmd-check="1"')).join('') : ''}`
        : '';
      // A real conversation always leads, even when the newest rows are checks. After it the group sits where its
      // newest check would have been, so the rest of the list stays in time order.
      let placed = false;
      let html = section('recent', 'Recent');
      shown.forEach((r, i) => {
        if (groupHtml && !placed && i > 0 && byRecent(firstCheck, r) <= 0) {
          html += groupHtml;
          placed = true;
        }
        html += sessionRowHtml(r, ctx);
      });
      if (groupHtml && !placed) html += groupHtml;
      paint(html + more, commandPaletteOffline() ? 'Offline. Showing what this device already has.' : '');
      return;
    }

    // Typed: sessions by title (exact first, then newest), commands by how well they answer, then what was said
    const titleOf = (r) => phoneSessionTitle(r).toLowerCase();
    const canonOf = (r) => (S.getCanonicalSessionTitle ? S.getCanonicalSessionTitle(r, '') : String(r.title || '')).toLowerCase();
    const aliasesOf = (r) => (S.getSafeSessionAliases?.(r) || []).join(' \n ').toLowerCase();
    const matchedRows = commandPaletteSessions(true).filter((r) =>
      `${titleOf(r)} \n ${canonOf(r)} \n ${aliasesOf(r)} \n ${String(r.folder || '').toLowerCase()} \n ${S.providerLabel(S.providerOfFeature(r.provider, 'provider_ui_label')).toLowerCase()}`.includes(q));
    const exactRows = matchedRows.filter((r) => titleOf(r) === q || canonOf(r) === q).sort(byRecent);
    const exactIds = new Set(exactRows.map((r) => r.id));
    const otherRows = matchedRows.filter((r) => !exactIds.has(r.id)).sort((a, b) =>
      (titleOf(b).startsWith(q) ? 1 : 0) - (titleOf(a).startsWith(q) ? 1 : 0) || (a.archived ? 1 : 0) - (b.archived ? 1 : 0) || byRecent(a, b));
    const sessionRows = [...exactRows, ...otherRows].slice(0, 8);
    const scored = items.map((it) => ({ it, score: commandMatchScore(it, q) })).filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const leadCmds = scored.filter((x) => commandsFirst || x.score >= 2).map((x) => x.it).slice(0, commandsFirst ? 12 : 4);
    const leadKeys = new Set(leadCmds.map((it) => it.key));
    const tailCmds = scored.filter((x) => !leadKeys.has(x.it.key)).map((x) => x.it).slice(0, 6);

    const showContentSearch = !commandsFirst && q.length >= 3;
    const tsState = S.transcriptSearchState || {};
    const tsCurrent = String(tsState.query || '').trim().toLowerCase() === q;
    const listedIds = new Set(sessionRows.map((r) => r.id));
    const contentHits = showContentSearch
      ? S.getFilteredTranscriptHits({ query: q, providerFilter: 'all', deviceFilter: 'all', excludeIds: listedIds }).slice(0, 10)
      : [];
    const ctx = { requests, multiHost, hitById: showContentSearch && tsCurrent ? tsState.hitBySessionId : null, hints: phoneTitleHints(sessionRows) };

    const exactHtml = sessionRows.filter((r) => exactIds.has(r.id)).map((r) => sessionRowHtml(r, ctx)).join('');
    const restRows = sessionRows.filter((r) => !exactIds.has(r.id));
    const restHtml = restRows.map((r) => sessionRowHtml(r, ctx)).join('');
    const leadHtml = leadCmds.length ? section('commands', 'Commands') + leadCmds.map(commandRowHtml).join('') : '';
    const tailHtml = tailCmds.length ? section('commands', leadCmds.length ? 'More commands' : 'Commands') + tailCmds.map(commandRowHtml).join('') : '';
    const sessionsHtml = exactHtml || restHtml ? section('sessions', 'Sessions') + exactHtml + restHtml : '';
    // An exact title always leads; a command query puts its commands before the other sessions
    const primaryHtml = leadCmds.length && !exactHtml
      ? leadHtml + sessionsHtml + tailHtml
      : leadCmds.length
        ? section('sessions', 'Sessions') + exactHtml + leadHtml + (restHtml ? section('sessions', 'More sessions') + restHtml : '') + tailHtml
        : sessionsHtml + tailHtml;

    const hitsHtml = contentHits
      .map((hit) => {
        const row = (S.appState?.rows || []).find((r) => r && r.id === hit.sessionId) || null;
        const titleTxt = row ? phoneSessionTitle(row) : hit.title || hit.fallbackTitle || String(hit.sessionId || '').slice(0, 8);
        const countBadge =
          Number(hit.matchCount || 0) > 1
            ? `<span class="search-hit-count tabular">${hit.matchCount}</span>`
            : '';
        const where = [hit.folder || '', hit.archived ? 'History' : '', hit.deviceName && multiHost ? hit.deviceName : ''].filter(Boolean).join(' · ');
        return `
          <button type="button" class="cmd-item cmd-search-hit-item${hit.archived ? ' is-archived' : ''}" role="option" tabindex="-1" data-cmd-key="h:${S.esc(hit.sessionId)}" data-cmd-kind="hit" data-open-search-hit="${S.esc(hit.sessionId)}" data-session-prov="${S.providerOfFeature(hit.provider, 'provider_ui_label')}">
            <span class="search-hit-head">
              <span class="prov-glyph">${S.PROVIDER_ICONS[S.providerOfFeature(hit.provider, 'provider_ui_label')]}</span>
              <strong>${S.esc(titleTxt)}</strong>
              ${countBadge}
            </span>
            <span class="search-hit-snippet">${S.formatSearchSnippetHtml(hit.bestHit?.snippet)}</span>
            ${where ? `<span class="meta-timestamp">${S.esc(where)}</span>` : ''}
          </button>`;
      })
      .join('');
    const loading = Boolean(showContentSearch && tsState.loading && tsCurrent);
    const includeOutput = Boolean(tsState.includeOutput);
    const bandHtml = showContentSearch
      ? `${hitsHtml ? section('mentions', 'Mentioned in conversation', String(contentHits.length)) + hitsHtml : ''}<div class="search-band-footer"><button type="button" class="search-output-pill" data-toggle-search-output="1" aria-pressed="${includeOutput ? 'true' : 'false'}">${includeOutput ? '✓ Including command output' : '+ Search command output too'}</button></div>`
      : '';

    // What the list can and cannot say right now: still searching, slow enough to retry, offline, partial, or empty
    let status = '';
    let statusAct = '';
    if (loading) {
      if (cmdSlow.query !== q) {
        clearTimeout(cmdSlow.timer);
        cmdSlow = { query: q, since: Date.now(), timer: setTimeout(() => {
          if (isCommandPaletteOpen()) renderCommandPaletteResults(S.$('cmd-input')?.value || '');
        }, 8200) };
      }
      const slow = Date.now() - cmdSlow.since >= 8000;
      status = slow ? 'Still searching what was said. Titles and commands are complete.' : 'Searching what was said…';
      statusAct = slow ? 'Retry' : '';
    } else {
      clearTimeout(cmdSlow.timer);
      cmdSlow = { query: '', since: 0, timer: 0 };
      const missed = showContentSearch && tsCurrent ? tsState.offlineHosts || [] : [];
      const missedIds = new Set(missed.map((h) => String(h?.deviceId || '')));
      const fleet = (S.getUnifiedFleetDevices?.() || []).filter((d) => d && d.id);
      if (commandPaletteOffline()) status = 'Offline. Showing what this device already has.';
      else if (missed.length && fleet.length && fleet.every((d) => missedIds.has(String(d.id)))) {
        // No computer answered: the search of what was said did not run anywhere but on this device
        status = 'Conversation search is unavailable right now. Titles, commands and this device’s copies are shown.';
        statusAct = 'Retry';
      } else if (missed.length) {
        status = 'Partial history: ' + S.formatSearchOfflineNote(missed, false, true) + '.';
      }
    }
    const anyRow = Boolean(primaryHtml || hitsHtml);
    const emptyHtml = anyRow ? '' : loading
      ? ''
      : showContentSearch && tsCurrent && tsState.partial
        ? '<div class="cmd-empty">No matches in the sessions searched so far.</div>'
        : `<div class="cmd-empty">No matches for “${S.esc(q)}”.${commandPaletteOffline() ? ' Reconnect to search what was said on your computers.' : ''}</div>`;
    paint(primaryHtml + emptyHtml + bandHtml, status, statusAct);
  }

  function commandPaletteOptions() {
    return [...(S.$('cmd-results')?.querySelectorAll('.cmd-item') || [])];
  }

  function paintCommandPaletteActive() {
    const input = S.$('cmd-input');
    let activeId = '';
    for (const el of commandPaletteOptions()) {
      const on = Boolean(cmdActiveKey && el.dataset.cmdKey === cmdActiveKey);
      el.classList.toggle('is-active', on);
      el.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) activeId = el.id;
    }
    if (!input) return;
    if (activeId) input.setAttribute('aria-activedescendant', activeId);
    else input.removeAttribute('aria-activedescendant');
  }

  function moveCommandPaletteActive(step) {
    const options = commandPaletteOptions();
    if (!options.length) return;
    const cur = options.findIndex((el) => el.dataset.cmdKey === cmdActiveKey);
    const next = cur < 0 ? (step > 0 ? 0 : options.length - 1) : (cur + step + options.length) % options.length;
    cmdActiveKey = options[next].dataset.cmdKey || '';
    cmdActiveExplicit = true;
    if (cmdArmedNote) {
      cmdArmedNote = '';
      renderCommandPaletteResults(S.$('cmd-input')?.value || '');
    } else paintCommandPaletteActive();
    commandPaletteOptions().find((el) => el.dataset.cmdKey === cmdActiveKey)?.scrollIntoView({ block: 'nearest' });
  }

  // Enter in the input. A session or a place opens at once. A command that changes something is only selected by
  // the first Enter (it was not chosen yet, it merely ranked first); a second Enter, or a press, runs it.
  function activateCommandPaletteRow() {
    const options = commandPaletteOptions();
    const row = options.find((el) => el.dataset.cmdKey === cmdActiveKey) || options[0];
    if (!row) return;
    const chosen = cmdActiveExplicit && row.dataset.cmdKey === cmdActiveKey;
    if (row.dataset.cmdGuard && !chosen) {
      cmdActiveKey = row.dataset.cmdKey || '';
      cmdActiveExplicit = true;
      cmdArmedNote = `Press Enter again to run “${row.querySelector('strong')?.textContent.replace(/^✓/, '').trim() || 'this command'}”.`;
      renderCommandPaletteResults(S.$('cmd-input')?.value || '');
      return;
    }
    row.click();
  }

  function handleCommandPaletteKeydown(e) {
    // A composition (IME) owns its keys, Enter included: it never opens or runs a result
    if (e.isComposing || e.keyCode === 229 || !isCommandPaletteOpen()) return;
    const modal = S.$('cmd-modal');
    const input = S.$('cmd-input');
    if (e.key === 'Tab') {
      const stops = [...modal.querySelectorAll('input, button, a[href]')].filter((el) => el.tabIndex >= 0 && !el.disabled && el.offsetWidth);
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (first && (e.target === (e.shiftKey ? first : last) || !modal.contains(e.target))) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
      return;
    }
    if (cmdConfirm) return; // Cancel and the change itself are buttons; Escape steps back (dismissCommandPaletteLayer)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveCommandPaletteActive(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (e.target !== input) return;
    if (e.key === 'ArrowRight' && cmdActiveExplicit && input.selectionStart === input.value.length) {
      const jump = commandPaletteOptions().find((el) => el.dataset.cmdKey === cmdActiveKey)?.parentElement?.querySelector('.cmd-hit-jump');
      if (jump) {
        e.preventDefault();
        jump.click();
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) activateCommandPaletteRow(); // a held key is one press
    }
  }

  function syncCommandConfirm() {
    const box = S.$('cmd-confirm');
    if (!box) return;
    if (cmdConfirm && !commandPaletteOptions().some((el) => el.dataset.cmdKey === cmdConfirm.key)) cmdConfirm = null;
    if (box.hidden !== !cmdConfirm) box.hidden = !cmdConfirm;
    S.$('cmd-modal')?.classList.toggle('is-confirming', Boolean(cmdConfirm));
    if (cmdConfirm) S.$('cmd-confirm-text').textContent = cmdConfirm.text;
  }

  function openCommandConfirm(row) {
    cmdConfirm = { key: row.dataset.cmdKey || '', text: row.dataset.cmdConfirmText || 'Change this on every connected computer?' };
    cmdActiveKey = cmdConfirm.key;
    cmdActiveExplicit = true;
    cmdArmedNote = '';
    renderCommandPaletteResults(S.$('cmd-input')?.value || '');
    // Cancel holds focus: a second Enter backs out, it never confirms
    S.$('cmd-confirm-cancel')?.focus({ preventScroll: true });
  }

  function closeCommandConfirm(refocus) {
    cmdConfirm = null;
    syncCommandConfirm();
    if (refocus) S.$('cmd-input')?.focus({ preventScroll: true });
  }

  // Before the page's own handler (js/app.js) sees a press in the sheet: its own navigation, the scope confirmation,
  // and the two commands that live in this file. Everything else goes on to the handler that always ran it.
  function onCommandPaletteClick(e) {
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.target.closest('#cmd-confirm-cancel')) {
      stop();
      closeCommandConfirm(true);
      return;
    }
    if (e.target.closest('#cmd-confirm-run')) {
      stop();
      const pending = cmdConfirm;
      const row = pending && commandPaletteOptions().find((el) => el.dataset.cmdKey === pending.key);
      closeCommandConfirm(false);
      if (row) {
        row.dataset.cmdConfirmed = '1';
        row.click();
      }
      return;
    }
    if (e.target.closest('#cmd-retry')) {
      stop();
      const value = S.$('cmd-input')?.value || '';
      cmdSlow = { query: '', since: 0, timer: 0 };
      S.scheduleTranscriptSearch?.(value, { immediate: true, provider: 'all' });
      return;
    }
    const row = e.target.closest('.cmd-item');
    if (!row || !S.$('cmd-results')?.contains(row)) return;
    const kind = row.dataset.cmdKind;
    if (kind === 'more') {
      stop();
      setCommandPaletteMode('commands', true);
    } else if (kind === 'back') {
      stop();
      setCommandPaletteMode('default');
    } else if (kind === 'checks') {
      stop();
      cmdChecksOpen = !cmdChecksOpen;
      cmdActiveKey = 'nav:checks';
      renderCommandPaletteResults(S.$('cmd-input')?.value || '');
    } else if (row.dataset.cmdGuard === 'scope' && row.dataset.cmdConfirmed !== '1') {
      stop();
      openCommandConfirm(row);
    } else if (row.dataset.cmdLocal) {
      stop();
      const act = row.dataset.cmdLocal;
      S.recordFreqUsage?.('commands', act);
      closeCommandPalette();
      if (act === 'new-session') {
        S.openQuickNewSession?.('auto');
        if (S.isPhoneHome() && S.isNewSessionMode()) S.$('composer-input')?.focus({ preventScroll: true });
      } else if (act === 'find-in-chat') {
        S.openChatFindBar?.('');
      }
    }
  }

  // Escape closes one layer, the top one, and focus goes back to what opened it (js/app.js window keydown). A native
  // dialog closes itself. Nothing below the top layer is touched, so a menu is never left behind another sheet.
  function handleEscapeKey() {
    const $ = S.$;
    const shown = (id) => {
      const el = $(id);
      return el && !el.hidden ? el : null;
    };
    const focusBack = (id) => {
      const el = $(id);
      if (el && el.offsetWidth) el.focus({ preventScroll: true });
    };
    // Hints that follow the pointer are not layers: every Escape clears them, whatever else it closes
    S.hideIdeMicroTip?.();
    S.hideBgHoverCard?.();
    const hoverCard = $('ide-hover-card');
    if (hoverCard && !hoverCard.hidden) {
      hoverCard.hidden = true;
      hoverCard.replaceChildren();
    }
    S.stopVoiceDictation?.({ abortImmediately: true });
    if ([...document.querySelectorAll('dialog[open]')].some((d) => d.matches(':modal'))) return;
    if (S.slashPopoverItems?.length) {
      S.closeSlashPopover();
      return;
    }
    if (isCommandPaletteOpen()) {
      dismissCommandPaletteLayer();
      return;
    }
    const ctxMenu = shown('ide-context-menu');
    const floating = [
      ['chat-more-menu', 'btn-chat-more'],
      ['chat-plan-family-menu', 'btn-chat-plan-family'],
      ['composer-plus-menu', 'btn-composer-attach'],
      ['sess-filter-popover', 'btn-sess-filter'],
      ['theme-palette-popover', 'btn-palette-picker'],
      ['model-picker-popover', S.lastModelAnchorEl?.id || 'composer-model-btn']
    ].find(([id]) => shown(id));
    if (ctxMenu || floating || document.querySelector('.ide-status-popover:not([hidden])')) {
      S.closeFloatingUiMenus();
      S.closeStatusPopovers?.();
      if (floating) focusBack(floating[1]);
      return;
    }
    if (shown('shortcuts-modal')) return void S.closeShortcutsModal?.();
    if (shown('link-parent-modal')) return void S.closeLinkParentModal?.();
    if (shown('acct-details-modal')) return void S.closeAccountDetailsModal();
    if (shown('acct-signin-modal')) return void S.closeAccountSignInModal();
    if (shown('notif-modal')) return void S.closeNotifModal();
    if (shown('conn-modal')) return void S.closeConnModal();
    for (const id of ['ctx-popover', 'bg-tasks-popover']) {
      const pop = shown(id);
      if (pop) {
        pop.hidden = true;
        return;
      }
    }
    if (S.addAccountTrayState) return void S.closeAddAccountTray();
    if (S.activeInlineAcctEdit) {
      const prevSurf = S.activeInlineAcctEdit.surface;
      S.activeInlineAcctEdit = null;
      if (prevSurf === 'sidebar') S.renderIdeSidebar();
      else S.renderPulseView();
      return;
    }
    if (S.activeIdeRename) return void S.finishIdeInlineRename(false);
    const prefs = S.prefs;
    if (prefs.inspectorOpen && prefs.inspectorFullStage) {
      prefs.inspectorFullStage = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, prefs);
      S.renderChatView(false);
      return;
    }
    if (
      prefs.inspectorOpen &&
      (window.innerWidth <= 1024 ||
        document.activeElement?.closest?.('#ide-inspector-pane') ||
        $('ide-inspector-pane')?.classList.contains('is-deliverable-wide'))
    ) {
      S.setInspectorOpen(false);
      return;
    }
    if (
      prefs.splitWatchOpen &&
      (window.innerWidth <= 900 || document.activeElement?.closest?.('#chat-split-watch-pane'))
    ) {
      prefs.splitWatchOpen = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, prefs);
      S.renderSplitWatchPane();
      return;
    }
    if (shown('chat-search-nav-bar')) return void (S.dismissChatFindBar || S.clearChatSearchHighlight)?.();
    if (S.isSessionSelectMode?.()) S.setSessionSelectMode(false);
  }

  function positionSessFilterPopover() {
    const pop = S.$('sess-filter-popover');
    const btn = S.$('btn-sess-filter');
    if (!pop || !btn) return;
    const vw = Math.max(280, window.innerWidth || 1280);
    const vh = Math.max(320, window.innerHeight || 800);
    const rect = btn.getBoundingClientRect();
    const popW = Math.min(296, vw - 16);
    pop.style.width = `${popW}px`;
    const leftPx = Math.max(8, Math.min(Math.round(rect.right - popW), vw - popW - 8));
    pop.style.left = `${leftPx}px`;
    pop.style.right = 'auto';
    pop.style.top = `${Math.max(8, Math.min(Math.round(rect.bottom + 6), vh - 220))}px`;
    pop.style.bottom = 'auto';
  }

  function handleSessionsToolbarClick(e) {
    if (e.target.closest('#btn-sess-filter')) {
      e.preventDefault();
      e.stopPropagation();
      const pop = S.$('sess-filter-popover');
      if (pop) {
        const nextOpen = pop.hidden;
        S.closeFloatingUiMenus?.();
        pop.hidden = !nextOpen;
        if (nextOpen) positionSessFilterPopover();
        S.$('btn-sess-filter')?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      }
      return true;
    }
    if (e.target.closest('#btn-sess-active-toggle')) {
      e.preventDefault();
      S.prefs.sessActiveOnly = !Boolean(S.prefs.sessActiveOnly);
      // Active and Drafts are one-or-the-other, so turning one on never leaves the other quietly narrowing the list.
      if (S.prefs.sessActiveOnly) S.prefs.sessDraftsOnly = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      renderSessionsView();
      return true;
    }
    if (e.target.closest('#btn-sess-drafts-toggle')) {
      e.preventDefault();
      S.prefs.sessDraftsOnly = !Boolean(S.prefs.sessDraftsOnly);
      if (S.prefs.sessDraftsOnly) S.prefs.sessActiveOnly = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      renderSessionsView();
      return true;
    }
    if (e.target.closest('#sess-search-clear')) {
      e.preventDefault();
      const sInput = S.$('sess-search-input');
      if (sInput) {
        sInput.value = '';
        sInput.focus();
      }
      S.scheduleTranscriptSearch('', { immediate: true, provider: S.prefs.sessProvider || 'all' });
      renderSessionsView();
      return true;
    }
    if (e.target.closest('#btn-reset-sess-filters')) {
      resetPhoneSearch();
      S.prefs.phoneProject = '';
      S.prefs.sessProvider = 'all';
      S.prefs.sessStatus = 'all';
      S.prefs.sessActiveOnly = false;
      S.prefs.sessDraftsOnly = false;
      S.prefs.selectedDeviceFilter = 'all';
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      const sInput = S.$('sess-search-input');
      if (sInput) sInput.value = '';
      S.scheduleTranscriptSearch('', { immediate: true });
      renderPulseView();
      renderSessionsView();
      S.renderIdeSidebar();
      return true;
    }
    const provSeg = e.target.closest('#sess-provider-seg [data-prov]');
    if (provSeg) {
      S.prefs.sessProvider = provSeg.dataset.prov;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      renderSessionsView();
      const sQ = S.$('sess-search-input')?.value || '';
      if (sQ.trim().length >= 3) {
        S.scheduleTranscriptSearch(sQ, { immediate: true, provider: S.prefs.sessProvider || 'all' });
      }
      return true;
    }
    const statusChip = e.target.closest('#sess-status-chips [data-status-filter]');
    if (statusChip) {
      S.prefs.sessStatus = statusChip.dataset.statusFilter;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      renderSessionsView();
      return true;
    }
    return false;
  }

  function bucketRowsByPc(rows) {
    const byPc = new Map();
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || !r.id) continue;
      const pc = String(r.deviceId || '').trim();
      const key = pc ? `pc:${pc}` : `row:${r.id}`;
      if (!byPc.has(key)) byPc.set(key, { pc, ids: [] });
      byPc.get(key).ids.push(r.id);
    }
    return Array.from(byPc.values());
  }

  // A cloud enqueue or a local outbox entry is not a Hub acknowledgement.
  // Keep the last confirmed placement until the owning PC accepts the change.
  const groupingInFlight = new Set();
  async function changeSessionGroups(rows, group, name = '') {
    const action = name ? 'groupCreate' : group ? 'groupAdd' : 'groupRemove';
    const ids = rows.map(r => r.id);
    if (ids.some(id => groupingInFlight.has(id))) {
      S.showToast('Still waiting for the previous group change');
      return;
    }
    const buckets = rows.length ? bucketRowsByPc(rows) : [{ ids: [], pc: '' }];
    const label = name || S.appState?.groups?.find(g => g.id === group)?.name;
    const confirmed = new Set();
    let queued = 0;
    let failed = 0;
    ids.forEach(id => groupingInFlight.add(id));
    try {
      for (const b of buckets) {
        let reply, timer;
        try {
          const pending = S.dispatchRemoteCommand({
            type: 'sessionAction', action, subAction: action,
            ...(b.ids.length ? { id: b.ids[0], ids: b.ids } : {}),
            ...(b.pc ? { targetDeviceId: b.pc } : {}),
            ...(group ? { group } : {}),
            ...(name ? { name } : {})
          });
          reply = await Promise.race([pending, new Promise(resolve => {
            timer = setTimeout(() => resolve(null), 45000);
          })]);
        } catch { /* The outcome is unknown. Do not replay. */ }
        finally { clearTimeout(timer); }
        const pc = S.readDirectPcReply(reply);
        const count = b.ids.length || 1;
        if (!reply?.ok || reply.out?.ok === false || pc.reply.ok === false) failed += count;
        else if (pc.mode === 'cloud' || pc.mode === 'queued' || pc.queuedOnAnotherPc) queued += count;
        else if (pc.mode === 'quarantined' ||
          (pc.answered && pc.reply.ok === true && pc.reply.subAction === action)) confirmed.add(b);
        else failed += count;
      }
      const state = S.appState;
      if (confirmed.size && state) {
        if (name && !state.groups?.some(g => g.id === group)) {
          S.noteGroupOverride(group, { op: 'create', name });
          state.groups = [...(state.groups || []), { id: group, name, collapsed: false }];
          S.recordCreatedGroupOrder(group);
        }
        if (group && S.prefs.collapsedSessionGroups) {
          S.prefs.collapsedSessionGroups[group] = false;
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
        for (const b of confirmed) {
          for (const id of b.ids) {
            const row = state.rows?.find(r => r.id === id);
            if (!row || row.archived || (b.pc && b.pc !== row.deviceId)) continue;
            row.group = group;
            S.noteRowOverride(id, { group });
            S.alignLinkedChildrenGroup?.(id, group, b.pc);
          }
        }
        S.persistCache();
        S.renderAll?.();
      }
      if (failed || queued) {
        const parts = [];
        const saved = (ids.length || 1) - failed - queued;
        if (saved) parts.push(`${saved} saved`);
        if (queued) parts.push(`${queued} queued`);
        if (failed) parts.push(`${failed} unconfirmed`);
        S.showToast(`Group change - ${parts.join(', ')}`);
      } else if (!ids.length) S.showToast(`Created group "${name}"`);
      else if (!group) S.showToast(ids.length === 1 ? 'Removed session from group' : `Removed ${ids.length} sessions from group`);
      else S.showToast(ids.length === 1 ? `Moved to "${label}"` : `Moved ${ids.length} sessions to "${label}"`);
    } finally {
      ids.forEach(id => groupingInFlight.delete(id));
    }
  }

  async function applyBulkGroupChoice(choiceId) {
    const pick = String(choiceId || '').trim();
    if (!pick) return;
    const selected = new Set(getSelectedSessionIds());
    const rows = (S.appState?.rows || []).filter(r => r?.id && !r.archived && selected.has(r.id));
    if (!rows.length) return;
    let group = pick === '__ungrouped__' ? '' : pick;
    let name = '';
    if (pick === '__new__') {
      name = prompt(`Enter a new group name for ${rows.length} ${rows.length === 1 ? 'session' : 'sessions'}:`, '')?.trim();
      if (!name) return;
      group = `grp-${Date.now().toString(36)}`;
    } else if (group && !S.appState.groups?.some(g => g.id === group)) return;
    setSessionSelectMode(false);
    await changeSessionGroups(rows, group, name);
  }

  async function handleSessionsBulkClick(e, targetEl = null) {
    const el = targetEl || e.target.closest('[data-toggle-sess-select], [data-bulk-group-pick], [data-sess-bulk-act]');
    if (!el) return false;
    e.stopPropagation();

    if (el.hasAttribute('data-toggle-sess-select')) {
      S.haptic?.(8);
      setSessionSelectMode(!isSessionSelectMode());
      return true;
    }

    if (el.hasAttribute('data-bulk-group-pick')) {
      const pick = el.dataset.bulkGroupPick || '';
      S.closeIdeContextMenu?.();
      await applyBulkGroupChoice(pick);
      return true;
    }

    const bulkAct = el.dataset.sessBulkAct || '';
    if (!bulkAct) return false;
    S.haptic?.(10);
    if (bulkAct === 'cancel') {
      setSessionSelectMode(false);
      return true;
    }
    if (bulkAct === 'select-all') {
      toggleSelectAllVisibleSessions();
      return true;
    }
    const allRows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const selectedSet = new Set(getSelectedSessionIds());
    const selectedRows = allRows.filter((r) => r && r.id && selectedSet.has(r.id));
    if (!selectedRows.length) return true;

    if (bulkAct === 'mark-read') {
      const unreadIds = selectedRows.filter((r) => !r.archived && r.unread).map((r) => r.id);
      if (!unreadIds.length) return true;
      for (const id of unreadIds) {
        S.keepLeftSessionUnread?.(id, false);
      }
      S.markClosedTabSessionsRead?.(unreadIds);
      setSessionSelectMode(false, { skipRender: true });
      S.renderAll?.();
      S.showToast(`Marked ${unreadIds.length} ${unreadIds.length === 1 ? 'session' : 'sessions'} read`);
      return true;
    }
    if (bulkAct === 'close-tab') {
      const openIds = selectedRows
        .filter((r) => !r.archived && S.isSessionOpenTab(r))
        .map((r) => r.id);
      if (!openIds.length) return true;
      const { closed: count, recovered } = S.closeSessionTabs(openIds);
      setSessionSelectMode(false, { skipRender: true });
      S.renderAll?.();
      if (!recovered) S.showToast(`Closed ${count} ${count === 1 ? 'tab' : 'tabs'}`);
      return true;
    }
    if (bulkAct === 'group') {
      const nonArchivedIds = selectedRows.filter((r) => !r.archived).map((r) => r.id);
      if (!nonArchivedIds.length) return true;
      S.openBulkGroupSheet?.(nonArchivedIds, el);
      return true;
    }
    if (bulkAct === 'archive') {
      const archiveVal = el.dataset.bulkArchiveVal !== 'false';
      const targetRows = selectedRows.filter((r) => Boolean(r.archived) !== archiveVal ||
        (!archiveVal && S.prefs.sessStatus === 'archived'));
      const ids = targetRows.map((r) => r.id);
      if (!ids.length) return true;
      if (archiveVal) {
        const arcTs = Date.now();
        for (const r of targetRows) {
          r.archived = true;
          r.group = '';
          r.pinned = false;
          r.pinnedAt = 0;
          r.pinUpdatedAt = arcTs;
          S.noteRowOverride(r.id, {
            archived: true,
            group: '',
            pinned: false,
            pinnedAt: 0,
            pinUpdatedAt: arcTs
          });
          S.markNotificationsCheckedForSession?.(r.id);
        }
        S.removeEditorTabIds(ids, true);
      } else {
        const unarcBase = Date.now();
        for (const r of targetRows) {
          const unarcTs = Math.max(Number(r.pinUpdatedAt || 0), unarcBase);
          r.archived = false;
          r.restoredAt = unarcBase;
          S.noteRowOverride(r.id, { restoredAt:unarcBase });
          r.pinned = false;
          r.pinnedAt = 0;
          r.pinUpdatedAt = unarcTs;
          S.noteRowOverride(r.id, {
            archived: false,
            pinned: false,
            pinnedAt: 0,
            pinUpdatedAt: unarcTs
          });
          S.ensureEditorTabOpen(r.id, { explicit: true });
        }
      }
      const pcBuckets = bucketRowsByPc(targetRows);
      S.persistCache();
      setSessionSelectMode(false, { skipRender: true });
      S.renderAll?.();
      for (const b of pcBuckets) {
        await S.dispatchRemoteCommand({
          type: 'sessionAction',
          action: 'archive',
          subAction: 'archive',
          id: b.ids[0],
          ids: b.ids,
          ...(b.pc ? { targetDeviceId: b.pc } : {}),
          value: archiveVal
        });
      }
      S.showToast(`Moved ${ids.length} ${ids.length === 1 ? 'session' : 'sessions'} to ${archiveVal ? 'history' : 'recent'}`);
      return true;
    }
    return true;
  }

  function routeLaunchUrlParams(searchParams, opts = {}) {
    if (!searchParams) return false;
    if (S.isPinLocked?.()) return false;
    const gate = S.$('auth-first-gate');
    if (gate && !gate.hidden) return false;
    const {
      fromLaunchQueue = false,
      applyNotificationNav,
      switchTab,
      renderAll,
      savePrefs
    } = opts;
    const tabParam = searchParams.get('tab');
    const inboxParam = searchParams.get('inbox');
    const threadParam = searchParams.get('thread') || searchParams.get('session');
    const provParam = searchParams.get('provider');
    const remParam = searchParams.get('rem');
    const newParam = searchParams.get('new');
    if (!threadParam && (remParam || tabParam === 'discipline')) {
      window.location.replace(
        `https://planner.husseinbdeir.workers.dev/${remParam ? `?tab=tasks&taskId=${encodeURIComponent(remParam)}` : ''}`
      );
      return true;
    }
    if (newParam === 'antigravity' || newParam === 'claude') {
      S.prefs.composerMode = `new-${newParam}`;
      S.prefs.selectedThreadId = '__new__';
      S.prefs.activeTab = 'chat';
      savePrefs?.();
      S.updateComposerModePills?.();
    }
    if (inboxParam || threadParam || remParam || tabParam || newParam) {
      try {
        const cleanUrl = location.pathname + (location.hash || '');
        const coldThread = S.isPhoneHome() && !fromLaunchQueue && Boolean(threadParam);
        if (coldThread) S.prefs.activeTab = 'sessions';
        const defaultTab = window.innerWidth >= 1025 ? 'chat' : 'pulse';
        history.replaceState(
          { theoTab: coldThread ? 'sessions' : tabParam || (newParam || inboxParam ? 'chat' : S.prefs.activeTab || defaultTab), overlay: '' },
          '',
          cleanUrl
        );
      } catch {}
    }
    if (inboxParam) {
      applyNotificationNav?.({
        tab: 'chat',
        inbox: inboxParam,
        approvalId: inboxParam !== '1' ? inboxParam : '',
        threadId: threadParam || '',
        provider: provParam || '',
        clicked: true
      });
      return true;
    }
    if (threadParam) {
      applyNotificationNav?.({
        tab: 'chat',
        threadId: threadParam,
        provider: provParam || '',
        clicked: true
      });
      return true;
    }
    if (fromLaunchQueue && (newParam === 'antigravity' || newParam === 'claude')) {
      switchTab?.('chat');
      renderAll?.();
      return true;
    }
    if (fromLaunchQueue && tabParam) {
      switchTab?.(tabParam === 'discipline' ? 'pulse' : tabParam);
      renderAll?.();
      return true;
    }
    return false;
  }

  Object.assign(S, {
    stalePhoneRequest, bindPhoneHome, phoneNavigate, phoneStartTab, routePhoneInbox, closePhoneSheet,
    handleCommandPaletteKeydown, handleCommandPaletteInput, handleEscapeKey, backOutOfCommandPalette, dismissCommandPaletteLayer,
    isVerifiedLinkCheck,
    sessionCardDotClass,
    holdSessionCardOrder,
    cancelAllSessionBgTasks,
    routeLaunchUrlParams,
    cancelSingleBgTask,
    clearFrozenAccountOrder,
    closeCommandPalette,
    closeNotifModal,
    computeProviderStandbyNotice,
    resolveFleetParityDue,
    fetchBgTaskLiveLog,
    getAccountHeadroomMetrics,
    getBgTaskPeek,
    formatGitDiffHtml,
    getBgKindLabel,
    getBgStateBadgeInfo,
    getBgTaskSilence,
    getLongestBgSilence,
    getOrderedPulseQuotaCards,
    accountGroupHeader,
    compactAccount,
    getSessionBackgroundTasks,
    refreshSilentTaskAges,
    waitWatchHtml,
    activityBadge,
    refreshSessionActivity,
    getReleaseContinuityView,
    renderReleaseContinuityPillHtml,
    isReleaseContinuityDisplacingRunning,
    silentAgeHtml,
    handleMfgTopupAction,
    changeSessionGroups,
    handleSessionsBulkClick,
    handleSessionsToolbarClick,
    hasSignedInProviderRemote,
    canStartProviderSession,
    codexStartBlockedNote,
    isExpiredOneShotBgTimer,
    isRowHostOffline,
    isSessionGroupCollapsed,
    isSessionSelectMode,
    getSelectedSessionIds,
    setSessionSelectMode,
    toggleSessionSelected,
    toggleSelectAllVisibleSessions,
    syncSessionSelectUi,
    isSignedInQuotaCard,
    openCommandPalette,
    openNotifModal,
    toggleNotifModal,
    toggleNotifSettings,
    isNotifPanelOpen,
    placeNotifPanel,
    keepToastInPanel,
    toastContentHtml,
    clearToastHistory,
    getNotifPopupNav,
    consumeNotifHistoryStep,
    deferNotifHistoryPush,
    settleNotifHistoryAfterNav,
    placeToastStack,
    runToastPlacement,
    positionSessFilterPopover,
    renderAnalyticsView, renderTelemetry,
    buildReleaseTiersView,
    buildReleaseProgressView,
    buildTierYesPrompt,
    startTierYesSession,
    runTierDrill,
    handleTierReadyPushNav,
    renderHomeWorkbenchStream,
    renderHomePaneIfActive,
    triggerInstallTheo,
    dismissInstallCard,
    syncSettingsInstallBlock,
    openShortcutsModal,
    closeShortcutsModal,
    toggleShortcutsModal,
    renderChatBgTasks,
    renderCommandPaletteResults,
    sessionAlerts,
    renderNotifModal,
    renderPulseView,
    renderSessionsView,
    resolveSessionCardSummary,
    renderWorkspacesView,
    reorderPulseQuotaCard,
    canEditAccountOrder,
    openAccountOrder,
    resolveDefaultNewSessionProvider,
    syncProviderNewSessionButtons
  });
  Object.defineProperties(S, {
    cmdPaletteMode: { get: () => cmdPaletteMode, set: (v) => { cmdPaletteMode = v; }, enumerable: true, configurable: true }
  });

  });
})();
