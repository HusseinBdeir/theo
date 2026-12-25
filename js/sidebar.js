(() => {
  'use strict';

  window.__theoRegisterModule('sidebar', (S) => {
  // Legacy readers (including stream handling) see one pending draft. Reconciliation
  // and binding always address the individual entry, even after a tab switch.
  const pendingNewSessionBinds = new Map();
  // The one draft older readers ask about ("is a new session being started?"): the open draft's entry, else the
  // newest, and only for 90 s as before. The map itself keeps every entry until its draft is bound, refused or gone.
  function currentPendingBind() {
    const entry =
      pendingNewSessionBinds.get(S.prefs.selectedThreadId) || Array.from(pendingNewSessionBinds.values()).at(-1) || null;
    return entry && Date.now() - Number(entry.createdAt || 0) <= 90000 ? entry : null;
  }
  function setPendingBind(value) {
    if (value?.draftThreadId) pendingNewSessionBinds.set(value.draftThreadId, value);
    else pendingNewSessionBinds.delete(currentPendingBind()?.draftThreadId);
  }
  let lastRenderedActiveTabId = '';
  const closedEditorTabIds = new Set();
  let lastSyncedClosedPrefRef = null;
  const closedTabHistory = [];
  // Cache, relay and store lists can each omit real sessions. Remember the
  // saved strip independently of the rows available to paint this frame.
  let savedTabIds = new Set(S.prefs.openEditorTabs || []);
  let mruCycleOrder = [];
  let mruCycleIdx = 0;
  let draggingEditorTabId = '';
  let tabsResizeObserver = null;
  let tabsScrollRaf = 0;

  function syncClosedEditorTabIds() {
    const arr = Array.isArray(S.prefs?.closedEditorTabIds) ? S.prefs.closedEditorTabIds : null;
    if (arr === lastSyncedClosedPrefRef) return closedEditorTabIds;
    closedEditorTabIds.clear();
    if (arr) {
      for (const item of arr) {
        const clean = typeof item === 'string' || typeof item === 'number' ? String(item).trim() : '';
        if (clean && clean !== '__new__' && clean !== '__home__') closedEditorTabIds.add(clean);
      }
    }
    lastSyncedClosedPrefRef = arr;
    return closedEditorTabIds;
  }

  function persistClosedEditorTabIds() {
    while (closedEditorTabIds.size > S.closeHistoryLimit) {
      const oldest = closedEditorTabIds.values().next().value;
      if (!oldest) break;
      closedEditorTabIds.delete(oldest);
    }
    const nextArr = Array.from(closedEditorTabIds);
    S.prefs.closedEditorTabIds = nextArr;
    lastSyncedClosedPrefRef = nextArr;
    S.saveWindowCloses(nextArr);
  }

  // Activity is evidence for a newly bound session without a row, and protects it
  // from Close Read Tabs. It is never an expiry time for an already saved tab.
  const ROWLESS_TAB_KEEP_MS = 30 * 60 * 1000;
  // A PC clock up to an hour ahead still counts; a stamp further out is ignored, so it cannot keep a tab for long.
  const ROWLESS_TAB_FUTURE_SLACK_MS = 60 * 60 * 1000;
  const toActivityMs = (v) => {
    const n = typeof v === 'string' ? Date.parse(v) || Number(v) || 0 : Number(v) || 0;
    // Numeric stamps below 1e12 are seconds (as threadMessageTimeMs in js/transport.js reads them).
    return n > 0 && n < 1e12 ? n * 1000 : n;
  };

  // Newest time among the last 8 cached messages; each field is judged on its own, so one stamp too far ahead does
  // not hide a good one on the same message.
  function newestCachedActivityMs(td, nowMs = Date.now()) {
    const msgs = Array.isArray(td?.messages) ? td.messages : [];
    let newest = 0;
    for (let i = msgs.length - 1; i >= 0 && i >= msgs.length - 8; i -= 1) {
      const m = msgs[i];
      if (!m || typeof m !== 'object') continue;
      for (const v of [m.createdAt, m.at, m.optimisticAt]) {
        const t = toActivityMs(v);
        if (t > newest && t <= nowMs + ROWLESS_TAB_FUTURE_SLACK_MS) newest = t;
      }
    }
    return newest;
  }

  function hasRecentCachedActivity(td, nowMs = Date.now()) {
    const newest = newestCachedActivityMs(td, nowMs);
    return newest > 0 && nowMs - newest < ROWLESS_TAB_KEEP_MS;
  }

  function isRowlessTabLive(id) {
    const clean = String(id || '').trim();
    if (!clean || clean.startsWith('draft-new-')) return false;
    const td = S.threadsCache[clean];
    if (!isRealCachedThread(td)) return false;
    const nowMs = Date.now();
    const live = S.liveStreamsByThreadId?.get(clean);
    if (live && live.status === 'working' && nowMs - Number(live.receivedAt || 0) < 45000) return true;
    return hasRecentCachedActivity(td, nowMs);
  }

  // v155.38.4 (owner 2026-12-09: "sessions are closing by themselves ... this problem is not on vs code"): a tab closes only
  // when the owner closes it (its x, Close Others, Close Read Tabs) or its session is archived, as in VS Code. The strip
  // used to trim itself to 12 tabs on every redraw, so with more than 12 open, a session that had finished and been read
  // lost its tab as soon as another tab was selected. Many tabs scroll, and #btn-editor-tabs-overflow lists them all.
  function ensureEditorTabOpen(tid, { explicit = false } = {}) {
    useHistoryRow(tid);
    const row = S.appState?.rows?.find(r => r.id === tid);
    if (row && (row.archived || (!row.group && !row.pinned && getRowLastWorkedMs(row) <= Date.now() - historyWeek))) S.prefs.historyTabs = [...new Set([...(S.prefs.historyTabs || []), tid])].slice(-100);
    const clean = String(tid || '').trim();
    if (!clean || clean === '__new__' || clean === '__home__') return;
    syncClosedEditorTabIds();
    savedTabIds.add(clean);
    const wasClosed = closedEditorTabIds.delete(clean);
    if (!Array.isArray(S.prefs.openEditorTabs)) S.prefs.openEditorTabs = [];
    // An older window may lack a close made elsewhere. Opening a missing
    // tab from its sidebar counts as a reopen. Focusing a kept tab does not.
    if (wasClosed || (explicit && !S.prefs.openEditorTabs.includes(clean))) S.recordTabDecision(clean, false);
    if (wasClosed) persistClosedEditorTabIds();
    let changed = wasClosed;
    if (!S.prefs.openEditorTabs.includes(clean)) {
      S.prefs.openEditorTabs.push(clean);
      changed = true;
    }
    if (changed) {
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
  }

  function noteActiveEditorTabMru(tid) {
    const clean = String(tid || '').trim();
    if (!clean || clean === '__new__') return;
    const prev = Array.isArray(S.prefs.mruEditorTabIds) ? S.prefs.mruEditorTabIds : [];
    if (prev[0] === clean) return;
    const next = [clean, ...prev.filter((x) => typeof x === 'string' && x.trim() && x !== clean && x !== '__new__')].slice(0, 32);
    S.prefs.mruEditorTabIds = next;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
  }

  // A close still moves focus away, but unfinished work keeps its original
  // slot. Never write an intermediate close to this window's reload history.
  const recoveredTabs = S.recoveredTabs;
  function removeEditorTabIds(idsToRemove, advanceIfActive = true, recover = new Set()) {
    const rmSet = new Set(
      (Array.isArray(idsToRemove) ? idsToRemove : [idsToRemove])
        .map((x) => String(x || '').trim())
        .filter(Boolean)
    );
    if (!rmSet.size) return;
    if (Array.isArray(S.prefs.historyTabs)) S.prefs.historyTabs = S.prefs.historyTabs.filter(id => !rmSet.has(id) || recover.has(id));
    syncClosedEditorTabIds();
    const curList = Array.isArray(S.prefs.openEditorTabs) ? [...S.prefs.openEditorTabs] : [];
    for (const id of rmSet) {
      closedEditorTabIds.delete(id);
      if (recover.has(id)) {
        recoveredTabs.add(id);
        continue;
      }
      recoveredTabs.delete(id);
      closedEditorTabIds.add(id);
      S.recordTabDecision(id, true);
      lastRenderedSmartFoldSections.delete(id);
      lastContextParents.delete(id);
      if (id !== '__new__' && id !== '__home__' && id !== '__inbox__' && !id.startsWith('draft-new-')) {
        const prevIdx = curList.indexOf(id);
        const dupIdx = closedTabHistory.findIndex((h) => h.id === id);
        if (dupIdx >= 0) closedTabHistory.splice(dupIdx, 1);
        closedTabHistory.push({ id, index: prevIdx >= 0 ? prevIdx : curList.length });
        while (closedTabHistory.length > 40) closedTabHistory.shift();
      }
    }
    persistClosedEditorTabIds();
    if (Array.isArray(S.prefs.mruEditorTabIds)) {
      S.prefs.mruEditorTabIds = S.prefs.mruEditorTabIds.filter((id) => id && !rmSet.has(id));
    }
    if (S.prefs.lastReplyThreadId && rmSet.has(S.prefs.lastReplyThreadId)) {
      S.prefs.lastReplyThreadId = '';
    }
    if (S.pinnedNavThreadId && rmSet.has(S.pinnedNavThreadId)) {
      S.clearPinnedNav?.();
    }
    const removedIdx = curList.indexOf(S.prefs.selectedThreadId);
    const nextList = curList.filter((id) => id && !rmSet.has(id));
    const focusable = nextList.filter(id => !recoveredTabs.has(id));
    S.prefs.openEditorTabs = recover.size
      ? curList.filter(id => !rmSet.has(id) || recover.has(id))
      : nextList;
    S.handleSplitMemberRemoved?.(rmSet);
    const stillNeedsAdvance = Boolean(S.prefs.selectedThreadId && rmSet.has(S.prefs.selectedThreadId));

    if (advanceIfActive && stillNeedsAdvance) {
      // The next session shown is one whose tab is already open: another strip tab, else a session open in VS Code and
      // not closed here (isSessionOpenTab lights both). With none left, showNoSessionTabInPlace (Home, or the kept
      // new-session tab) and no session tab is open (owner 2026-12-12, after v155.58.5): with Smart Fold off the first
      // session never closed here used to be opened, so the last tab could never be closed and that session's card
      // turned Open Tab with the gray dot.
      const openFallbackRow = (S.appState?.rows || []).find(
        (r) => r && r.id && r.open && canAutoOpenTab(r) && !r.draft && !r.archived && !rmSet.has(r.id) && !recoveredTabs.has(r.id) && !S.isTabClosedHere(r.id)
      );
      const mruFallback = (Array.isArray(S.prefs.mruEditorTabIds) ? S.prefs.mruEditorTabIds : []).find((id) =>
        focusable.includes(id)
      );
      const fallbackTabId =
        mruFallback ||
        (focusable.length > 0
          ? focusable[Math.max(0, Math.min(removedIdx, focusable.length - 1))]
          : openFallbackRow?.id || '');
      if (fallbackTabId) {
        S.prefs.selectedThreadId = fallbackTabId;
        S.prefs.lastReplyThreadId = fallbackTabId;
        S.prefs.composerMode = 'reply';
        ensureEditorTabOpen(fallbackTabId);
        if (S.prefs.activeTab === 'chat') {
          S.fetchThreadDetail(fallbackTabId).catch(() => {});
        }
      } else {
        showNoSessionTabInPlace(getParkedNewDraftProv());
      }
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
  }

  // Closing a session's tab marks it read, as closing its VS Code tab does on the PC (theo-hub hub.js tab sync)
  // (owner 2026-12-09: "\new file improvements is not closing it is still red"). It sends the command Mark as Read
  // sends, so the PC's seen time moves to now and a reply or a ship before it no longer draws the unread dot.
  // One command per PC (Close Others can close many tabs; the Cloud Relay queue keeps only the newest 15 commands),
  // sent to the PC on the row; a row naming no PC gets its own command, routed by its row. A draft, a special tab, a
  // rowless tab or an archived row sends nothing. Each command also names its first session as `id`: a PC running the
  // THEO service passes only that id on to its VS Code window, which clears Claude Code's own unread mark with it.
  function markClosedTabSessionsRead(ids) {
    sendMarkReadCommands(markSessionsReadHere(ids));
  }

  // The local half: the rows read on this screen now (kept through PC snapshots by the row override), grouped by PC.
  function markSessionsReadHere(ids) {
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const byPc = new Map();
    for (const rawId of Array.isArray(ids) ? ids : [ids]) {
      const id = String(rawId || '').trim();
      if (!id || id.startsWith('__') || id.startsWith('draft-new-')) continue;
      const r = rows.find((x) => x && x.id === id);
      if (!r || !r.unread || r.archived) continue;
      // Before the row reads as read, so this turn is remembered as checked (bell and app badge).
      S.markNotificationsCheckedForSession?.(id);
      r.unread = false;
      if (r.dot === 'unread') r.dot = r.open ? 'idle' : null;
      noteRowOverride(id, { unread: false });
      const pc = String(r.deviceId || '').trim();
      const key = pc ? `pc:${pc}` : `row:${id}`;
      if (!byPc.has(key)) byPc.set(key, { key, pc, ids: [], provider: r.provider || 'antigravity' });
      byPc.get(key).ids.push(id);
    }
    if (byPc.size) S.persistCache?.();
    return [...byPc.values()];
  }

  function sendMarkReadCommands(groups) {
    for (const grp of groups) {
      Promise.resolve(
        S.dispatchRemoteCommand?.({
          type: 'sessionAction',
          action: 'unread',
          subAction: 'unread',
          id: grp.ids[0],
          ...(grp.pc ? { targetDeviceId: grp.pc } : {}),
          ids: grp.ids,
          provider: grp.provider,
          workspace: '',
          value: false
        })
      ).catch(() => {});
    }
  }

  // Leaving an unread session marks it read (owner 2026-12-12: "once i tap on it and then tap elsewhere it should go
  // back to being a faded gray"). The session shown in the chat view is remembered; when the owner's tap, click or
  // key puts something else in its place (another session, Home, the Inbox, a new session, another view), it is read
  // on this screen at once and its PC is told as closing its tab tells it (the PC's seen time moves to now). While
  // shown it keeps its bright unread dot. Runs first in each renderer that draws the dot, so the same paint shows it.
  // Not taken as seen:
  //   - a move the app makes by itself (a push opened on resume, the pinned session snapping back, a message from the
  //     service worker, boot): only a trusted press, click or shortcut in the last LEFT_SESSION_OWNER_INPUT_MS counts;
  //   - a session on screen under LEFT_SESSION_READ_MIN_MS (Ctrl+Tab passing over tabs), counted again from the moment
  //     the page comes back into view, and any move while the page is hidden;
  //   - a session the owner marked unread while it was shown (Mark as Unread is kept, keepLeftSessionUnread).
  // The PC command goes at the moment of the leave (its seen time is the PC's time of processing, so a late command
  // could swallow a turn finished after the leave). A PC shown offline gets none: it would sit in the Cloud Relay queue,
  // which keeps only the newest 15 commands, and could push out a prompt; the row is read here only, and shows unread
  // again if the PC still says so once the row override ends.
  const LEFT_SESSION_READ_MIN_MS = 700;
  const LEFT_SESSION_OWNER_INPUT_MS = 1500;
  let shownSessionForRead = { id: '', since: 0, keepUnread: false };
  let lastOwnerInputAt = 0;

  // In a text box only Enter (the command palette's pick) and a Ctrl/Cmd/Alt shortcut count (Ctrl+Tab, a tab digit,
  // Alt+`, reopen closed tab); typing, and the editing shortcuts (copy, paste, undo, select, caret moves), do not.
  const OWNER_EDIT_KEY_RE = /^([acvxyz]|Arrow\w+|Backspace|Delete|Home|End|Shift|Control|Alt|Meta)$/i;
  function noteOwnerInput(e) {
    if (!e || !e.isTrusted) return;
    if (e.type === 'keydown') {
      const t = e.target;
      const inBox = Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(String(t.tagName || ''))));
      const key = String(e.key || '');
      const navKey = key === 'Enter' || ((e.ctrlKey || e.metaKey || e.altKey) && !OWNER_EDIT_KEY_RE.test(key));
      if (inBox && !navKey) return;
    }
    lastOwnerInputAt = Date.now();
  }
  for (const type of ['pointerdown', 'click', 'keydown']) {
    window.addEventListener(type, noteOwnerInput, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    lastOwnerInputAt = 0;
    if (document.visibilityState === 'visible') shownSessionForRead.since = Date.now();
  });

  // The phone's Back (gesture or button) arrives as popstate with no press in the page: the owner's move all the same.
  function noteOwnerNavigation() {
    lastOwnerInputAt = Date.now();
  }

  // A move the app makes by itself (a push opened without a tap, the pinned session snapping back): whatever was shown
  // is not counted as left by the owner, even right after an unrelated press. If the same session is still shown on
  // the next look (the push was for it, or the move did not happen), its entry comes back as it was (time shown,
  // Mark as Unread kept).
  let forgottenShownSession = null;
  function forgetShownSessionForRead() {
    if (shownSessionForRead.id) forgottenShownSession = shownSessionForRead;
    shownSessionForRead = { id: '', since: 0, keepUnread: false };
  }

  function getShownChatSessionId() {
    if (S.prefs.activeTab !== 'chat' || isNewSessionMode() || isInboxActive()) return '';
    const id = String(S.prefs.selectedThreadId || '').trim();
    if (!id || id.startsWith('__') || id.startsWith('draft-new-') || id.startsWith('cmd-')) return '';
    return id;
  }

  function syncLeftSessionRead() {
    try {
      const id = getShownChatSessionId();
      const prev = shownSessionForRead;
      if (id === prev.id) return;
      const forgotten = forgottenShownSession;
      forgottenShownSession = null;
      if (!prev.id && forgotten && forgotten.id === id) {
        shownSessionForRead = forgotten;
        return;
      }
      const now = Date.now();
      // Moved on before marking: the mark's own renders re-enter here and must find nothing left to do.
      shownSessionForRead = { id, since: now, keepUnread: false };
      if (!prev.id || prev.keepUnread || now - prev.since < LEFT_SESSION_READ_MIN_MS) return;
      if (document.visibilityState === 'hidden' || now - lastOwnerInputAt > LEFT_SESSION_OWNER_INPUT_MS) return;
      const groups = markSessionsReadHere([prev.id]);
      sendMarkReadCommands(groups.filter((g) => !g.pc || S.fleetDevicesMap?.get?.(g.pc)?.online !== false));
    } catch (err) {
      console.warn('[THEO] Left-session read error:', err?.message || err);
    }
  }

  // Mark as Unread on the session shown: leaving it keeps it unread; Mark as Read lets the next leave count again.
  function keepLeftSessionUnread(id, keep = true) {
    if (id && shownSessionForRead.id === String(id)) shownSessionForRead.keepUnread = Boolean(keep);
  }

  // A waiting worker can be visible without a tab. Fold it on an explicit
  // parent close, unless the user is keeping a child tab or a linked draft.
  function foldClosedParents(ids, rowsById) {
    if (!isSmartFoldEnabled()) return;
    const closing = new Set(ids);
    const byId = rowsById || buildAllRowsMap(S.appState?.rows || []);
    const parents = new Set();
    const kept = new Set([getLinkedNewDraftRow()?.parentId]);
    for (const row of byId.values()) {
      const parent = resolveRowCanonicalParentId(row, byId);
      if (!parent || !closing.has(parent)) continue;
      parents.add(parent);
      lastRenderedSmartFoldSections.delete(row.id);
      if (!closing.has(row.id) && isSessionOpenTab(row)) kept.add(parent);
    }
    for (const id of parents) if (!kept.has(id)) setParentFold(id, true);
  }

  function stoppedTab(id, row) {
    return stoppedSessionsById.has(id) || ['stopped', 'cancelled', 'canceled'].includes(row?.status) ||
      /^(stopped|cancelled|canceled)$/i.test(row?.statusLabel || '');
  }

  function tabNeedsAnswer(row, count) {
    if (row.archived || stoppedTab(row.id, row) || S.isRowHostOffline(row)) return false;
    const live = S.liveStreamsByThreadId?.get(row.id);
    return row.status === 'waiting' || row.status === 'needs_input' || row.category === 'needs_input' ||
      (count ?? getSessionPendingQuestionCount(row)) > 0 ||
      (live?.status === 'working' && live.pendingPermissionCount > 0 && Date.now() - live.receivedAt < 45000);
  }

  function unfinishedTab(id, row) {
    if (id.startsWith('__') || row?.archived || stoppedTab(id, row)) return false;
    const stage = S.deliverySummary(id)?.stage;
    // The local outbox remains authoritative even while the PC is offline.
    if (stage === 'saved' || stage === 'saving') return true;
    if (S.isRowHostOffline(row || S.threadsCache[id])) return false;
    if (stage && stage !== 'attention') return true;
    if (S.hasQueuedFollowUp(id) || row?.status === 'queued') return true;
    const live = S.liveStreamsByThreadId?.get(id);
    const runs = S.appState?.activeDirectRuns;
    if (Array.isArray(runs) && runs.some(run => run &&
        (run.draftId === id || run.threadId === id || run.id === id) &&
        ['working', 'queued', 'starting', 'waiting'].includes(run.status))) return true;
    // A recent cached message alone is not a confirmed start.
    if (live?.status === 'working' && Date.now() - live.receivedAt < 45000) return true;
    if (['failed', 'error'].includes(row?.status)) return false;
    if (!stage && S.pendingStartCommand(id)) return true;
    if (!row || row.draft) return false;
    if (tabNeedsAnswer(row) || isLimitPausedRow(row) || row.scheduledWorkUntil > Date.now() / 1000) return true;
    const bg = S.getSessionBackgroundTasks(row, S.threadsCache[id]);
    if (bg.runningCount > bg.runningTasks.length || bg.runningTasks.some(task => !task.isDaemon)) return true;
    // A stream updates status immediately. turnComplete can still describe
    // the preceding run until the next full snapshot arrives.
    if (['done', 'completed'].includes(row.status) || (row.turnComplete && row.status !== 'working')) return false;
    if (['done', 'completed', 'failed', 'error', 'stopped', 'cancelled'].includes(live?.status) &&
        Date.now() - live.receivedAt < 45000 &&
        (toActivityMs(live.updatedAt) || live.receivedAt) >=
          Math.max(toActivityMs(row.updatedAt), toActivityMs(row.lastWorkedAt), toActivityMs(row.at))) return false;
    return isRunningSession(row);
  }

  function closeWithRecovery(ids, byId, advance) {
    // Limit recovery to actual tabs in this window, never a linked session
    // merely flagged as open by another client or an old close from history.
    const open = new Set(S.prefs.openEditorTabs);
    const recover = new Set(ids.filter(id => open.has(id) && unfinishedTab(id, byId.get(id))));
    const closed = ids.filter(id => !recover.has(id));
    markClosedTabSessionsRead(closed);
    foldClosedParents(closed, byId);
    removeEditorTabIds(ids, advance, recover);
    if (recover.size) {
      const prefix = closed.length ? `Closed ${closed.length}. ` : '';
      S.showToast?.(`${prefix}Reopened ${recover.size} tab${recover.size === 1 ? '' : 's'} with unfinished work`);
    }
    return { closed: closed.length, recovered: recover.size };
  }

  // Expand explicit closes before choosing the next tab. Filters and collapsed groups
  // can hide open children, so resolve links against the whole session list.
  function closeSessionTabs(ids) {
    const requested = new Set(ids);
    const rows = S.appState?.rows || [];
    const byId = buildAllRowsMap(rows);
    const linked = [];
    for (const row of byId.values()) {
      const parent = resolveRowCanonicalParentId(row, byId);
      if (!parent || !requested.has(parent)) continue;
      if (!requested.has(row.id) && isSessionOpenTab(row)) linked.push(row.id);
    }
    // Keep the explicitly closed tab last in Reopen Closed Tab history.
    return closeWithRecovery([...linked, ...requested], byId, true);
  }

  function closeEditorTab(tid) {
    const clean = String(tid || '').trim();
    if (!clean || clean === '__home__') return;
    if (clean === '__inbox__') {
      closeInbox();
      return;
    }
    if (clean === '__new__') {
      // Closing the new-session tab only hides it; its text still comes back with the next New Session.
      S.prefs.newDraftTabClosed = true;
      if (S.prefs.splitViewOpen && (S.prefs.splitLeftThreadId === '__new__' || S.prefs.splitRightThreadId === '__new__')) {
        S.closeSplitPane?.(S.prefs.splitRightThreadId === '__new__' ? 'right' : 'left');
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        renderIdeSidebar();
        S.renderSessionsView();
        return;
      }
      if (!isNewSessionMode()) {
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        syncAndRenderEditorTabs();
        renderIdeSidebar();
        S.renderSessionsView?.();
        return;
      }
      exitNewSessionModeToReply('', { fromTabClose: true, inPlace: S.prefs.activeTab !== 'chat' });
      renderIdeSidebar();
      S.renderSessionsView();
      return;
    }
    closeSessionTabs([clean]);
    S.renderChatView(true);
    renderIdeSidebar();
    S.renderSessionsView();
  }

  // v155.36.0: a new session the owner typed in keeps its tab after another session is opened, until it is sent,
  // emptied or closed. One new-session draft exists at a time (the `__new__` composer draft in js/chat.js).
  function getParkedNewDraftProv() {
    if (isNewSessionMode() || S.prefs.newDraftTabClosed) return '';
    // Home's box is this same draft, so Home needs no second tab for it.
    const sel = String(S.prefs.selectedThreadId || '').trim();
    if (!sel || sel === '__home__') return '';
    const prov = S.prefs.newDraftTabProv;
    if (!S.SESSION_PROVIDERS.includes(prov)) return '';
    // The cached unsent-draft marks (js/chat.js) answer without reading storage on every render.
    return S.sessionHasComposerDraft?.('__new__') ? prov : '';
  }

  function reopenParkedNewDraftTab() {
    const prov = getParkedNewDraftProv();
    if (!prov) return false;
    deactivateInbox();
    enterNewSessionMode(prov);
    renderIdeSidebar();
    S.renderSessionsView?.();
    return true;
  }

  function linkedNewDraftTitle() {
    const raw = String(S.peekNewSessionDraft?.()?.text || '')
      .replace(/\[Referenced Session Context\]:[\s\S]*$/i, ' ')
      .replace(/\[Attached Files saved on workstation\]:[\s\S]*$/i, ' ')
      .replace(SESSION_TITLE_CONTEXT_LINE_RE, '');
    if (!raw.trim()) return 'New linked session';
    return sessionTitleFromPrompt(raw) || 'New linked session';
  }

  function getLinkedNewDraftRow(allRows = S.appState?.rows || []) {
    let rawParentId = '';
    let prov = '';
    let isParked = false;
    let saved = null;
    const splitHasNew = Boolean(
      S.isSplitViewLayoutActive?.() &&
        (S.prefs.splitLeftThreadId === '__new__' || S.prefs.splitRightThreadId === '__new__')
    );
    if (isNewSessionMode()) {
      rawParentId = String(S.prefs.newSessionParentId || '').trim();
      prov = S.newSessionProviderOfMode(S.prefs.composerMode) || S.SESSION_PROVIDERS[0];
    } else if (splitHasNew) {
      saved = S.getSavedNewDraftLinkMeta?.();
      rawParentId = String(saved?.parentId || '').trim();
      const splitMode = S.prefs.splitNewPaneMode || S.prefs.composerMode;
      prov = S.newSessionProviderOfMode(splitMode) || S.SESSION_PROVIDERS[0];
    } else if (!S.prefs.newDraftTabClosed) {
      saved = S.getSavedNewDraftLinkMeta?.();
      if (!saved?.hasContent || !saved?.parentId) return null;
      rawParentId = String(saved.parentId).trim();
      isParked = true;
    } else {
      return null;
    }
    const list = Array.isArray(allRows) ? allRows : [];
    const rootId = rawParentId ? getEffectiveParentIdOrSelf(rawParentId, list) : '';
    const parentRow = rootId ? list.find((r) => r && r.id === rootId && !r.archived) : null;
    if (!parentRow) return null;
    if (isParked) {
      const pickProv = (raw) => {
        const clean = String(raw || '').trim();
        if (!clean) return '';
        const sp = S.sessionProviderOf(clean);
        return sp && sp !== S.REFUSED_PROVIDER ? sp : '';
      };
      const parentProv = !S.isReadOnlyProvider?.(parentRow.provider) ? pickProv(parentRow.provider) : '';
      prov =
        pickProv(S.prefs.newDraftTabProv) ||
        pickProv(saved?.modelOverride?.provider) ||
        parentProv ||
        (S.isReadOnlyProvider?.(parentRow.provider) ? 'claude' : S.SESSION_PROVIDERS[0]);
      if (!prov || S.sessionProviderOf(prov) === S.REFUSED_PROVIDER) return null;
    }
    return {
      id: '__new__',
      isLinkedDraft: true,
      title: linkedNewDraftTitle(),
      provider: prov,
      group: parentRow.group || '',
      parentId: parentRow.id,
      deviceId: parentRow.deviceId || '',
      deviceName: parentRow.deviceName || '',
      status: 'idle',
      open: true,
      unread: false,
      archived: false,
      at: Date.now()
    };
  }

  function getLinkedNewDraftRenderSig() {
    const row = getLinkedNewDraftRow();
    if (!row) return '';
    return `${row.parentId}|${S.prefs?.newSessionSourceId || ''}|${S.prefs?.newSessionLinkedMode || ''}|${row.provider}|${row.title}|${isNewSessionMode() ? 1 : 0}`;
  }

  function openLinkedNewDraftRow(provHint = '') {
    if (S.focusSplitPaneForThread?.('__new__')) return true;
    deactivateInbox();
    S.prefs.newDraftTabClosed = false;
    if (isNewSessionMode()) {
      const pid = String(S.prefs.newSessionParentId || '').trim();
      const gid = String(S.prefs.newSessionGroupId || '').trim();
      if (gid || pid) {
        if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
          S.prefs.collapsedSessionGroups = {};
        }
        const gKey = gid || 'ungrouped';
        S.prefs.collapsedSessionGroups[gKey] = false;
        smartFoldOverrides.delete(gKey);
        lastRenderedSmartFoldCollapsed.delete(gKey);
      }
      if (pid) {
        draftRevealParent = pid;
      }
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      if (S.prefs.activeTab !== 'chat') S.switchTab('chat');
      else S.renderChatView?.(false);
      renderIdeSidebar();
      S.renderSessionsView?.();
      setTimeout(() => S.$('composer-input')?.focus(), 30);
      return true;
    }
    const pickValid = (raw) => {
      const p = String(raw || '').trim();
      return p && S.sessionProviderOf(p) !== S.REFUSED_PROVIDER ? S.sessionProviderOf(p) : '';
    };
    const prov =
      pickValid(provHint) ||
      pickValid(S.prefs.newDraftTabProv) ||
      pickValid(S.getSavedNewDraftLinkMeta?.()?.modelOverride?.provider) ||
      'antigravity';
    enterNewSessionMode(prov);
    if (!S.prefs.newSessionGroupId && !S.prefs.newSessionParentId) {
      renderIdeSidebar();
      S.renderSessionsView?.();
    }
    return true;
  }

  function editorTabTitle(thread) {
    if (thread && (hasModernTitleMeta(thread) || isRowTitleLocked(thread) || thread.titleSource === 'generated')) {
      return getCanonicalSessionTitle(thread, 'Untitled Session');
    }
    const rawTitle = String(thread?.title || '').trim();
    const title = rawTitle ? cleanSafeSessionTitle(rawTitle, '') : '';
    if (title && !['Session', 'New Session', 'Untitled Session'].includes(title)) return title;
    const saved = thread?.cloudSend;
    return (saved && (sessionTitleFromPrompt(saved.rawText || saved.message?.text) || 'Saved prompt')) ||
      (title && title !== 'Session' ? title : 'Untitled Session');
  }

  function isRealCachedThread(td) {
    if (!td || typeof td !== 'object') return false;
    if (Array.isArray(td.messages) && td.messages.length > 0) return true;
    const t = String(td.title || '').trim();
    return Boolean(t && t !== 'Session');
  }

  // Use the link even when the parent is on another page or outside the current filter.
  function isTopLevelSession(row) {
    const parent = String(row?.parentId || '').trim();
    return !parent || parent === row.id;
  }

  // Linked sessions need an explicit open. Saved tabs remain eligible.
  const canAutoOpenTab = isTopLevelSession;

  // Workers keep their own unread dots. Only a parent's own unread flag counts.
  function isUnreadConversation(row) {
    return Boolean(row?.id && row.unread && !row.archived && !row.draft && isTopLevelSession(row));
  }

  function syncAndRenderEditorTabs() {
    syncLeftSessionRead();
    const tabsEl = S.$('ide-editor-tabs');
    if (!tabsEl) return;
    syncClosedEditorTabIds();
    const prevSerialized = JSON.stringify(S.prefs.openEditorTabs || []);
    const rows = (S.appState?.rows || []).filter((r) => r && r.id && !r.draft);
    const rowById = new Map(rows.map((r) => [r.id, r]));
    const isNewDraft = isNewSessionMode();

    let list = Array.isArray(S.prefs.openEditorTabs)
      ? Array.from(
          new Set(
            S.prefs.openEditorTabs
              .map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x).trim() : ''))
              .filter((x) => x && x !== '__new__' && x !== '__home__')
          )
        )
      : [];

    if (rows.length > 0) {
      list = list.filter((id) => {
        if (String(id).startsWith('draft-new-')) return Boolean(S.threadsCache[id]);
        const r = rowById.get(id);
        if (r) return !r.archived || S.prefs.historyTabs?.includes(id);
        // Keep the slot until the row returns. A close removes the id from
        // prefs, and an explicit archive takes precedence above.
        if (savedTabIds.has(id) || isRowlessTabLive(id)) return true;
        return Boolean(id === S.prefs.selectedThreadId && isRealCachedThread(S.threadsCache[id]));
      });
    }

    const smartFoldOn = isSmartFoldEnabled();
    // Home is the page with no tab open, and the new-session view a page of its own: an empty strip beside either stays
    // empty (owner 2026-12-12: closing the last tab must leave none open; red-team rounds 2 and 3: the first-start fill
    // still ran there once the closed list was empty again). A first start opens on a session (prefs.selectedThreadId
    // is '' and composerMode 'reply' by default), so it still fills.
    const homeShown = String(S.prefs.selectedThreadId || '').trim() === '__home__';
    if (list.length === 0 && rows.length > 0 && !homeShown && !isNewDraft) {
      // Once a tab was closed here, an empty strip takes only sessions already lit as open (open in VS Code and not
      // closed here): a running or waiting one would light up without the owner opening it.
      const litOnly = smartFoldOn || closedEditorTabIds.size > 0;
      const roots = rows.filter(canAutoOpenTab);
      const candidates = roots
        .filter(
          (r) =>
            !r.archived &&
            !S.isTabClosedHere(r.id) &&
            (litOnly ? Boolean(r.open) : r.open || r.status === 'working' || r.status === 'waiting')
        )
        .slice(0, 6);
      const seedRows = candidates.length > 0
        ? candidates
        : !smartFoldOn && closedEditorTabIds.size === 0
          ? roots.filter((r) => !r.archived && !S.isTabClosedHere(r.id)).slice(0, 4)
          : [];
      list = seedRows.map((r) => r.id);
    }

    const curTid = String(S.prefs.selectedThreadId || '').trim();
    const splitOn = Boolean(S.isSplitViewLayoutActive?.());
    const splitIds = splitOn
      ? [String(S.prefs.splitLeftThreadId || '').trim(), String(S.prefs.splitRightThreadId || '').trim()]
      : [];
    const ensureShownIds = [
      !isNewDraft ? curTid : '',
      ...splitIds
    ].filter((id) => id && id !== '__new__' && id !== '__home__');
    for (const reqId of ensureShownIds) {
      const reqRow = rowById.get(reqId);
      const hasRealReq = reqRow ? !reqRow.archived : isRealCachedThread(S.threadsCache[reqId]);
      if (hasRealReq && !list.includes(reqId)) {
        list.push(reqId);
      }
    }

    // No tab-count cap here (v155.38.4, see ensureEditorTabOpen): a redraw never closes a tab.
    savedTabIds = new Set(list);
    S.prefs.openEditorTabs = list;
    const recoveredCount = recoveredTabs.size;
    for (const id of recoveredTabs) {
      if (id === curTid || !savedTabIds.has(id)) recoveredTabs.delete(id);
    }
    if (recoveredCount !== recoveredTabs.size) S.saveWindowCloses(S.prefs.closedEditorTabIds);
    if (JSON.stringify(list) !== prevSerialized) {
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }

    const renderList = list.filter((id) => {
      if (String(id).startsWith('draft-new-')) return Boolean(S.threadsCache[id]);
      const r = rowById.get(id);
      if (r) return !r.archived || S.prefs.historyTabs?.includes(id);
      return isRealCachedThread(S.threadsCache[id]);
    });

    const splitHasNew = Boolean(splitOn && splitIds.includes('__new__'));
    const splitHasHome = Boolean(splitOn && splitIds.includes('__home__'));
    const newDraftSourceMode = isNewDraft ? S.prefs.composerMode : (S.prefs.splitNewPaneMode || S.prefs.composerMode);
    const newDraftProv = S.newSessionProviderOfMode(newDraftSourceMode) || 'antigravity';
    if (isNewDraft && (S.prefs.newDraftTabProv !== newDraftProv || S.prefs.newDraftTabClosed)) {
      S.prefs.newDraftTabProv = newDraftProv;
      S.prefs.newDraftTabClosed = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    const parkedNewDraftProv = isNewDraft || splitHasNew ? '' : getParkedNewDraftProv();
    const inboxActive = syncInboxView();
    const sessionTabActive = (id) => !isNewDraft && id === curTid;
    const isSplitPeerTab = (id) => Boolean(splitOn && !inboxActive && splitIds.includes(id) && !sessionTabActive(id));
    const tabSpecs = renderList.map((id) => {
      const r = rowById.get(id) || S.threadsCache[id] || { id, title: 'Untitled Session', provider: 'antigravity' };
      const provKey = S.providerOfFeature(r.provider, 'provider_ui_label');
      const isActive = sessionTabActive(id) && !inboxActive;
      const isSplitPeer = isSplitPeerTab(id);
      const isRunningNow = isRunningSession(r);
      const qCnt = getSessionPendingQuestionCount(r);
      const stCls = tabNeedsAnswer(r, qCnt)
        ? 'waiting'
        : isRunningNow
          ? 'working'
          : r.unread
            ? 'unread'
            : '';
      const rawTitle = editorTabTitle(rowById.get(id) ? r : S.threadsCache[id] || r);
      const isLocked = Boolean(!r.draft && isRowTitleLocked(r) && (hasModernTitleMeta(r) || r.titleLocked));
      const folder = String(r.folder || S.threadsCache[id]?.folder || '').trim();
      const bgInfo = getSessionRunningBgInfo(r);
      return {
        id,
        isHome: false,
        isDraft: false,
        isActive,
        isSplitPeer,
        unread: Boolean(r.unread),
        isLocked,
        provKey,
        stCls,
        rawTitle,
        folder,
        qCnt,
        bgInfo,
        closeLabel: `Close ${rawTitle}`
      };
    });
    if ((!isNewDraft && (curTid === '__home__' || !curTid || !renderList.some((id) => sessionTabActive(id)))) || splitHasHome) {
      const homeActive = !isNewDraft && curTid === '__home__' && !inboxActive;
      tabSpecs.unshift({
        id: '__home__',
        isHome: true,
        isDraft: true,
        isActive: !splitHasHome ? !inboxActive : homeActive,
        isSplitPeer: Boolean(splitHasHome && !homeActive && !inboxActive),
        unread: false,
        provKey: 'home',
        stCls: '',
        rawTitle: 'Home',
        folder: '',
        qCnt: 0,
        bgInfo: null,
        closeLabel: ''
      });
    }
    // Upgrade Plan Phase 2: the Inbox tab leads the strip while it is open (desktop widths, where it can show).
    if (S.prefs.inboxOpen && inboxFitsWidth()) {
      tabSpecs.unshift({
        id: '__inbox__',
        isHome: false,
        isInbox: true,
        isDraft: true,
        isActive: inboxActive,
        isSplitPeer: false,
        unread: false,
        provKey: 'inbox',
        stCls: '',
        rawTitle: 'Inbox',
        folder: '',
        qCnt: 0,
        bgInfo: null,
        closeLabel: 'Close Inbox'
      });
    }
    if (isNewDraft || splitHasNew || parkedNewDraftProv) {
      const newTabProv = parkedNewDraftProv || newDraftProv;
      const savedTabMeta = !isNewDraft ? S.getSavedNewDraftLinkMeta?.() : null;
      const newTabFolder = isNewDraft
        ? String(S.prefs.composerRepoPrefix || '').trim()
        : savedTabMeta?.hasContent && savedTabMeta.repoKnown
          ? String(savedTabMeta.repoPrefix || '').trim()
          : String(S.prefs.composerRepoPrefix || '').trim();
      tabSpecs.push({
        id: '__new__',
        isHome: false,
        isDraft: true,
        isActive: isNewDraft && !inboxActive,
        isSplitPeer: Boolean(splitHasNew && !isNewDraft && !inboxActive),
        unread: false,
        provKey: newTabProv,
        stCls: '',
        rawTitle: `New ${/*parity:provider_filter*/ newTabProv === 'claude' ? 'Claude' : newTabProv === 'codex' ? 'Codex' : 'Antigravity'} Session`,
        folder: newTabFolder,
        qCnt: 0,
        bgInfo: null,
        closeLabel: 'Close new session draft'
      });
    }

    // Reconcile tab nodes in place so clicking or updating tabs never tears down hover/press transitions
    const existingById = new Map();
    for (const el of tabsEl.querySelectorAll(':scope > .ide-editor-tab[data-editor-tab-id]')) {
      const eid = el.dataset.editorTabId || '';
      if (eid && !existingById.has(eid)) existingById.set(eid, el);
      else el.remove();
    }
    const wantIds = new Set(tabSpecs.map((s) => s.id));
    for (const [eid, el] of existingById.entries()) {
      if (!wantIds.has(eid)) {
        if (activeIdeRename && activeIdeRename.el && el.contains(activeIdeRename.el)) {
          finishIdeInlineRename(false);
        }
        el.remove();
        existingById.delete(eid);
      }
    }

    let activeTabEl = null;
    let activeTabId = '';
    tabSpecs.forEach((spec, idx) => {
      let tabEl = existingById.get(spec.id);
      if (!tabEl) {
        tabEl = document.createElement('div');
        tabEl.setAttribute('role', 'tab');
        tabEl.setAttribute('tabindex', '0');
        tabEl.dataset.editorTabId = spec.id;

        const provEl = document.createElement('span');
        provEl.className = 'prov-glyph';

        const titleEl = document.createElement('span');
        titleEl.className = 'ide-tab-title';
        titleEl.setAttribute('dir', 'auto');

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'ide-tab-close';
        closeBtn.innerHTML = S.UI_ICONS.close;

        tabEl.append(provEl, titleEl, closeBtn);
      }

      const nextCls = `ide-editor-tab${spec.isActive ? ' active' : ''}${spec.isSplitPeer ? ' is-split-peer' : ''}${spec.unread ? ' is-unread' : ''}${spec.isDraft ? ' is-draft' : ''}${spec.isHome ? ' is-home' : ''}${spec.isInbox ? ' is-inbox' : ''}${spec.id === '__new__' ? ' is-new-draft' : ''}`;
      if (tabEl.className !== nextCls) tabEl.className = nextCls;
      const nextAriaSel = spec.isActive ? 'true' : 'false';
      if (tabEl.getAttribute('aria-selected') !== nextAriaSel) tabEl.setAttribute('aria-selected', nextAriaSel);
      if (tabEl.dataset.sessionProv !== spec.provKey) tabEl.dataset.sessionProv = spec.provKey;
      // Where the session's waiting prompt is (js/chat.js deliverySummary), on its tab too: a new session shows here
      // before the session list has its row.
      const dlvTab = String(spec.id).startsWith('__') ? null : S.deliverySummary?.(spec.id) || null;
      if ((tabEl.dataset.deliveryStage || '') !== (dlvTab?.stage || '')) {
        if (dlvTab) tabEl.dataset.deliveryStage = dlvTab.stage;
        else delete tabEl.dataset.deliveryStage;
      }
      const tipTxt = `${spec.rawTitle}${spec.folder ? ` · ${spec.folder}` : ''}${dlvTab ? ` · ${dlvTab.label}` : ''}`;
      if (tabEl.dataset.microTip !== tipTxt) tabEl.dataset.microTip = tipTxt;

      let dotEl = tabEl.querySelector(':scope > .ide-dot');
      if (spec.stCls) {
        if (!dotEl) {
          dotEl = document.createElement('span');
          tabEl.prepend(dotEl);
        }
        const dotCls = `ide-dot ${spec.stCls}`;
        if (dotEl.className !== dotCls) dotEl.className = dotCls;
      } else if (dotEl) {
        dotEl.remove();
      }

      const provEl = tabEl.querySelector(':scope > .prov-glyph');
      if (provEl && provEl.dataset.provKey !== spec.provKey) {
        provEl.dataset.provKey = spec.provKey;
        S.domPatch.setHtml(
          provEl,
          spec.provKey === 'home' ? S.UI_ICONS.home : spec.provKey === 'inbox' ? S.UI_ICONS.inbox : S.PROVIDER_ICONS[spec.provKey]
        );
      }

      const titleEl = tabEl.querySelector(':scope > .ide-tab-title');
      let lockMarkEl = tabEl.querySelector(':scope > .ide-tab-lock');
      if (spec.isLocked) {
        if (!lockMarkEl) {
          lockMarkEl = document.createElement('span');
          lockMarkEl.className = 'ide-tab-lock';
          lockMarkEl.setAttribute('aria-hidden', 'true');
          S.domPatch.setHtml(lockMarkEl, S.UI_ICONS.lock || '');
          if (titleEl) tabEl.insertBefore(lockMarkEl, titleEl);
          else tabEl.append(lockMarkEl);
        } else if (titleEl && lockMarkEl.nextElementSibling !== titleEl && lockMarkEl.nextElementSibling !== tabEl.querySelector(':scope > .ide-draft-mark')) {
          tabEl.insertBefore(lockMarkEl, titleEl);
        }
      } else if (lockMarkEl) {
        lockMarkEl.remove();
      }
      let draftMarkEl = tabEl.querySelector(':scope > .ide-draft-mark');
      if (!spec.isHome && !spec.isInbox && hasSessionDraft(spec.id)) {
        if (!draftMarkEl) {
          tabEl.insertAdjacentHTML('afterbegin', renderDraftMarkHtml());
          draftMarkEl = tabEl.querySelector(':scope > .ide-draft-mark');
        }
        if (titleEl && draftMarkEl.nextElementSibling !== titleEl) tabEl.insertBefore(draftMarkEl, titleEl);
      } else if (draftMarkEl) {
        draftMarkEl.remove();
      }
      const editingTabTitle = Boolean(
        activeIdeRename && activeIdeRename.el === titleEl && activeIdeRename.id === spec.id
      );
      if (titleEl && !editingTabTitle && titleEl.textContent !== spec.rawTitle) {
        titleEl.textContent = spec.rawTitle;
      }

      // Upgrade Plan Phase 2: a tab carries its session's light only; question and task counts live in the Inbox
      // and the status bar (each fact has one home plus at most one count elsewhere).
      tabEl.querySelector(':scope > .ide-tab-badges')?.remove();
      const closeBtn = tabEl.querySelector(':scope > .ide-tab-close');

      if (closeBtn) {
        if (closeBtn.dataset.closeEditorTab !== spec.id) closeBtn.dataset.closeEditorTab = spec.id;
        if (closeBtn.getAttribute('aria-label') !== spec.closeLabel) {
          closeBtn.setAttribute('aria-label', spec.closeLabel);
        }
      }

      const canDragTab = !spec.isDraft && !spec.isHome && !spec.isInbox && !editingTabTitle;
      if (tabEl.draggable !== canDragTab) tabEl.draggable = canDragTab;

      if (tabsEl.children[idx] !== tabEl) {
        tabsEl.insertBefore(tabEl, tabsEl.children[idx] || null);
      }
      if (spec.isActive) {
        activeTabEl = tabEl;
        activeTabId = spec.id;
      }
    });

    if (activeTabId && activeTabId !== '__new__' && !mruCycleOrder.length) {
      noteActiveEditorTabMru(activeTabId);
    }

    // v155.38.5 (owner: "when i start a new session and i click on a different tab the session i started gets
    // hidden"): the new-session tab is last in the strip, so with more tabs than fit it scrolled out of sight behind
    // +N. It is now pinned at the strip's right edge (css .is-new-draft, position: sticky); a tab scrolled into view
    // stops short of it instead of sliding under it.
    const pinnedNewEl = tabsEl.querySelector(':scope > .ide-editor-tab.is-new-draft:not(.active)');
    const pinnedW = pinnedNewEl ? pinnedNewEl.offsetWidth : 0;
    const scrollPadEnd = pinnedW ? `${pinnedW}px` : '';
    if (tabsEl.style.scrollPaddingInlineEnd !== scrollPadEnd) tabsEl.style.scrollPaddingInlineEnd = scrollPadEnd;

    if (activeTabEl && activeTabId !== lastRenderedActiveTabId) {
      lastRenderedActiveTabId = activeTabId;
      const viewW = Math.max(0, tabsEl.clientWidth - pinnedW);
      const barLeft = tabsEl.scrollLeft;
      const barRight = barLeft + viewW;
      const tabLeft = activeTabEl.offsetLeft;
      const tabRight = tabLeft + activeTabEl.offsetWidth;
      if (tabLeft < barLeft) {
        tabsEl.scrollTo({ left: tabLeft, behavior: 'smooth' });
      } else if (tabRight > barRight) {
        tabsEl.scrollTo({ left: Math.max(0, tabRight - viewW), behavior: 'smooth' });
      }
    } else if (!activeTabEl) {
      lastRenderedActiveTabId = '';
    }

    const addTabBtn = S.$('ide-editor-tabs-add');
    if (addTabBtn) {
      addTabBtn.dataset.quickNew = 'auto';
      addTabBtn.setAttribute('aria-label', 'New Session Tab');
      addTabBtn.dataset.microTip = 'New session tab';
    }
    S._lastEditorTabSpecs = tabSpecs;
    updateEditorTabsOverflowUi();
    reconcileBgHoverCard();
  }

  // Upgrade Plan Phase 1 Suggestion #2 (folded into Phase 3): show #btn-editor-tabs-overflow only when tabs
  // genuinely shrink or overflow clientWidth, and display a +N badge when tabs are clipped off-strip.
  function updateEditorTabsOverflowUi() {
    const tabsEl = S.$('ide-editor-tabs');
    const overflowBtn = S.$('btn-editor-tabs-overflow');
    const badgeEl = S.$('ide-tabs-overflow-badge');
    if (!tabsEl || !overflowBtn) return;
    const tabNodes = Array.from(tabsEl.querySelectorAll(':scope > .ide-editor-tab'));
    if (tabNodes.length <= 1 || tabsEl.clientWidth <= 0) {
      if (!overflowBtn.hidden) overflowBtn.hidden = true;
      if (badgeEl) {
        badgeEl.hidden = true;
        if (badgeEl.textContent) badgeEl.textContent = '';
      }
      overflowBtn.dataset.microTip = 'All open tabs';
      return;
    }
    const wasVisible = !overflowBtn.hidden;
    const stripWidth = tabsEl.clientWidth;
    const hasScrollOverflow = tabsEl.scrollWidth > stripWidth + 2;
    let hasShrunkTab = tabNodes.some((el) => {
      const t = el.querySelector(':scope > .ide-tab-title');
      if (!t || t.scrollWidth <= t.clientWidth + 1) return false;
      const maxW = parseFloat(getComputedStyle(el).maxWidth) || 320;
      return el.getBoundingClientRect().width < maxW - 1;
    });
    if (wasVisible && !hasScrollOverflow && hasShrunkTab && overflowBtn.offsetWidth > 0) {
      const unshrunkTotal = tabNodes.reduce((sum, el) => {
        const t = el.querySelector(':scope > .ide-tab-title');
        const maxW = parseFloat(getComputedStyle(el).maxWidth) || 320;
        const extra = t ? Math.max(0, t.scrollWidth - t.clientWidth) : 0;
        return sum + Math.min(maxW, el.getBoundingClientRect().width + extra);
      }, 0);
      if (unshrunkTotal <= stripWidth + overflowBtn.offsetWidth - 2) {
        hasShrunkTab = false;
      }
    }
    if (!hasScrollOverflow && !hasShrunkTab) {
      if (!overflowBtn.hidden) overflowBtn.hidden = true;
      if (badgeEl) {
        badgeEl.hidden = true;
        if (badgeEl.textContent) badgeEl.textContent = '';
      }
      overflowBtn.dataset.microTip = 'All open tabs';
      return;
    }
    if (overflowBtn.hidden) overflowBtn.hidden = false;
    const stripRect = tabsEl.getBoundingClientRect();
    // v155.38.5: a tab under the pinned new-session tab is out of sight too.
    const pinnedNew = tabsEl.querySelector(':scope > .ide-editor-tab.is-new-draft:not(.active)');
    const visibleRight = pinnedNew ? pinnedNew.getBoundingClientRect().left : stripRect.right;
    const clippedCount = tabNodes.filter((el) => {
      if (el === pinnedNew) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < stripRect.left - 2 || r.right > visibleRight + 2);
    }).length;
    if (badgeEl) {
      if (clippedCount > 0) {
        badgeEl.hidden = false;
        const nextTxt = `+${clippedCount}`;
        if (badgeEl.textContent !== nextTxt) badgeEl.textContent = nextTxt;
      } else {
        badgeEl.hidden = true;
        if (badgeEl.textContent) badgeEl.textContent = '';
      }
    }
    overflowBtn.dataset.microTip = clippedCount > 0 ? `All open tabs (${clippedCount} clipped)` : 'All open tabs';
  }

  function getReopenableClosedTabId() {
    syncClosedEditorTabIds();
    const openSet = new Set(Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : []);
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const rowById = new Map(rows.filter((r) => r && r.id).map((r) => [r.id, r]));
    const isUsable = (id) => {
      if (!id || openSet.has(id) || id === '__new__' || id === '__home__' || id === '__inbox__') return false;
      const r = rowById.get(id);
      if (r) return !r.archived && !r.draft;
      return isRealCachedThread(S.threadsCache[id]);
    };
    for (let i = closedTabHistory.length - 1; i >= 0; i--) {
      if (isUsable(closedTabHistory[i]?.id)) return closedTabHistory[i].id;
    }
    const persisted = Array.from(closedEditorTabIds);
    for (let i = persisted.length - 1; i >= 0; i--) {
      if (isUsable(persisted[i])) return persisted[i];
    }
    return '';
  }

  function reopenClosedEditorTab() {
    const targetId = getReopenableClosedTabId();
    if (!targetId) {
      S.showToast?.('No closed tab to reopen');
      return '';
    }
    let restoreIdx = -1;
    for (let i = closedTabHistory.length - 1; i >= 0; i--) {
      if (closedTabHistory[i]?.id === targetId) {
        restoreIdx = closedTabHistory[i].index;
        closedTabHistory.splice(i, 1);
        break;
      }
    }
    syncClosedEditorTabIds();
    closedEditorTabIds.delete(targetId);
    S.recordTabDecision(targetId, false);
    persistClosedEditorTabIds();
    if (!Array.isArray(S.prefs.openEditorTabs)) S.prefs.openEditorTabs = [];
    const cleanedList = S.prefs.openEditorTabs.filter((id) => id && id !== targetId);
    if (restoreIdx >= 0 && restoreIdx <= cleanedList.length) {
      cleanedList.splice(restoreIdx, 0, targetId);
    } else {
      cleanedList.push(targetId);
    }
    S.prefs.openEditorTabs = cleanedList;
    const row = (S.appState?.rows || []).find((r) => r && r.id === targetId) || S.threadsCache[targetId];
    const prov = S.providerOfFeature(row?.provider, 'provider_ui_label');
    activateEditorTabById(targetId, prov);
    return targetId;
  }

  function activateEditorTabById(tid, provHint = '', opts = {}) {
    const clean = String(tid || '').trim();
    if (!clean) return false;
    if (clean === '__new__') return Boolean(S.focusSplitPaneForThread?.('__new__')) || reopenParkedNewDraftTab();
    if (clean === '__inbox__') {
      openInbox();
      return true;
    }
    if (clean === '__home__') {
      deactivateInbox();
      S.openHomeTab?.();
      return true;
    }
    const row = (S.appState?.rows || []).find((r) => r && r.id === clean) || S.threadsCache[clean];
    const prov = provHint || (S.providerOfFeature(row?.provider, 'provider_ui_label'));
    deactivateInbox();
    S.recentResumeUntil = 0;
    S.flushComposerDraftSave?.();
    ensureEditorTabOpen(clean, { explicit: true });
    S.recordFreqUsage?.('threads', clean);
    S.setPinnedNav?.({ threadId: clean, provider: prov, durationMs: 45000 });
    Object.assign(S.prefs, {
      selectedThreadId: clean,
      lastReplyThreadId: clean,
      composerMode: 'reply',
      newSessionGroupId: '',
      newSessionParentId: '',
      newSessionSourceId: '',
      newSessionLinkedMode: ''
    });
    S.noteSplitActiveThreadSelected?.(clean);
    if (!opts.skipMru) noteActiveEditorTabMru(clean);
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.markNotificationsCheckedForSession?.(clean);
    requestTabReveal(clean);
    if (S.prefs.activeTab !== 'chat') S.switchTab('chat');
    else {
      S.renderChatView?.(true);
      renderIdeSidebar();
    }
    S.renderSessionsView?.();
    document.querySelector(`#ide-editor-tabs [data-editor-tab-id="${CSS.escape(clean)}"]`)?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth'
    });
    S.fetchThreadDetail?.(clean, prov)?.catch?.(() => {});
    return true;
  }

  function switchMruEditorTab(reverse = false) {
    const specs = (Array.isArray(S._lastEditorTabSpecs) ? S._lastEditorTabSpecs : []).filter(
      (s) => s && s.id && s.id !== '__new__'
    );
    if (specs.length < 2) return false;
    const specById = new Map(specs.map((s) => [s.id, s]));
    if (!mruCycleOrder.length) {
      const mruList = Array.isArray(S.prefs.mruEditorTabIds) ? S.prefs.mruEditorTabIds : [];
      const activeSpec = specs.find((s) => s.isActive);
      const ordered = [];
      const seen = new Set();
      if (activeSpec) {
        ordered.push(activeSpec.id);
        seen.add(activeSpec.id);
      }
      for (const id of mruList) {
        if (specById.has(id) && !seen.has(id)) {
          ordered.push(id);
          seen.add(id);
        }
      }
      for (const s of specs) {
        if (!seen.has(s.id)) {
          ordered.push(s.id);
          seen.add(s.id);
        }
      }
      mruCycleOrder = ordered;
      mruCycleIdx = 0;
    }
    if (mruCycleOrder.length < 2) return false;
    const step = reverse ? -1 : 1;
    mruCycleIdx = (mruCycleIdx + step + mruCycleOrder.length) % mruCycleOrder.length;
    const targetId = mruCycleOrder[mruCycleIdx];
    const sp = specById.get(targetId);
    if (!sp) return false;
    return activateEditorTabById(sp.id, sp.provKey || '', { skipMru: true });
  }

  function reorderEditorTabs(dragId, targetId, insertAfter = false) {
    const cleanDrag = String(dragId || '').trim();
    const cleanTarget = String(targetId || '').trim();
    if (!cleanDrag || !cleanTarget || cleanDrag === cleanTarget) return false;
    const cur = Array.isArray(S.prefs.openEditorTabs) ? [...S.prefs.openEditorTabs] : [];
    const fromIdx = cur.indexOf(cleanDrag);
    if (fromIdx < 0) return false;
    cur.splice(fromIdx, 1);
    let toIdx = cur.indexOf(cleanTarget);
    if (toIdx < 0) return false;
    if (insertAfter) toIdx += 1;
    cur.splice(toIdx, 0, cleanDrag);
    S.prefs.openEditorTabs = cur;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    syncAndRenderEditorTabs();
    return true;
  }

  // Sidebar resize (owner 2026-12-10: "the sidebar should allow us to expand and shrink using the mouse and if i click
  // it was reset to default size"). Dragging #ide-sidebar-resizer sets the width; a press released without moving is a
  // click and puts the 300 px default back. The width rides on --ide-sidebar-w (<html>), which the pre-paint script in
  // index.html also sets, and is saved as prefs.sidebarWidth (0 = default). CSS caps it at half the window as well.
  const SIDEBAR_W_DEFAULT = 300;
  const SIDEBAR_W_MIN = 240;
  const SIDEBAR_W_MAX = 600;
  const SIDEBAR_W_CLICK_SLOP = 3;
  const SIDEBAR_W_SNAP = 8;

  // The widest the sidebar can be in this window (CSS caps it at 50vw too).
  function getSidebarWidthMax() {
    const half = Math.floor((window.innerWidth || 0) / 2);
    return Math.max(SIDEBAR_W_MIN, Math.min(SIDEBAR_W_MAX, half));
  }

  // A width to keep: 240..600 px, within 8 px of the default snaps to it. With fitWindow, also no wider than this
  // window allows (a drag); a kept width is not cut to the window, so it comes back when the window is wider again.
  function clampSidebarWidth(px, fitWindow = false) {
    const n = Math.round(Number(px));
    if (!Number.isFinite(n)) return SIDEBAR_W_DEFAULT;
    const max = fitWindow ? getSidebarWidthMax() : SIDEBAR_W_MAX;
    const w = Math.min(max, Math.max(SIDEBAR_W_MIN, n));
    return Math.abs(w - SIDEBAR_W_DEFAULT) <= SIDEBAR_W_SNAP ? SIDEBAR_W_DEFAULT : w;
  }

  function applySidebarWidth(px) {
    const w = Number(px) > 0 ? clampSidebarWidth(px) : SIDEBAR_W_DEFAULT;
    const root = document.documentElement;
    if (w === SIDEBAR_W_DEFAULT) root.style.removeProperty('--ide-sidebar-w');
    else root.style.setProperty('--ide-sidebar-w', `${w}px`);
    // Narrower than the default: the provider tabs drop their names (css: html.sidebar-narrow).
    root.classList.toggle('sidebar-narrow', w < SIDEBAR_W_DEFAULT);
    const handle = S.$('ide-sidebar-resizer');
    if (handle) {
      const max = getSidebarWidthMax();
      handle.setAttribute('aria-valuenow', String(Math.min(w, max)));
      handle.setAttribute('aria-valuemax', String(max));
    }
    return w;
  }

  function setSidebarWidth(px) {
    const w = applySidebarWidth(px);
    const saved = w === SIDEBAR_W_DEFAULT ? 0 : w;
    if (S.prefs.sidebarWidth !== saved) {
      S.prefs.sidebarWidth = saved;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    return w;
  }

  function resetSidebarWidth() {
    return setSidebarWidth(0);
  }

  function bindAccountsResizer() {
    const handle = S.$('ide-accounts-resizer');
    const accounts = S.$('ide-sec-accounts');
    const sessions = S.$('ide-sec-sessions');
    if (!handle || !accounts || !sessions) return;
    const minHeight = 72;
    const maxHeight = () => Math.max(minHeight, accounts.offsetHeight + sessions.offsetHeight - 180);
    const clamp = px => Math.max(minHeight, Math.min(maxHeight(), Math.round(px)));
    const apply = px => {
      accounts.classList.toggle('has-height', !!px);
      if (px) accounts.style.setProperty('--accounts-height', px + 'px');
      else accounts.style.removeProperty('--accounts-height');
    };
    const save = px => {
      apply(px);
      S.prefs.accountsHeight = px;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    };
    const saved = () => Number.isFinite(S.prefs.accountsHeight) && S.prefs.accountsHeight >= minHeight ? S.prefs.accountsHeight : 0;
    apply(saved());
    const observer = new ResizeObserver(() => {
      if (!handle.offsetHeight) return;
      handle.setAttribute('aria-valuemin', String(Math.min(minHeight, accounts.offsetHeight)));
      handle.setAttribute('aria-valuemax', String(Math.max(maxHeight(), accounts.offsetHeight)));
      handle.setAttribute('aria-valuenow', String(accounts.offsetHeight));
      handle.setAttribute('aria-valuetext', accounts.offsetHeight + ' pixels');
    });
    observer.observe(accounts);
    observer.observe(sessions);

    let drag = null;
    const finish = (ev, cancel) => {
      if (!drag || (ev && ev.pointerId !== drag.id)) return;
      const { id, next } = drag;
      drag = null;
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
      if (!next) return;
      if (cancel) apply(saved());
      else save(next);
    };
    handle.addEventListener('pointerdown', ev => {
      if (drag || ev.button !== 0 || S.isPinLocked?.()) return;
      handle.setPointerCapture(ev.pointerId);
      drag = { id: ev.pointerId, y: ev.clientY, height: accounts.offsetHeight };
    });
    handle.addEventListener('pointermove', ev => {
      if (!drag || drag.id !== ev.pointerId) return;
      const dy = ev.clientY - drag.y;
      if (!drag.next && Math.abs(dy) < 3) return;
      drag.next = clamp(drag.height + dy);
      apply(drag.next);
    });
    handle.addEventListener('pointerup', ev => finish(ev, false));
    handle.addEventListener('pointercancel', ev => finish(ev, true));
    handle.addEventListener('lostpointercapture', ev => finish(ev, true));
    window.addEventListener('blur', () => finish(null, true));
    handle.addEventListener('dblclick', () => {
      if (!S.isPinLocked?.()) save(0);
    });
    handle.addEventListener('keydown', ev => {
      if (S.isPinLocked?.() || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const step = ev.shiftKey ? 48 : 16;
      if (ev.key === 'ArrowUp') save(clamp(accounts.offsetHeight - step));
      else if (ev.key === 'ArrowDown') save(clamp(accounts.offsetHeight + step));
      else if (ev.key === 'Enter' || ev.key === 'Home') save(0);
      else return;
      ev.preventDefault();
      ev.stopPropagation();
    });
  }

  function bindSidebarResizer() {
    const handle = S.$('ide-sidebar-resizer');
    if (!handle || handle.dataset.resizeBound === '1') return;
    handle.dataset.resizeBound = '1';
    bindAccountsResizer();
    applySidebarWidth(S.prefs.sidebarWidth);
    const root = document.documentElement;
    let drag = null;
    const sideWidthNow = () => S.$('ide-explorer-sidebar')?.getBoundingClientRect().width || SIDEBAR_W_DEFAULT;
    // Ends the press: 'release' keeps a drag's width (a press that never moved is a click: the default comes back);
    // 'lost' (capture gone without a release the page saw) keeps a drag's width but never resets; 'cancel' keeps the
    // saved width and never resets. A null event (window blur) ends whichever press is held.
    const endDrag = (ev, how) => {
      if (!drag || (ev && ev.pointerId !== drag.pointerId)) return;
      const d = drag;
      drag = null;
      if (d.raf) cancelAnimationFrame(d.raf);
      try {
        if (handle.hasPointerCapture?.(d.pointerId)) handle.releasePointerCapture(d.pointerId);
      } catch {}
      root.classList.remove('is-sidebar-resizing');
      if (!d.moved) {
        if (how === 'release') resetSidebarWidth();
        return;
      }
      if (how === 'release' || how === 'lost') setSidebarWidth(d.nextW);
      else applySidebarWidth(S.prefs.sidebarWidth);
    };
    handle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || S.isPinLocked?.()) return;
      // A press left over from a release the page never saw (the window lost focus mid-drag) ends first.
      if (drag) endDrag(null, 'cancel');
      ev.preventDefault();
      const startW = sideWidthNow();
      drag = { pointerId: ev.pointerId, startX: ev.clientX, startY: ev.clientY, startW, nextW: startW, moved: false, raf: 0 };
      try {
        handle.setPointerCapture?.(ev.pointerId);
      } catch {}
    });
    handle.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      // No button down any more: the release happened out of sight; the drag ends where it is.
      if (ev.buttons === 0) {
        endDrag(ev, 'lost');
        return;
      }
      const dx = ev.clientX - drag.startX;
      if (!drag.moved) {
        // Any wobble of 3 px or more (either way) makes it a drag, never a click that resets.
        if (Math.hypot(dx, ev.clientY - drag.startY) < SIDEBAR_W_CLICK_SLOP) return;
        drag.moved = true;
        root.classList.add('is-sidebar-resizing');
      }
      drag.nextW = clampSidebarWidth(drag.startW + dx, true);
      if (!drag.raf) {
        drag.raf = requestAnimationFrame(() => {
          if (!drag) return;
          drag.raf = 0;
          applySidebarWidth(drag.nextW);
        });
      }
    });
    handle.addEventListener('pointerup', (ev) => endDrag(ev, 'release'));
    handle.addEventListener('pointercancel', (ev) => endDrag(ev, 'cancel'));
    handle.addEventListener('lostpointercapture', (ev) => endDrag(ev, 'lost'));
    window.addEventListener('blur', () => endDrag(null, 'cancel'));
    handle.addEventListener('keydown', (ev) => {
      // Alt/Ctrl/Meta combinations (Alt+Left is the browser's Back) are left to the browser and the app.
      if (S.isPinLocked?.() || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const step = ev.shiftKey ? 48 : 16;
      // Handled keys stop here, so the app-wide arrow and Enter shortcuts (app.js) never act on them too.
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault();
        ev.stopPropagation();
        const cur = sideWidthNow();
        setSidebarWidth(clampSidebarWidth(ev.key === 'ArrowLeft' ? cur - step : cur + step, true));
      } else if (ev.key === 'Home' || ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        resetSidebarWidth();
      }
    });
  }

  function bindEditorTabEnhancements(tabsEl = S.$('ide-editor-tabs')) {
    if (!tabsEl || tabsEl.dataset.tabsBound === '1') return;
    tabsEl.dataset.tabsBound = '1';
    if (typeof ResizeObserver === 'function' && !tabsResizeObserver) {
      let tabsResizeRaf = 0;
      tabsResizeObserver = new ResizeObserver(() => {
        if (tabsResizeRaf) return;
        tabsResizeRaf = requestAnimationFrame(() => {
          tabsResizeRaf = 0;
          updateEditorTabsOverflowUi();
        });
      });
      tabsResizeObserver.observe(tabsEl);
    }
    tabsEl.addEventListener(
      'scroll',
      () => {
        if (tabsScrollRaf) return;
        tabsScrollRaf = requestAnimationFrame(() => {
          tabsScrollRaf = 0;
          updateEditorTabsOverflowUi();
        });
      },
      { passive: true }
    );
    tabsEl.addEventListener(
      'wheel',
      (e) => {
        if (tabsEl.scrollWidth <= tabsEl.clientWidth) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          tabsEl.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );
    tabsEl.addEventListener('mousedown', (e) => {
      if (S.isPinLocked?.() || e.button !== 1) return;
      if (e.target.closest('[data-editor-tab-id]')) e.preventDefault();
    });
    tabsEl.addEventListener('auxclick', (e) => {
      if (S.isPinLocked?.() || e.button !== 1) return;
      const tab = e.target.closest('[data-editor-tab-id]');
      if (tab?.dataset.editorTabId) {
        e.preventDefault();
        closeEditorTab(tab.dataset.editorTabId);
      }
    });
    tabsEl.addEventListener('dblclick', (e) => {
      if (S.isPinLocked?.()) return;
      if (activeIdeRename && activeIdeRename.kind === 'chat-session') return;
      const tab = e.target.closest('.ide-editor-tab.active:not(.is-draft)[data-editor-tab-id]');
      const tid = tab?.dataset.editorTabId || '';
      if (!tid || tid === '__new__') return;
      e.preventDefault();
      e.stopPropagation();
      if (!beginIdeInlineRename('chat-session', tid)) {
        beginIdeInlineRename('session', tid);
      }
    });
    S.bindEditorTabTouchRename?.(tabsEl);
    tabsEl.addEventListener('focusout', (e) => {
      if (activeIdeRename && e.target === activeIdeRename.el) {
        const ownTab = e.target.closest?.('[data-editor-tab-id]');
        if (ownTab && e.relatedTarget === ownTab) {
          requestAnimationFrame(() => activeIdeRename?.el?.focus?.());
          return;
        }
        finishIdeInlineRename(true);
      }
    });
    const clearTabDragMarks = () => {
      tabsEl
        .querySelectorAll('.ide-editor-tab.is-dragging, .ide-editor-tab.drop-before, .ide-editor-tab.drop-after')
        .forEach((el) => el.classList.remove('is-dragging', 'drop-before', 'drop-after'));
    };
    tabsEl.addEventListener('dragstart', (e) => {
      if (S.isPinLocked?.() || activeIdeRename) return;
      const tab = e.target.closest?.('.ide-editor-tab[draggable="true"][data-editor-tab-id]');
      if (!tab) return;
      if (e.target.closest?.('.ide-tab-close, [contenteditable="true"]')) {
        e.preventDefault();
        return;
      }
      const tid = tab.dataset.editorTabId || '';
      if (!tid || tid === '__new__' || tid === '__home__' || tid === '__inbox__') return;
      draggingEditorTabId = tid;
      tab.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', tid);
        } catch {}
      }
    });
    tabsEl.addEventListener('dragover', (e) => {
      if (!draggingEditorTabId) return;
      const target = e.target.closest?.('.ide-editor-tab[data-editor-tab-id]');
      const targetId = target?.dataset?.editorTabId || '';
      if (!target || !targetId || targetId === draggingEditorTabId || targetId === '__home__' || targetId === '__inbox__' || targetId === '__new__') {
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const rect = target.getBoundingClientRect();
      const after = e.clientX >= rect.left + rect.width / 2;
      tabsEl
        .querySelectorAll('.ide-editor-tab.drop-before, .ide-editor-tab.drop-after')
        .forEach((el) => {
          if (el !== target) el.classList.remove('drop-before', 'drop-after');
        });
      target.classList.toggle('drop-before', !after);
      target.classList.toggle('drop-after', after);
    });
    tabsEl.addEventListener('drop', (e) => {
      if (!draggingEditorTabId) return;
      const target = e.target.closest?.('.ide-editor-tab[data-editor-tab-id]');
      const targetId = target?.dataset?.editorTabId || '';
      const dragId = draggingEditorTabId;
      draggingEditorTabId = '';
      clearTabDragMarks();
      if (!target || !targetId || targetId === dragId || targetId === '__home__' || targetId === '__inbox__' || targetId === '__new__') {
        return;
      }
      e.preventDefault();
      const rect = target.getBoundingClientRect();
      reorderEditorTabs(dragId, targetId, e.clientX >= rect.left + rect.width / 2);
    });
    tabsEl.addEventListener('dragend', () => {
      draggingEditorTabId = '';
      clearTabDragMarks();
    });
  }

  function isSessionOpenTab(r) {
    const sid = String(r?.id || '').trim();
    if (!sid) return false;
    syncClosedEditorTabIds();
    if (Array.isArray(S.prefs.openEditorTabs) && S.prefs.openEditorTabs.includes(sid)) {
      return true;
    }
    return Boolean(r?.open && !S.isTabClosedHere(sid));
  }

  // Other windows affect visibility and order only. Tab actions still belong to this window.
  function isSidebarTab(r) {
    return isSessionOpenTab(r) || (!r.archived && S.isOpenInOtherWindow?.(r.id));
  }

  const historyViews = new Map();
  const historyWeek = 7 * 86400000;
  const isRecentSection = id => id === 'ungrouped' || String(id).startsWith('recent:');
  function releaseNeedsAttention(r) {
    const mark = S.getSessionReleaseMark?.(r);
    // Pushed is informational. Its rel-later class also covers queued releases.
    return Boolean(mark && mark.text !== 'Pushed');
  }

  function needsAttention(r, includeUnread = true) {
    return (includeUnread && r.unread) || (!S.isReleaseContinuityDisplacingRunning?.(r) && r.status === 'working') || r.status === 'waiting' || r.pendingQuestion ||
      hasUnresolvedCutOff(r) || r.limitWait || (!S.isReleaseContinuityDisplacingRunning?.(r) && r.bgRunningCount) || r.scheduledWorkUntil > Date.now() / 1000 ||
      r.draft || hasSessionDraft(r.id) || r.releaseContinuity != null || releaseNeedsAttention(r);
  }

  // Assign whole families before filtering. Never change the real group or activity label.
  let calendarDay = '';
  function refreshCalendar() {
    const now = new Date();
    const key = now.toDateString() + '/' + now.getTimezoneOffset();
    if (document.hidden || !S.appState || key === calendarDay) return;
    calendarDay = key;
    S.renderIdeSidebar();
    S.renderSessionsView();
  }
  document.addEventListener('visibilitychange', refreshCalendar);
  setInterval(refreshCalendar, 30000);

  // A worker link can arrive before its group. Use the root's section for
  // this render only, before date bucketing and Smart Fold split the rows.
  function withLinkedGroups(rows) {
    const groups = new Set((S.appState?.groups || []).map(g => g.id));
    if (!groups.size) return rows;
    const byId = buildAllRowsMap(rows);
    return rows.map(row => {
      if (!row.parentId || row.archived || groups.has(row.group)) return row;
      const parent = byId.get(resolveRowCanonicalParentId(row, byId));
      return parent && groups.has(parent.group) ? { ...row, group: parent.group } : row;
    });
  }

  function recentSections(rows, now = Date.now(), keepVisible = null) {
    const today = new Date(now);
    today.setHours(0,0,0,0);
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const map = buildAllRowsMap(rows);
    const families = new Map();
    const result = new Map();
    for (const r of rows) {
      if (r.archived) { result.set(r.id, 'archived'); continue; }
      if (r.group && S.appState?.groups?.some(g => g.id === r.group)) continue;
      const root = resolveRowCanonicalParentId(r, map) || r.id;
      if (!families.has(root)) families.set(root, []);
      families.get(root).push(r);
    }
    for (const family of families.values()) {
      const at = Math.max(...family.map(r => Math.max(getRowLastWorkedMs(r), Number(r.restoredAt || 0))));
      const important = family.some(r => needsAttention(r)) || (keepVisible && family.some(keepVisible));
      const key = family.some(S.isRowPinned) ? 'recent:pinned' :
        at >= today ? 'ungrouped' : at >= yesterday ? 'recent:yesterday' :
        important ? 'recent:attention' : !at || at > now - historyWeek ? 'recent:week' : 'archived';
      for (const r of family) result.set(r.id, key);
    }
    return result;
  }

  // A host's open flag can outlive the editor tab. Only tabs in THEO keep
  // older date headings. Keep protected rows together in Needs attention
  // when their date disappears. Both maps and rows are local to this render.
  function smartFoldDates(rows, dates, linkedParentId, keep = null, freeze = false) {
    const tabs = new Set(S.prefs.openEditorTabs || []);
    const older = new Set(['recent:yesterday', 'recent:week']);
    const closed = new Set(older);
    for (const row of rows) {
      const key = dates.get(row.id);
      if (closed.has(key) && (tabs.has(row.id) || isRowSelectedInSmartFold(row) || S.isOpenInOtherWindow?.(row.id))) {
        closed.delete(key);
      }
    }
    return rows.filter(row => {
      const key = dates.get(row.id);
      // Keep a drawn row under the pointer until it leaves. Explicit closes
      // remove the tab from the remembered sections immediately.
      const previous = freeze && lastRenderedSmartFoldSections.get(row.id);
      if (older.has(key) && (older.has(previous) || previous === 'recent:attention')) {
        dates.set(row.id, previous);
        ideDeferredTreeOrderChanged = true;
        return true;
      }
      if (!closed.has(key)) return true;
      if (!needsAttention(row) && !keep?.(row) && row.id !== linkedParentId &&
          !(activeIdeRename?.kind === 'session' && activeIdeRename.id === row.id)) return false;
      dates.set(row.id, 'recent:attention');
      return true;
    });
  }

  // Fold only within the user's explicit filters. A closed parent follows a
  // visible child even when an older date folds into Needs attention.
  function smartFoldRows(candidates, dates, linkedParentId, groupIds, opts) {
    const { keep, desktop, freeze, skipDates, contextParents } = opts;
    const byId = buildAllRowsMap(candidates);
    const closed = syncClosedEditorTabIds();
    const tabs = new Set(S.prefs.openEditorTabs || []);
    const independentlyVisible = r => r.pinned || needsAttention(r) || keep?.(r) ||
      (desktop && S.isOpenInOtherWindow?.(r.id)) ||
      isRowOpenInSmartFold(r, { allowHoverFreeze: desktop, linkedDraftParentId: linkedParentId });
    const hiddenUnread = [];
    const visible = candidates.filter(r => {
      // An unread worker result or a stale host open flag is not a reason
      // to restore a family the user closed. Preserve the actual unread bit.
      const parent = r.parentId && resolveRowCanonicalParentId(r, byId);
      if (!parent || !closed.has(parent) || !['completed','idle'].includes(r.status) ||
          (byId.has(parent) && independentlyVisible(byId.get(parent)))) return independentlyVisible(r);
      const show = r.pinned || needsAttention(r, false) || keep?.(r) ||
        (desktop && S.isOpenInOtherWindow?.(r.id)) ||
        isRowOpenInSmartFold(r, { allowHoverFreeze: desktop,
          ignoreHostOpen: !tabs.has(r.id), linkedDraftParentId: linkedParentId });
      if (!show && r.unread) hiddenUnread.push({parent, row: r});
      return show;
    });
    const rows = skipDates ? visible : smartFoldDates(visible, dates, linkedParentId, keep, freeze);
    const listed = new Set(rows.map(r => r.id));
    const group = r => groupIds.has(r.group) ? r.group : '';
    rows.forEach(child => {
      if (!child.parentId) return;
      const id = resolveRowCanonicalParentId(child, byId);
      if (!id || listed.has(id)) return;
      // An independently kept idle tab remains directly accessible.
      // A hover may hold a context row already drawn, never introduce one.
      if (!(freeze && lastContextParents.has(id)) && closed.has(id) && !needsAttention(child, false) && !keep?.(child) &&
          (child.status === 'completed' || child.status === 'idle')) return;
      const parent = byId.get(id);
      if (!parent || parent.archived || group(parent) !== group(child)) return;
      if (!group(parent)) dates.set(id, dates.get(child.id));
      // Context alone never keeps a row under the pointer or expands a bulk action.
      contextParents.add(id);
      listed.add(id);
      rows.push(parent);
    });
    // An active sibling may have restored a context parent. Include its
    // unread workers in the toggle without bringing back a family by itself.
    for (const {parent, row} of hiddenUnread) {
      if (!listed.has(parent) || group(byId.get(parent)) !== group(row)) continue;
      if (!group(row)) dates.set(row.id, dates.get(parent));
      rows.push(row);
    }
    return rows;
  }

  function dateGroups(rows, dates, draft, filtered) {
    const groups = [];
    for (const [key,name] of [['recent:pinned','Pinned'],['recent:attention','Needs attention'],
        ['ungrouped','Today'],['recent:yesterday','Yesterday'],['recent:week','Previous 7 days'],['recent:matches','Matches']]) {
      const items = rows.filter(r => filtered ? key === 'recent:matches' : dates.get(r.id) === key);
      const linked = draft && (items.some(r => r.id === draft.parentId) ||
        (!rows.some(r => r.id === draft.parentId) && key === (filtered ? 'recent:matches' : 'ungrouped'))) ? draft : null;
      if (!items.length && !linked) continue;
      // Preserve the sorted roots. Linked work can keep a family in Today,
      // but only the parent's displayed time determines its position there.
      const collapsed = !linked && !filtered && S.isSessionGroupCollapsed(key, key === 'recent:week');
      groups.push({key,name,items,linked,collapsed});
    }
    return groups;
  }

  function showSessionStorage() {
    const dialog = document.createElement('dialog');
    dialog.className = 'session-storage';
    dialog.setAttribute('aria-label','Conversation storage');
    const devices = S.getUnifiedFleetDevices().filter(d => d.id);
    const names = { antigravity:'Antigravity', claude:'Claude Code', codex:'Codex' };
    const size = n => {
      const unit = Math.min(3, Math.max(0, Math.floor(Math.log10(n || 1)/3)));
      return (n / 1000 ** unit).toLocaleString(undefined,{ maximumFractionDigits:2 }) + ' ' + ['B','KB','MB','GB'][unit];
    };
    S.domPatch.setHtml(dialog, `<header><strong>Conversation storage</strong><button type="button" data-close>Close</button></header>
      <div class="storage-tools"><select aria-label="Computer">${devices.map(d =>
        `<option value="${S.esc(d.id)}">${S.esc(d.name || d.id)}</option>`).join('') || '<option value="all">This PC</option>'}</select>
        <button type="button" data-refresh>Refresh</button></div>
      <section></section>
      <div class="storage-tools"><input type="search" placeholder="Find a conversation" aria-label="Find a conversation" maxlength="200">
        <select aria-label="Provider"><option value="all">All providers</option>${Object.entries(names).map(([id,label]) =>
          `<option value="${id}">${label}</option>`).join('')}</select></div>
      <small role="status"></small><div class="storage-files"></div>
      <footer><button type="button" data-prev>Previous</button><button type="button" data-next>Next</button></footer>`);
    const [host, filter] = dialog.querySelectorAll('select');
    const get = selector => dialog.querySelector(selector);
    const search = get('input'), info = get('section'), status = get('[role="status"]'), files = get('.storage-files');
    const prev = get('[data-prev]'), next = get('[data-next]');
    let serial = 0, timer, offset = 0;
    const preferred = [S.prefs.selectedDeviceFilter,S.appState?.device?.id].find(id => devices.some(d => d.id === id));
    if (preferred) host.value = preferred;
    function summary(p) {
      const first = p.days[0], last = p.days[p.days.length-1];
      const delta = last.bytes - last.saved - (first.bytes - first.saved);
      const growth = p.days.length < 2 ? 'Growth appears after the next daily reading.' :
        `${delta > 0 ? '+' : delta < 0 ? '-' : ''}${size(Math.abs(delta))} since ${first.day}`;
      return `<div class="storage-total"><b>${size(last.bytes-last.saved)}</b> estimated usage
        <small>${size(last.bytes)} in files &middot; ${size(last.saved)} saved by compression</small></div>
        ${p.providers.map(r => `<div class="storage-provider"><span>${S.esc(names[r.provider] || r.provider)}</span>
          <progress value="${r.bytes-r.saved}" max="${last.bytes-last.saved || 1}"></progress><b>${size(r.bytes-r.saved)}</b></div>`).join('')}
        <details><summary>${S.esc(growth)}</summary>${p.days.slice().reverse().map(d =>
          `<div class="storage-provider">${S.esc(d.day)}<b>${size(d.bytes-d.saved)}</b></div>`).join('')}</details>
        <small>Local transcripts, databases and artifacts &middot; ${new Date(p.at).toLocaleString()}</small>
        <small>${p.supported ? 'Eligible archived files compress after 30 idle days and open normally.' : 'Automatic compression requires Windows NTFS.'}
        ${p.pending ? 'More files are queued.' : ''} ${p.errors ? 'Some folders could not be measured.' : ''}
        ${p.skipped ? S.esc(String(p.skipped)) + ' files skipped.' : ''}
        ${p.failed ? 'Last scan failed.' : p.busy ? 'Updating...' : ''}</small>`;
    }
    async function load(start=0) {
      clearTimeout(timer);
      const ticket = ++serial;
      offset = start;
      status.textContent = 'Loading...';
      files.replaceChildren();
      prev.disabled = next.disabled = true;
      try {
        const page = await S.loadSessionStorage(host.value,search.value,filter.value,start);
        if (!dialog.open || serial !== ticket) return;
        if (page?.storagePage !== 1) throw Error();
        if (!page.at) {
          status.textContent = page.failed ? 'Storage scan failed. The Hub will retry.' : 'Measuring files on this PC...';
          if (!page.failed) timer = setTimeout(() => load(),5000);
          return;
        }
        S.domPatch.setHtml(info, summary(page));
        status.textContent = page.count ? `${start+1}-${start+page.results.length} of ${page.count} - Largest original size first` : 'No matching conversations';
        S.domPatch.setHtml(files, page.results.map(r => `<div><span>${S.esc(r.title)}
          <small>${S.esc(names[r.provider] || r.provider)}${r.compressed ? ' &middot; ' + size(r.saved) + ' saved' : ''}</small></span>
          <b>${size(r.bytes-r.saved)}</b></div>`).join(''));
        files.scrollTop = 0;
        prev.disabled = start === 0;
        next.disabled = start + page.results.length >= page.count;
      } catch {
        if (ticket === serial) status.textContent = 'Storage unavailable. Check that the selected Hub is online and updated.';
      }
    }
    host.onchange = () => { info.replaceChildren(); load(); };
    filter.onchange = get('[data-refresh]').onclick = () => load();
    search.oninput = () => { clearTimeout(timer); serial++; timer = setTimeout(() => load(),250); };
    prev.onclick = () => load(Math.max(0,offset-40));
    next.onclick = () => load(offset+40);
    get('[data-close]').onclick = () => dialog.close();
    dialog.onclose = () => { clearTimeout(timer); serial++; dialog.remove(); };
    document.body.append(dialog);
    dialog.showModal();
    load();
  }

  function retrySidebarSearch() {
    const view = historyViews.get(false);
    if (view?.partial && !view.busy) view.key = '';
    S.scheduleTranscriptSearch(S.$('ide-sidebar-search')?.value || '', {
      immediate: true, provider: S.prefs.sidebarProvider || 'all'
    });
  }

  function historySource(phone, query) {
    const mode = phone ? S.prefs.sessStatus : S.prefs.sidebarFilter;
    const history = mode === 'archived';
    const provider = (phone ? S.prefs.sessProvider : S.prefs.sidebarProvider) || 'all';
    const device = S.prefs.selectedDeviceFilter || 'all';
    const bar = S.$(phone ? 'history-phone' : 'history-desktop');
    const list = S.$(phone ? 'view-container' : 'ide-sidebar-tree');
    const source = S.appState?.rows || [];
    if (!bar) return source;
    const toggle = bar.querySelector('[data-history-toggle]');
    bar.querySelector('[data-session-storage]').onclick = showSessionStorage;
    const more = bar.querySelector('[data-history-more]');
    const status = bar.querySelector('span');
    const input = S.$(phone ? 'sess-search-input' : 'ide-sidebar-search');
    const key = JSON.stringify([mode,query,provider,device,S.isClaudeDesktopHidden(),S.appState?.device?.id]);
    let view = historyViews.get(phone);
    const refresh = () => phone ? S.renderSessionsView() : S.renderIdeSidebar();
    if (view?.key !== key) {
      clearTimeout(view?.timer);
      if (list && view?.scrollHandler) list.removeEventListener('scroll', view.scrollHandler);
      view = { key, rows: new Map(), cursor: Object.create(null), back:view?.back };
      historyViews.set(phone,view);
      if (history || query) {
        view.busy = true;
        view.timer = setTimeout(load, query ? 260 : 0);
      }
    }
    async function load() {
      view.busy = true;
      more.disabled = true;
      status.textContent = 'Loading...';
      try {
        const pages = await S.loadHistoryPage(query, provider, device, view.cursor);
        if (view !== historyViews.get(phone)) return;
        for (const [host,page] of pages) {
          if (page?.historyPage !== 1 || page.cached || !Array.isArray(page.results)) { view.partial = true; continue; }
          if (page.offlineHosts?.length) view.partial = true;
          for (const r of page.results) if (r?.id) view.rows.set(JSON.stringify([r.deviceId,r.id]), r);
          view.cursor[host] = page.next || '';
        }
      } catch { view.partial = true; }
      if (view !== historyViews.get(phone)) return;
      view.busy = false;
      refresh();
    }
    toggle.textContent = history ? 'Back' : 'History';
    toggle.setAttribute('aria-label', history ? 'Back from History' : 'History');
    if (input) input.placeholder = history ? 'Search history' : phone && S.isPhoneHome() ? 'Search sessions' : 'Search all sessions';
    toggle.onclick = () => {
      const prop = phone ? 'sessStatus' : 'sidebarFilter';
      if (!history) view.back = { mode, query: input?.value || '', scroll:list?.scrollTop || 0,
        active:S.prefs.sessActiveOnly, drafts:S.prefs.sessDraftsOnly };
      if (phone) {
        S.prefs.sessActiveOnly = Boolean(history && view.back?.active);
        S.prefs.sessDraftsOnly = Boolean(history && view.back?.drafts);
      }
      S.prefs[prop] = history ? view.back?.mode || 'all' : 'archived';
      if (input) input.value = history ? view.back?.query || '' : '';
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      refresh();
      if (list) list.scrollTop = history ? view.back?.scroll || 0 : 0;
      if (!phone) input?.focus({ preventScroll:true });
    };
    const hasNext = Object.values(view.cursor).some(Boolean);
    if (list && view.scrollHandler) list.removeEventListener('scroll', view.scrollHandler);
    view.scrollHandler = () => {
      if (view === historyViews.get(phone) && hasNext && !view.busy &&
          list.scrollHeight - list.clientHeight - list.scrollTop < 120) load();
    };
    if (hasNext) list?.addEventListener('scroll', view.scrollHandler, { passive:true });
    more.hidden = !hasNext && !view.partial;
    more.disabled = Boolean(view.busy);
    more.textContent = hasNext ? 'Load more' : 'Retry';
    more.onclick = () => {
      if (view.busy) return;
      if (!hasNext) {
        view.key = '';
        if (query.length >= 3) S.scheduleTranscriptSearch(query, { immediate: true, provider });
        refresh();
      }
      else load();
    };
    status.textContent = view.busy ? 'Loading...' : view.partial ? 'Partial results' : history ? 'History' : '';
    syncHistoryBarTitleControls(bar);
    if (!view.rows.size) return source;
    const known = new Set(source.map(r => JSON.stringify([r.deviceId || S.appState?.device?.id,r.id])));
    return source.concat([...view.rows].filter(([key]) => !known.has(key)).map(([,r]) => r));
  }

  // Only bring an off-page row into the working set when the user acts on it.
  function useHistoryRow(id) {
    const rows = S.appState?.rows;
    if (!rows || !id || rows.some(r => r.id === id)) return;
    for (const view of historyViews.values()) {
      const row = [...view.rows.values()].find(r => r.id === id);
      if (row) { rows.push(row); return; }
    }
  }

  function getRowLastWorkedMs(r) {
    if (!r) return 0;
    const sid = String(r.id || '').trim();
    const overrideWorkMs = sid ? Number(pendingRowOverrides.get(sid)?.lastWorkedAt || 0) : 0;
    const raw = Number(r.lastWorkedAt || r.at || r.createdAt || 0);
    const at = Number.isFinite(raw) && raw > 0 ? (raw < 1e11 ? raw * 1000 : raw) : 0;
    return Math.max(at, overrideWorkMs);
  }

  // "Weekly Ledger" -> "Weekly": an end check and trimEnd, never a backtracking \s* scan of a host-supplied label.
  function stripLedgerSuffix(label) {
    const s = String(label || '');
    return s.length >= 6 && s.slice(-6).toLowerCase() === 'ledger' ? s.slice(0, -6).trimEnd() : s;
  }

  function shortSidebarAge(ts) {
    const n = Number(ts || 0);
    if (!n) return '';
    const raw = String(S.timeAgo(n) || '').trim();
    if (!raw || raw === 'just now') return 'now';
    return raw.replace(/\s*ago$/i, '');
  }

  // Every question waiting in a session, one card each: each request the PC lists (its own questions, under its own
  // id), else the row's waiting question, else a question the last reply asks. A session can hold several requests at
  // once (parallel agents); each is answered on its own card, and one never hides another (backlog 2026-12-10).
  function getSessionPendingQuestionsMetas(r) {
    const sid = String(r?.id || '').trim();
    if (!sid) return [];
    const provKey = S.providerOfFeature(r?.provider, 'provider_ui_label');
    const sessMsgs = S.coalesceThreadMessages(S.threadsCache[sid]?.messages || []);
    const lastTurn = sessMsgs.length > 0 ? sessMsgs[sessMsgs.length - 1] : null;
    const lastTurnId = lastTurn && lastTurn.role === 'assistant' ? String(lastTurn.id || '') : '';
    const qApprovals = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).filter(
      (a) => a && a.sessionId === sid && isQuestionLikeApproval(a)
    );
    const metaFor = ({ qList, appId, approval = null, fromRequest, plainQuestionFallback = false }) => {
      if (!qList.length) return null;
      const answered = S.lookupAnsweredQuestionState({
        sessionId: sid,
        approvalId: appId,
        turnId: lastTurnId,
        questions: qList,
        isLastTurn: true
      });
      if (answered?.answered) return null;
      const cardKey = `q-side-${sid}-${appId || lastTurnId || 'active'}`;
      if (S.getQuestionDraft(cardKey).submitted) return null;
      return {
        cardKey,
        sessionId: sid,
        sessionTitle: r ? getCanonicalSessionTitle(r, 'Session') : cleanSafeSessionTitle(approval?.title, 'Session'),
        provider: provKey,
        // The row's own request id before the session id: a Claude Code dialog is answered by that id only.
        approvalId: appId || sid,
        turnId: lastTurnId,
        stepIndex: approval?.stepIndex ?? r?.pendingQuestion?.stepIndex ?? null,
        selector: approval?.selector || '',
        questions: qList,
        fromRequest,
        plainQuestionFallback
      };
    };
    if (qApprovals.length) {
      return qApprovals
        .map((a) =>
          metaFor({
            qList: S.questionsForRequest(a, sessMsgs),
            appId: String(a.approvalId || ''),
            approval: a,
            fromRequest: true
          })
        )
        .filter(Boolean);
    }
    if (r?.pendingQuestion?.questions?.length) {
      const pqApp = String(r.pendingQuestion.approvalId || '');
      const one = metaFor({
        qList: S.normalizeFrontendQuestions(r.pendingQuestion.questions),
        appId: pqApp,
        fromRequest: Boolean(S.approvalRequestId({ approvalId: pqApp, sessionId: sid }))
      });
      return one ? [one] : [];
    }
    if (lastTurn && lastTurn.role === 'assistant') {
      const alreadySrvAns =
        Array.isArray(lastTurn.questions) && lastTurn.questions.some((q) => Boolean(q?.answered));
      // A copy of a request the PC names (theo-hub remote.js `questionsRequestId`) that no longer waits here is that
      // request's, never the reply's own question. `?.`: a page that paired this file with an older cached chat.js.
      if (!alreadySrvAns && !S.turnNamedRequestId?.(lastTurn)) {
        // A question the reply asks names no request: the same card and send as the chat's.
        const one = metaFor({
          qList: S.resolveQuestionsForTurn(lastTurn, null).questions,
          appId: '',
          fromRequest: false,
          plainQuestionFallback: !Array.isArray(lastTurn.questions) || lastTurn.questions.length === 0
        });
        return one ? [one] : [];
      }
    }
    return [];
  }

  function getSessionPendingQuestionsMeta(r) {
    return getSessionPendingQuestionsMetas(r)[0] || null;
  }

  function getSessionPendingQuestionCount(r) {
    const meta = getSessionPendingQuestionsMeta(r);
    return meta ? meta.questions.length : 0;
  }

  function getSessionRunningBgInfo(r) {
    if (!r?.id || S.isRowHostOffline?.(r)) return null;
    const { runningTasks, runningCount } = S.getSessionBackgroundTasks(r, S.threadsCache[r.id]);
    if (runningCount > 0) {
      const isAgent = runningTasks.some((t) => t.kind === 'subagent');
      const isTimer = !isAgent && runningTasks.some((t) => t.kind === 'timer' || t.kind === 'cron');
      const leadKind = isAgent ? 'subagent' : isTimer ? 'timer' : runningTasks[0]?.kind || 'task';
      // `?.`: a page that paired this file with an older cached views.js shows the plain pill.
      return { count: runningCount, isAgent, leadKind, silence: S.getLongestBgSilence?.(runningTasks) || null };
    }
    const noArray = !Array.isArray(r.bgTasks) || r.bgTasks.length === 0;
    const fallbackCnt = noArray ? Math.max(0, Number(r.bgRunningCount || 0)) : 0;
    if (fallbackCnt > 0) {
      return { count: fallbackCnt, isAgent: false, silence: null };
    }
    return null;
  }

  // The live-task pill of a session row or editor tab. A live command gone silent (S.getLongestBgSilence) turns it
  // amber: "silent 25m", or "2 · silent 25m" with several tasks; the minutes stay on the pill, where the ticker keeps
  // them. A desktop pointer gets the task card on hover (bgHoverCard below), which says why the task counts as silent,
  // so the pill carries no one-line tip; screen readers get the same in its label. The pill keeps its word on a
  // hovered row: the hover slot is reserved at rest (.has-end-pill), and a pill that shrank under the pointer would
  // slide out from under it and close its card (2026-12-08).
  function bgInfoSig(info) {
    return info ? `${info.isAgent ? 'a' : 't'}:${info.count}:${info.silence ? info.silence.since : ''}` : '';
  }

  function renderBgRowPillHtml(sessionId, info) {
    const sil = info.silence && typeof S.silentAgeHtml === 'function' ? info.silence : null;
    const base = info.count === 1 ? '1 live background task' : `${info.count} live background tasks`;
    // No minutes in the label: unlike the pill's text, nothing keeps them current.
    const label = sil ? `${base}, its output has gone silent${sil.why ? ` (${sil.why})` : ''}` : base;
    const icon = info.isAgent ? S.UI_ICONS.subagent : S.UI_ICONS.terminal;
    const body = sil
      ? `<span>${info.count > 1 ? `${info.count} · ` : ''}<i class="bg-silent-word">silent </i>${S.silentAgeHtml(sil)}</span>`
      : `<span>${info.count}</span>`;
    return `<span class="ide-row-pill bg-pill${sil ? ' is-silent' : ''} tabular" data-pin-bg-session="${S.esc(sessionId)}" aria-label="${S.esc(label)}">${icon}${body}</span>`;
  }

  // A time ahead, as the release line writes it: soon, in 12m, in 3h, in 2d.
  function releaseUntilText(ts) {
    const m = Math.floor((Number(ts) - Date.now()) / 60000);
    return m <= 0 ? 'soon' : m < 60 ? `in ${m}m` : m < 1440 ? `in ${Math.floor(m / 60)}h` : `in ${Math.floor(m / 1440)}d`;
  }

  // What a release line row says beyond its place, in the section and the Pulse card alike (v155.26.0, owner
  // 2026-12-08: "release line section rows decided by the host too"): theo-hub compat/release-marks.cjs
  // releaseEntryMark decides it, as it decides the session pill, and the host sends it on the entry as `e.mark`
  // { kind, label, tone, glyph, tip, until?, cardText?, retry? }. hold: a waiting change passed over (No ticket) or held
  // back (Held), its place kept. wake: a left-out change whose auto-wake waits for the owner (Needs decision, Wake
  // failed, Loop paused), with Retry. wait: a left-out change that waits for the active batch (Wakes after / Rebases
  // after). The app holds no wording of its own: it draws the mark, keeps only the tones and glyphs it styles, escapes
  // the text where it is drawn, and writes the end of a hold (the tip's '{until}') as it writes every time.
  // `kinds` are the marks the row's list takes (hold on a waiting row, wake or wait on a left-out row).
  const RELEASE_ENTRY_TONES = new Set(['amber', 'crimson', 'wait']);
  function getReleaseEntryMark(e, ...kinds) {
    const m = e?.mark;
    if (!m || typeof m !== 'object' || !kinds.includes(m.kind) || typeof m.label !== 'string' || !m.label) return null;
    const tip = typeof m.tip === 'string' ? m.tip : '';
    return {
      kind: m.kind,
      label: m.label,
      tone: RELEASE_ENTRY_TONES.has(m.tone) ? m.tone : '',
      icon: Object.prototype.hasOwnProperty.call(RELEASE_GLYPH_ICONS, m.glyph) ? RELEASE_GLYPH_ICONS[m.glyph] : '',
      tip: tip.includes('{until}') ? tip.split('{until}').join(releaseUntilText(Number(m.until) || 0)) : tip,
      ...(m.kind === 'wait' && typeof m.cardText === 'string' && m.cardText ? { cardText: m.cardText } : {}),
      ...(m.kind === 'wait' && typeof m.after === 'string' && m.after ? { after: m.after } : {}),
      retry: m.kind === 'wake' && m.retry === true,
      // The owner's ticket button (v155.28.0): a hold whose entry check runs now (Checking), or one the host offers
      // to check from here (No ticket, on a host that can run the check).
      checking: m.kind === 'hold' && m.checking === true,
      check: m.kind === 'hold' && m.check === true
    };
  }
  // A standalone app's release on the line (owner 2026-12-09: "a line that tracks them like how background tasks
  // tracks background tasks"): THEO, Planner, Fitness and the other PWAs, each releasing, left out or live. theo-hub
  // compat/release-marks.cjs decides the words and sends them on each `q.apps` entry as `e.mark` { kind: 'app', label,
  // cls, glyph, tip, pill?: { label, tone } }; this only draws them, keeping the classes and tones css/theo.css styles.
  // The speed check after each release was retired (2026-12-18, docs/pwa-periodic-performance.md): a row an older host
  // still sends with a speed state (Slow, Checking, Speed check waiting, Not timed) is drawn as plain Live, and a live
  // row that host kept on the line only for its check is not drawn (APP_LEGACY_SPEED_FIELDS, getAppReleaseRows).
  const APP_ROW_CLASSES = new Set(['is-releasing', 'is-left', 'is-live', 'is-slow', 'is-crimson', 'is-amber']);
  const APP_PILL_TONES = new Set(['wait', 'sky', 'crimson', 'amber']);
  const APP_LEGACY_SPEED_FIELDS = ['speed', 'speedNote', 'speedOk', 'ratio', 'budget', 'checkedBy', 'checkedAt'];
  const APP_LIVE_KEEP_MS = 60 * 60 * 1000;
  const appLegacyMarks = new WeakMap();
  function hasLegacyAppSpeed(e) {
    return APP_LEGACY_SPEED_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(e || {}, k));
  }
  // The row as a host since the retirement sends it: no speed fields, and a live row's mark plain Live.
  function withoutLegacyAppSpeed(e) {
    if (!e || typeof e !== 'object' || !hasLegacyAppSpeed(e)) return e;
    if (appLegacyMarks.has(e)) return appLegacyMarks.get(e);
    const row = { ...e };
    for (const k of APP_LEGACY_SPEED_FIELDS) delete row[k];
    if (row.stage === 'live') {
      const label = String(row.label || row.app || 'App');
      row.mark = { kind: 'app', label: 'Live', cls: 'is-live', glyph: 'live', tip: `${label} is live` };
    }
    appLegacyMarks.set(e, row);
    return row;
  }
  function getAppReleaseMark(e) {
    const m = e?.mark;
    if (!m || typeof m !== 'object' || m.kind !== 'app' || typeof m.label !== 'string' || !m.label) return null;
    const pill =
      m.pill && typeof m.pill === 'object' && typeof m.pill.label === 'string' && m.pill.label
        ? { label: m.pill.label, tone: APP_PILL_TONES.has(m.pill.tone) ? m.pill.tone : 'wait' }
        : null;
    return {
      label: m.label,
      cls: String(m.cls || '')
        .split(/\s+/)
        .filter((c) => APP_ROW_CLASSES.has(c))
        .join(' '),
      icon: Object.prototype.hasOwnProperty.call(RELEASE_GLYPH_ICONS, m.glyph) ? RELEASE_GLYPH_ICONS[m.glyph] : 'relQueue',
      tip: typeof m.tip === 'string' ? m.tip : '',
      pill
    };
  }
  function getAppReleaseRows(q) {
    const now = Date.now();
    const rows = (Array.isArray(q?.apps) ? q.apps : [])
      .filter((e) => e && typeof e === 'object')
      // A live row an older host kept past the hour only for its speed check is not drawn.
      .filter((e) => !(e.stage === 'live' && hasLegacyAppSpeed(e) && now - (Number(e.at) || 0) > APP_LIVE_KEEP_MS))
      .map(withoutLegacyAppSpeed)
      .filter((e) => getAppReleaseMark(e));
    // One row per app, its newest (an older host also kept earlier releases whose check still showed).
    const newest = new Map();
    for (const e of rows) {
      const key = String(e.app || e.id || '');
      const prev = newest.get(key);
      if (!prev || (Number(e.at) || 0) > (Number(prev.at) || 0)) newest.set(key, e);
    }
    return rows.filter((e) => newest.get(String(e.app || e.id || '')) === e);
  }
  // The app rows with their caption, for the release line popover and the Pulse card alike ('' when there are none).
  function renderAppReleaseRowsHtml(q) {
    const apps = getAppReleaseRows(q);
    if (!apps.length) return '';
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
    const parts = [`<div class="ide-rl-caption"><span>App releases</span><span class="tabular">${apps.length}</span></div>`];
    for (const e of apps) {
      const m = getAppReleaseMark(e);
      const linked = findRow(e.session);
      const prov = e.session ? (S.liveProviderOf(e.session.provider)) : '';
      const since = e.stage === 'releasing' ? Number(e.startedAt) || Number(e.at) || 0 : Number(e.at) || 0;
      const openAttrs = linked
        ? ` role="button" tabindex="0" data-ide-open-session="${S.esc(linked.id)}" data-session-prov="${prov}"`
        : '';
      const tip = [m.tip, e.pc ? `on ${e.pc}` : '', linked?.title ? `from ${linked.title}` : ''].filter(Boolean).join(' · ');
      const sub = [m.label, linked?.title || ''].filter(Boolean).join(' · ');
      const pill = m.pill ? `<span class="ide-rl-wake-pill is-${m.pill.tone}">${S.esc(m.pill.label)}</span>` : '';
      parts.push(`
        <div class="ide-bg-row ide-rl-row ${m.cls}" data-dp-key="rl:${S.esc(e.id || e.label || '')}"${openAttrs} data-micro-tip="${S.esc(tip)}">
          ${renderReleaseBadgeHtml(m.label, m.icon)}
          ${S.PROVIDER_ICONS[prov] ? `<span class="prov-glyph">${S.PROVIDER_ICONS[prov]}</span>` : ''}
          <span class="ide-bg-copy">
            <span class="ide-bg-title">${S.esc(e.label || e.app || '')}</span>
            <span class="ide-bg-sub">${S.esc(sub)}</span>
          </span>
          <span class="ide-bg-right tabular">${pill}<span class="ide-bg-age">${S.esc(since ? shortSidebarAge(since) : '')}</span></span>
        </div>
      `);
    }
    return parts.join('');
  }
  // What stops or thins the line on the PC that releases: main itself failing a check, and checks set aside because
  // they fail on unchanged main. Captions for the release line section and the Pulse card.
  function renderReleaseHoldCaptionsHtml(q) {
    const parts = [];
    if (q?.mainRed && Number(q.mainRed.until) > Date.now()) {
      const tip = `${q.mainRed.label} failed on main itself, with no waiting change in the tree. Nothing is released until main moves, or ${releaseUntilText(q.mainRed.until)} at the latest.`;
      parts.push(
        `<div class="ide-rl-caption is-alert" data-micro-tip="${S.esc(tip)}"><span>Main fails a check: ${S.esc(q.mainRed.name || q.mainRed.label)}</span><span class="ide-rl-when tabular">${S.esc(releaseUntilText(q.mainRed.until))}</span></div>`
      );
    }
    const aside = (Array.isArray(q?.gatesAside) ? q.gatesAside : []).filter((g) => g && Number(g.until) > Date.now());
    if (aside.length) {
      const names = aside.map((g) => g.name || g.gate).join(', ');
      const many = aside.length > 1;
      const tip = `Not run in a release while ${many ? 'they fail' : 'it fails'} on unchanged main: ${names}. Back as soon as ${many ? 'each passes' : 'it passes'} on main, 48 hours at most.`;
      parts.push(
        `<div class="ide-rl-caption is-hold" data-micro-tip="${S.esc(tip)}"><span>${aside.length} check${many ? 's' : ''} set aside: ${S.esc(names)}</span></div>`
      );
    }
    return parts.join('');
  }

  // A session with a change in the ISABI release line shows its place beside its name (user, 2026-11-29), as the
  // VS Code sidebar does: "#2" waiting, "Releasing", "Live", "Left out" or "Stale". Each stage has its own glyph and
  // its own hue (user, 2026-11-30: they looked alike): grey waits (brighter inside the next batch), sky blue
  // releases, green is live, red was left out, amber is paused for the owner. The host decides the pill (owner,
  // 2026-12-08: "the host decides the pill once for every surface"): theo-hub compat/release-marks.cjs stamps it on
  // each row as `row.releaseMark` { cls, glyph, text, tip, cardText? }, transport.js picks which
  // host's pill a row shows, and this only draws it. Host text is escaped where it is drawn; the class keeps only the
  // stage classes css/theo.css styles, and the glyph is one of UI_ICONS. One drawn mark per host mark (WeakMap), so
  // an unchanged pill is the same object on every render. The stopwatch after "Live" was retired with the speed check
  // after each release (2026-12-18): an older host's `speed`/`speedText` is not drawn, and the speed sentence it put
  // in the tip is left out (RELEASE_LEGACY_SPEED_TIP).
  const RELEASE_GLYPH_ICONS = {
    queue: 'relQueue',
    ship: 'relShip',
    live: 'relLive',
    left: 'relLeft',
    paused: 'relPaused',
    alert: 'relAlert',
    stale: 'relStale'
  };
  const RELEASE_PILL_CLASSES = new Set(['rel-now', 'rel-next', 'rel-later', 'rel-left', 'rel-stale', 'rel-live', 'is-amber', 'is-crimson']);
  // The words an older host's compat/release-marks.cjs put after "Live in vX" (one ' · ' part of the tip).
  const RELEASE_LEGACY_SPEED_TIP = /^Speed check (running now|waiting for a (calm PC|quiet release line)|found slow screens\b.*|could not run\b.*)$/;
  const drawnReleaseMarks = new WeakMap();
  function getRawSessionReleaseMark(r) {
    if (!r?.id || r.archived) return null;
    const m = r.releaseMark;
    if (!m || typeof m !== 'object') return null;
    if (drawnReleaseMarks.has(m)) return drawnReleaseMarks.get(m);
    let drawn = null;
    if (typeof m.text === 'string' && m.text) {
      const cls = String(m.cls || '')
        .split(/\s+/)
        .filter((c) => RELEASE_PILL_CLASSES.has(c))
        .join(' ');
      if (/^rel-/.test(cls)) {
        const tip = typeof m.tip === 'string' ? m.tip : '';
        drawn = {
          cls,
          icon: RELEASE_GLYPH_ICONS[m.glyph] || 'relQueue',
          text: m.text,
          tip: m.speed || m.speedText ? tip.split(' · ').filter((part) => !RELEASE_LEGACY_SPEED_TIP.test(part)).join(' · ') : tip,
          ...(typeof m.cardText === 'string' && m.cardText ? { cardText: m.cardText } : {})
        };
      }
    }
    drawnReleaseMarks.set(m, drawn);
    return drawn;
  }

  function getSessionReleaseMark(r) {
    const mark = getRawSessionReleaseMark(r);
    // A release can finish before its session. Keep the host mark intact so an open
    // row can show Live again when work settles, including after a follow-up question.
    if (mark?.cls === 'rel-live' && (
      !isSessionOpenTab(r) || r.status === 'working' || isRowNeedsInputInGroup(r) ||
      r.limitWait || hasUnresolvedCutOff(r) || r.preflight || S.activityBadge?.(r) || S.isSessionActivelyRunning(r.id)
    )) return null;
    return mark;
  }

  // The release pill of a session, same markup on the desktop tree row and the mobile session card.
  // A pill whose text is a word ("Left out", "Releasing", "Live") is marked rel-word: a hovered desktop tree row folds
  // it to its glyph so the session name keeps its room (user 2026-12-01); a place ("#2") is short and stays.
  function isReleaseMarkWord(relMark) {
    return Boolean(relMark && !/^#\d/.test(String(relMark.text || '')));
  }
  function renderReleasePillHtml(relMark) {
    if (!relMark) return '';
    return `<span class="ide-row-pill rel-pill ${relMark.cls}${isReleaseMarkWord(relMark) ? ' rel-word' : ''} tabular" data-micro-tip="${S.esc(relMark.tip)}" aria-label="${S.esc(`Release line: ${relMark.tip}`)}">${S.UI_ICONS[relMark.icon] || ''}<span>${S.esc(relMark.text)}</span></span>`;
  }

  // Use only host-confirmed accounts, including the default login.
  const drawnAccountMarks = new WeakMap();
  function getSessionAccountMark(r) {
    if (
      !r?.id ||
      r.archived ||
      (/*parity:session_account_pill*/ r.provider !== 'claude' && r.provider !== 'codex' && r.provider !== 'antigravity')
    ) {
      return null;
    }
    const m = r.accountMark;
    if (!m || typeof m !== 'object') return null;
    if (drawnAccountMarks.has(m)) return drawnAccountMarks.get(m);
    let drawn = null;
    const label = typeof m.label === 'string' ? Array.from(m.label.trim()).slice(0, 40).join('') : '';
    if (label) {
      const who = typeof m.email === 'string' && m.email && m.email !== label ? `${label} (${m.email})` : label;
      drawn = {
        label,
        tip: `Runs on ${who}${m.exact ? '' : ' (from when the chat started)'}. Changing default login does not move it.`
      };
    }
    drawnAccountMarks.set(m, drawn);
    return drawn;
  }

  function renderAccountPillHtml(mark, compact = false) {
    if (!mark) return '';
    // Preserve the distinguishing digits when a long sidebar name is clipped.
    const suffix = compact ? mark.label.match(/\d{2}$/)?.[0] : '';
    const label = suffix && mark.label.length > 2
      ? `<span>${S.esc(mark.label.slice(0, -2))}</span><span class="acct-suffix">${suffix}</span>`
      : S.esc(mark.label);
    return `<span class="ide-row-pill acct-pill" data-micro-tip="${S.esc(mark.tip)}" aria-label="${S.esc(mark.tip)}">${S.UI_ICONS.acct || ''}<span>${label}</span></span>`;
  }

  // Usage-limit pill (v155.4.0): a session that stopped on a usage limit and waits for THEO to resume it carries
  // row.limitWait (theo-hub compat/resume-ledger.cjs, projected by data.js). Amber pause bars, the hue of a stage
  // paused for the owner: "Limit · 07:00" (when THEO resumes it), then "Resuming" once the owner pressed it, which
  // sends "Resume now" to the PC holding the session. Same wording as the VS Code sidebar (resources/hub.js).
  function formatLimitClock(ms) {
    const t = Number(ms) || 0;
    if (!(t > 0)) return '';
    try {
      const d = new Date(t);
      const now = new Date();
      const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      if (d.toDateString() === now.toDateString()) return hm;
      // A weekly reset a week out would read as today with a weekday alone: give the date instead.
      if (t - now.getTime() > 6 * 86400000) return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${hm}`;
      return `${d.toLocaleDateString([], { weekday: 'short' })} ${hm}`;
    } catch {
      return '';
    }
  }

  const LIMIT_RESUME_NOW_OFF_NOTE = 'Resume now is off: the last two tries stopped on the limit again.';

  function getSessionLimitMark(r) {
    const lw = r && r.id && !r.archived && r.limitWait && typeof r.limitWait === 'object' ? r.limitWait : null;
    // A session that is running or asking again (the owner replied) has moved on, whatever an older field says.
    if (!lw || r.status === 'working' || r.status === 'waiting') return null;
    const label = String(lw.label || 'usage limit');
    if (Number(lw.resumeNowAt) > 0) {
      return {
        text: 'Resuming',
        resuming: true,
        off: false,
        line: `Resuming after the ${label}`,
        tip: `Resuming now at your request (was paused on the ${label})`
      };
    }
    const off = Boolean(lw.resumeNowOff);
    const tail = off ? ` ${LIMIT_RESUME_NOW_OFF_NOTE}` : ' Tap to resume now.';
    if (lw.why === 'cutover_pending') {
      return {
        text: 'Limit · switching',
        resuming: false,
        off,
        line: `Paused on the ${label}: switching to a standby account`,
        tip: `Paused on the ${label}. THEO is switching to a standby account with room and resumes it right after.${tail}`
      };
    }
    const until = Number(lw.until) || 0;
    const due = until > 0 && until <= Date.now();
    const when = due ? '' : formatLimitClock(until);
    return {
      text: due ? 'Limit · due' : when ? `Limit · ${when}` : 'Limit',
      resuming: false,
      off,
      line: due ? `Paused on the ${label}: reset due, resuming at THEO's next check` : `Paused on the ${label}${when ? ` until ${when}` : ''}`,
      tip: `Paused on the ${label}. THEO resumes it by itself ${due ? 'at its next check, now that the limit has reset' : when ? `at ${when}` : 'once the limit lifts'}, or sooner if a standby account with room takes over.${tail}`
    };
  }

  // Stop on a session paused on a usage limit (owner 2026-12-09: "stop the pause for a session and close it like any
  // other session"): the same Stop as a running session's. The PC records it and ends the wait, so THEO never
  // resumes it and the row is an ordinary idle session again. Same words as the VS Code sidebar (LIMIT_STOP_TIP).
  const LIMIT_STOP_TIP = 'Stop: cancel the automatic resume (THEO will not resume it)';
  function isLimitPausedRow(r) {
    return Boolean(r && r.id && !r.archived && !S.isSessionActivelyRunning(r.id) && getSessionLimitMark(r));
  }

  // A button, on the desktop tree row and the phone's session card alike (it never opens the session).
  function renderLimitPillHtml(r, mark = getSessionLimitMark(r)) {
    if (!mark) return '';
    const inert = mark.resuming || mark.off;
    return `<button type="button" class="ide-row-pill limit-pill${mark.resuming ? ' is-resuming' : ''}${mark.off ? ' is-off' : ''} tabular" data-limit-resume-now="${S.esc(r.id)}" data-micro-tip="${S.esc(mark.tip)}" aria-label="${S.esc(mark.tip)}"${inert ? ' aria-disabled="true"' : ''}>${S.UI_ICONS.relPaused || ''}<span>${S.esc(mark.text)}</span></button>`;
  }

  // The pill's press: ask the PC holding the session to resume it now (live link only, never queued). The pill
  // reads "Resuming" at once; the host's next state confirms it, or the wait comes back on a refusal.
  async function resumeLimitWaitNow(sessionId) {
    const sid = String(sessionId || '').trim();
    const row = sid ? (S.appState?.rows || []).find((x) => x && x.id === sid) : null;
    if (!row || !row.limitWait || Number(row.limitWait.resumeNowAt) > 0) return;
    if (row.limitWait.resumeNowOff) {
      S.showToast(`${LIMIT_RESUME_NOW_OFF_NOTE} THEO resumes it by itself when the limit resets.`);
      return;
    }
    const prevLw = row.limitWait;
    row.limitWait = { ...prevLw, resumeNowAt: Date.now() };
    renderIdeSidebar();
    S.renderSessionsView();
    const res = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'limitResumeNow',
      subAction: 'limitResumeNow',
      id: sid,
      threadId: sid,
      // A Codex session's wait too (Codex plan Phase 6): read by the pill's own row.
      provider: S.providerOfFeature(row.provider, 'limit_wait_pill'),
      liveOnly: true,
      ...(row.deviceId ? { targetDeviceId: row.deviceId } : {})
    }).catch(() => null);
    const reply = S.readDirectPcReply ? S.readDirectPcReply(res)?.reply : res?.out;
    const ok = Boolean(
      res && res.ok !== false && reply?.ok !== false && reply?.resumed !== false && reply?.skipped !== 'live_only'
    );
    if (ok) {
      S.showToast(`Resuming ${row.title || 'the session'} now`);
      return;
    }
    const cur = (S.appState?.rows || []).find((x) => x && x.id === sid);
    if (cur && cur.limitWait && Number(cur.limitWait.resumeNowAt) > 0) cur.limitWait = prevLw;
    renderIdeSidebar();
    S.renderSessionsView();
    S.showToast(String(reply?.error || res?.error || 'Could not reach that PC to resume the session'));
  }

  // "Cut off" (owner 2026-12-10, after "this chat closed by itself"): a Claude session whose turn stopped inside a
  // command because its process was stopped under it carries row.cutOff = { at, call, key?, autoUntil? } (theo-hub store.js,
  // projected by data.js), so it never reads as finished. Crimson, the hue of a stage that needs the owner: "Cut off",
  // then "Resuming" once pressed, which asks the PC holding the session to resume it with the note THEO's own
  // auto-resume sends (sessionAction cutOffResume, live link only). A press is remembered per cut for 2 min, so a frame
  // that still carries the mark while the run starts does not turn the pill back. The PC decides; this only draws.
  const CUT_OFF_RESUMING_MS = 120000;
  const cutOffResumeAsked = new Map();
  const resolvingCuts = new Set();
  // Each PC key binds the session, turn and time. Only a confirmed key can
  // suppress an older snapshot on reload or in another tab.
  const resolvedCutsKey = 'theo_resolved_cuts_v1';
  const resolvedCuts = new Set();
  function mergeResolvedCuts(confirmedKey) {
    const saved = S.loadJson(resolvedCutsKey, []);
    for (const key of Array.isArray(saved) ? saved.slice(-256) : []) {
      if (typeof key === 'string' && /^[a-f0-9]{32}$/.test(key)) resolvedCuts.add(key);
    }
    if (confirmedKey) resolvedCuts.add(confirmedKey);
    while (resolvedCuts.size > 256) resolvedCuts.delete(resolvedCuts.values().next().value);
  }
  mergeResolvedCuts();
  window.addEventListener('storage', event => {
    if (event.key !== resolvedCutsKey || !event.newValue) return;
    mergeResolvedCuts();
    redrawCutOffSurfaces();
  });
  function hasUnresolvedCutOff(row) {
    return Boolean(row?.cutOff && !resolvedCuts.has(row.cutOff.key));
  }

  function formatCutOffClock(ms) {
    const t = Number(ms) || 0;
    if (!(t > 0)) return '';
    try {
      const d = new Date(t);
      const now = new Date();
      const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      if (d.toDateString() === now.toDateString()) return hm;
      if (now.getTime() - t < 6 * 86400000) return `${d.toLocaleDateString([], { weekday: 'short' })} ${hm}`;
      return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${hm}`;
    } catch {
      return '';
    }
  }

  function getSessionCutOffMark(r) {
    const co = r && r.id && !r.archived && hasUnresolvedCutOff(r) && typeof r.cutOff === 'object' ? r.cutOff : null;
    // A session that is running, asking or paused on a limit again has moved on, whatever an older field says.
    if (!co || !(Number(co.at) > 0) || r.status === 'working' || r.status === 'waiting' || r.limitWait) return null;
    if (S.isSessionActivelyRunning(r.id)) return null;
    const key = `${r.id}:${co.key || Number(co.at)}`;
    const askedAt = Number(cutOffResumeAsked.get(key) || 0);
    if (askedAt > 0 && Date.now() - askedAt >= CUT_OFF_RESUMING_MS) cutOffResumeAsked.delete(key);
    const call = String(co.call || '').trim();
    const when = formatCutOffClock(co.at);
    const line = `Cut off${call ? ` during ${call}` : ''}${when ? ` at ${when}` : ''}`;
    if (askedAt > 0 && Date.now() - askedAt < CUT_OFF_RESUMING_MS) {
      return { text: 'Resuming', resuming: true, line, tip: `Resuming at your request. ${line}.` };
    }
    const auto = Number(co.autoUntil) > Date.now();
    return {
      text: 'Cut off',
      resuming: false,
      line,
      tip: `${line}: ${cutOffEngineWords(r)} stopped before the ${call ? 'command' : 'turn'} finished. ${auto ? 'THEO resumes it by itself shortly; tap to resume now.' : 'Tap to resume it.'}`
    };
  }

  // What stopped under a cut-off turn: a Claude Code session's process, or a Codex session's engine (Codex plan
  // Phase 6: the engine the PC's service ran the turn in).
  function cutOffEngineWords(r, lead = 'its') {
    return /*parity:cut_off_mark*/ S.providerOfFeature(r && r.provider, 'cut_off_mark') === 'codex'
      ? `${lead} Codex engine`
      : `${lead} Claude Code process`;
  }

  // A button, on the desktop tree row and the phone's session card alike (it never opens the session).
  function renderCutOffPillHtml(r, mark = getSessionCutOffMark(r)) {
    if (!mark) return '';
    return `<button type="button" class="ide-row-pill cutoff-pill${mark.resuming ? ' is-resuming' : ''}" data-cut-off-resume="${S.esc(r.id)}" data-micro-tip="${S.esc(mark.tip)}" aria-label="${S.esc(mark.tip)}"${mark.resuming ? ' aria-disabled="true"' : ''}>${S.UI_ICONS.cutOff || ''}<span>${S.esc(mark.text)}</span></button>`;
  }

  // The same mark at the foot of the open session (js/chat.js), where the last turn otherwise looks finished.
  function renderCutOffNoticeHtml(r) {
    const mark = getSessionCutOffMark(r);
    if (!mark) return '';
    const key = r.cutOff.key;
    const resolving = resolvingCuts.has(key);
    const disabled = mark.resuming || resolving ? ' disabled aria-disabled="true"' : '';
    const resolve = key
      ? `<button type="button" class="cutoff-notice-btn cutoff-resolve" data-cut-off-resolve="${S.esc(r.id)}" data-cut-key="${S.esc(key)}" data-micro-tip="Clear this warning and stop retries without resuming"${disabled}>${resolving ? 'Resolving?' : 'Mark as resolved'}</button>`
      : '';
    return `<div class="cutoff-notice" data-dp-key="cutoff-notice" role="status">
      <span class="cutoff-notice-ico" aria-hidden="true">${S.UI_ICONS.cutOff || ''}</span>
      <span class="cutoff-notice-text">${S.esc(mark.line)}. ${S.esc(cutOffEngineWords(r, 'Its'))} stopped before the ${r.cutOff.call ? 'command' : 'turn'} finished.</span>
      <span class="cutoff-actions"><button type="button" class="cutoff-notice-btn" data-cut-off-resume="${S.esc(r.id)}"${disabled}>${mark.resuming ? 'Resuming' : 'Resume'}</button>${resolve}</span>
    </div>`;
  }

  function redrawCutOffSurfaces() {
    renderIdeSidebar();
    S.renderSessionsView();
    S.renderChatView?.();
  }

  async function resolveCutOffSession(sid, key) {
    const row = S.appState?.rows?.find((x) => x?.id === sid);
    const mark = getSessionCutOffMark(row);
    if (!mark || mark.resuming || !key || row.cutOff.key !== key || resolvingCuts.has(key)) return;
    resolvingCuts.add(key);
    redrawCutOffSurfaces();
    try {
      const res = await S.dispatchRemoteCommand({
        type: 'sessionAction', action: 'cutOffResolve', subAction: 'cutOffResolve',
        id: sid, threadId: sid, cutOffKey: key, liveOnly: true,
        provider: S.providerOfFeature(row.provider, 'cut_off_mark'),
        ...(row.deviceId ? { targetDeviceId: row.deviceId } : {})
      }).catch(() => null);
      const { answered, reply } = S.readDirectPcReply(res);
      if (answered && res?.ok && reply.ok && reply.resolved === true && reply.id === sid && reply.cutOffKey === key) {
        mergeResolvedCuts(key);
        S.saveJson(resolvedCutsKey, [...resolvedCuts]);
        S.showToast('Marked as resolved. No message sent.');
      } else {
        S.showToast(String(reply?.error || res?.error || 'Could not confirm the resolution. Check the connection to that PC.'));
      }
    } finally {
      resolvingCuts.delete(key);
      redrawCutOffSurfaces();
    }
  }

  // The press: ask the PC holding the session to resume it (live link only, never queued). It checks the session
  // again and sends once (theo-hub compat/claude-continuity.cjs resumeCutOffClaudeSession); a refusal comes back as words.
  async function resumeCutOffSession(sessionId) {
    const sid = String(sessionId || '').trim();
    const row = sid ? (S.appState?.rows || []).find((x) => x && x.id === sid) : null;
    const mark = row ? getSessionCutOffMark(row) : null;
    if (!row || !mark || mark.resuming || resolvingCuts.has(row.cutOff.key)) return;
    const key = `${sid}:${row.cutOff.key || Number(row.cutOff.at)}`;
    cutOffResumeAsked.set(key, Date.now());
    redrawCutOffSurfaces();
    const res = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'cutOffResume',
      subAction: 'cutOffResume',
      id: sid,
      threadId: sid,
      // A Claude Code or a Codex session (Codex plan Phase 6), as its row names it.
      provider: S.providerOfFeature(row.provider, 'cut_off_mark'),
      liveOnly: true,
      ...(row.deviceId ? { targetDeviceId: row.deviceId } : {})
    }).catch(() => null);
    const reply = S.readDirectPcReply ? S.readDirectPcReply(res)?.reply : res?.out;
    const ok = Boolean(
      res && res.ok !== false && reply?.ok !== false && reply?.resumed !== false && reply?.skipped !== 'live_only'
    );
    if (ok) {
      S.showToast(`Resuming ${row.title || 'the session'}`);
      return;
    }
    cutOffResumeAsked.delete(key);
    redrawCutOffSurfaces();
    S.showToast(String(reply?.error || res?.error || 'Could not reach that PC to resume the session'));
  }

  // Ship Next (owner 2026-12-08, the owner's priority jump): on a change that waits in the ISABI release line, one tap
  // puts it first, in a batch of its own (`release_batch.py prioritize` on a PC). A change already put first reads
  // "First" and offers Undo. Shown only when there is someone to go ahead of. One place for the sidebar and Pulse.
  // The owner's ticket button (v155.28.0, owner 2026-12-08: "for the priority I want it to be a button, not a prompt"):
  // on a change with no entry ticket, Ship next also has the PC run its entry check (no session is woken), and a change
  // already first offers Check now (Check again after a check that ended without a ticket). Offered only where the
  // host says it can run the check (the hold's `check`); while the check runs the row reads the host's "Checking".
  function renderReleaseShipNextHtml(e, deviceId, waitingTotal) {
    if (!e || !e.id) return '';
    const dev = S.esc(String(deviceId || ''));
    const hold = e.noTicket ? getReleaseEntryMark(e, 'hold') : null;
    const starting = isReleaseTicketStarting(e);   // read on every draw: the host's Checking (or a new outcome) ends it
    const checkable = Boolean(hold && hold.check && !hold.checking);
    // A change with no entry ticket, or held after a failed check, is not led until that is settled: first in line
    // does not waive either, and the words must not promise otherwise.
    const when = releaseShipNextWhen(e);
    const undo = `<button type="button" class="ide-link-pill ide-rl-retry-btn" data-rl-shipnext="${S.esc(e.id)}" data-rl-shipnext-off="1" data-rl-device="${dev}" data-micro-tip="Take it off the front: it goes back to where it joined the line">Undo</button>`;
    if (e.priority) {
      if (checkable && starting) {
        return `<span class="ide-rl-wake-pill is-wait" data-micro-tip="Its entry check is starting on the PC">Starting</span>${undo}`;
      }
      if (checkable) {
        const again = Boolean(e.ticketWhy);
        return (
          `<button type="button" class="ide-link-pill ide-rl-retry-btn" data-rl-ticket="${S.esc(e.id)}" data-rl-device="${dev}" data-micro-tip="${again ? 'Run its entry check again' : 'Run its entry check'} on a PC now: it leads a batch of its own once that passes">${again ? 'Check again' : 'Check now'}</button>` +
          undo
        );
      }
      return `<span class="ide-rl-wake-pill is-wait" data-micro-tip="You put this change first: ${S.esc(when)}">First</span>${undo}`;
    }
    // Nobody to go ahead of: Ship next is still offered when it would run the change's check.
    if (Number(waitingTotal) < 2 && !checkable) return '';
    return `<button type="button" class="ide-link-pill ide-rl-retry-btn" data-rl-shipnext="${S.esc(e.id)}" data-rl-device="${dev}" data-micro-tip="Put this change first in line: ${S.esc(when)}">Ship next</button>`;
  }
  // No ticket is a fact of the line (no clock in it). A hold is the host's word (v155.26.0), or, from a host on older
  // code that sends none, a hold not yet ended by this device's clock: either way the words never promise "the next
  // batch" to a change the line is still holding back.
  function releaseShipNextWhen(e) {
    const hold = e && e.noTicket ? getReleaseEntryMark(e, 'hold') : null;
    if (hold && hold.checking) return 'its entry check is running; it leads a batch of its own once that passes';
    if (hold && hold.check) return 'its entry check runs on a PC now, and it leads a batch of its own once that passes';
    if (e && e.noTicket) return 'it leads a batch of its own once its session has its entry ticket';
    if (getReleaseEntryMark(e, 'hold') || (e && Number(e.heldUntil) > Date.now())) return 'it leads a batch of its own once its hold ends';
    return 'it leads the next batch, alone';
  }

  // A tap is shown at once and must stay shown: the app's state is rebuilt from every snapshot the PCs send, and a PC's
  // own copy of the line is up to a poll old. So the tap is kept as a short-lived override (entry id -> marked or
  // not) laid over whatever line the snapshots give, until a snapshot agrees, the entry leaves the waiting list, or
  // SHIP_NEXT_OVERRIDE_MS passes. Every reader of the line for display goes through releaseQueueWithShipNext.
  const SHIP_NEXT_OVERRIDE_MS = 90000;
  const shipNextOverrides = new Map();
  function releaseQueueWithShipNext(q) {
    if (!q || !shipNextOverrides.size || !Array.isArray(q.waiting)) return q;
    const now = Date.now();
    const want = new Map();
    for (const [id, o] of [...shipNextOverrides]) {
      const cur = q.waiting.find((w) => w && w.id === id);
      if (!cur || now > o.until || Boolean(cur.priority) === o.priority) shipNextOverrides.delete(id);
      else want.set(id, o.priority);
    }
    if (!want.size) return q;
    const marked = [];
    const added = [];
    const rest = [];
    for (const w of q.waiting) {
      if (!w) continue;
      if (!want.has(w.id)) (w.priority ? marked : rest).push(w);
      else if (want.get(w.id)) added.push({ ...w, priority: true });
      else {
        const copy = { ...w };
        delete copy.priority;
        rest.push(copy);
      }
    }
    // A change with no mark stands where it joined: by its id (a UTC timestamp).
    rest.sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
    return { ...q, waiting: [...marked, ...added, ...rest].map((w, i) => ({ ...w, pos: i + 1 })) };
  }

  // The tap itself. The line is redrawn at once as it will read (the change first, marked), then put back if the PC
  // or the line says no; the line's own words are shown. Live link only: a tap is never queued for later.
  let shipNextBusy = false;
  async function shipReleaseEntryNext(entryId, deviceId, off) {
    const id = String(entryId || '').trim();
    if (!id || shipNextBusy) return;
    const shown = releaseQueueWithShipNext(S.appState?.releaseQueue);
    const cur = shown && Array.isArray(shown.waiting) ? shown.waiting.find((w) => w && w.id === id) : null;
    if (!cur) return;
    shipNextBusy = true;
    const redraw = () => {
      renderIdeSidebar();
      S.renderPulseView();
      S.renderSessionsView();
    };
    const mine = { priority: !off, until: Date.now() + SHIP_NEXT_OVERRIDE_MS };
    // A change with no ticket on a host that can check it: its check starts with the tap (shown as Starting).
    const startsCheck = !off && Boolean(cur.noTicket && getReleaseEntryMark(cur, 'hold')?.check);
    try {
      shipNextOverrides.set(id, mine);
      if (startsCheck) noteReleaseTicketStart(cur);
      redraw();
      const res = await S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'releaseShipNext',
        subAction: 'releaseShipNext',
        entryId: id,
        ...(off ? { off: true } : {}),
        liveOnly: true,
        ...(deviceId ? { targetDeviceId: String(deviceId) } : {})
      }).catch(() => null);
      const reply = S.readDirectPcReply ? S.readDirectPcReply(res)?.reply : res?.out;
      const ok = Boolean(
        res && res.ok !== false && reply && reply.ok !== false && reply.changed === true && reply.skipped !== 'live_only'
      );
      if (ok) {
        if (reply.ticketError) {
          releaseTicketStarts.delete(id);
          redraw();
          S.showToast(`First in the release line, but its entry check did not start: ${String(reply.ticketError)}`);
        } else if (reply.ticketRun) {
          S.showToast('First in the release line. Its entry check is running on the PC now; it leads a batch of its own once that passes');
        } else {
          releaseTicketStarts.delete(id);
          S.showToast(off ? 'Back in its place in the release line' : `First in the release line: ${releaseShipNextWhen(cur)}`);
        }
        return;
      }
      if (shipNextOverrides.get(id) === mine) shipNextOverrides.delete(id);
      releaseTicketStarts.delete(id);
      redraw();
      S.showToast(String(reply?.error || res?.error || 'Could not reach a PC to change the release line'));
    } finally {
      shipNextBusy = false;
    }
  }

  // Check now / Check again (v155.28.0): the PC runs the entry check of a change already first that has no ticket
  // (release_batch.py `ticket`, started by the host; live link only, never queued). The button reads Starting at once and
  // until the host's line says Checking (RELEASE_TICKET_START_MS at most); a refusal puts it back with the PC's words.
  const RELEASE_TICKET_START_MS = 60000;
  const releaseTicketStarts = new Map();   // entry id -> { until, why, end }: the row's outcome when the tap was made
  function noteReleaseTicketStart(e) {
    if (e && e.id) {
      releaseTicketStarts.set(e.id, {
        until: Date.now() + RELEASE_TICKET_START_MS,
        why: String(e.ticketWhy || ''),
        end: String(e.ticketEnd || ''),
        endAt: Number(e.ticketEndAt) || 0
      });
    }
  }
  // Starting ends once the host's line says Checking, the change has its ticket, its check ended another way than it
  // had when the tap was made (a refusal at once), or RELEASE_TICKET_START_MS has passed.
  function isReleaseTicketStarting(e) {
    const s = e && e.id ? releaseTicketStarts.get(e.id) : null;
    if (!s) return false;
    if (
      Date.now() > s.until ||
      !e.noTicket ||
      getReleaseEntryMark(e, 'hold')?.checking ||
      String(e.ticketWhy || '') !== s.why ||
      String(e.ticketEnd || '') !== s.end ||
      (Number(e.ticketEndAt) || 0) !== s.endAt
    ) {
      releaseTicketStarts.delete(e.id);
      return false;
    }
    return true;
  }
  let releaseTicketBusy = false;
  async function runReleaseEntryTicket(entryId, deviceId) {
    const id = String(entryId || '').trim();
    if (!id || releaseTicketBusy) return;
    const shown = releaseQueueWithShipNext(S.appState?.releaseQueue);
    const cur = shown && Array.isArray(shown.waiting) ? shown.waiting.find((w) => w && w.id === id) : null;
    if (!cur || !cur.noTicket) return;
    releaseTicketBusy = true;
    const redraw = () => {
      renderIdeSidebar();
      S.renderPulseView();
      S.renderSessionsView();
    };
    try {
      noteReleaseTicketStart(cur);
      redraw();
      const res = await S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'releaseEntryTicket',
        subAction: 'releaseEntryTicket',
        entryId: id,
        liveOnly: true,
        ...(deviceId ? { targetDeviceId: String(deviceId) } : {})
      }).catch(() => null);
      const reply = S.readDirectPcReply ? S.readDirectPcReply(res)?.reply : res?.out;
      const ok = Boolean(
        res && res.ok !== false && reply && reply.ok !== false && reply.changed === true && reply.skipped !== 'live_only'
      );
      if (ok) {
        S.showToast(
          reply.ticketRun === 'has_ticket'
            ? 'It has its entry ticket already'
            : reply.ticketRun === 'already'
              ? 'Its entry check is already running on that PC'
              : 'Its entry check is running on the PC now; it leads a batch of its own once that passes'
        );
        return;
      }
      releaseTicketStarts.delete(id);
      redraw();
      S.showToast(String(reply?.error || res?.error || 'Could not reach a PC to run the entry check'));
    } finally {
      releaseTicketBusy = false;
    }
  }

  // Retry on a left-out change whose auto-wake waits for the owner: reset the PC's wake guard and wake it again.
  async function retryLeftOutWakeNow(entryId, targetDeviceId) {
    if (!entryId) return;
    const prevRq = S.appState?.releaseQueue;
    let optRq = null;
    if (prevRq && Array.isArray(prevRq.leftOut)) {
      optRq = {
        ...prevRq,
        leftOut: prevRq.leftOut.map((le) => {
          if (!le || le.id !== entryId) return le;
          const copy = { ...le };
          delete copy.wakeState;
          if (copy.mark && copy.mark.kind === 'wake') delete copy.mark; // v155.26.0: the host's wake words go with it
          return copy;
        })
      };
      S.appState.releaseQueue = optRq;
    }
    S.renderIdeSidebar();
    S.renderPulseView();
    S.renderSessionsView();
    const retryRes = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'retryLeftOutWake',
      subAction: 'retryLeftOutWake',
      entryId,
      liveOnly: true,
      ...(targetDeviceId ? { targetDeviceId } : {})
    }).catch(() => null);
    const reply = S.readDirectPcReply ? S.readDirectPcReply(retryRes)?.reply : retryRes?.out;
    const ok = Boolean(
      retryRes && retryRes.ok !== false && reply?.ok !== false && reply?.retried !== false && !(reply?.failed?.length)
    );
    if (ok) {
      S.showToast('Retrying headless release-line wake…');
      return;
    }
    if (prevRq && optRq && S.appState && S.appState.releaseQueue === optRq) {
      S.appState.releaseQueue = prevRq;
      S.renderIdeSidebar();
      S.renderPulseView();
      S.renderSessionsView();
    }
    S.showToast(String(reply?.error || retryRes?.error || 'Could not retry wake on host right now'));
  }

  // The release line's buttons and the Pulse top-up card's, for js/app.js's click handler (moved here in v155.28.0 so
  // app.js keeps room under its 9,000-line gate). Synchronous on purpose: it answers at once whether the click was one
  // of them (true: the click is stopped here and its action runs on its own), so every other click goes on through the
  // handler in the same task, as before the move. None of them opens the row.
  function handleReleaseLineClick(e) {
    const target = e && e.target && typeof e.target.closest === 'function' ? e.target : null;
    if (!target) return false;
    const run = (action) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        const p = action();   // its first, synchronous step (the redraw) runs now, as it did inline in app.js
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
      return true;
    };
    const retryRlBtn = target.closest('[data-rl-retry]');
    if (retryRlBtn && retryRlBtn.dataset.rlRetry) {
      return run(() => retryLeftOutWakeNow(String(retryRlBtn.dataset.rlRetry || '').trim(), String(retryRlBtn.dataset.rlDevice || '').trim()));
    }
    const ticketBtn = target.closest('[data-rl-ticket]');
    if (ticketBtn) return run(() => runReleaseEntryTicket(ticketBtn.dataset.rlTicket, ticketBtn.dataset.rlDevice));
    const shipNextBtn = target.closest('[data-rl-shipnext]');
    if (shipNextBtn) {
      return run(() => shipReleaseEntryNext(shipNextBtn.dataset.rlShipnext, shipNextBtn.dataset.rlDevice, shipNextBtn.dataset.rlShipnextOff === '1'));
    }
    const mfgTopupBtn = target.closest('[data-mfg-topup-act]');
    if (mfgTopupBtn && mfgTopupBtn.dataset.mfgTopupAct) {
      return run(() => S.handleMfgTopupAction?.(String(mfgTopupBtn.dataset.mfgTopupAct || '').trim(), String(mfgTopupBtn.dataset.mfgDevice || '').trim()));
    }
    // Release tiers card and popover: Send drill asks the row's PC for the phone notice drill (views.js runTierDrill).
    const tierDrillBtn = target.closest('[data-tier-drill]');
    if (tierDrillBtn) return run(() => S.runTierDrill?.(String(tierDrillBtn.dataset.tierDrill || '').trim()));
    // Release tiers card and popover: a ready tier's Say yes (views.js startTierYesSession), filled in, never sent.
    const tierYesBtn = target.closest('[data-tier-yes]');
    if (tierYesBtn) {
      return run(() => {
        if (!S.startTierYesSession?.(String(tierYesBtn.dataset.tierYes || '').trim())) {
          S.showToast?.('That tier does not read ready for your yes any more. The card says where it stands.');
          S.renderAll?.();
        }
      });
    }
    return false;
  }

  // The badge of a release-line row: its place ("#2") or, off the waiting list, the glyph its session pill carries.
  function renderReleaseBadgeHtml(badge, iconKey) {
    const glyph = iconKey ? S.UI_ICONS[iconKey] || '' : '';
    return glyph
      ? `<span class="ide-rl-pos is-glyph" role="img" aria-label="${S.esc(badge)}">${glyph}</span>`
      : `<span class="ide-rl-pos tabular">${S.esc(badge)}</span>`;
  }
  function getSessionRunningBgBadge(r) {
    const info = getSessionRunningBgInfo(r);
    if (!info) return '';
    if (info.isAgent) return info.count > 1 ? `${info.count} Agents` : 'Agent';
    return info.count > 1 ? `${info.count} Tasks` : 'Task';
  }

  // Phase 2 State: Inline Account Edit, Add Account Tray, Details Modal, Host Health & Tree Reconciler
  let previewAccount = '';
  let previewPinned = false;
  let previewTimer;

  function setAccountPreview(id = '', pinned = false) {
    clearTimeout(previewTimer);
    previewPinned = pinned;
    if (id === previewAccount) return;
    previewAccount = id;
    renderIdeSidebar();
  }

  function positionAccountPreview(list) {
    const panel = list.querySelector('.acct-preview');
    const anchor = panel?.closest('.acct-entry')?.querySelector('.acct-disclosure');
    if (!anchor?.getClientRects().length || S.isPinLocked()) {
      panel?.hidePopover?.();
      previewAccount = '';
      previewPinned = false;
      return;
    }
    if (panel.showPopover && !panel.matches(':popover-open')) panel.showPopover();
    const row = anchor.getBoundingClientRect();
    const { width, height } = panel.getBoundingClientRect();
    const left = row.right + 6 + width <= innerWidth - 8 ? row.right + 6 :
      row.left >= width + 14 ? row.left - width - 6 : (innerWidth - width) / 2;
    panel.style.left = Math.max(8, left) + 'px';
    panel.style.top = Math.max(8, Math.min(row.top - 10, innerHeight - height - 8)) + 'px';
  }
  let accountViewHost = '';
  let accountRefreshState = null;

  function accountHost() {
    return S.getContextualProviders?.({ surface: 'accounts' })?.deviceId || S.prefs.selectedDeviceFilter || '';
  }

  async function refreshUsage(button) {
    const host = accountHost();
    const id = button.dataset.refreshUsage;
    const provider = button.dataset.accountProv;
    if (!id || S.isPinLocked() || (accountRefreshState?.busy && accountRefreshState.id === id && accountRefreshState.host === host)) return;
    const request = { id, host, busy: true };
    accountRefreshState = request;
    const repaint = button.closest('#pulse-quota-grid') ? S.renderPulseView : renderIdeSidebar;
    repaint();
    try {
      const targetDeviceId = host && host !== 'all' ? host : S.resolveLiveAccountHostForAdd()?.id;
      const result = await S.dispatchRemoteCommand({
        type: 'sessionAction', action: 'accountRefresh', subAction: 'accountRefresh',
        accountId: id, provider, ...(targetDeviceId ? { targetDeviceId } : {})
      });
      if (request !== accountRefreshState || host !== accountHost()) return;
      if (result?.ok === false || result?.error) throw new Error('Refresh failed');
      await S.syncData({ toast: false });
    } catch {
      request.failed = true;
    } finally {
      request.busy = false;
      if (request === accountRefreshState && host === accountHost()) repaint();
    }
  }

  let activeInlineAcctEdit = null; // { accountId, provider, surface: 'sidebar'|'pulse', value }
  let addAccountTrayState = null; // { provider: 'antigravity'|'claude', label: '', surface: 'tray'|'modal' }
  let activeIdeRename = null; // { kind: 'session'|'group', id, origText, el }
  let idePointerInsideTree = false;
  let ideMenuPinFreeze = false;
  let ideDeferredTreeOrderChanged = false;
  let lastIdeTreeClickAt = 0;
  function isIdeTreeFrozen() {
    const treeEl = S.$('ide-sidebar-tree');
    return Boolean(
      idePointerInsideTree ||
        ideMenuPinFreeze ||
        activeIdeRename ||
        (treeEl && S.domPatch?.isPointerHeldWithin?.(treeEl))
    );
  }
  function isIdeTreePressHeld() {
    const treeEl = S.$('ide-sidebar-tree');
    return Boolean(treeEl && S.domPatch?.isPointerHeldWithin?.(treeEl));
  }
  function noteIdeTreeClick() {
    lastIdeTreeClickAt = Date.now();
  }
  // A tab selection opens only its path in the desktop tree. Keep this out of
  // saved folds, and scroll just once so live updates never chase the selection.
  let tabReveal = null;
  function requestTabReveal(id) {
    tabReveal = { id, scroll: true, group: '', parent: '' };
  }

  function scrollIdeTreeRowIntoView(sessionId, opts = {}) {
    const cleanSid = String(sessionId || '').trim();
    const treeEl = S.$('ide-sidebar-tree');
    if (!cleanSid || !treeEl) return;
    const queuedAt = Date.now();
    const block = opts.block || 'nearest';
    const doScroll = (fromDeferred) => {
      if (fromDeferred) {
        if (lastIdeTreeClickAt >= queuedAt) return;
        if (String(S.prefs?.selectedThreadId || '').trim() !== cleanSid) return;
      }
      const rowEl = treeEl.querySelector(`.ide-tree-row[data-ide-open-session="${CSS.escape(cleanSid)}"]`);
      const target = rowEl || treeEl.querySelector(`[data-local-tab="${CSS.escape(cleanSid)}"]`);
      target?.scrollIntoView?.({ block });
    };
    if (S.domPatch?.isPointerHeldWithin?.(treeEl)) {
      S.domPatch.runWhenPointerFree(treeEl, 'tree-keep-in-view', () => doScroll(true));
    } else {
      doScroll(false);
    }
  }
  const ideFrozenOrderByGroup = new Map();
  const ideFrozenKidOrderByParent = new Map();
  let pendingSmartFold = null;
  const smartFoldOverrides = new Map();
  const lastRenderedSmartFoldCollapsed = new Map();
  const lastRenderedSmartFoldSections = new Map();
  let lastContextParents = new Set();
  // Rows the Drafts filter drew last time (v149), kept while the pointer is in the tree (see renderIdeSidebar).
  const lastRenderedDraftsFilterIds = new Set();
  const sessionCreatedGroupIds = new Set();

  function isSmartFoldEnabled() {
    if (pendingSmartFold) {
      if (Date.now() < pendingSmartFold.expiresAt) {
        return pendingSmartFold.value;
      }
      pendingSmartFold = null;
    }
    if (typeof S.prefs.smartFoldGroups === 'boolean') {
      return S.prefs.smartFoldGroups;
    }
    if (typeof S.appState?.smartFold === 'boolean') {
      return S.appState.smartFold;
    }
    return false;
  }

  async function setSmartFoldRemote(enabled) {
    const next = Boolean(enabled);
    const nowMs = Date.now();
    S.prefs.smartFoldGroups = next;
    S.prefs.smartFoldGroupsUpdatedAt = nowMs;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    pendingSmartFold = { value: next, startedAt: nowMs, expiresAt: nowMs + 10000 };
    clearSmartFoldOverrides();
    if (S.appState && typeof S.appState === 'object') {
      S.appState.smartFold = next;
      S.appState.smartFoldUpdatedAt = nowMs;
      S.persistCache();
    }
    renderIdeSidebar();
    S.renderSessionsView();
    S.showToast(next ? 'Smart Fold on: showing open tab chats only' : 'Smart Fold off: all chats restored');
    S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'setSmartFold',
      subAction: 'setSmartFold',
      value: next,
      updatedAt: nowMs
    }).catch(() => {});
  }

  function toggleSessionGroupCollapsed(groupAct, gId) {
    if (!groupAct || !gId) return;
    const inMobileSess = Boolean(groupAct.closest('#sessions-full-list'));
    if (!inMobileSess && tabReveal?.group === gId) tabReveal = null;
    const activeQuery = inMobileSess
      ? (S.$('sess-search-input')?.value || '').trim()
      : (S.$('ide-sidebar-search')?.value || '').trim();
    const activeStatusFilter = inMobileSess ? S.prefs.sessStatus : S.prefs.sidebarFilter;
    const smartFoldApplies =
      isSmartFoldEnabled() &&
      !isRecentSection(gId) && gId !== 'archived' &&
      !activeQuery &&
      activeStatusFilter !== 'archived';
    const attrExpanded = groupAct.getAttribute('aria-expanded');
    if (smartFoldApplies) {
      const curCollapsed =
        attrExpanded === 'false' || attrExpanded === 'true' ? attrExpanded === 'false' : false;
      toggleSmartFoldGroupOverride(gId, !curCollapsed);
      return;
    }
    if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
      S.prefs.collapsedSessionGroups = {};
    }
    const grpObj = (S.appState?.groups || []).find((g) => g.id === gId);
    const cur =
      attrExpanded === 'false' || attrExpanded === 'true'
        ? attrExpanded === 'false'
        : S.isSessionGroupCollapsed(gId, Boolean(grpObj?.collapsed));
    const next = !cur;
    S.prefs.collapsedSessionGroups[gId] = next;
    if (grpObj) grpObj.collapsed = next;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.persistCache();
    S.renderSessionsView();
    renderIdeSidebar();
    if (!isRecentSection(gId) && gId !== 'archived') {
      S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'groupToggle',
        subAction: 'groupToggle',
        group: gId,
        value: next
      }).catch(() => {});
    }
  }

  function clearSmartFoldOverrides() {
    smartFoldOverrides.clear();
    lastRenderedSmartFoldCollapsed.clear();
    lastRenderedSmartFoldSections.clear();
    lastContextParents.clear();
    sessionCreatedGroupIds.clear();
  }

  function isRowSelectedInSmartFold(r) {
    if (!r || !r.id || isNewSessionMode()) return false;
    const curSelected = String(S.prefs.selectedThreadId || '').trim();
    return Boolean(curSelected && r.id === curSelected);
  }

  function isRowOpenInSmartFold(r, opts = {}) {
    if (!r || !r.id || r.archived) return false;
    const isRenamingThisSession = Boolean(
      activeIdeRename && activeIdeRename.kind === 'session' && activeIdeRename.id === r.id
    );
    const linkedPid =
      opts.linkedDraftParentId !== undefined
        ? opts.linkedDraftParentId
        : getLinkedNewDraftRow()?.parentId || '';
    // A chat holding an unsent draft stays in view (v149): Smart Fold would otherwise hide it once its tab is
    // closed, and the draft's pencil with it.
    if (
      (!opts.ignoreHostOpen && isSessionOpenTab(r)) ||
      isRowSelectedInSmartFold(r) ||
      isRenamingThisSession ||
      hasSessionDraft(r.id) ||
      Boolean(linkedPid && r.id === linkedPid)
    ) {
      return true;
    }
    if (
      opts.allowHoverFreeze &&
      isIdeTreeFrozen() &&
      lastRenderedSmartFoldSections.has(r.id)
    ) {
      ideDeferredTreeOrderChanged = true;
      return true;
    }
    return false;
  }

  function isSessionCreatedGroup(gId) {
    const clean = String(gId || '').trim();
    return Boolean(clean && sessionCreatedGroupIds.has(clean));
  }

  function resolveSmartFoldCollapsed(groupId, manualCollapsed, items, opts = {}) {
    if (!S.isSmartFoldEnabled?.() || opts.excluded || !opts.smartFoldScope) {
      return Boolean(manualCollapsed);
    }
    const isRenamingThisGroup = Boolean(
      opts.groupId && activeIdeRename && activeIdeRename.kind === 'group' && activeIdeRename.id === opts.groupId
    );
    if (isRenamingThisGroup) {
      return false;
    }
    const key = String(groupId || '').trim() || 'ungrouped';
    let effective = false;
    if (smartFoldOverrides.has(key)) {
      effective = Boolean(smartFoldOverrides.get(key).collapsed);
    }
    if (opts.allowHoverFreeze) {
      const freezeOn = Boolean(isIdeTreeFrozen() && !opts.qActive);
      if (freezeOn && lastRenderedSmartFoldCollapsed.has(key)) {
        const frozenVal = Boolean(lastRenderedSmartFoldCollapsed.get(key));
        if (frozenVal !== effective) ideDeferredTreeOrderChanged = true;
        effective = frozenVal;
      } else {
        lastRenderedSmartFoldCollapsed.set(key, effective);
      }
    }
    return effective;
  }

  function toggleSmartFoldGroupOverride(groupId, nextCollapsed) {
    const key = String(groupId || '').trim();
    if (!key || key === 'archived') return;
    const want = Boolean(nextCollapsed);
    smartFoldOverrides.set(key, { collapsed: want });
    lastRenderedSmartFoldCollapsed.set(key, want);
    S.renderSessionsView?.();
    renderIdeSidebar();
  }

  function flushDeferredIdeTreeOrder() {
    if (!isIdeTreeFrozen() && ideDeferredTreeOrderChanged) {
      ideDeferredTreeOrderChanged = false;
      ideFrozenOrderByGroup.clear();
      ideFrozenKidOrderByParent.clear();
      renderIdeSidebar();
    } else if (!isIdeTreeFrozen()) {
      ideFrozenOrderByGroup.clear();
      ideFrozenKidOrderByParent.clear();
    }
  }

  function resetIdeContextMenuSurface(menuEl = S.$('ide-context-menu')) {
    if (menuEl) {
      menuEl.classList.remove('is-phone-sheet', 'session-menu');
      menuEl.onclick = null;
      menuEl.onkeydown = null;
      menuEl.setAttribute('role', 'menu');
      menuEl.removeAttribute('aria-modal');
      menuEl.removeAttribute('aria-label');
      menuEl.style.left = '';
      menuEl.style.top = '';
      menuEl.style.removeProperty('--tab-menu-max-h');
    }
    const backdrop = S.$('ide-context-sheet-backdrop');
    if (backdrop) backdrop.hidden = true;
  }

  function closeIdeContextMenu(skipFlush = false) {
    const ctxMenuEl = S.$('ide-context-menu');
    resetIdeContextMenuSurface(ctxMenuEl);
    if (ctxMenuEl) {
      ctxMenuEl.hidden = true;
      ctxMenuEl.innerHTML = '';
    }
    if (ideMenuPinFreeze) {
      ideMenuPinFreeze = false;
      if (!skipFlush) flushDeferredIdeTreeOrder();
    }
  }

  function resolveLiveAccountHostForAdd() {
    const allDevs = S.getUnifiedFleetDevices();
    const acctHosts = allDevs.filter((d) => d && d.online && d.pwaReady && d.pwaReady.signIn);
    const acctFilterDev =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? String(S.prefs.selectedDeviceFilter).trim()
        : '';
    return (
      acctHosts.find((d) => d.id === acctFilterDev) ||
      acctHosts.find((d) => S.localWsDevice?.id && d.id === S.localWsDevice.id) ||
      acctHosts[0] ||
      allDevs.find((d) => d && d.online && d.id === acctFilterDev) ||
      allDevs.find((d) => d && d.online) ||
      null
    );
  }

  // True when the PC an account would be added on can sign in to this provider: Antigravity and Claude Code on any PC;
  // Codex (Codex plan Phase 3) only on a PC whose own state lists providers.codex, since an older PC cannot sign in
  // to Codex. A PC whose state this page does not hold offers no Codex.
  function hostOffersAccountProvider(host, prov) {
    if (!host || !host.id) return false;
    if (S.LIVE_PROVIDERS.includes(prov)) return true;
    if (!S.ACCOUNT_PROVIDERS.includes(prov)) return false;
    const provs = S.hostSnapshotsByDevice?.get?.(host.id)?.providers;
    return Boolean(provs && typeof provs === 'object' && provs[prov] && typeof provs[prov] === 'object');
  }

  function renderAddAccountTrayHtml(targetMode = 'tray') {
    const st = addAccountTrayState || { provider: 'antigravity', label: '', surface: targetMode };
    const host = resolveLiveAccountHostForAdd();
    const hostTxt = host ? `on ${host.name || host.id}` : 'No PC online';
    const offersCodex = hostOffersAccountProvider(host, 'codex');
    // A tab that PC cannot add (Codex on an older PC) is not the chosen one: the form signs in to what it shows.
    if (host && !hostOffersAccountProvider(host, st.provider)) st.provider = 'antigravity';
    return `
      <form class="ide-add-account-form" data-add-acct-form="1">
        <div class="ide-add-tray-prov${offersCodex ? ' has-codex' : ''}">
          <button type="button" class="ide-add-tray-tab${/*parity:account_add_flow*/ /*codex:own*/ st.provider === 'antigravity' ? ' active' : ''}" data-add-tray-prov="antigravity">Antigravity</button>
          <button type="button" class="ide-add-tray-tab claude${/*parity:account_add_flow*/ /*codex:own*/ st.provider === 'claude' ? ' active' : ''}" data-add-tray-prov="claude">Claude Code</button>
          ${offersCodex ? `<button type="button" class="ide-add-tray-tab codex${/*parity:account_add_flow*/ st.provider === 'codex' ? ' active' : ''}" data-add-tray-prov="codex">Codex</button>` : ''}
        </div>
        <input type="text" class="ide-add-tray-input" id="${targetMode === 'modal' ? 'acct-modal-add-label' : 'ide-add-tray-label'}" placeholder="Optional label (e.g. Work, Personal)" value="${S.esc(st.label || '')}" maxlength="32" autocomplete="off">
        <div class="ide-add-tray-actions">
          <span class="meta-timestamp" style="margin-right:auto">${S.esc(hostTxt)}</span>
          <button type="button" class="btn-ghost-sm" data-add-tray-cancel="1">Cancel</button>
          <button type="submit" class="btn-brass-sm" ${host ? '' : 'disabled'}>Sign In</button>
        </div>
      </form>
    `;
  }

  function openAddAccountTray(defaultProv = '', opts = {}) {
    const host = resolveLiveAccountHostForAdd();
    if (!host) {
      S.showToast('A PC has to be online to add an account. Nothing was sent.');
      return;
    }
    // The tab asked for (a row's + Sign in: Antigravity, Claude Code or Codex), else the tab used last, else
    // Antigravity. A name THEO does not know asks for nothing. An account provider this PC cannot add (Codex on an
    // older PC) opens no form at all: another provider's tab in its place would sign in to the wrong thing.
    const asked = defaultProv ? S.accountProviderOf(defaultProv) : '';
    if (asked && S.ACCOUNT_PROVIDERS.includes(asked) && !hostOffersAccountProvider(host, asked)) {
      S.showToast(`${host.name || host.id} cannot add a ${S.providerLabel(asked)} account yet. Nothing was sent.`);
      return;
    }
    const prov = asked && hostOffersAccountProvider(host, asked) ? asked : addAccountTrayState?.provider || 'antigravity';
    const trayEl = S.$('ide-add-account-tray');
    const sidebarHost = trayEl?.closest('#ide-explorer-sidebar');
    const sidebarVisible = Boolean(
      trayEl &&
        sidebarHost &&
        getComputedStyle(sidebarHost).display !== 'none' &&
        !S.prefs.sidebarCollapsed &&
        !opts.preferModal
    );
    const recoverProvider = opts.recoverLogin ? prov : '';
    if (sidebarVisible) {
      const sec = S.$('ide-sec-accounts');
      if (sec) sec.open = true;
      addAccountTrayState = { provider: prov, recoverProvider, label: '', surface: 'tray' };
      trayEl.innerHTML = renderAddAccountTrayHtml('tray');
      trayEl.hidden = false;
      setTimeout(() => S.$('ide-add-tray-label')?.focus(), 20);
      return;
    }
    addAccountTrayState = { provider: prov, recoverProvider, label: '', surface: 'modal' };
    const modal = S.$('acct-signin-modal');
    const titleEl = S.$('acct-signin-title');
    const bodyEl = S.$('acct-signin-body');
    const dotEl = S.$('acct-signin-dot');
    if (modal && bodyEl) {
      if (titleEl) titleEl.textContent = 'Add an account';
      if (dotEl) dotEl.className = 'conn-dot is-live';
      bodyEl.innerHTML = renderAddAccountTrayHtml('modal');
      const wasHidden = modal.hidden;
      modal.hidden = false;
      if (wasHidden) S.pushUiHistoryState('acct-signin-modal');
      setTimeout(() => S.$('acct-modal-add-label')?.focus(), 20);
    }
  }

  function closeAddAccountTray() {
    const wasModal = addAccountTrayState?.surface === 'modal';
    addAccountTrayState = null;
    const trayEl = S.$('ide-add-account-tray');
    if (trayEl) {
      trayEl.hidden = true;
      trayEl.innerHTML = '';
    }
    if (wasModal && !S.acctSignIn) {
      const modal = S.$('acct-signin-modal');
      if (modal) modal.hidden = true;
    }
  }

  async function submitAddAccountTray() {
    if (!addAccountTrayState) return;
    const labelEl =
      addAccountTrayState.surface === 'modal'
        ? S.$('acct-modal-add-label')
        : S.$('ide-add-tray-label');
    const provider = S.accountProviderOf(addAccountTrayState.provider);
    const label = String(labelEl?.value ?? addAccountTrayState.label ?? '').trim();
    const acctHosts = S.getUnifiedFleetDevices().filter((d) => d && d.online && d.pwaReady && d.pwaReady.signIn);
    const acctFilterDev =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? String(S.prefs.selectedDeviceFilter).trim()
        : '';
    const acctSignInHost =
      acctHosts.find((d) => d.id === acctFilterDev) ||
      acctHosts.find((d) => S.localWsDevice?.id && d.id === S.localWsDevice.id) ||
      acctHosts[0] ||
      null;
    const anyOnlineHost = S.getUnifiedFleetDevices().find((d) => d && d.online) || null;
    if (!acctSignInHost && !anyOnlineHost) {
      S.showToast('A PC has to be online to add an account. Nothing was sent.');
      return;
    }
    // Codex signs in only from this sheet, on a PC that lists it (never the older PC's own sign-in below).
    if (!S.LIVE_PROVIDERS.includes(provider) && !hostOffersAccountProvider(acctSignInHost, provider)) {
      const pcName = acctSignInHost?.name || acctSignInHost?.id || 'This PC';
      S.showToast(`${pcName} cannot add a ${S.providerLabel(provider) || 'new'} account yet. Nothing was sent.`);
      return;
    }
    const switchOnComplete = addAccountTrayState.recoverProvider !== provider;
    closeAddAccountTray();
    if (acctSignInHost) {
      S.startAccountSignIn(provider, label, acctSignInHost, switchOnComplete);
      return;
    }
    const acctRes = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'accountAdd',
      subAction: 'accountAdd',
      provider,
      label,
      switchOnComplete
    }).catch(() => null);
    const acctProvName = S.providerLabel(provider);
    const acctReplyInfo = S.readDirectPcReply(acctRes);
    const acctReply = acctReplyInfo.reply || {};
    S.showToast(
      acctReplyInfo.mode === 'quarantined'
        ? `🔐 ${acctProvName} sign-in requested on the PC. Existing accounts stay signed in.`
        : acctReplyInfo.answered && acctReply.started === false
          ? String(acctReply.error || `The PC could not start the ${acctProvName} sign-in.`)
          : acctReplyInfo.answered
            ? `🔐 ${acctProvName} sign-in requested on the PC. Existing accounts stay signed in.`
            : `The PC has not confirmed the ${acctProvName} sign-in yet. Check the account list before trying again.`
    );
  }

  // The sidebar, and Accounts & Usage where the sidebar is not on screen: the only way back into a sign-in after THEO
  // was reopened, for example from the provider's own page on a phone. There it only leads back: the sheet that opens has the
  // way to cancel.
  function renderIdePendingLoginBanner() {
    for (const id of ['ide-pending-login-slot', 'pulse-pending-login-slot']) renderPendingLoginInto(S.$(id));
  }

  function renderPendingLoginInto(slot) {
    if (!slot) return;
    const pl = S.appState?.pendingAccountLogin;
    const hasPending = Boolean(pl && pl.active);
    if (!hasPending) {
      slot.hidden = true;
      slot.innerHTML = '';
      return;
    }
    // A waiting sign-in is kept only for an account provider (transport.js isOfferedLogin): Codex reads as Codex.
    const provLabel = S.providerLabel(S.accountProviderOf(pl.provider)) || 'an account';
    const labelBadge = pl.label ? ` (${S.esc(pl.label)})` : '';
    const msg =
      String(pl.error || pl.message || '').trim() ||
      (pl.awaitingCode
        ? 'Waiting for sign-in confirmation code.'
        : pl.awaitingVerification
          ? 'Waiting for browser verification.'
          : 'Sign-in in progress on PC.');
    slot.hidden = false;
    S.domPatch.setHtml(slot, `
      <div class="ide-pending-login-banner">
        <div class="ide-pending-login-head">
          <span>Signing in: ${S.esc(provLabel)}${labelBadge}</span>
        </div>
        <div class="ide-pending-login-copy">${S.esc(msg)}</div>
        <div class="ide-pending-login-acts">
          <button type="button" class="btn-brass-sm" data-pending-login-act="resume">Open Sign-In</button>
          ${slot.id === 'ide-pending-login-slot' ? '<button type="button" class="btn-ghost-sm" data-pending-login-act="cancel">Cancel</button>' : ''}
        </div>
      </div>
    `);
  }

  function selectDetailsView(id) {
    const modal = S.$('acct-details-modal');
    for (const btn of modal.querySelectorAll('.acct-details-nav button')) {
      const target = btn.getAttribute('aria-controls');
      btn.setAttribute('aria-pressed', String(target === id));
      S.$(target).hidden = target !== id;
    }
    modal.querySelector('.acct-details-foot').hidden = id !== 'details-accounts';
    S.$('acct-details-body').scrollTop = 0;
  }

  let detailsOpener;
  function openAccountDetailsModal() {
    const modal = S.$('acct-details-modal');
    if (!modal) return;
    const wasHidden = modal.hidden;
    modal.hidden = false;
    renderAccountDetailsModal();
    if (wasHidden) {
      detailsOpener = document.activeElement;
      selectDetailsView('details-accounts');
      S.$('acct-details-close').focus({ preventScroll: true });
      S.pushUiHistoryState('acct-details-modal');
    }
  }

  function closeAccountDetailsModal() {
    const modal = S.$('acct-details-modal');
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    if (detailsOpener?.isConnected) detailsOpener.focus({ preventScroll: true });
    detailsOpener = null;
  }

  function renderCapacityEvidence(acct, now, expanded) {
    const report = acct.capacityReport;
    if (!report || report.at !== acct.usage?.at || acct.usageStale ||
        !Number.isSafeInteger(report.at) || report.at > now || now - report.at > 300000 ||
        !Array.isArray(report.windows) || !report.windows.length) return '';
    const lines = report.windows.slice(0, 12).map(w => {
      if (!Number.isFinite(w?.remainingPct) || w.remainingPct < 0 || w.remainingPct > 100 ||
          !Number.isSafeInteger(w.samples) || w.samples < 0 || !Number.isSafeInteger(w.resetMs) ||
          w.resetMs <= now || w.resetMs > 8640000000000000) return '';
      const name = w.kind === 'weekly' ? 'Weekly' : w.kind === 'short' ? 'Short window' : 'Model limit';
      const time = new Date(w.resetMs).toLocaleString();
      const cost = Number.isFinite(w.upper) && w.upper > 0 && Number.isFinite(w.typical) && w.typical > 0
        ? ' \u00b7 ' + w.typical.toPrecision(2) + ' to ' + w.upper.toPrecision(2) + ' points per similar turn' : '';
      const left = w.remainingPct > 0 && w.remainingPct < 1 ? '<1' : Math.floor(w.remainingPct);
      return '<div>' + S.esc(name + ' \u00b7 ' + left + '% left, resets ' + time +
        ' \u00b7 ' + w.samples + ' samples' + cost) + '</div>';
    });
    if (lines.some(line => !line)) return '';
    const ready = report.ready === true && Number.isSafeInteger(report.turns) && report.turns >= 0 &&
      Number.isSafeInteger(report.typical) && report.typical >= report.turns;
    const estimate = ready ? 'About ' + report.turns + '\u2013' + report.typical + ' similar turns' : 'Learning';
    return '<details class="acct-capacity acct-details-meta"' + (expanded ? ' open' : '') + '>' +
      '<summary>Auto &middot; ' + estimate + '</summary>' +
      '<div>Last request checked at ' + S.esc(new Date(report.at).toLocaleTimeString()) +
      (report.mode === 'adaptive' ? ' \u00b7 Forecast enabled' : ' \u00b7 Observation only') + '</div>' +
      lines.join('') + (ready ? '<div>Estimates include recorded commitments. Actual usage varies.</div>' :
        '<div>Auto uses current balances and reset times while it learns.</div>') + '</details>';
  }

  // Keep standby information inside Details, without prompting to add an account.
  function syncAccountStandbyNotice(rows) {
    const counts = { antigravity: 0, claude: 0 };
    for (const { acct, provKey } of rows) {
      if (S.isSignedInQuotaCard(acct) && Object.hasOwn(counts, provKey)) counts[provKey]++;
    }
    return S.computeProviderStandbyNotice(counts);
  }

  function detailsUsage(pool, info) {
    const known = !info.accountUsageStale && !info.quotaNotice &&
      (pool.state === 'fresh' || pool.state === 'exhausted') && Number.isFinite(pool.usedPct);
    if (!known) {
      const status = pool.state === 'ineligible' ? pool.summaryText
        : info.quotaNotice || (info.accountUsageStale ? info.freshnessLabel : pool.summaryText);
      return `<div class="acct-reading-line"><span>${S.esc(pool.shortLabel)}</span><span class="acct-reading-status">${S.esc(status || 'Usage unknown')}</span></div>`;
    }
    // Keep the pool summary unless every window can be identified unambiguously.
    const windows = pool.bars.filter(bar => bar.windowLabel && bar.known && !bar.stale);
    if (info.pools.length === 1 && windows.length === 2 && pool.bars.length === 2 &&
        windows[0].windowLabel !== windows[1].windowLabel) {
      return windows.map(bar => detailsMeter(bar.windowLabel, bar.pct, bar.resetText)).join('');
    }
    return detailsMeter(pool.shortLabel, pool.usedPct, pool.resetText);
  }

  function detailsMeter(label, value, reset) {
    const pct = Math.max(0, Math.min(100, value));
    const tone = pct >= 90 ? 'crit' : pct >= 78 ? 'warn' : '';
    return `<div class="acct-reading-line tabular"><span>${S.esc(label)}</span>
      <span class="acct-track ${tone}" aria-hidden="true"><i style="width:${pct}%"></i></span>
      <strong>${pct}% used</strong><span>${S.esc(reset || 'Reset unknown')}</span></div>`;
  }

  function renderAccountDetailsModal() {
    if (S.$('acct-details-modal')?.hidden) return;
    const bodyEl = S.$('acct-details-body');
    if (!bodyEl) return;
    const { ordered } = S.getOrderedPulseQuotaCards();
    const visibleRows = ordered.filter(
      ({ acct, provKey }) => S.isSignedInQuotaCard(acct) || S.hasConfiguredAccountIdentity?.(acct, provKey)
    );
    const fleetHosts = S.getUnifiedFleetDevices();
    const hostListHtml = fleetHosts.length
      ? fleetHosts
          .map((d) => {
            const ps = d.pcSetup;
            const setupTxt = ps
              ? ps.ok || ps.pendingCount === 0
                ? `PC Setup ready (${ps.okCount}/${ps.totalCount})`
                : `${ps.pendingCount} setup update(s) pending`
              : 'Setup state pending';
            const pwrTxt = S.formatHostPowerBadge ? S.formatHostPowerBadge(d) : '';
            const isQuiet = Boolean(d.hostPower?.quietHost);
            return `<div class="acct-host-row">
              <div><strong>${S.esc(d.name || d.id)}</strong> <span class="acct-connection${d.online ? ' online' : ''}">${d.online ? 'Online' : 'Offline'}</span>
              <div class="acct-details-meta">${pwrTxt ? S.esc(pwrTxt) + ' &middot; ' : ''}${S.esc(setupTxt)}</div></div>
              <button type="button" class="fleet-quiet-pill tabular ${isQuiet ? 'active' : ''}" data-quiet-toggle="${S.esc(d.id)}" data-quiet-variant="modal" aria-pressed="${isQuiet}" aria-label="${S.esc(S.quietPillAria(d))}">${S.esc(S.quietPillLabel(d, 'modal'))}</button>
            </div>`;
          })
          .join('')
      : '<div class="acct-details-meta">No paired host connected yet.</div>';

    const nowMs = Date.now();
    const expanded = new Set(Array.from(bodyEl.querySelectorAll('.acct-capacity[open]'),
      el => el.closest('[data-details-account-id]')?.dataset.detailsAccountId));
    const onlyLogin = syncAccountStandbyNotice(visibleRows);
    const groups = new Map();
    for (const row of visibleRows) {
      if (!groups.has(row.provKey)) groups.set(row.provKey, []);
      groups.get(row.provKey).push(row);
    }
    const sections = [];
    for (const [provKey, rows] of groups) {
      const sameProvCards = rows.map(row => row.acct);
      const cards = rows.map(({ acct, isArraySource, snapshotStale, snapshotAt }) => {
        const info = S.inspectAccountUsageCard(acct, provKey, {
          nowMs, sameProvCards, isArraySource: isArraySource !== false, snapshotStale: Boolean(snapshotStale),
          snapshotAt: Number(snapshotAt || 0),
          hide3p: /*parity:third_party_quota_toggle*/ provKey === 'antigravity' && S.isThirdPartyQuotaHidden()
        });
        const showNickname = info.nickname && info.nickname !== info.shortEmail && info.nickname !== info.identityFull;
        const meta = [info.shortPlan, info.signedIn && provKey === onlyLogin && 'Only login',
          info.runningCount && `${info.runningCount} running`,
          info.signedIn && !info.quotaNotice && !info.accountUsageStale && info.freshnessLabel];
        const usage = info.signedIn ? info.pools.map(pool => detailsUsage(pool, info)).join('') : '';
        return `<div class="acct-details-item" data-details-account-id="${S.esc(info.id)}">
          <div class="acct-identity">
            <strong>${showNickname ? S.esc(info.nickname) + ' &middot; ' : ''}${S.esc(info.identityFull)}</strong>
            ${info.isDefault && rows.length > 1 ? '<span class="acct-default">Default</span>' : ''}
            <div class="acct-details-meta">${meta.filter(Boolean).map(S.esc).join(' &middot; ')}</div>
            ${!info.eligible || !info.allPoolsEligible ? `<div class="acct-warning">${S.esc(info.eligibilityLabel)}</div>` : ''}
          </div>
          <div class="acct-readings">${usage}</div>
          ${info.signedIn && !snapshotStale ? renderCapacityEvidence(acct, nowMs, expanded.has(info.id)) : ''}
        </div>`;
      });
      sections.push(`<section class="acct-details-section">
        <h3><span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS[provKey] || ''}</span>${S.esc(S.providerLabel(provKey))}</h3>
        ${cards.join('')}
      </section>`);
    }
    S.$('acct-details-modal').querySelector('[aria-controls="details-accounts"] span').textContent = visibleRows.length;
    S.$('acct-details-modal').querySelector('[aria-controls="details-computers"] span').textContent = fleetHosts.length;
    S.domPatch.setHtml(S.$('details-accounts'), sections.join('') ||
      '<p>No accounts yet. Choose Add account to connect one.</p>');
    S.domPatch.setHtml(S.$('details-computers'), `
      <p>Select Quiet to reduce browser activity on a computer for two hours. Select it again to turn it off early.</p>
      ${hostListHtml}
      <p class="acct-details-meta">Each computer stores its own encrypted sign-in tokens. Remote snapshots exclude sign-in links and home folder paths.</p>`);
  }

  // Updates held on a PC and bridge problems, across the computers in view: [{ kind, critical, title, text }]. Drawn in
  // the sidebar and, where that is not on screen, on Pulse.
  function collectHostNotices() {
    const devFilter =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? S.prefs.selectedDeviceFilter
        : '';
    const fleet = S.getUnifiedFleetDevices();
    const targetHosts = devFilter
      ? fleet.filter((d) => d && d.id === devFilter)
      : fleet.filter((d) => d && (d.online || d.local));
    const primaryId = (targetHosts[0] || fleet[0])?.id || '';
    const notices = [];

    // Setup belongs in Settings even when a background repair stays pending.
    const multiHostLabel = (d) =>
      targetHosts.length > 1 && (d?.name || d?.id) ? `${d.name || d.id} · ` : '';

    // Read hot-swap hold and bridge notices across ALL matching target hosts
    const healthSources = [];
    const seenHealthIds = new Set();
    for (const d of targetHosts) {
      if (d?.hostHealth) {
        seenHealthIds.add(d.id);
        healthSources.push({
          prefix: multiHostLabel(d),
          hh: d.hostHealth
        });
      }
    }
    if (!devFilter && (S.appState?.hotSwapHold || S.appState?.bridge)) {
      const topHh = {
        ...(S.appState.hotSwapHold ? { hotSwapHold: S.appState.hotSwapHold } : {}),
        ...(S.appState.bridge?.skipMessage || S.appState.bridge?.patchSkipNotice
          ? { skipMessage: S.appState.bridge.skipMessage || S.appState.bridge.patchSkipNotice }
          : {}),
        ...(S.appState.bridge?.attachFailed
          ? { attachFailed: true, bridgeMessage: S.appState.bridge.message || '' }
          : {})
      };
      if (!healthSources.length || (!seenHealthIds.has(primaryId) && (topHh.hotSwapHold?.held || topHh.skipMessage || topHh.attachFailed))) {
        healthSources.push({ prefix: '', hh: topHh });
      }
    }

    for (const { prefix, hh } of healthSources) {
      const hold = hh.hotSwapHold?.held ? hh.hotSwapHold : null;
      if (hold) {
        const holdLabel = hold.file || hold.stage || hold.version || '';
        notices.push({
          kind: 'hot-swap-hold',
          critical: true,
          title: `${prefix}THEO updates held${holdLabel ? ` (${holdLabel})` : ''}`,
          text: String(hold.error || hold.reason || 'A recent extension hot-swap failed verification.')
        });
      }
      const skipNotice =
        hh.skipMessage ||
        (hh.attachFailed ? hh.bridgeMessage || 'Bridge attach failed.' : '');
      if (skipNotice) {
        notices.push({ kind: 'patch-skip', critical: false, title: `${prefix}Bridge Notice`, text: String(skipNotice) });
      }
    }
    return notices;
  }

  function renderIdeHostHealthCards() {
    const stackEl = S.$('ide-host-health-stack');
    if (!stackEl) return;
    const cards = collectHostNotices().map((n) => `
          <div class="ide-health-card ${n.critical ? 'is-crit' : 'is-info'}" data-health-kind="${n.kind}">
            <div class="ide-health-head">
              <span>${S.esc(n.title)}</span>
            </div>
            <div class="ide-health-sub">${S.esc(n.text)}</div>
          </div>
        `);

    const parityDue = S.resolveFleetParityDue?.();
    if (parityDue && Number(parityDue.dueCount || 0) > 0) {
      const itemsText = (Array.isArray(parityDue.items) ? parityDue.items : [])
        .slice(0, 2)
        .map((it) => it.label || it.key)
        .filter(Boolean)
        .join(' · ');
      const toneCls = parityDue.blocking ? 'is-crit' : Number(parityDue.minDays) <= 3 ? '' : 'is-info';
      cards.push(`
        <div class="ide-health-card ${toneCls}" data-health-kind="parity-due">
          <div class="ide-health-head">
            <span>Parity · ${S.esc(parityDue.headline)}</span>
          </div>
          <div class="ide-health-sub">${S.esc(itemsText ? `${itemsText} · Releases block once a due date passes.` : 'Releases block once a due date passes.')}</div>
        </div>
      `);
    }

    if (cards.length === 0) {
      stackEl.hidden = true;
      stackEl.innerHTML = '';
    } else {
      stackEl.hidden = false;
      stackEl.innerHTML = cards.join('');
    }
  }

  function finishIdeInlineRename(commit = true) {
    const st = activeIdeRename;
    if (!st) return;
    activeIdeRename = null;
    const { kind, id, origText, el } = st;
    if (el) {
      el.contentEditable = 'false';
      el.removeAttribute('spellcheck');
    }
    const rawNext = String(el?.textContent || '').replace(/\s+/g, ' ').trim();
    if (!commit || !rawNext || rawNext === origText) {
      if (el) el.textContent = origText;
      if (kind === 'group' && isSmartFoldEnabled()) {
        ideDeferredTreeOrderChanged = true;
      }
      flushDeferredIdeTreeOrder();
      return;
    }
    if (el) el.textContent = rawNext;
    if (kind === 'session' || kind === 'chat-session') {
      commitSessionRename(id, rawNext);
    } else if (kind === 'group') {
      noteGroupOverride(id, { op: 'rename', name: rawNext });
      const grpObj = (S.appState?.groups || []).find((g) => g && g.id === id);
      if (grpObj) {
        grpObj.name = rawNext;
        S.persistCache();
      }
      S.renderSessionsView();
      if (isNewSessionMode()) S.renderChatView();
      S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'groupRename',
        subAction: 'groupRename',
        group: id,
        name: rawNext
      }).catch(() => {});
      S.showToast(`Renamed group to "${rawNext}"`);
    }
    if (kind === 'group' && isSmartFoldEnabled()) {
      ideDeferredTreeOrderChanged = true;
    }
    flushDeferredIdeTreeOrder();
  }

  function beginIdeInlineRename(kind, id) {
    if (S.isPinLocked() || !id || id === '__new__') return false;
    if (activeIdeRename) finishIdeInlineRename(false);
    let targetEl = null;
    if (kind === 'chat-session') {
      const hdrTitle = S.$('chat-session-title');
      if (hdrTitle && hdrTitle.getClientRects().length > 0) {
        targetEl = hdrTitle;
      } else {
        const tabsEl = S.$('ide-editor-tabs');
        const tabEl = tabsEl
          ? Array.from(tabsEl.querySelectorAll(':scope > .ide-editor-tab:not(.is-draft)[data-editor-tab-id]')).find(
              (n) => n.dataset.editorTabId === id
            )
          : null;
        const tabTitle = tabEl?.querySelector(':scope > .ide-tab-title') || null;
        targetEl = tabTitle && tabTitle.getClientRects().length > 0 ? tabTitle : hdrTitle;
      }
    } else {
      const treeEl = S.$('ide-sidebar-tree');
      if (!treeEl) return false;
      if (kind === 'session') {
        const rowEl = Array.from(treeEl.querySelectorAll('.ide-tree-row[data-ide-open-session]')).find(
          (n) => n.dataset.ideOpenSession === id
        );
        targetEl = rowEl?.querySelector('.ide-tree-title') || null;
      } else if (kind === 'group') {
        if (isSmartFoldEnabled()) {
          activeIdeRename = { kind: 'group', id, origText: '', el: null };
          renderIdeSidebar();
        }
        const grpEl = Array.from(treeEl.querySelectorAll('.ide-tree-group[data-ide-group]')).find(
          (n) => n.dataset.ideGroup === id
        );
        targetEl = grpEl?.querySelector('.ide-tree-group-name') || null;
        if (!targetEl && activeIdeRename?.kind === 'group' && activeIdeRename.id === id) {
          activeIdeRename = null;
          renderIdeSidebar();
        }
      }
    }
    if (!targetEl) return false;
    const origText = String(targetEl.textContent || '').trim();
    activeIdeRename = { kind, id, origText, el: targetEl };
    targetEl.contentEditable = 'true';
    targetEl.setAttribute('spellcheck', 'false');
    targetEl.focus();
    try {
      const range = document.createRange();
      range.selectNodeContents(targetEl);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } catch {}
    return true;
  }

  function openAccountContextMenu(accountId, provKey, clientX, clientY) {
    if (S.isPinLocked() || !accountId) return;
    setAccountPreview();
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    resetIdeContextMenuSurface(menuEl);
    S.hideIdeMicroTip();
    const { ordered, sortByHeadroom } = S.getOrderedPulseQuotaCards();
    const idx = ordered.findIndex((x) => x.id === accountId);
    const entry = idx >= 0 ? ordered[idx] : null;
    if (!entry) return;
    const { acct, isArraySource, snapshotStale, snapshotAt } = entry;
    // The card's own provider (an account provider: Codex too), not the button's attribute.
    const prov = S.accountProviderOf(entry.provKey || provKey);
    const sameProvCards = ordered.filter((x) => x.provKey === prov).map((x) => x.acct);
    const info = S.inspectAccountUsageCard(acct, prov, {
      nowMs: Date.now(),
      hide3p: /*parity:third_party_quota_toggle*/ prov === 'antigravity' && S.isThirdPartyQuotaHidden(),
      sameProvCards,
      isArraySource: isArraySource !== false,
      snapshotStale: Boolean(snapshotStale),
      snapshotAt: Number(snapshotAt || 0)
    });
    const canNewSession = Boolean(
      info.signedIn &&
        info.eligible &&
        S.SESSION_PROVIDERS.includes(prov) &&
        (S.LIVE_PROVIDERS.includes(prov) || S.canStartProviderSession?.(prov))
    );
    const isActive = info.isDefault;
    const email = info.email || info.identityFull;
    const nick = info.nickname;
    const signedInCount = ordered.filter((x) => x.provKey === prov && S.isSignedInQuotaCard(x.acct)).length;
    const canReorder =
      !sortByHeadroom &&
      ordered.length > 1 &&
      ordered.every((x) => S.isSignedInQuotaCard(x.acct) || S.hasConfiguredAccountIdentity?.(x.acct, x.provKey));
    const canUp = canReorder && idx > 0;
    const canDown = canReorder && idx < ordered.length - 1;
    const isAppleKb = /Mac|iPhone|iPad|iPod/i.test(
      (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ''
    );
    const altUpHint = isAppleKb ? '⌥↑' : 'Alt+↑';
    const altDownHint = isAppleKb ? '⌥↓' : 'Alt+↓';
    menuEl.innerHTML = `
      ${
        info.signedIn && !isActive
          ? `<button type="button" class="ctx-menu-item" data-acct-menu-act="switch" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.swap}</span><span>Set Default Login</span></span></button>`
          : ''
      }
      ${
        canNewSession
          ? `<button type="button" class="ctx-menu-item" data-acct-menu-act="new-session" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.plus}</span><span>New Session with Account</span></span>
      </button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-acct-menu-act="label" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}" data-account-nick="${S.esc(nick)}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.pencil}</span><span>Edit Label…</span></span><span class="meta-timestamp">F2</span>
      </button>
      ${canUp ? `<button type="button" class="ctx-menu-item" data-account-move="up" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.arrowUp}</span><span>Move Up</span></span><span class="meta-timestamp">${altUpHint}</span></button>` : ''}
      ${canDown ? `<button type="button" class="ctx-menu-item" data-account-move="down" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.arrowDown}</span><span>Move Down</span></span><span class="meta-timestamp">${altDownHint}</span></button>` : ''}
      ${
        sortByHeadroom
          ? `<button type="button" class="ctx-menu-item active" data-toggle-acct-sort="1"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.check || '✓'}</span><span>Sorted by Headroom</span></span><span class="meta-timestamp">Manual</span></button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-acct-menu-act="refresh" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}">
        <span>Refresh Quotas</span>
      </button>
      <button type="button" class="ctx-menu-item" data-acct-menu-act="details" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}">
        <span>Details &amp; Storage…</span>
      </button>
      <button type="button" class="ctx-menu-item danger" data-account-remove="${S.esc(accountId)}" data-account-prov="${prov}" data-account-email="${S.esc(email)}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.trash}</span><span>${signedInCount <= 1 ? 'Sign Out Account' : 'Disconnect Account'}</span></span>
      </button>
    `;
    menuEl.hidden = false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(8, Math.min(clientX, vw - (rect.width || 210) - 8))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(clientY, vh - (rect.height || 240) - 8))}px`;
  }

  function openGroupContextMenu(groupId, clientX, clientY) {
    if (S.isPinLocked() || !groupId) return;
    const grp = (S.appState?.groups || []).find((g) => g && g.id === groupId);
    if (!grp) return;
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    resetIdeContextMenuSurface(menuEl);
    S.hideIdeMicroTip();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    ideMenuPinFreeze = true;
    const visibleIds = Array.from(
      document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')
    )
      .map((el) => el.dataset.ideGroup)
      .filter((id) => id && !isRecentSection(id) && id !== 'archived');
    const allCustomIds = (S.appState?.groups || []).map((g) => g?.id).filter(Boolean);
    const rankList = visibleIds.length ? visibleIds : allCustomIds;
    const gIdx = rankList.indexOf(groupId);
    const canMoveUp = gIdx > 0;
    const canMoveDown = gIdx !== -1 && gIdx < rankList.length - 1;
    const moveUpMenuHtml = canMoveUp
      ? `<button type="button" class="ctx-menu-item" data-group-act="move-up" data-group-id="${S.esc(grp.id)}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.arrowUp}</span><span>Move Group Up</span></span><span class="meta-timestamp">Alt+↑</span>
      </button>`
      : '';
    const moveDownMenuHtml = canMoveDown
      ? `<button type="button" class="ctx-menu-item" data-group-act="move-down" data-group-id="${S.esc(grp.id)}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.arrowDown}</span><span>Move Group Down</span></span><span class="meta-timestamp">Alt+↓</span>
      </button>`
      : '';
    const moveSepHtml = canMoveUp || canMoveDown ? '<div class="ctx-menu-sep"></div>' : '';
    menuEl.innerHTML = `
      <button type="button" class="ctx-menu-item" data-group-act="new-in-group" data-group-id="${S.esc(grp.id)}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.plus}</span><span>New Session in Group</span></span>
      </button>
      ${moveSepHtml}
      ${moveUpMenuHtml}
      ${moveDownMenuHtml}
      <div class="ctx-menu-sep"></div>
      <button type="button" class="ctx-menu-item" data-group-act="rename" data-group-id="${S.esc(grp.id)}" data-group-name="${S.esc(grp.name || '')}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.pencil}</span><span>Rename Group</span></span><span class="meta-timestamp">F2</span>
      </button>
      <button type="button" class="ctx-menu-item danger" data-group-act="delete" data-group-id="${S.esc(grp.id)}" data-group-name="${S.esc(grp.name || '')}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.trash}</span><span>Delete Group</span></span>
      </button>
    `;
    menuEl.hidden = false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(8, Math.min(clientX, vw - (rect.width || 210) - 8))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(clientY, vh - (rect.height || 180) - 8))}px`;
  }

  function openEditorTabContextMenu(tabId, clientX, clientY) {
    if (S.isPinLocked() || !tabId || tabId === '__new__') return;
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    resetIdeContextMenuSurface(menuEl);
    const reopenId = getReopenableClosedTabId();
    const reopenItemHtml = reopenId
      ? `<button type="button" class="ctx-menu-item" data-ctx-menu-act="reopen-closed-tab">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.restore}</span><span>Reopen Closed Tab</span></span><span class="meta-timestamp">Alt+Shift+T</span>
      </button>`
      : '';
    if (tabId === '__home__' || tabId === '__inbox__') {
      if (!reopenItemHtml) return;
      S.hideIdeMicroTip();
      const hoverCard = S.$('ide-hover-card');
      if (hoverCard) hoverCard.hidden = true;
      menuEl.innerHTML = reopenItemHtml;
      menuEl.hidden = false;
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const rect = menuEl.getBoundingClientRect();
      menuEl.style.left = `${Math.max(8, Math.min(clientX, vw - (rect.width || 210) - 8))}px`;
      menuEl.style.top = `${Math.max(8, Math.min(clientY, vh - (rect.height || 100) - 8))}px`;
      return;
    }
    S.hideIdeMicroTip();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    const r = (S.appState?.rows || []).find((x) => x && x.id === tabId);
    const provKey = S.providerOfFeature(r?.provider, 'provider_ui_label');
    const openTabs = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs.filter((id) => id && id !== '__new__') : [];
    const hasOthers = openTabs.some((id) => id !== tabId);
    const isPinned = Boolean(r && S.isRowPinned(r));
    menuEl.innerHTML = `
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="open-to-side" data-id="${S.esc(tabId)}" data-prov="${provKey}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.splitCols}</span><span>Open to the Side</span></span><span class="meta-timestamp">Alt+Click</span>
      </button>
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="close-tab" data-id="${S.esc(tabId)}" data-prov="${provKey}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.close}</span><span>Close Tab</span></span>
      </button>
      ${
        hasOthers
          ? `<button type="button" class="ctx-menu-item" data-ctx-menu-act="close-others" data-id="${S.esc(tabId)}" data-prov="${provKey}">
        <span>Close Others</span>
      </button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="close-read-tabs" data-id="${S.esc(tabId)}" data-prov="${provKey}">
        <span>Close Read Tabs</span>
      </button>
      ${
        r && !r.archived
          ? `<button type="button" class="ctx-menu-item" data-sess-act="pin" data-id="${S.esc(tabId)}" data-val="${isPinned ? 'false' : 'true'}">
        <span>${isPinned ? 'Unpin Chat' : 'Pin Chat'}</span>
      </button>
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="rename" data-id="${S.esc(tabId)}" data-prov="${provKey}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.pencil}</span><span>Rename Session</span></span>
      </button>
      ${renderTitleLockMenuItemHtml(r, false)}`
          : ''
      }
      ${reopenItemHtml ? `<div class="ctx-menu-sep"></div>${reopenItemHtml}` : ''}
    `;
    menuEl.hidden = false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(8, Math.min(clientX, vw - (rect.width || 210) - 8))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(clientY, vh - (rect.height || 180) - 8))}px`;
  }

  function closeOtherEditorTabs(keepId) {
    const cleanKeep = String(keepId || '').trim();
    if (!cleanKeep || cleanKeep === '__new__' || cleanKeep === '__home__' || cleanKeep === '__inbox__') return;
    const curTabs = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : [];
    const victims = curTabs.filter((id) => id && id !== cleanKeep && id !== '__new__');
    if (!victims.length) {
      S.showToast?.('No other open tabs to close');
      return;
    }
    closeWithRecovery(victims, buildAllRowsMap(), false);
    if (S.prefs.selectedThreadId !== cleanKeep) {
      S.flushComposerDraftSave?.();
      S.prefs.selectedThreadId = cleanKeep;
      S.prefs.lastReplyThreadId = cleanKeep;
      S.prefs.composerMode = 'reply';
      S.noteSplitActiveThreadSelected?.(cleanKeep);
      ensureEditorTabOpen(cleanKeep);
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.fetchThreadDetail(cleanKeep).catch(() => {});
    }
    S.renderChatView(true);
    renderIdeSidebar();
    S.renderSessionsView();
  }

  function closeReadEditorTabs(keepActiveId = S.prefs.selectedThreadId) {
    const curActive = String(keepActiveId || '').trim();
    const curTabs = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : [];
    const rowById = new Map((S.appState?.rows || []).filter((r) => r && r.id).map((r) => [r.id, r]));
    const victims = curTabs.filter((id) => {
      if (!id || id === '__new__' || id === curActive) return false;
      if (unfinishedTab(id, rowById.get(id))) return false;
      // A just-sent session (still on its draft id, or not on the PC's list yet) is not an idle read tab.
      if (String(id).startsWith('draft-new-')) return !hasRecentCachedActivity(S.threadsCache[id]);
      const r = rowById.get(id);
      if (!r) return !isRowlessTabLive(id);
      if (S.isRowPinned(r) || isRowActivelyWorkedOn(r) || isRowNeedsInputInGroup(r) || r.unread) {
        return false;
      }
      return true;
    });
    if (!victims.length) {
      S.showToast?.('No idle read tabs to close');
      return;
    }
    foldClosedParents(victims, rowById);
    removeEditorTabIds(victims, true);
    S.renderChatView(true);
    renderIdeSidebar();
    S.renderSessionsView();
    S.showToast?.(`Closed ${victims.length} read tab${victims.length === 1 ? '' : 's'}`);
  }

  function openSessionContextMenu(sessionId, clientX, clientY, quick = false) {
    if (S.isPinLocked() || !sessionId) return;
    useHistoryRow(sessionId);
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    S.hideIdeMicroTip();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    const r = (S.appState?.rows || []).find((x) => x && x.id === sessionId);
    if (!r) return;
    ideMenuPinFreeze = true;
    const isPhoneSheet = (window.innerWidth || 1280) <= 640 || (window.innerHeight || 800) <= 520;
    const summary = typeof S.resolveSessionCardSummary === 'function' ? S.resolveSessionCardSummary(r) : null;
    const provKey = summary?.provKey || S.providerOfFeature(r.provider, 'provider_ui_label');
    const isRunning = S.isSessionActivelyRunning(r.id);
    const isPinnedBg = S.prefs.pinnedBgSessionId === r.id;
    // Only persisted groups are destinations. Date sections and pins are views.
    const groups = sortGroupsByOrder(S.appState?.groups, S.prefs.groupOrder).filter((g) => g?.id);
    const currentGroup = groups.find((g) => g.id === r.group);
    const effParentId = getEffectiveParentId(r);
    const rootForMenu = effParentId
      ? (S.appState?.rows || []).find((x) => x && x.id === effParentId) || null
      : r;
    const allowChildNewLinked = Boolean(effParentId && (isPlanRootRow(rootForMenu) || isPlanRootRow(r)));
    const linkedKids = !r.archived ? getLinkedChildrenForParent(r.id) : [];
    let sheetHeadHtml = '';
    if (isPhoneSheet) {
      const devEntry = summary?.devEntry || (r.deviceId ? S.fleetDevicesMap.get(r.deviceId) : null);
      const devLabel = summary?.devLabel || r.deviceName || devEntry?.name || '';
      const hostTxt = devLabel ? `${devEntry?.online ? '●' : '◐'} ${devLabel}` : '';
      const grpTxt = summary?.grpObj?.name ? `Group: ${summary.grpObj.name}` : '';
      const modelTxt = summary?.displayModel
        ? summary.nextModelLabel
          ? `${summary.displayModel} (Next: ${summary.nextModelLabel})`
          : summary.displayModel
        : '';
      const ctxTxt =
        summary && summary.safeUsed > 0
          ? `${S.fmtCompact(summary.safeUsed)} / ${S.fmtCompact(summary.limTok)} · ${summary.ctxPct}%`
          : '';
      const ageTxt = S.timeAgo(getRowLastWorkedMs(r));
      const metaParts = [
        hostTxt,
        grpTxt,
        r.folder || '',
        r.branch ? `⎇ ${r.branch}` : '',
        modelTxt,
        ctxTxt,
        ageTxt
      ].filter(Boolean);
      sheetHeadHtml = `
        <div class="ctx-sheet-head">
          <div class="ctx-sheet-handle" aria-hidden="true"></div>
          <div class="ctx-sheet-title-row">
            <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
            <div class="ctx-sheet-title" dir="auto">${S.esc(getCanonicalSessionTitle(r))}</div>
            <button type="button" class="ctx-sheet-close" data-ctx-sheet-close="1" aria-label="Close session actions">${S.UI_ICONS.close}</button>
          </div>
          ${metaParts.length ? `<div class="ctx-sheet-meta tabular">${S.esc(metaParts.join(' · '))}</div>` : ''}
        </div>
      `;
    }
    const id = S.esc(r.id);
    const pinned = S.isRowPinned(r);
    const role = isPhoneSheet ? '' : 'role="menuitem"';
    const item = (attrs, label, icon, shortcut = '', danger = false) => `
      <button type="button" class="ctx-menu-item${danger ? ' danger' : ''}" ${role} ${attrs}>
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS[icon]}</span><span>${label}</span></span>
        ${shortcut && !isPhoneSheet ? `<span class="meta-timestamp">${shortcut}</span>` : ''}
      </button>`;
    const command = (act, label, icon, shortcut) =>
      item(`data-ctx-menu-act="${act}" data-id="${id}" data-prov="${provKey}"`, label, icon, shortcut);
    const action = (act, label, icon, val, danger = false) =>
      item(`data-sess-act="${act}" data-id="${id}"${val == null ? '' : ` data-val="${val}"`}`, label, icon, '', danger);
    const next = (page, label, icon) => item(`data-menu-page="${page}" aria-controls="session-${page}"`, label, icon);
    const back = (label, parent = 'main') =>
      item(`data-menu-page="${parent}" data-menu-back aria-label="Back to ${parent === 'main' ? 'session actions' : 'Organize'}"`, label, 'back');
    const section = (...items) => items.some(Boolean) ? `<div class="session-actions">${items.filter(Boolean).join('')}</div>` : '';
    const stopLabel = isRunning ? 'Stop Running Session' : isLimitPausedRow(r) ? 'Stop Automatic Resume' : '';
    menuEl.innerHTML = `
      ${sheetHeadHtml}
      <div id="session-main">
        ${section(
          getShownChatSessionId() !== r.id && command('open', 'Open in Workbench', 'workbench', '↵'),
          !isPhoneSheet && command('open-to-side', 'Open to the Side', 'splitCols', 'Alt+Click'),
          isSessionOpenTab(r) && command('close-tab', 'Close Tab', 'close')
        )}
        ${section(
          !r.archived && effParentId && allowChildNewLinked && command('new-linked', 'New Linked Session', 'branchPlus', 'Alt+L'),
          !r.archived && (effParentId
            ? action('unlink-parent', 'Unlink', 'branchMinus')
            : command('new-linked', 'New Linked Session', 'branchPlus', 'Alt+L')),
          command('inspect-outline', 'Outline &amp; Files', 'search', `${S.MOD_KEY}I`),
          command('rename', 'Rename Session', 'pencil', 'F2'),
          renderTitleLockMenuItemHtml(r, isPhoneSheet),
          next('organize', 'Organize', 'folder')
        )}
        ${section(
          stopLabel && action('stop', stopLabel, 'stop', null, true),
          r.archived ? action('archive', 'Move to recent', 'arrowUp', false)
            : linkedKids.length ? next('archive', 'Move to history', 'history')
            : action('archive', 'Move to history', 'history', true)
        )}
      </div>
      <div id="session-organize" hidden>
        ${section(back('Organize'))}
        ${section(
          !r.archived && action('pin', pinned ? 'Unpin Chat' : 'Pin Chat', 'pin', !pinned),
          !isPhoneSheet && command('pin-bg', isPinnedBg ? 'Unpin Side Agents' : 'Pin Side Agents in Sidebar', 'subagent'),
          action('unread', r.unread ? 'Mark as Read' : 'Mark as Unread', 'inbox', !r.unread)
        )}
        ${section(
          !r.archived && next('groups', 'Move to Group', 'folder'),
          !r.archived && currentGroup && action('group-remove', 'Remove from group', 'close'),
          !r.archived && action('link-parent', effParentId ? 'Change or Unlink Plan…' : 'Link under Plan…', 'route')
        )}
      </div>
      ${!r.archived ? `<div id="session-groups" hidden>
        ${section(back('Move to Group', 'organize'))}
        ${section(...groups.map((g) => g === currentGroup
          ? item('disabled aria-current="true"', S.esc(g.name), 'check')
          : item(`data-sess-act="group" data-id="${id}" data-target-group="${S.esc(g.id)}"`, S.esc(g.name), 'folder')))}
        ${section(action('group', 'New Group…', 'plus'))}
      </div>` : ''}
      ${linkedKids.length ? `<div id="session-archive" hidden>
        ${section(back('Move to history'))}
        <div class="session-menu-note">Moving chats to History closes their tabs and removes pins and group membership.</div>
        ${section(
          action('archive', 'This plan only', 'history', true),
          action('archive-family', `Plan and ${linkedKids.length} linked session${linkedKids.length === 1 ? '' : 's'}`, 'subagent', null, true)
        )}
      </div>` : ''}
    `;
    resetIdeContextMenuSurface(menuEl);
    menuEl.classList.add('session-menu');
    menuEl.setAttribute('aria-label', 'Session actions');
    const previousFocus = document.activeElement;
    let page = menuEl.querySelector('#session-main');
    if (quick && S.isPhoneHome()) {
      // Reuse the actual actions, including the family choice for a parent with linked chats.
      const shortcuts = document.createElement('div');
      shortcuts.className = 'session-actions phone-shortcuts';
      for (const selector of ['[data-sess-act="pin"]', '[data-sess-act="unread"]',
          '#session-main [data-sess-act="archive"], #session-main [data-menu-page="archive"]']) {
        const action = menuEl.querySelector(selector);
        if (action) shortcuts.append(action);
      }
      page.prepend(shortcuts);
    }
    const position = (anchorY) => {
      if (isPhoneSheet) return;
      const rect = menuEl.getBoundingClientRect();
      menuEl.style.left = `${Math.max(8, Math.min(clientX, window.innerWidth - rect.width - 8))}px`;
      menuEl.style.top = `${Math.max(8, Math.min(anchorY, window.innerHeight - rect.height - 8))}px`;
    };
    const showPage = (name) => {
      const from = page.id.slice('session-'.length);
      const anchorY = menuEl.getBoundingClientRect().top;
      page.hidden = true;
      page = menuEl.querySelector(`#session-${name}`);
      page.hidden = false;
      menuEl.scrollTop = 0;
      position(anchorY);
      const returningTo = page.querySelector(`[data-menu-page="${from}"]:not([data-menu-back])`);
      const focus = returningTo || page.querySelector('button');
      focus.focus({ preventScroll: true });
      if (returningTo) focus.scrollIntoView({ block: 'nearest' });
    };
    menuEl.onclick = (e) => {
      const nav = e.target.closest('[data-menu-page]');
      if (!nav) return;
      e.stopPropagation();
      showPage(nav.dataset.menuPage);
    };
    menuEl.onkeydown = (e) => {
      const buttons = [...page.querySelectorAll('button:not(:disabled)')];
      const index = buttons.indexOf(e.target);
      const dest = e.target.dataset.menuPage;
      if (e.key === 'Tab') {
        const controls = [...menuEl.querySelectorAll('.ctx-sheet-close'), ...buttons];
        const step = e.shiftKey ? -1 : 1;
        controls[(controls.indexOf(e.target) + step + controls.length) % controls.length].focus();
      } else if (e.key === 'ArrowRight' && dest && !e.target.hasAttribute('data-menu-back')) showPage(dest);
      else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && page.id !== 'session-main') {
        showPage(page.querySelector('[data-menu-back]').dataset.menuPage);
      } else if (e.key === 'Escape') {
        closeIdeContextMenu();
        previousFocus?.focus?.({ preventScroll: true });
      } else if (e.key === 'ArrowDown') buttons[(index + 1) % buttons.length].focus();
      else if (e.key === 'ArrowUp') buttons[index <= 0 ? buttons.length - 1 : index - 1].focus();
      else if (e.key === 'Home') buttons[0].focus();
      else if (e.key === 'End') buttons[buttons.length - 1].focus();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    if (isPhoneSheet) {
      menuEl.classList.add('is-phone-sheet');
      menuEl.setAttribute('role', 'dialog');
      menuEl.setAttribute('aria-modal', 'true');
      const backdrop = S.$('ide-context-sheet-backdrop');
      if (backdrop) backdrop.hidden = false;
      menuEl.hidden = false;
      menuEl.scrollTop = 0;
    } else {
      menuEl.hidden = false;
      position(clientY);
    }
    page.querySelector('button').focus({ preventScroll: true });
  }

  function openBulkGroupSheet(sessionIds, anchorEl = null) {
    if (S.isPinLocked()) return;
    const ids = (Array.isArray(sessionIds) ? sessionIds : [])
      .map((x) => String(x || '').trim())
      .filter((id) => id && id !== '__new__' && !id.startsWith('draft-'));
    if (!ids.length) return;
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    S.hideIdeMicroTip?.();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;

    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const idSet = new Set(ids);
    const groups = typeof sortGroupsByOrder === 'function'
      ? sortGroupsByOrder(Array.isArray(S.appState?.groups) ? S.appState.groups : [], S.prefs.groupOrder)
      : Array.isArray(S.appState?.groups)
        ? S.appState.groups
        : [];
    const groupIds = new Set(groups.map((g) => g && g.id).filter(Boolean));
    const hasAnyGrouped = rows.some((r) => r && idSet.has(r.id) && r.group && groupIds.has(r.group));
    const isPhoneSheet = (window.innerWidth || 1280) <= 640 || (window.innerHeight || 800) <= 520;
    const groupPalette = ['blue', 'green', 'amber', 'purple', 'steel'];
    const nodes = [];

    if (isPhoneSheet) {
      const head = document.createElement('div');
      head.className = 'ctx-sheet-head';
      const handle = document.createElement('div');
      handle.className = 'ctx-sheet-handle';
      handle.setAttribute('aria-hidden', 'true');
      const titleRow = document.createElement('div');
      titleRow.className = 'ctx-sheet-title-row';
      const titleEl = document.createElement('div');
      titleEl.className = 'ctx-sheet-title';
      titleEl.textContent = `Move ${ids.length} ${ids.length === 1 ? 'session' : 'sessions'} to group`;
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ctx-sheet-close';
      closeBtn.setAttribute('data-ctx-sheet-close', '1');
      closeBtn.setAttribute('aria-label', 'Close group picker');
      const closeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      closeSvg.setAttribute('viewBox', '0 0 16 16');
      closeSvg.setAttribute('fill', 'none');
      closeSvg.setAttribute('stroke', 'currentColor');
      closeSvg.setAttribute('stroke-width', '1.5');
      closeSvg.setAttribute('stroke-linecap', 'round');
      closeSvg.setAttribute('aria-hidden', 'true');
      const closePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      closePath.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
      closeSvg.appendChild(closePath);
      closeBtn.appendChild(closeSvg);
      titleRow.append(titleEl, closeBtn);
      head.append(handle, titleRow);
      nodes.push(head);
    }

    groups.forEach((g, idx) => {
      if (!g || !g.id) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctx-menu-item';
      btn.setAttribute('data-bulk-group-pick', g.id);
      const lbl = document.createElement('span');
      lbl.className = 'ctx-menu-label';
      const dot = document.createElement('span');
      dot.className = `group-color-dot ${g.color || groupPalette[idx % groupPalette.length]}`;
      dot.setAttribute('aria-hidden', 'true');
      const txt = document.createElement('span');
      txt.textContent = g.name || 'Group';
      lbl.append(dot, txt);
      btn.appendChild(lbl);
      nodes.push(btn);
    });

    if (hasAnyGrouped) {
      const unBtn = document.createElement('button');
      unBtn.type = 'button';
      unBtn.className = 'ctx-menu-item';
      unBtn.setAttribute('data-bulk-group-pick', '__ungrouped__');
      const txt = document.createElement('span');
      txt.textContent = 'Remove from group';
      unBtn.appendChild(txt);
      nodes.push(unBtn);
    }

    if (nodes.length > (isPhoneSheet ? 1 : 0)) {
      const sep = document.createElement('div');
      sep.className = 'ctx-menu-sep';
      nodes.push(sep);
    }

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'ctx-menu-item';
    newBtn.setAttribute('data-bulk-group-pick', '__new__');
    const newTxt = document.createElement('span');
    newTxt.textContent = '+ New Group…';
    newBtn.appendChild(newTxt);
    nodes.push(newBtn);

    menuEl.replaceChildren(...nodes);
    resetIdeContextMenuSurface(menuEl);
    if (isPhoneSheet) {
      menuEl.classList.add('is-phone-sheet');
      menuEl.setAttribute('role', 'dialog');
      menuEl.setAttribute('aria-modal', 'true');
      menuEl.setAttribute('aria-label', 'Move sessions to group');
      const backdrop = S.$('ide-context-sheet-backdrop');
      if (backdrop) backdrop.hidden = false;
      menuEl.hidden = false;
      menuEl.scrollTop = 0;
    } else {
      menuEl.hidden = false;
      const aRect = anchorEl?.getBoundingClientRect?.() || { left: 16, top: (window.innerHeight || 800) - 80 };
      const mRect = menuEl.getBoundingClientRect();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const left = Math.max(8, Math.min(aRect.left, vw - (mRect.width || 220) - 8));
      const top = Math.max(8, Math.min(aRect.top - (mRect.height || 200) - 6, vh - (mRect.height || 200) - 8));
      menuEl.style.left = `${left}px`;
      menuEl.style.top = `${top}px`;
    }
  }

  // Both scopes share the same desktop menu and phone sheet. The action attributes
  // stay separate to match each provider's supported choices.
  function openCodexAccessMenu(anchorEl = null) {
    return openComposerAccessMenu(anchorEl, S.codexAccessMenuModel?.());
  }

  function openComposerAccessMenu(anchorEl, model, nativeAccess = false) {
    if (S.isPinLocked()) return false;
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return false;
    if (!menuEl.hidden && menuEl.querySelector('[data-codex-access-set], [data-session-access-set]')) {
      closeIdeContextMenu();
      return false;
    }
    const heading = model?.heading || 'How much Codex asks';
    if (!model) return false;
    S.hideIdeMicroTip();
    const isPhoneSheet = (window.innerWidth || 1280) <= 640 || (window.innerHeight || 800) <= 520;
    const nodes = [];
    const head = document.createElement('div');
    head.className = 'ctx-access-head';
    head.textContent = heading;
    nodes.push(head);
    for (const lvl of model.levels) {
      const on = lvl.id === model.current;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ctx-menu-item ctx-access-item${on ? ' active' : ''}`;
      btn.setAttribute('role', 'menuitemradio');
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.setAttribute(nativeAccess ? 'data-session-access-set' : 'data-codex-access-set', lvl.id);
      if (nativeAccess) {
        btn.dataset.accessOwner = anchorEl.id;
        btn.dataset.accessTarget = model.sessionId || model.key;
      }
      const ico = document.createElement('span');
      ico.className = 'ctx-menu-ico';
      ico.setAttribute('aria-hidden', 'true');
      if (on) ico.innerHTML = S.UI_ICONS.check || '';
      const words = document.createElement('span');
      words.className = 'ctx-access-words';
      const title = document.createElement('span');
      title.className = 'ctx-access-title';
      title.textContent = lvl.label;
      const desc = document.createElement('span');
      desc.className = 'ctx-access-desc';
      desc.textContent = lvl.desc;
      words.append(title, desc);
      btn.append(ico, words);
      nodes.push(btn);
    }
    if (model.note) {
      const note = document.createElement('div');
      note.className = 'ctx-access-note';
      note.textContent = model.note;
      nodes.push(note);
    }
    // What the levels that stop asking do not do (a guard against accidents, not a security wall): always shown.
    if (model.limit) {
      const limit = document.createElement('div');
      limit.className = 'ctx-access-limit';
      limit.textContent = model.limit;
      nodes.push(limit);
    }
    menuEl.replaceChildren(...nodes);
    resetIdeContextMenuSurface(menuEl);
    if (isPhoneSheet) {
      menuEl.classList.add('is-phone-sheet');
      menuEl.setAttribute('role', 'dialog');
      menuEl.setAttribute('aria-modal', 'true');
      menuEl.setAttribute('aria-label', heading);
      const backdrop = S.$('ide-context-sheet-backdrop');
      if (backdrop) backdrop.hidden = false;
      menuEl.hidden = false;
      menuEl.scrollTop = 0;
    } else {
      menuEl.setAttribute('aria-label', heading);
      menuEl.hidden = false;
      const aRect = anchorEl?.getBoundingClientRect?.() || { left: 16, top: (window.innerHeight || 800) - 80 };
      const mRect = menuEl.getBoundingClientRect();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const left = Math.max(8, Math.min(aRect.left, vw - (mRect.width || 280) - 8));
      const top = Math.max(8, Math.min(aRect.top - (mRect.height || 200) - 6, vh - (mRect.height || 200) - 8));
      menuEl.style.left = `${left}px`;
      menuEl.style.top = `${top}px`;
    }
    return true;
  }

  // Use the original folded-parent rollout, not the time this browser first
  // loaded it. A Hub session can already be running when the window opens.
  const parentFoldRollout = Date.parse('2026-12-23T11:29:47Z');
  if (S.prefs.foldNewParentsSince !== parentFoldRollout) {
    S.prefs.foldNewParentsSince = parentFoldRollout;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
  }
  let draftRevealParent = '';

  function recentFamilyRow(row) {
    const created = toActivityMs(row?.createdAt);
    if (created) return created >= parentFoldRollout;
    // A launch can stream before the transcript supplies creation time.
    // Only use launch evidence on stand-ins, never an idle row's activity.
    if (row?.directStreaming) {
      return toActivityMs(row.parentUpdatedAt || row.runStartedAt || row.at) >= parentFoldRollout;
    }
    return toActivityMs(row?.linkedLaunchAt) >= parentFoldRollout;
  }

  function isParentSubSessionsCollapsed(parentId, row, olderFamilies) {
    const pid = String(parentId || '').trim();
    if (!pid) return false;
    const choice = S.prefs.collapsedParentSessions?.[pid];
    if (choice != null) return Boolean(choice);
    const parent = row || S.appState?.rows?.find(r => r?.id === pid);
    if (recentFamilyRow(parent)) return true;
    if (olderFamilies) return !olderFamilies.has(pid);
    const kids = getLinkedChildrenForParent(pid);
    return kids.length > 0 && kids.every(recentFamilyRow);
  }

  function setParentFold(pid, collapsed) {
    if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
      S.prefs.collapsedParentSessions = {};
    }
    S.prefs.collapsedParentSessions[pid] = collapsed;
  }

  function toggleParentSubSessions(parentId, force = null) {
    const pid = String(parentId || '').trim();
    if (!pid) return false;
    if (draftRevealParent === pid) draftRevealParent = '';
    const next = force === null ? !isParentSubSessionsCollapsed(pid) : Boolean(force);
    setParentFold(pid, next);
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.renderAll();
    return next;
  }

  function buildAllRowsMap(allRows = S.appState?.rows || []) {
    const map = new Map();
    for (const r of Array.isArray(allRows) ? allRows : []) {
      if (r && r.id) map.set(r.id, r);
    }
    return map;
  }

  function resolveRowCanonicalParentId(row, rowById) {
    if (!row || !row.id || row.archived) return '';
    let curPid = String(row.parentId || '').trim();
    if (!curPid || curPid === row.id) return '';
    const seen = new Set([row.id]);
    let lastValid = '';
    for (let depth = 0; depth < 8 && curPid; depth++) {
      if (seen.has(curPid)) return '';
      seen.add(curPid);
      const next = rowById.get(curPid);
      if (!next) return lastValid || curPid;
      if (next.archived) return '';
      lastValid = curPid;
      const up = String(next.parentId || '').trim();
      if (!up || up === curPid) return curPid;
      curPid = up;
    }
    return lastValid;
  }

  function getEffectiveParentId(rowOrId, allRows = S.appState?.rows || []) {
    const rowById = buildAllRowsMap(allRows);
    const row = typeof rowOrId === 'string' ? rowById.get(String(rowOrId || '').trim()) : rowOrId;
    if (!row || !row.id) return '';
    return resolveRowCanonicalParentId(row, rowById);
  }

  function getEffectiveParentIdOrSelf(sessionOrParentId, allRows = S.appState?.rows || []) {
    const clean = String(sessionOrParentId || '').trim();
    if (!clean) return '';
    const rowById = buildAllRowsMap(allRows);
    const target = rowById.get(clean);
    if (!target || target.archived) return '';
    const root = resolveRowCanonicalParentId(target, rowById);
    return root || clean;
  }

  function isPlanRootRow(row) {
    if (!row || typeof row !== 'object') return false;
    if (row.linkedMode === 'chat' || S.threadsCache?.[row.id]?.linkedMode === 'chat') return false;
    if (row.linkedChatV1 === true && row.linkedMode !== 'chat') return true;
    // The Hub also labels a proposal that never passed planning checks.
    // Only that label is advisory. A changed checked plan still needs the guard.
    const review = typeof row.planReview === 'string' ? row.planReview.trim() : '';
    return Boolean(review && review !== 'Draft \u00b7 missing planning checks or verified link');
  }

  function isPlanLinkedPair(rootRow, sourceRow = null) {
    return Boolean(isPlanRootRow(rootRow) || isPlanRootRow(sourceRow));
  }

  function isClaudeSupportedOnOwningPc(rootRow, sourceRow = null) {
    const owningDev = String(sourceRow?.deviceId || rootRow?.deviceId || S.appState?.device?.id || '').trim();
    const ctx =
      typeof S.getContextualProviders === 'function'
        ? S.getContextualProviders({ surface: 'composer', ...(owningDev ? { deviceId: owningDev } : {}) })
        : { providers: S.appState?.providers || null };
    if (!ctx?.providers) return Boolean(!S.hasProvidersHydrated);
    if (typeof S.stateCanStartProvider === 'function') {
      return Boolean(S.stateCanStartProvider({ providers: ctx.providers }, 'claude'));
    }
    const raw = ctx.providers.claude;
    if (!raw) return false;
    const list = Array.isArray(raw.accounts) && raw.accounts.length ? raw.accounts : [raw];
    return list.some((c) => Boolean(S.isSignedInQuotaCard?.(c)));
  }

  function getLinkedChildrenForParent(parentId, allRows = S.appState?.rows || []) {
    const pid = String(parentId || '').trim();
    if (!pid) return [];
    const list = Array.isArray(allRows) ? allRows : [];
    const rowById = buildAllRowsMap(list);
    return list.filter((r) => r && r.id && r.id !== pid && !r.archived && resolveRowCanonicalParentId(r, rowById) === pid);
  }

  // Remember labels only. A missing parent must never become a selectable session or a command target.
  const linkedParentTitles = new Map();

  function missingParentHtml(row, meta) {
    const expanded = !meta.subCollapsed;
    const label = row.title || 'Linked sessions';
    const count = meta.subCount;
    return `<button type="button" class="missing-parent" data-sub-toggle="${S.esc(row.id)}"
      aria-expanded="${expanded}" title="${S.esc(label)} (parent unavailable)">
      <span aria-hidden="true">${expanded ? '&#9662;' : '&#9656;'}</span>
      <span class="missing-parent-title">${S.esc(label)}</span>
      <span class="tabular">${count}</span></button>`;
  }

  function organizeSectionRowsOneLevel(sectionRows, opts = {}) {
    const list = Array.isArray(sectionRows) ? sectionRows.filter((r) => r && r.id) : [];
    const allRows = Array.isArray(opts.allRows) ? opts.allRows : S.appState?.rows || list;
    const rowById = buildAllRowsMap(allRows);
    const inSecIds = new Set(list.map((r) => r.id));
    const roots = [];
    const childrenByRoot = new Map();
    const missingParents = new Set();
    // Smart Fold may hide all the older children. Classify the whole family
    // before applying section visibility, in one pass over the snapshot.
    const olderFamilies = new Set();
    for (const child of rowById.values()) {
      if (child.parentId && !child.archived && !recentFamilyRow(child)) {
        olderFamilies.add(resolveRowCanonicalParentId(child, rowById));
      }
    }

    for (const r of list) {
      const pid = resolveRowCanonicalParentId(r, rowById);
      const parent = pid && rowById.get(pid);
      if (parent?.title && linkedParentTitles.get(pid) !== parent.title) {
        S.setBoundedMap(linkedParentTitles, pid, parent.title, 256);
      }
      // Only bridge an actual snapshot gap. A parent outside this filter or group keeps its normal pill.
      if (pid && !parent && !inSecIds.has(pid)) {
        const title = linkedParentTitles.get(pid) || S.threadsCache?.[pid]?.title || '';
        roots.push({ id: pid, title });
        missingParents.add(pid);
        inSecIds.add(pid);
      }
      if (pid && pid !== r.id && inSecIds.has(pid)) {
        let bucket = childrenByRoot.get(pid);
        if (!bucket) {
          bucket = [];
          childrenByRoot.set(pid, bucket);
        }
        bucket.push(r);
      } else {
        roots.push(r);
      }
    }

    const compareLinkedChildRows = (a, b) => {
      const aPin = S.isRowPinned(a) ? 1 : 0;
      const bPin = S.isRowPinned(b) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      if (aPin && bPin) {
        return (
          Number(b?.pinnedAt || 0) - Number(a?.pinnedAt || 0) ||
          String(a?.id || a?.key || '').localeCompare(String(b?.id || b?.key || ''))
        );
      }
      const aAnchor = Number(a?.parentUpdatedAt || a?.createdAt || 0);
      const bAnchor = Number(b?.parentUpdatedAt || b?.createdAt || 0);
      if (aAnchor !== bAnchor) return bAnchor - aAnchor;
      if (aAnchor === 0 && bAnchor === 0) {
        const atDiff = Number(b?.at || 0) - Number(a?.at || 0);
        if (atDiff) return atDiff;
      }
      return String(a?.id || a?.key || '').localeCompare(String(b?.id || b?.key || ''));
    };

    const freezeOrder = Boolean(opts.freezeOrder);
    if (!freezeOrder) {
      const rootMeta = roots.map((root, idx) => {
        const selfPin = Boolean(S.isRowPinned(root));
        const kids = childrenByRoot.get(root.id) || [];
        let maxPinAt = selfPin ? Number(root.pinnedAt || 0) : 0;
        let hasPin = selfPin;
        for (const k of kids) {
          if (S.isRowPinned(k)) {
            hasPin = true;
            const kPinAt = Number(k.pinnedAt || 0);
            if (kPinAt > maxPinAt) maxPinAt = kPinAt;
          }
        }
        return { root, idx, hasPin, maxPinAt };
      });
      rootMeta.sort((a, b) => {
        if (a.hasPin !== b.hasPin) return b.hasPin ? 1 : -1;
        if (a.hasPin && b.hasPin) {
          return b.maxPinAt - a.maxPinAt || a.idx - b.idx;
        }
        return a.idx - b.idx;
      });
      roots.splice(0, roots.length, ...rootMeta.map((m) => m.root));
    }

    const linkedDraft = opts.linkedDraftRow && opts.linkedDraftRow.id === '__new__' ? opts.linkedDraftRow : null;
    let linkedDraftPlaced = false;
    const ordered = [];
    const fullOrderIds = [];
    const metaById = new Map();
    for (const root of roots) {
      ordered.push(root);
      if (!missingParents.has(root.id)) fullOrderIds.push(root.id);
      const pid = resolveRowCanonicalParentId(root, rowById);
      const orphanParentRow = pid && pid !== root.id && !inSecIds.has(pid) ? rowById.get(pid) : null;
      const orphanParentTitle =
        orphanParentRow && !orphanParentRow.archived ? getCanonicalSessionTitle(orphanParentRow, 'Plan') : '';
      const kids = childrenByRoot.get(root.id) || [];
      const hasLinkedDraftForRoot = Boolean(linkedDraft && linkedDraft.parentId === root.id);
      if (kids.length === 0 && !hasLinkedDraftForRoot) {
        if (orphanParentTitle) {
          metaById.set(root.id, { isSubRow: false, subCount: 0, orphanParentTitle });
        }
        continue;
      }
      let sortedKids = [];
      if (kids.length > 0) {
        const frozenKidIds = freezeOrder ? ideFrozenKidOrderByParent.get(root.id) : null;
        if (frozenKidIds && frozenKidIds.length > 0) {
          const fRank = new Map(frozenKidIds.map((id, i) => [id, i]));
          // A draft child adopted by its real id keeps the draft's frozen place (no jump under a press)
          const heldRank = (id) => {
            if (fRank.has(id)) return fRank.get(id);
            const draftId = draftAliasByRealId.get(id);
            return draftId && fRank.has(draftId) ? fRank.get(draftId) : -1;
          };
          // Held children keep their places (odd keys); a child this page just started goes just ahead of the held child
          // that follows it in the live order (even key), so it shows at the top of its family at once, as it will
          // when the list is let go (owner 2026-12-11), and joins the hold from then on; any other new child waits at
          // the end. Never while a press is held on the list (the rows under it must not move before the release).
          const rankKey = new Map();
          const placedKidIds = new Set();
          const pressHeld = isIdeTreePressHeld();
          let nextHeldKey = Number.MAX_SAFE_INTEGER - 1;
          const liveKids = [...kids].sort(compareLinkedChildRows);
          for (let i = liveKids.length - 1; i >= 0; i--) {
            const kidId = liveKids[i].id;
            const held = heldRank(kidId);
            if (held >= 0) {
              rankKey.set(kidId, held * 2 + 1);
              nextHeldKey = held * 2;
            } else if (!pressHeld && isRowPlacedAtOnce(kidId)) {
              rankKey.set(kidId, nextHeldKey);
              placedKidIds.add(kidId);
            } else {
              rankKey.set(kidId, Number.MAX_SAFE_INTEGER);
            }
          }
          const kidRank = (id) => rankKey.get(id) ?? Number.MAX_SAFE_INTEGER;
          sortedKids = [...kids].sort((a, b) => {
            const ai = kidRank(a.id);
            const bi = kidRank(b.id);
            return ai !== bi ? ai - bi : compareLinkedChildRows(a, b);
          });
          if (placedKidIds.size > 0) {
            const heldKids = [...frozenKidIds];
            for (let i = 0; i < sortedKids.length; i++) {
              if (!placedKidIds.has(sortedKids[i].id)) continue;
              let insertAt = heldKids.length;
              for (let k = i + 1; k < sortedKids.length; k++) {
                const nid = sortedKids[k].id;
                let hIdx = heldKids.indexOf(nid);
                if (hIdx < 0 && draftAliasByRealId.has(nid)) hIdx = heldKids.indexOf(draftAliasByRealId.get(nid));
                if (hIdx >= 0) {
                  insertAt = hIdx;
                  break;
                }
              }
              heldKids.splice(insertAt, 0, sortedKids[i].id);
            }
            ideFrozenKidOrderByParent.set(root.id, heldKids);
          }
        } else {
          sortedKids = [...kids].sort(compareLinkedChildRows);
          ideFrozenKidOrderByParent.set(root.id, sortedKids.map((k) => k.id));
        }
        for (const k of sortedKids) fullOrderIds.push(k.id);
      }
      const reveal = opts.tabReveal;
      const showChild = reveal && !reveal.parentFolded && kids.some(k => k.id === reveal.id);
      if (showChild) reveal.parent = root.id;
      const showDraft = hasLinkedDraftForRoot && draftRevealParent === root.id;
      const collapsed = kids.length > 0 && !opts.forceExpand && !showChild && !showDraft &&
        isParentSubSessionsCollapsed(root.id, root, olderFamilies);
      let subWorking = 0;
      let subInput = 0;
      let subUnread = 0;
      for (const k of sortedKids) {
        const running = isRunningSession(k);
        if (running) subWorking++;
        if (opts.requests ? opts.requests.has(k.id) : !running &&
            (k.status === 'waiting' || getSessionPendingQuestionCount(k) > 0)) subInput++;
        if (k.unread) subUnread++;
      }
      metaById.set(root.id, {
        isSubRow: false,
        missingParent: missingParents.has(root.id),
        subCount: sortedKids.length,
        subCollapsed: collapsed,
        subDraft: collapsed && (hasLinkedDraftForRoot || sortedKids.some(k => hasSessionDraft(k.id))),
        forceVisible: Boolean(opts.keepVisible && opts.forceExpand),
        subWorking,
        subInput,
        subUnread,
        orphanParentTitle
      });
      // A phone fold hides routine workers only. Keep the original family
      // count and order, including the workers that still need attention.
      if (!collapsed || opts.keepVisible) {
        const safeRootTitle = getCanonicalSessionTitle(root, 'Plan');
        if (hasLinkedDraftForRoot) {
          linkedDraftPlaced = true;
          ordered.push(linkedDraft);
          metaById.set(linkedDraft.id, {
            isSubRow: true,
            isLinkedDraft: true,
            parentId: root.id,
            parentTitle: safeRootTitle
          });
        }
        for (const k of sortedKids) {
          if (collapsed && !opts.keepVisible(k)) continue;
          ordered.push(k);
          metaById.set(k.id, {
            isSubRow: true,
            parentId: root.id,
            parentTitle: safeRootTitle
          });
        }
      } else if (hasLinkedDraftForRoot) {
        linkedDraftPlaced = true;
      }
    }
    if (linkedDraft && !linkedDraftPlaced && opts.includeOrphanLinkedDraft) {
      const pRow = rowById.get(linkedDraft.parentId);
      const orphanParentTitle = pRow && !pRow.archived ? getCanonicalSessionTitle(pRow, 'Plan') : '';
      ordered.unshift(linkedDraft);
      metaById.set(linkedDraft.id, {
        isSubRow: false,
        isLinkedDraft: true,
        parentId: linkedDraft.parentId,
        orphanParentTitle
      });
    }
    return { rows: ordered, metaById, fullOrderIds };
  }

  function filterArchivableUngroupedRows(ungroupedRows, allRows = S.appState?.rows || ungroupedRows) {
    const list = Array.isArray(ungroupedRows) ? ungroupedRows : [];
    const rows = Array.isArray(allRows) ? allRows : list;
    const rowById = buildAllRowsMap(rows);
    const isProtectedMember = (m) =>
      Boolean(
        m &&
          !m.archived &&
          (S.isRowPinned(m) ||
            isSidebarTab(m) ||
            m.status === 'working' ||
            m.status === 'waiting' ||
            S.isSessionActivelyRunning(m.id) ||
            // Bulk archive protects every release mark, including informational pushes.
            S.getSessionReleaseMark?.(m) ||
            needsAttention(m))
      );
    const protectedFamilies = new Set();
    const linkedDraft = getLinkedNewDraftRow(rows);
    if (linkedDraft?.parentId) protectedFamilies.add(linkedDraft.parentId);
    for (const r of rows) {
      if (!r || !r.id || r.archived) continue;
      if (isProtectedMember(r)) {
        protectedFamilies.add(r.id);
        const rootId = resolveRowCanonicalParentId(r, rowById);
        if (rootId) protectedFamilies.add(rootId);
      }
    }
    return list
      .filter((r) => {
        if (!r || !r.id || r.archived || isProtectedMember(r)) return false;
        const familyRootId = resolveRowCanonicalParentId(r, rowById) || r.id;
        return !protectedFamilies.has(familyRootId);
      })
      .map((r) => r.id);
  }

  async function setSessionParent(sessionId, rawParentId, opts = {}) {
    const sid = String(sessionId || '').trim();
    const rawPid = String(rawParentId || '').trim();
    if (!sid || sid === '__new__' || sid.startsWith('draft-')) return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const targetRow = rows.find((r) => r && r.id === sid);
    if (!targetRow || targetRow.archived) return false;
    const rowById = buildAllRowsMap(rows);
    let canonicalParent = '';
    let parentRow = null;
    if (rawPid) {
      if (rawPid === sid) return false;
      const cand = rowById.get(rawPid);
      if (cand && cand.archived) {
        S.showToast?.('Move the parent session to recent before linking');
        return false;
      }
      canonicalParent = cand ? resolveRowCanonicalParentId(cand, rowById) || cand.id : rawPid;
      if (!canonicalParent || canonicalParent === sid) return false;
      parentRow = rowById.get(canonicalParent) || null;
      if (parentRow && parentRow.archived) return false;
    }
    const ts = Date.now();
    const nextGroup = canonicalParent && parentRow ? String(parentRow.group || '') : undefined;
    targetRow.parentId = canonicalParent;
    targetRow.parentUpdatedAt = ts;
    if (nextGroup !== undefined && (targetRow.group || '') !== nextGroup) {
      targetRow.group = nextGroup;
    }
    // 1-level enforcement: re-point any existing direct children of sid to canonicalParent
    for (const r of rows) {
      if (!r || !r.id || r.id === sid || r.archived) continue;
      if (r.parentId === sid) {
        r.parentId = canonicalParent;
        r.parentUpdatedAt = ts;
        if (nextGroup !== undefined && canonicalParent && (r.group || '') !== nextGroup) {
          r.group = nextGroup;
        }
        noteRowOverride(r.id, {
          parentId: canonicalParent,
          parentUpdatedAt: ts,
          ...(nextGroup !== undefined && canonicalParent ? { group: nextGroup } : {})
        });
      }
    }
    noteRowOverride(sid, {
      parentId: canonicalParent,
      parentUpdatedAt: ts,
      ...(nextGroup !== undefined ? { group: nextGroup } : {})
    });
    if (canonicalParent) {
      if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
        S.prefs.collapsedParentSessions = {};
      }
      S.prefs.collapsedParentSessions[canonicalParent] = false;
      if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
        S.prefs.collapsedSessionGroups = {};
      }
      const gKey = nextGroup || 'ungrouped';
      S.prefs.collapsedSessionGroups[gKey] = false;
      smartFoldOverrides.delete(gKey);
      lastRenderedSmartFoldCollapsed.delete(gKey);
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    S.persistCache();
    ideFrozenOrderByGroup.clear();
    ideFrozenKidOrderByParent.clear();
    ideDeferredTreeOrderChanged = false;
    S.renderAll();
    if (canonicalParent && !S.domPatch?.isPointerHeldWithin?.(S.$('ide-sidebar-tree'))) {
      document.querySelector(`#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${CSS.escape(sid)}"]`)?.scrollIntoView({
        block: 'nearest'
      });
    }
    const res = await S.dispatchRemoteCommand(
      {
        type: 'sessionAction',
        action: 'setParent',
        subAction: 'setParent',
        id: sid,
        parentId: canonicalParent,
        updatedAt: ts,
        provider: targetRow.provider || 'antigravity'
      },
      opts.targetDeviceId ? { targetDeviceId: opts.targetDeviceId } : undefined
    );
    if (!opts.silent) {
      S.showToast?.(
        canonicalParent
          ? `Linked under ${String(parentRow?.title || 'plan').slice(0, 32)}`
          : 'Unlinked from parent plan'
      );
    }
    return Boolean(!res || res.ok !== false);
  }

  async function archivePlanWithChildren(parentId) {
    const pid = String(parentId || '').trim();
    if (!pid) return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const kids = getLinkedChildrenForParent(pid, rows);
    const ids = [pid, ...kids.map((k) => k.id)].filter(Boolean);
    if (!ids.length) return false;
    const arcTs = Date.now();
    for (const tid of ids) {
      const r = rows.find((x) => x && x.id === tid);
      if (r) {
        r.archived = true;
        r.group = '';
        r.pinned = false;
        r.pinnedAt = 0;
        r.pinUpdatedAt = arcTs;
      }
      noteRowOverride(tid, {
        archived: true,
        group: '',
        pinned: false,
        pinnedAt: 0,
        pinUpdatedAt: arcTs
      });
      S.markNotificationsCheckedForSession?.(tid);
    }
    removeEditorTabIds(ids, true);
    S.persistCache();
    S.renderAll();
    await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'archive',
      subAction: 'archive',
      id: pid,
      ids,
      value: true
    });
    S.showToast?.(
      kids.length > 0
        ? `Moved plan and ${kids.length} linked session${kids.length === 1 ? '' : 's'} to history`
        : 'Moved session to history'
    );
    return true;
  }

  let linkParentModalSessionId = '';

  function renderLinkParentModalList(query = '') {
    const listEl = S.$('link-parent-list');
    const modal = S.$('link-parent-modal');
    if (!listEl || !modal || modal.hidden) return;
    const sid = linkParentModalSessionId;
    const isNewDraftTarget = sid === '__new__';
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const targetRow = isNewDraftTarget ? null : rows.find((r) => r && r.id === sid) || null;
    const effParentId = isNewDraftTarget
      ? S.prefs.newSessionParentId
        ? getEffectiveParentIdOrSelf(S.prefs.newSessionParentId, rows) || String(S.prefs.newSessionParentId || '').trim()
        : ''
      : targetRow
        ? getEffectiveParentId(targetRow, rows)
        : '';
    const effSourceId = isNewDraftTarget
      ? String(S.prefs.newSessionSourceId || '').trim() || effParentId
      : '';
    const subEl = S.$('link-parent-modal-sub');
    if (subEl) {
      subEl.textContent = isNewDraftTarget
        ? 'Select parent plan or context session for this draft'
        : targetRow
          ? `Select parent plan for "${getCanonicalSessionTitle(targetRow, 'Session').slice(0, 48)}"`
          : 'Choose a parent plan session';
    }
    const q = String(query || '').trim().toLowerCase();
    const rowById = buildAllRowsMap(rows);
    const hideDesktop = Boolean(S.isClaudeDesktopHidden?.());
    const devFilter =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? String(S.prefs.selectedDeviceFilter).trim()
        : '';
    // Candidates: non-archived, non-draft, visible in current host/Desktop scope, not self.
    // For a new draft, also allow choosing a child session as the selected context source under its family root.
    const candidates = rows.filter((r) => {
      if (!r || !r.id || r.archived || r.draft || r.id === sid || String(r.id).startsWith('draft-')) return false;
      if (hideDesktop && S.isClaudeDesktopRow?.(r)) return false;
      if (devFilter && r.deviceId && r.deviceId !== devFilter) return false;
      const cp = resolveRowCanonicalParentId(r, rowById);
      if (cp) {
        if (!isNewDraftTarget) return false;
        const pRow = rowById.get(cp);
        if (!pRow || pRow.archived) return false;
      }
      if (!q) return true;
      const parentTitle = cp ? getCanonicalSessionTitle(rowById.get(cp), '') : '';
      return [getCanonicalSessionTitle(r, ''), ...getSafeSessionAliases(r), r.folder, parentTitle].join(' ').toLowerCase().includes(q);
    });
    // Rank per Hard Rule 11: pinned / plan-owning / usage frequency + recency, never alphabetical.
    const rootCandidates = candidates.filter((r) => !resolveRowCanonicalParentId(r, rowById));
    const childCandidates = isNewDraftTarget
      ? candidates.filter((r) => Boolean(resolveRowCanonicalParentId(r, rowById)))
      : [];
    const rankedRoots = typeof S.rankByFreq === 'function'
      ? S.rankByFreq(rootCandidates, 'threads', (r) => r.id)
      : [...rootCandidates];
    const hasFamilyPlan = (root) =>
      isPlanRootRow(root) ||
      Boolean(root.phasePlan) ||
      childCandidates.some((k) => resolveRowCanonicalParentId(k, rowById) === root.id && (isPlanRootRow(k) || Boolean(k.phasePlan)));
    rankedRoots.sort((a, b) => {
      const aPlan = hasFamilyPlan(a) ? 1 : 0;
      const bPlan = hasFamilyPlan(b) ? 1 : 0;
      if (aPlan !== bPlan) return bPlan - aPlan;
      const aPin = S.isRowPinned(a) ? 1 : 0;
      const bPin = S.isRowPinned(b) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return 0;
    });
    const ranked = [];
    const placedIds = new Set();
    for (const root of rankedRoots) {
      ranked.push(root);
      placedIds.add(root.id);
      if (childCandidates.length) {
        for (const kid of childCandidates) {
          if (resolveRowCanonicalParentId(kid, rowById) === root.id && !placedIds.has(kid.id)) {
            ranked.push(kid);
            placedIds.add(kid.id);
          }
        }
      }
    }
    for (const kid of childCandidates) {
      if (!placedIds.has(kid.id)) ranked.push(kid);
    }

    const unlinkHtml = effParentId
      ? `<button type="button" class="link-parent-item is-unlink" data-link-parent-pick="" role="option" aria-selected="false">
          <span class="link-parent-item-main"><strong>Unlink from current plan</strong><small>Return session to top level</small></span>
        </button>`
      : '';
    const rowsHtml = ranked
      .slice(0, 60)
      .map((r) => {
        const cp = resolveRowCanonicalParentId(r, rowById);
        const parentRow = cp ? rowById.get(cp) : null;
        const isCurrent = isNewDraftTarget ? r.id === (effSourceId || effParentId) : r.id === effParentId;
        const provKey = S.providerOfFeature(r.provider, 'provider_ui_label');
        const kidCount = cp ? 0 : getLinkedChildrenForParent(r.id, rows).length;
        const planTag = r.phasePlan
          ? `${r.phasePlan.label || 'Plan'} ${r.phasePlan.finished || 0}/${r.phasePlan.total || 0}`
          : isPlanRootRow(r)
            ? 'Checked plan'
            : '';
        const childPrefix = parentRow ? `↳ ${getCanonicalSessionTitle(parentRow, 'Plan').slice(0, 32)}` : '';
        const metaParts = [childPrefix, r.folder || '', planTag, kidCount > 0 ? `${kidCount} linked` : ''].filter(Boolean);
        return `<button type="button" class="link-parent-item${isCurrent ? ' is-current' : ''}${cp ? ' is-child-source' : ''}" data-link-parent-pick="${S.esc(r.id)}" role="option" aria-selected="${isCurrent ? 'true' : 'false'}">
          <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
          <span class="link-parent-item-main">
            <strong dir="auto">${S.esc(getCanonicalSessionTitle(r, 'Untitled Session'))}</strong>
            ${metaParts.length ? `<small class="tabular">${S.esc(metaParts.join(' · '))}</small>` : ''}
          </span>
          ${isCurrent ? '<span class="link-parent-current-pill">Current</span>' : ''}
        </button>`;
      })
      .join('');
    listEl.innerHTML =
      unlinkHtml +
      (rowsHtml || `<div class="link-parent-empty">No matching plan sessions found.</div>`);
  }

  function openLinkParentModal(sessionId) {
    if (S.isPinLocked?.()) return;
    const sid = String(sessionId || '').trim();
    if (!sid || sid.startsWith('draft-')) return;
    const modal = S.$('link-parent-modal');
    if (!modal) return;
    S.closeFloatingUiMenus?.();
    linkParentModalSessionId = sid;
    const searchEl = S.$('link-parent-search');
    if (searchEl) searchEl.value = '';
    modal.hidden = false;
    renderLinkParentModalList('');
    const isCoarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
    if (searchEl && !isCoarse) {
      setTimeout(() => searchEl.focus({ preventScroll: true }), 20);
    }
  }

  function closeLinkParentModal() {
    const modal = S.$('link-parent-modal');
    if (modal) modal.hidden = true;
    linkParentModalSessionId = '';
  }

  // ---- A family's name in a new linked session's draft (2026-12-12) ----
  // A session started from a linked session quoted that session's whole title, which already quoted its own source:
  // "Build #1 from "Build #3 and #4 from Context: Plan: Hospitality…"". Drafts now name the family root by its short
  // title: the typed words of its title (THEO's Context line and session-link markup dropped, as the PC names sessions
  // since theo-hub's one clean title; an older PC or a cached row may still send them), THEO's own grouping heads
  // ("Build #1 and #2 from "…" (Session A of its recommended grouping…)") peeled back to the words they quote, cut at
  // 80 characters on a word. A typed sentence is never peeled: only a head that quotes its source opens the peel.
  const FAMILY_TITLE_MAX = 80;
  const FAMILY_TITLE_NAME = '(?:#\\d{1,2}|(?:Phase|Wave|Stage|Milestone|Sprint) (?:\\d{1,2}(?:\\.\\d{1,2})?[a-z]?|[A-H]))';
  const FAMILY_TITLE_HEAD_RE = new RegExp(`^(?:Build|Run) ${FAMILY_TITLE_NAME}(?:(?:, | and )${FAMILY_TITLE_NAME})* from (")?`);
  // The "(Session A of its recommended grouping: …)" an unquoted (older) head carries, even when the PC's cut fell in it.
  const FAMILY_TITLE_WHERE_RE = /"?\s*\((?:Session [A-Za-z0-9]{1,3}(?: of its)?|from its)\b.*$/;
  function familyTitleQuoteEndsHead(after) {
    const a = String(after || '').trim();
    if (!a || /^\((?:Session [A-Za-z0-9]{1,3}\b|from its\b)/.test(a)) return true;
    const cutAt = a.endsWith('…') ? a.slice(0, -1) : '';
    return Boolean(a.endsWith('…') && ('(Session '.startsWith(cutAt) || '(from its '.startsWith(cutAt)));
  }
  // "Context: [Plan: X](conversation://id) typed" and the older bracket-stripped "Context: Plan: X(conversation://i…":
  // the typed words after it, else X.
  const FAMILY_TITLE_CONTEXT_RE = /^Context: ?\[?(?:Plan: )?(.*?)\]?\(conversation:\/\/[^)\s]*\)?\s*(.*)$/;

  function familyTitleDropContext(text) {
    let t = String(text || '').trim();
    // An older linked title may nest its parent's Context line inside its own.
    for (let i = 0; i < 4 && /^Context: /.test(t); i += 1) {
      const m = t.match(FAMILY_TITLE_CONTEXT_RE);
      if (!m) {
        // Without the link (it was past the PC's cut) what is left is the linked title itself.
        t = t.replace(/^Context: ?\[?(?:Plan: )?/, '').trim();
        continue;
      }
      const typed = String(m[2] || '').trim();
      const linked = String(m[1] || '').trim();
      // An older PC cut the title 120 characters in, often a few words past the link ("commence p…"): the linked
      // plan names the family better than that stub.
      t = typed && !(typed.endsWith('…') && typed.length < 30 && linked) ? typed : linked || typed;
    }
    return t;
  }

  function familyShortTitle(rawTitle, opts = {}) {
    const max = Math.max(8, Number(opts.max) || FAMILY_TITLE_MAX);
    let t = familyTitleDropContext(String(rawTitle || '').replace(/\s+/g, ' '));
    if (opts.peel !== false) {
      for (let i = 0; i < 8; i += 1) {
        const m = t.match(FAMILY_TITLE_HEAD_RE);
        // The outermost head must quote its source; inside one, older titles lost their quotes.
        if (!m || (i === 0 && !m[1])) break;
        let rest = t.slice(m[0].length);
        const q = m[1] ? rest.indexOf('"') : -1;
        // THEO's quote closes before "(Session X of its…" / "(from its…" (or what the PC's cut left of it) or at the
        // title's end; a quote the cut fell inside never closes. A closed quote followed by anything else is a typed
        // title that quotes something ('Build #1 from "scratch" please'): left as typed.
        if (q >= 0 && !familyTitleQuoteEndsHead(rest.slice(q + 1))) break;
        rest = q >= 0 ? rest.slice(0, q) : rest.replace(FAMILY_TITLE_WHERE_RE, '');
        const next = familyTitleDropContext(rest);
        if (!next || next === t) break;
        t = next;
      }
    }
    t = t
      .replace(/\[([^\]]*)\]\(conversation:\/\/[^)\s]*\)?/g, '$1')
      .replace(/\(conversation:\/\/[^)\s]*\)?/g, ' ')
      // A link the PC's cut fell inside: "… scoping(conversa…".
      .replace(/\s*\(con[\w:/.-]*…$/, '')
      .replace(/[[\]"]/g, '')
      .replace(/^Plan: /, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max - 1);
    const sp = cut.lastIndexOf(' ');
    return `${(sp >= Math.floor(max / 2) ? cut.slice(0, sp) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
  }

  // A new session's name from its prompt, by the PC's rules (theo-hub data.js cleanSessionTitleText, one clean title):
  // the typed words, THEO's Context lines dropped wherever they sit, a session link kept as its words, a Context-only
  // prompt named after the link, the send's "[Repo: …]" / "[File: …]" mention lines dropped last, as whole lines
  // spelled as the send writes them (a prompt with nothing else named after them), one 120-character cut. The draft row
  // and tab then carry the very name the PC gives the session, so nothing flips when its real row arrives (check #116
  // compares this with the PC's own cleaner). Every pattern is linear (bounded classes, a 64 K read; no space class
  // before the mention words, which would overlap theirs; no U+2028 / U+2029 in the edges, which `^` and `$` take for
  // line breaks: a run of them went quadratic).
  const SESSION_TITLE_MAX = 120;
  const SESSION_TITLE_SCAN_MAX = 65536;
  const SESSION_TITLE_CONTEXT_LINE_RE = /^[ \t]*Context:[ \t]*\[([^[\]\r\n]{0,400})\]\(conversation:\/\/[^)\s]{0,200}\)[ \t]*/gim;
  const SESSION_TITLE_LINK_RE = /\[([^[\]\r\n]{0,400})\]\(conversation:\/\/[^)\s]{0,200}\)/gi;
  const SESSION_TITLE_BARE_LINK_RE = /\(conversation:\/\/[^)\s]{0,200}\)?/gi;
  const SESSION_TITLE_MENTION_LINE_RE = /^[^\S\r\n\u2028\u2029]*\[(?:Repo|File):([^[\]\r\n\u2028\u2029]{1,2000})\][^\S\r\n\u2028\u2029]*$/gm;
  const SESSION_TITLE_WRAPPER_TAGS = [
    'local-command-caveat',
    'system-reminder',
    'task-notification',
    'agent-message',
    'command-name',
    'command-message',
    'command-args',
    'local-command-stdout',
    'ide_opened_file',
    'ide_selection'
  ];
  function stripSessionTitleTagBlocks(text, tag) {
    const open = `<${tag}`;
    const close = `</${tag}>`;
    let out = '';
    let from = 0;
    let at = text.indexOf(open);
    while (at >= 0) {
      const next = text[at + open.length];
      if (next !== '>' && next !== ' ' && next !== '\t' && next !== '\n' && next !== '\r') {
        at = text.indexOf(open, at + open.length);
        continue;
      }
      const end = text.indexOf(close, at + open.length);
      if (end < 0) break;
      out += `${text.slice(from, at)} `;
      from = end + close.length;
      at = text.indexOf(open, from);
    }
    return from === 0 ? text : out + text.slice(from);
  }

  const SESSION_TITLE_REDACT_MAX = 4096;
  const SESSION_TITLE_SAFE_NAME = 'New request';
  // A password can be any words at all, so nothing about its value is trusted: from the word "password" on, a name keeps
  // only what is known to be ordinary wording ("password reset email", "password is broken on the login page"). Anything
  // else after it goes to the end ("password: correct horse battery", "password swordfish", "password for staging x").
  // One thing cannot be told apart: a value with only a space before it that starts like such wording ("password reset me").
  // It can stay in a name on the owner's own devices; it is never sent (SESSION_TITLE_SENSITIVE_RE).
  const SESSION_TITLE_PASSWORD_RE = new RegExp(
    '(^|[^\\p{L}\\p{N}])(?:[\\p{L}\\p{N}_.-]{0,40}?(?:pass ?words?|pass ?phrases?|pass ?codes?|passw[o0]rd|p[a@4][s5$]{2}w[o0]rd|passwd|' +
      'passwort|pswd|pword|pwd|mot de passe|contraseña|senha|secrets?|credentials?|creds)' +
      '(?:(?![\\p{L}\\p{N}])|[\\p{L}\\p{N}_-]{1,20}(?= ?["\']? ?[:=：]))' +
      '|(?:[\\p{L}\\p{N}_.-]{0,40}[_.-])?(?:pass|pw|pin|otp|cvv|cvc)(?= ?["\']? ?[:=：]| (?:is|code)(?![\\p{L}\\p{N}])| \\d))' +
      '|()(?:пароль|كلمة السر|كلمة المرور|密码|密碼|パスワード|비밀번호)',
    'giu'
  );
  const SESSION_TITLE_PASSWORD_PROSE_RE = new RegExp(
    '^(?:[/.\\\\](?=[\\p{L}_-])|(?:重置|页面|管理|找回|修改|输入框|验证|策略|错误)|[- ]?(?:' +
      'resets?|resetting|fields?|managers?|management|forms?|inputs?|pages?|screens?|polic(?:y|ies)|prompts?|box|changes?|validation|recovery|' +
      'rotation|rules?|hash(?:es|ing)?|strength|generators?|dialogs?|errors?|checks?|updates?|login|protection|protected|toggle|visibility|autofill|' +
      'requirements|length|expiry|expiration|emails?|flow|settings|storage|store|scanning|scanner|vault|handling|redaction|labels?|tests?|hints?|' +
      'button|icon|links?|sync|sharing|encryption|creation|feature|bug|issues?|problems?|fails?|' +
      'oublié|perdu|expiré|invalide|ne fonctionne pas|لا تعمل|' +
      '(?:(?:is|was|are|were|gets?|keeps?) )?(?:broken|wrong|missing|invalid|incorrect|expired|required|empty|rejected|ignored|lost|forgotten|leaked|' +
      'exposed|visible|shown|hidden|stored|hashed|saved|sent|blocked|locked|not (?:working|saved|accepted|sent|stored|shown|updated|required|found))' +
      '(?=$|[.,;!?]| (?:on|in|when|after|at|and|or|but|by|if|because|during|again)(?![\\p{L}\\p{N}]))|' +
      "(?:doesn['’]?t|does not|won['’]?t|can['’]?t|cannot) (?:work|save|update|match|reset)" +
      ')(?![\\p{L}\\p{N}]))',
    'iu'
  );
  // The value named first: "hunter2 is my password", "use swordfish as the admin password".
  const SESSION_TITLE_PASSWORD_BEFORE_RE =
    /(?:^| )(\S{1,200}) (?:is|was|as|est|=) (?:(?:my|the|our|your|his|her|their|a|an|new|old|default|current|admin|root|user|login|staging|test|mon|le) ){0,3}$/iu;
  // Words left hanging where the rest was cut off.
  const SESSION_TITLE_DANGLING_RE =
    /(?:^|\s)(?:my|the|our|your|his|her|their|a|an|this|that|with|using|use|via|by|and|or|is|are|as|new|old|admin|root|user|username|for|to|set|enter|type|le|mon|avec)$/i;
  const SESSION_TITLE_LOOSE_END_RE = /[\s,;:("'“[=?&-]+$/;
  // A cookie header holds any number of values to the end of its line, ordinary words among them: all of it goes.
  const SESSION_TITLE_COOKIE_RE = /(^|[^\p{L}\p{N}])[\p{L}\p{N}_.-]{0,40}?cookies?["']?(?: ?[:=：]|(?: (?:is|are|was|were))? [^\s=;]{1,200}=)/iu;
  // Tokens and keys. A value that looks like one is taken out alone ("token abc123"). A plain word there may be the value
  // as well ("api key is sunflower"), so it ends the name, unless it is known to be ordinary wording ("token: refresh fails").
  const SESSION_TITLE_SECRET_NAMES =
    '(?:api|access|private|account|auth|encryption|signing|security)[ _-]?(?:key|token)|token|bearer|authorization|cookie';
  const SESSION_TITLE_KEY_RE = new RegExp(
    `(^|[^\\p{L}\\p{N}])([\\p{L}\\p{N}_.-]{0,40}?(?:${SESSION_TITLE_SECRET_NAMES})s?)((?![\\p{L}\\p{N}])|[\\p{L}\\p{N}_-]{1,20}(?=["']? ?[:=：]))`,
    'giu'
  );
  const SESSION_TITLE_KEY_PROSE_RE =
    /^(?:refresh(?:es|ed|ing)?|rotation|rotat(?:es|ed|ing)|renewal|expiry|expiration|expires?|expired|validation|exchange|revocation|revoked|handling|storage|support|usage|management|manager|errors?|fail(?:s|ed|ures?)?|pages?|settings|forms?|fields?|inputs?|labels?|headers?|flow|scheme|format|auth|authentication|authorization|tokens?|jwts?|limits?|counts?|permissions?|scopes?|polic(?:y|ies)|leaks?|tests?|missing|invalid|empty|lost|broken|wrong|ignored|rejected|required|needs|should|must|for|in|on|to|from|and|or|when|after|before|with|without|per|by|via|not (?:working|saved|accepted|sent|valid|found|refreshed|used|required))(?![\p{L}\p{N}:=])/iu;
  const SESSION_TITLE_KEY_STATE_RE =
    /^(?:missing|invalid|expired|empty|broken|wrong|ignored|rejected|required|revoked|refreshed|rotated|lost|sent|saved|stored|cached|shown|hidden|visible|exposed|leaked|used|needed|deprecated|blocked|optional|not (?:working|saved|accepted|sent|valid|found|refreshed|used|required)|too (?:long|short|big|old))(?=$|[.,;!?]| (?:on|in|when|after|before|at|and|or|but|by|if|because|during|again|for|from)(?![\p{L}\p{N}]))/iu;

  // Words that read as ordinary, by their look alone.
  const sessionTitlePlainWord = (v) => v.length < 24 && /^(?:[A-Z]{2,5}|[A-Za-z]?[a-z]*(?:-[a-z]+){0,3})[.!?)]?$/.test(v);
  // A value may still follow the ordinary wording: "password for staging is x", "token: refresh a1b2".
  const sessionTitleHidesValue = (after) =>
    /[:=：“«]| ["']| (?:is|was|est) (?!(?:not|broken|wrong|missing|invalid|slow|empty|required|ignored|lost)\b)/i.test(after) ||
    /\p{L}\d|\d\p{L}|[!@#$%^&*]\S/u.test(after);
  // Where a value named first starts ("sunflower is my password"), or -1.
  function sessionTitleValueBefore(line, start) {
    const before = line.slice(Math.max(0, start - 260), start).match(SESSION_TITLE_PASSWORD_BEFORE_RE);
    if (!before || /^(?:what|this|that|it|which|where|here|there|how|who|why|ce|c'est)$/i.test(before[1])) return -1;
    return start - before[0].trimStart().length;
  }

  // From where on nothing of the line may be kept: the first password, cookie header or plainly worded key; -1 for none.
  function sessionTitleCutAt(line) {
    const found = [];
    const cookie = line.match(SESSION_TITLE_COOKIE_RE);
    if (cookie) found.push(cookie.index + cookie[1].length);
    for (const m of line.matchAll(SESSION_TITLE_PASSWORD_RE)) {
      const start = m.index + (m[1] || '').length;
      const before = sessionTitleValueBefore(line, start);
      if (before >= 0) { found.push(before); break; }
      const rest = line.slice(m.index + m[0].length);
      if (/^[\s.,;:!?)\]"'’”-]*$/.test(rest)) continue;
      const prose = rest.match(SESSION_TITLE_PASSWORD_PROSE_RE);
      if (!prose || sessionTitleHidesValue(rest.slice(prose[0].length, prose[0].length + 120))) { found.push(start); break; }
    }
    let headerValueAt = -1;
    for (const m of line.matchAll(SESSION_TITLE_KEY_RE)) {
      // "tokenizer: fast mode" is another word; "tokenValue: x" and "token_2: x" are not.
      if (/^[a-z]/.test(m[3])) continue;
      const start = m.index + m[1].length;
      if (start === headerValueAt) continue;
      const before = sessionTitleValueBefore(line, start);
      if (before >= 0) { found.push(before); break; }
      let rest = line.slice(m.index + m[0].length);
      // "the token for staging is x"
      const hop = rest.match(/^ (?:for|in|on|to|from|of)(?: [^\s:=：]+){1,4}?(?= ?[:=：]| (?:is|was) )/i);
      if (hop) rest = rest.slice(hop[0].length);
      const sep = (rest.match(/^["']?(?: ?(?:=>|->|→|:=|==?|::?|：) ?| (?:is|was|are|est|هي)(?: ?[:=：] ?| )| [-–—] | ?\(| )/i) || [''])[0];
      rest = rest.slice(sep.length);
      if (!sep || /^[\s.,;:!?)\]"'’”-]*$/.test(rest)) continue;
      const spoken = /\p{L}/u.test(sep);
      const bare = sep === ' ';
      const bearer = /bearer$/i.test(m[2]);
      // "token bucket", "cookie banner", "authorization flow": without a sign between them these are just words.
      if (bare && !bearer && !/(?:keys?|(?:api|access|private|account|auth|encryption|signing|security)[ _-]?tokens?)$/i.test(m[2])) continue;
      // Colours and sizes, not credentials.
      if (/^tokens$/i.test(m[2]) && /(?:^|\s)design $/i.test(line.slice(Math.max(0, start - 8), start))) continue;
      // "Authorization: Bearer x": one unbroken value, taken out with its header below.
      if (/^authorization$/i.test(m[2]) && /^(?:bearer|basic) [A-Za-z0-9._~+/=-]{3,}(?![^\s,;.!?)])/i.test(rest)) {
        headerValueAt = line.length - rest.length;
        continue;
      }
      const prose = /=/.test(sep) || (/authorization$/i.test(m[2]) && !spoken && !bare) ? null : rest.match(spoken ? SESSION_TITLE_KEY_STATE_RE : SESSION_TITLE_KEY_PROSE_RE);
      if (prose && !sessionTitleHidesValue(rest.slice(prose[0].length, prose[0].length + 120))) continue;
      const value = rest.match(/^[^\s,;]*/)[0];
      const taken = !hop && !/[-–—→(]| .+[:=：]/.test(sep) && !sessionTitlePlainWord(value) && /^[A-Za-z0-9]/.test(value) &&
        (!bare || (bearer ? /^[A-Za-z0-9._~+/=-]{3,}$/.test(value) : value.length >= 6 && /\d/.test(value) && /[A-Za-z]/.test(value)));
      if (!taken) { found.push(start); break; }
    }
    return found.length ? Math.min(...found) : -1;
  }

  const SESSION_TITLE_ASSIGNED_SECRET_RE = new RegExp(
    `(^|[^\\p{L}\\p{N}])([\\p{L}\\p{N}_.-]{0,40}?(?:${SESSION_TITLE_SECRET_NAMES})[\\p{L}\\p{N}_-]{0,20})["']?` +
      `( ?(?:=>|:=|=|:|：) ?| (?:is|was|are|est|هي) | )("[^"]{0,400}"?|'[^']{0,400}'?|[^\\s,;]{1,400})`,
    'giu'
  );
  const SESSION_TITLE_AUTH_HEADER_RE = /(^|[^A-Za-z0-9])(authorization ?[:=] ?)?(bearer|basic) ([A-Za-z0-9._~+/=-]{3,})/gi;
  // What THEO itself appends to a prompt (plan-check.js, session-delivery.js): it and all after it is not the owner's.
  const SESSION_TITLE_THEO_BLOCK_RE =
    /\[THEO (?:planning (?:[a-f0-9]{32}\]|correction\]|[a-f0-9]{0,31}…?$)|execution\] Read |completion\] Before |automated wait review\]).*$/;
  const SESSION_TITLE_KNOWN_TOKEN_RE =
    /\b(?:[spr]k[-_][A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|glpat-[A-Za-z0-9_-]{12,}|xox[a-z]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{12,}|AIza[A-Za-z0-9_-]{20,}|ya29\.[A-Za-z0-9._-]{10,}|npm_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{12,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*)?)/g;

  // The text as one line, without what THEO appended to it.
  function sessionTitleLine(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, SESSION_TITLE_REDACT_MAX)
      .replace(SESSION_TITLE_THEO_BLOCK_RE, '').trim();
  }

  function redactSessionTitleSecrets(value) {
    const line = sessionTitleLine(value);
    if (!line) return /\S/.test(String(value || '')) ? SESSION_TITLE_SAFE_NAME : '';
    const cutAt = sessionTitleCutAt(line);
    let safe = line;
    if (cutAt >= 0) {
      safe = line.slice(0, cutAt).replace(SESSION_TITLE_LOOSE_END_RE, '');
      for (let i = 0; i < 8 && safe; i += 1) {
        const next = safe.replace(SESSION_TITLE_DANGLING_RE, '').replace(SESSION_TITLE_LOOSE_END_RE, '');
        if (next === safe) break;
        safe = next;
      }
    }
    // A plain word still here after a key or "Bearer" is known wording: one that might be a value ended the line above.
    const prose = sessionTitlePlainWord;
    // "Basic" is a common word: what follows must look encoded.
    const encoded = (v) => v.length >= 12 && (/[\d=]/.test(v) || /[a-z][A-Z].*[a-z][A-Z]/.test(v));
    const out = safe
      .replace(/-----BEGIN [A-Z ]{0,40}-----.*?(?:-----END [A-Z ]{0,40}-----|$)/g, ' ')
      .replace(/data:[A-Za-z0-9.+/-]{1,80}(?:;[A-Za-z0-9=-]{1,40}){0,4};base64,[A-Za-z0-9+/=_-]*/gi, ' ')
      .replace(/([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@:]{1,200}:[^\s/@]{1,200}@/gi, '$1')
      .replace(/[?&](?:sig|signature|key|token|code|secret|auth|access_token|password)=[^&\s'"]{1,2000}/gi, '')
      .replace(SESSION_TITLE_AUTH_HEADER_RE, (m, lead, header, scheme, v) =>
        header || (/^basic$/i.test(scheme) ? encoded(v) : !prose(v)) ? `${lead} ` : m
      )
      .replace(SESSION_TITLE_ASSIGNED_SECRET_RE, (m, lead, name, sep, v) => {
        // A model's token count ("max_tokens=4096") is a setting; "token=123456" is a code.
        if (/(?:max|min|num|total|limit|context|input|output|prompt|completion)[ _-]?tokens$/i.test(name) && /^\d{1,7}$/.test(v)) return m;
        if (/=/.test(sep)) return `${lead} `;
        // "token abc123": only what cannot be a word.
        if (sep === ' ') return v.length >= 6 && /\d/.test(v) && /\p{L}/u.test(v) ? `${lead} ` : m;
        return prose(v.replace(/^["']|["']$/g, '')) || !/[A-Za-z0-9]/.test(v) ? m : `${lead} `;
      })
      .replace(SESSION_TITLE_KNOWN_TOKEN_RE, (m) => (/^[spr]k[-_][a-z_-]+$/.test(m) ? m : ' '))
      // A long run is a key or base64 when one unbroken piece of it mixes letters and digits; a slug or a path is not.
      .replace(/[A-Za-z0-9+/_=-]{24,}/g, (m) =>
        !/^THEO-OK-/.test(m) && m.split(/[-_/+=]+/).some((p) => p.length >= 24 && /\d/.test(p) && /[A-Za-z]/.test(p)) ? ' ' : m
      )
      // A path into a private folder, and sealed private text.
      .replace(/\S+/g, (tok) => (/(?:^|[\\/"'`(])private[\\/]|bhfpriv1:/i.test(tok) ? '' : tok));
    if (out === line) return line;
    const kept = out.replace(/\s+/g, ' ').replace(/ ([,;.!?])/g, '$1').replace(/([,;])[,;]+/g, '$1').trim();
    return /[\p{L}\p{N}]/u.test(kept) ? kept : SESSION_TITLE_SAFE_NAME;
  }

  function cutSessionTitle(s, maxLen = SESSION_TITLE_MAX) {
    const c = redactSessionTitleSecrets(s);
    return c.length > maxLen ? `${c.slice(0, maxLen - 1)}…` : c;
  }

  function sessionTitleFromPrompt(raw) {
    let text = String(raw || '');
    if (!text) return '';
    if (text.length > SESSION_TITLE_SCAN_MAX) text = text.slice(0, SESSION_TITLE_SCAN_MAX);
    const reqAt = text.indexOf('<USER_REQUEST>');
    const reqEnd = reqAt < 0 ? -1 : text.indexOf('</USER_REQUEST>', reqAt);
    if (reqAt >= 0 && reqEnd > reqAt) text = text.slice(reqAt + '<USER_REQUEST>'.length, reqEnd);
    for (const tag of SESSION_TITLE_WRAPPER_TAGS) text = stripSessionTitleTagBlocks(text, tag);
    text = text
      .replace(/\[Referenced Session Context\]:[\s\S]*$/i, ' ')
      .replace(/\[Attached Files saved on workstation\]:[\s\S]*$/i, ' ')
      .replace(/\[Request interrupted[^[\]]{0,200}\]/gi, ' ');
    let contextWords = '';
    text = text.replace(SESSION_TITLE_CONTEXT_LINE_RE, (_m, words) => {
      if (!contextWords) contextWords = String(words || '');
      return '';
    });
    text = text.replace(SESSION_TITLE_LINK_RE, '$1').replace(SESSION_TITLE_BARE_LINK_RE, ' ');
    const mentionWords = [];
    const dropMentionLines = (s) =>
      s.replace(SESSION_TITLE_MENTION_LINE_RE, (_m, words) => {
        if (mentionWords.length < 8) mentionWords.push(String(words || '').trim());
        return '';
      });
    let name = cutSessionTitle(dropMentionLines(text));
    if (name) {
      const again = dropMentionLines(name);
      if (again !== name) name = cutSessionTitle(again);
    }
    return (
      name ||
      cutSessionTitle(contextWords.replace(SESSION_TITLE_BARE_LINK_RE, ' ')) ||
      cutSessionTitle(mentionWords.filter(Boolean).join(', '))
    );
  }

  function hasModernTitleMeta(row) {
    return Boolean(
      row &&
        typeof row === 'object' &&
        typeof row.titleRev === 'number' &&
        Number.isFinite(row.titleRev) &&
        row.titleRev >= 0
    );
  }

  function isRowTitleLocked(row) {
    if (!row || typeof row !== 'object') return false;
    return Boolean(
      row.titleLocked === true ||
        row.titleSource === 'user' ||
        (typeof row.customTitle === 'string' && row.customTitle.trim())
    );
  }

  function cleanSafeSessionTitle(raw, fallback = 'Untitled Session') {
    const str = String(raw || '').trim();
    if (!str) return fallback;
    const cleaned = sessionTitleFromPrompt(str);
    return cleaned || fallback;
  }

  function getCanonicalSessionTitle(row, fallback = 'Untitled Session') {
    if (!row || typeof row !== 'object') return fallback;
    const hasCustom = typeof row.customTitle === 'string' && row.customTitle.trim();
    const raw = hasCustom ? row.customTitle : String(row.title || '');
    if (!raw.trim()) return fallback;
    if (isRowTitleLocked(row) || row.titleSource === 'generated') {
      const safe = cutSessionTitle(
        raw
          .replace(/\[Referenced Session Context\]:[\s\S]*$/i, ' ')
          .replace(/\[Attached Files saved on workstation\]:[\s\S]*$/i, ' ')
          .replace(SESSION_TITLE_LINK_RE, '$1')
          .replace(SESSION_TITLE_BARE_LINK_RE, ' ')
      );
      return safe || fallback;
    }
    return cleanSafeSessionTitle(raw, fallback);
  }

  function getSafeSessionAliases(row) {
    if (!row || !Array.isArray(row.titleAliases) || row.titleAliases.length === 0) return [];
    const currentKey = getCanonicalSessionTitle(row, '').toLowerCase();
    const seen = new Set(currentKey ? [currentKey] : []);
    const out = [];
    for (const raw of row.titleAliases) {
      if (out.length >= 5) break;
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const clean = cleanSafeSessionTitle(raw, '');
      if (!clean || (clean === SESSION_TITLE_SAFE_NAME && raw.trim() !== SESSION_TITLE_SAFE_NAME)) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out;
  }

  const SESSION_ACTIVITY_MAX_AGE_MS = 45000;
  const activityFirstSeenMsById = new Map();
  let activityExpiryTimer = 0;
  let activityExpiryDue = 0;

  function scheduleActivityExpiryRefresh(delayMs) {
    const wait = Math.max(80, Math.min(SESSION_ACTIVITY_MAX_AGE_MS + 250, Math.ceil(delayMs) + 60));
    // A row near expiry may render after a fresh row. Wake for the first
    // deadline across the list and recalculate the rest on that render.
    const due = Date.now() + wait;
    if (activityExpiryTimer && activityExpiryDue <= due) return;
    if (activityExpiryTimer) clearTimeout(activityExpiryTimer);
    activityExpiryDue = due;
    activityExpiryTimer = setTimeout(() => {
      activityExpiryTimer = 0;
      activityExpiryDue = 0;
      renderIdeSidebar();
      S.renderSessionsView?.();
      if (S.prefs?.activeTab === 'chat') S.renderChatView?.(false);
    }, wait);
  }

  function normalizeActivityEvidenceMs(val) {
    const n = Number(val || 0);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return n < 1e11 ? n * 1000 : n;
  }

  function isRowHostKnownOffline(row) {
    const devId = String(row?.deviceId || '').trim();
    if (!devId) return false;
    const mapped = S.fleetDevicesMap?.get?.(devId);
    if (mapped && mapped.online === false) return true;
    const listed = Array.isArray(S.appState?.devices)
      ? S.appState.devices.find((d) => d && d.id === devId)
      : null;
    return Boolean(listed && listed.online === false);
  }

  function classifyAllowlistedToolActivity(rawTool) {
    const raw = String(rawTool || '').trim().toLowerCase();
    if (!raw) return '';
    if (
      raw.includes('browser') ||
      raw.includes('claude-in-chrome') ||
      raw.includes('playwright') ||
      raw.includes('devtools')
    ) {
      return 'Checking browser';
    }
    const leaf = raw.split(/[:./]/).pop() || raw;
    if (/^(?:ask_question|askuserquestion)$/.test(leaf)) return 'Needs your answer';
    if (/^(?:read_file|read|view_file|view_file_outline|view_code_item|cat|notebookread)$/.test(leaf)) {
      return 'Reading files';
    }
    if (/^(?:grep|grep_search|ripgrep|glob|find_by_name|list_dir|ls|file_search|codebase_search)$/.test(leaf)) {
      return 'Searching files';
    }
    if (
      /^(?:edit_file|edit|multi_edit|write_file|write|write_to_file|replace_file_content|multi_replace_file_content|notebookedit|apply_patch)$/.test(
        leaf
      )
    ) {
      return 'Editing files';
    }
    if (/^(?:search_web|websearch|webfetch|read_url_content|fetch)$/.test(leaf)) {
      return 'Searching web';
    }
    if (/^(?:task|agent|invoke_subagent|define_subagent|manage_subagents|send_message|swarm|run_workflow)$/.test(leaf)) {
      return 'Coordinating agents';
    }
    if (/^(?:todowrite|todoread|update_steps|taskcreate|taskupdate|enterplanmode|exitplanmode)$/.test(leaf)) {
      return 'Updating plan';
    }
    if (/^(?:bash|run_command|shell|exec_command|execute_command|write_stdin|manage_task)$/.test(leaf)) {
      return 'Running command';
    }
    return 'Using tool';
  }

  function classifyAllowlistedStatusActivity(rawLabel) {
    const lbl = String(rawLabel || '').trim();
    if (!lbl) return '';
    if (/^testing\b/i.test(lbl)) return 'Running tests';
    if (/^building\b/i.test(lbl)) return 'Building project';
    if (/^deploying\b/i.test(lbl)) return 'Deploying changes';
    if (/^browser\b/i.test(lbl)) return 'Checking browser';
    if (/^reading\b/i.test(lbl)) return 'Reading files';
    if (/^(?:editing|writing)\b/i.test(lbl)) return 'Editing files';
    if (/^searching\b/i.test(lbl)) return 'Searching files';
    if (/^running\b/i.test(lbl)) return 'Running command';
    if (/^retry/i.test(lbl)) return 'Retrying';
    return '';
  }

  function extractLiveActiveToolName(live) {
    if (!live || typeof live !== 'object') return '';
    if (typeof live.activeTool === 'string' && live.activeTool.trim()) return live.activeTool;
    const steps = Array.isArray(live.toolSteps) ? live.toolSteps : [];
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      const s = steps[i];
      if (!s || typeof s !== 'object') continue;
      const done = Boolean(s.done || s.completed || s.status === 'done' || s.status === 'completed' || s.state === 'done');
      if (!done || (i === steps.length - 1 && (s.status === 'running' || s.state === 'running'))) {
        const nm = s.name || s.toolName || s.tool || '';
        if (typeof nm === 'string' && nm.trim()) return nm;
      }
    }
    return '';
  }

  function deriveSessionActivity(row, nowMs = Date.now()) {
    const empty = { text: '', kind: '', expiresAt: 0 };
    if (!row || typeof row !== 'object' || row.archived || row.draft || row.id === '__new__') {
      if (row?.id) activityFirstSeenMsById.delete(row.id);
      return empty;
    }
    if (S.isSurfaceOffline?.() || isRowHostKnownOffline(row)) {
      activityFirstSeenMsById.delete(row.id);
      return empty;
    }
    const dlv = S.deliverySummary?.(row.id);
    if (dlv?.stage === 'attention') return { text: 'Prompt not sent', kind: 'attention', expiresAt: 0 };
    if (dlv?.stage === 'saved') return { text: 'Queued to send', kind: 'waiting', expiresAt: 0 };

    const live = S.liveStreamsByThreadId?.get?.(row.id) || null;
    const liveSt = String(live?.status || '').toLowerCase();
    const st = String(row.status || '').toLowerCase();
    const lbl = String(row.statusLabel || '').trim().toLowerCase();
    const heldForInput =
      (liveSt === 'working' && Number(live?.pendingPermissionCount || 0) > 0) ||
      st === 'waiting' ||
      st === 'needs_input' ||
      getSessionPendingQuestionCount(row) > 0;
    if (heldForInput) {
      activityFirstSeenMsById.delete(row.id);
      return { text: 'Needs your answer', kind: 'waiting', expiresAt: 0 };
    }
    if (isLimitPausedRow(row)) {
      activityFirstSeenMsById.delete(row.id);
      return { text: 'Paused on quota limit', kind: 'waiting', expiresAt: 0 };
    }
    if (st === 'failed' || st === 'error' || lbl === 'failed' || lbl === 'error' || (['failed', 'error'].includes(liveSt) && st !== 'working')) {
      activityFirstSeenMsById.delete(row.id);
      return { text: 'Failed', kind: 'error', expiresAt: 0 };
    }
    if (lbl === 'stopped' || st === 'stopped' || st === 'cancelled' || stoppedSessionsById.has(row.id)) {
      activityFirstSeenMsById.delete(row.id);
      return { text: 'Stopped', kind: 'idle', expiresAt: 0 };
    }
    const bgInfo = getSessionRunningBgInfo(row);
    const liveTerminal = Boolean(liveSt && ['done', 'completed', 'failed', 'error', 'cancelled', 'stopped'].includes(liveSt));
    const isWorking =
      !liveTerminal &&
      (st === 'working' || row.dot === 'running' || liveSt === 'working' || Boolean(bgInfo));
    if (!isWorking) {
      activityFirstSeenMsById.delete(row.id);
      if (hasUnresolvedCutOff(row)) return { text: 'Interrupted', kind: 'attention', expiresAt: 0 };
      return empty;
    }

    const liveMs = liveSt === 'working' ? Math.max(normalizeActivityEvidenceMs(live?.receivedAt), normalizeActivityEvidenceMs(live?.updatedAt)) : 0;
    const bgList = Array.isArray(row.bgTasks) ? row.bgTasks : row.bgTask ? [row.bgTask] : [];
    let bgMs = 0;
    for (const t of bgList) {
      if (t && t.state === 'running') {
        bgMs = Math.max(bgMs, normalizeActivityEvidenceMs(t.updatedAt || t.lastOutputAt || t.startedAt));
      }
    }
    const rowMs = Math.max(
      normalizeActivityEvidenceMs(row.activityUpdatedAt),
      normalizeActivityEvidenceMs(row.updatedAt),
      normalizeActivityEvidenceMs(row.lastWorkedAt),
      normalizeActivityEvidenceMs(row.at)
    );
    let evidenceMs = Math.max(liveMs, bgMs, rowMs);
    if (!evidenceMs) {
      if (!activityFirstSeenMsById.has(row.id)) activityFirstSeenMsById.set(row.id, nowMs);
      evidenceMs = activityFirstSeenMsById.get(row.id);
    } else {
      activityFirstSeenMsById.set(row.id, evidenceMs);
    }
    const expiresAt = evidenceMs + SESSION_ACTIVITY_MAX_AGE_MS;
    if (nowMs >= expiresAt) {
      return empty;
    }
    scheduleActivityExpiryRefresh(expiresAt - nowMs);

    const toolName = (liveSt === 'working' && extractLiveActiveToolName(live)) || (st === 'working' && row.activeTool) || '';
    const toolCat = classifyAllowlistedToolActivity(toolName);
    if (toolCat) {
      return { text: toolCat, kind: toolCat === 'Needs your answer' ? 'waiting' : 'working', expiresAt };
    }
    if (bgInfo) {
      const bgText =
        bgInfo.leadKind === 'subagent'
          ? 'Running subagent'
          : bgInfo.leadKind === 'timer' || bgInfo.leadKind === 'cron'
            ? 'Waiting on timer'
            : 'Running background task';
      return { text: bgText, kind: 'working', expiresAt };
    }
    const statusCat = classifyAllowlistedStatusActivity(row.statusLabel);
    if (statusCat) {
      return { text: statusCat, kind: 'working', expiresAt };
    }
    if (live && liveSt === 'working') {
      if (Array.isArray(live.stepsChecklist) && live.stepsChecklist.some((s) => s && s.status === 'in_progress')) {
        return { text: 'Working through plan', kind: 'working', expiresAt };
      }
      if (
        (typeof live.textDelta === 'string' && live.textDelta.trim()) ||
        (typeof live.fullText === 'string' && live.fullText.trim())
      ) {
        return { text: 'Writing reply', kind: 'working', expiresAt };
      }
      if (
        (typeof live.thinkingDelta === 'string' && live.thinkingDelta.trim()) ||
        (typeof live.fullThinking === 'string' && live.fullThinking.trim())
      ) {
        return { text: 'Thinking', kind: 'working', expiresAt };
      }
    }
    return { text: 'Working', kind: 'working', expiresAt };
  }

  function buildSessionAccessibleLabel(row, provKey, actInfo, ageStr) {
    const title = getCanonicalSessionTitle(row);
    const prov = S.providerLabel?.(provKey) || provKey || '';
    const locked = isRowTitleLocked(row) ? 'Title locked' : '';
    const act = actInfo?.text || (row?.unread ? 'Unread' : '');
    const folder = row?.folder ? cleanSafeSessionTitle(row.folder, '') : '';
    return [title, prov, locked, act, folder, ageStr].filter(Boolean).join(', ');
  }

  function isCompactRowsEnabled() {
    return Boolean(S.prefs?.compactSessionRows);
  }

  function syncCompactSidebarButton() {
    const on = isCompactRowsEnabled();
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('compact-session-rows', on);
    }
    const searchBox = S.$('ide-sidebar-search')?.closest('.ide-search-wrap');
    let btn = S.$('ide-compact-rows-btn');
    if (!btn && searchBox) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'ide-compact-rows-btn';
      btn.className = 'ide-link-pill ide-compact-rows-chip';
      btn.dataset.toggleCompactRows = '1';
      S.domPatch.setHtml(btn, `${S.UI_ICONS.compactRows || ''}<span class="ide-compact-rows-label">Compact</span>`);
      searchBox.append(btn);
    }
    if (btn) {
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      const tip = on ? 'Compact rows on: one-line sessions' : 'Compact rows: one-line session list';
      btn.dataset.microTip = tip;
      btn.setAttribute('aria-label', 'Compact session rows');
    }
  }

  function toggleCompactSessionRows(forceVal) {
    const next = typeof forceVal === 'boolean' ? forceVal : !isCompactRowsEnabled();
    S.prefs.compactSessionRows = next;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('compact-session-rows', next);
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    renderIdeSidebar();
    S.renderSessionsView?.();
    if (S.prefs.activeTab === 'chat') S.renderChatView?.();
    S.showToast?.(next ? 'Compact session rows enabled' : 'Expanded session rows');
    return next;
  }

  function renderTitleLockMenuItemHtml(row, isPhoneSheet = false) {
    if (!row || !row.id || row.id === '__new__' || row.draft) return '';
    const id = S.esc(row.id);
    const role = isPhoneSheet ? '' : 'role="menuitem"';
    const locked = isRowTitleLocked(row);
    const modern = hasModernTitleMeta(row);
    if (locked) {
      const dis = !modern ? ' disabled aria-disabled="true"' : '';
      const label = modern ? 'Resume automatic naming' : 'Resume automatic naming (updated Hub required)';
      return `<button type="button" class="ctx-menu-item" ${role} data-sess-title-act="resume" data-id="${id}"${dis}>
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.unlock || S.UI_ICONS.sparkles || S.UI_ICONS.pencil}</span><span>${label}</span></span>
      </button>`;
    }
    return `<button type="button" class="ctx-menu-item" ${role} data-sess-title-act="lock" data-id="${id}">
      <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.lock || S.UI_ICONS.pin}</span><span>Lock title</span></span>
    </button>`;
  }

  function clearPendingTitleOverrideFields(id) {
    const rec = pendingRowOverrides.get(id);
    if (!rec) return;
    delete rec.title;
    delete rec.titleLocked;
    delete rec.titleSource;
    delete rec.titleBaseRev;
    delete rec.titleLockBaseRev;
    const keys = Object.keys(rec).filter((k) => k !== 'at');
    if (keys.length === 0) pendingRowOverrides.delete(id);
  }

  async function commitSessionRename(sessionId, rawName, opts = {}) {
    const id = S.cleanTargetThreadId ? S.cleanTargetThreadId(sessionId) : String(sessionId || '').trim();
    if (!id || id === '__new__' || S.isPinLocked?.()) return false;
    useHistoryRow(id);
    const clean = cutSessionTitle(String(rawName || '').replace(/\s+/g, ' ').trim());
    if (!clean) return false;
    const row = (S.appState?.rows || []).find((r) => r && r.id === id) || null;
    const baseRev = hasModernTitleMeta(row) ? row.titleRev : null;
    if (row) {
      row.title = clean;
      delete row.customTitle;
      if (baseRev !== null) {
        row.titleLocked = true;
        row.titleSource = 'user';
      }
      noteRowOverride(id, {
        title: clean,
        ...(baseRev !== null
          ? { titleLocked: true, titleSource: 'user', titleBaseRev: baseRev }
          : { titleBaseRev: null })
      });
      const rec = pendingRowOverrides.get(id);
      if (rec) delete rec.titleLockBaseRev;
      S.persistCache();
    }
    if (S.threadsCache?.[id]) {
      S.threadsCache[id].title = clean;
    }
    renderIdeSidebar();
    syncAndRenderEditorTabs();
    S.renderSessionsView?.();
    if (S.prefs.selectedThreadId === id) S.renderChatView?.();
    S.showToast?.(opts.toastText || `Renamed to "${clean}"`);
    try {
      const res = await S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'rename',
        subAction: 'rename',
        id,
        name: clean,
        provider: row?.provider || 'antigravity',
        targetDeviceId: row?.deviceId || ''
      });
      if (res && res.ok === false) {
        clearPendingTitleOverrideFields(id);
        await S.syncData?.({ force: true })?.catch?.(() => {});
        S.showToast?.(res.error || 'Could not update session title');
        return false;
      }
      S.syncData?.({ force: true })?.catch?.(() => {});
      return true;
    } catch {
      return false;
    }
  }

  async function lockSessionTitle(sessionId) {
    const id = S.cleanTargetThreadId ? S.cleanTargetThreadId(sessionId) : String(sessionId || '').trim();
    if (!id || id === '__new__' || S.isPinLocked?.()) return false;
    useHistoryRow(id);
    const row = (S.appState?.rows || []).find((r) => r && r.id === id);
    if (!row) return false;
    const curTitle = getCanonicalSessionTitle(row, 'Untitled Session');
    return commitSessionRename(id, curTitle, { toastText: 'Title locked across devices' });
  }

  // Read the same direct reply envelope for the HTTP and WebSocket paths.
  // A queue acknowledgement does not mean the PC has applied the edit.
  async function dispatchTitleAction(cmd) {
    const res = await S.dispatchRemoteCommand({ ...cmd, liveOnly: true });
    if (!res?.ok) return res || { ok: false };
    const { answered, reply } = S.readDirectPcReply(res);
    if (!answered || reply.ok !== true) {
      return { ok: false, error: reply.error || 'Connect to the PC and refresh the session list.' };
    }
    return reply;
  }

  async function resumeSessionAutoTitle(sessionId) {
    const id = S.cleanTargetThreadId ? S.cleanTargetThreadId(sessionId) : String(sessionId || '').trim();
    if (!id || id === '__new__' || S.isPinLocked?.()) return false;
    useHistoryRow(id);
    const row = (S.appState?.rows || []).find((r) => r && r.id === id);
    if (!row) return false;
    if (!hasModernTitleMeta(row)) {
      S.showToast?.('Requires updated THEO Hub');
      return false;
    }
    const baseRev = row.titleRev;
    row.titleLocked = false;
    if (row.titleSource === 'user') row.titleSource = 'prompt';
    delete row.customTitle;
    clearPendingTitleOverrideFields(id);
    noteRowOverride(id, {
      titleLocked: false,
      titleSource: row.titleSource || 'prompt',
      titleLockBaseRev: baseRev
    });
    S.persistCache();
    renderIdeSidebar();
    syncAndRenderEditorTabs();
    S.renderSessionsView?.();
    if (S.prefs.selectedThreadId === id) S.renderChatView?.();
    try {
      const res = await dispatchTitleAction({
        type: 'sessionAction',
        action: 'titleResume',
        subAction: 'titleResume',
        id,
        rev: baseRev,
        provider: row.provider || 'antigravity',
        targetDeviceId: row.deviceId || ''
      });
      if (res && res.ok === false) {
        clearPendingTitleOverrideFields(id);
        await S.syncData?.({ force: true })?.catch?.(() => {});
        S.showToast?.(res.error || 'Title changed before unlock completed');
        return false;
      }
      S.showToast?.('Resumed automatic naming');
      await S.syncData?.({ force: true })?.catch?.(() => {});
      return true;
    } catch {
      clearPendingTitleOverrideFields(id);
      return false;
    }
  }

  function openSessionRenameDialog(sessionId, openerEl = null) {
    const id = S.cleanTargetThreadId ? S.cleanTargetThreadId(sessionId) : String(sessionId || '').trim();
    if (!id || id === '__new__' || S.isPinLocked?.()) return false;
    useHistoryRow(id);
    const row = (S.appState?.rows || []).find((r) => r && r.id === id);
    if (!row) return false;
    const prevFocus = openerEl || document.activeElement;
    let dlg = S.$('session-rename-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'session-rename-dialog';
      dlg.className = 'phone-sheet title-action-dialog';
      dlg.setAttribute('aria-labelledby', 'session-rename-dialog-title');
      document.body.append(dlg);
    }
    const curTitle = getCanonicalSessionTitle(row, '');
    dlg.innerHTML = `
      <form method="dialog" class="title-dialog-form" data-rename-form="1">
        <header class="title-dialog-head">
          <h2 id="session-rename-dialog-title">Rename session</h2>
          <button type="button" class="title-dialog-close" data-rename-cancel="1" aria-label="Cancel rename">Cancel</button>
        </header>
        <div class="title-dialog-body">
          <label class="title-dialog-lbl" for="session-rename-input">Session title (locks across devices)</label>
          <input type="text" id="session-rename-input" class="title-dialog-input" maxlength="${SESSION_TITLE_MAX}" autocomplete="off" spellcheck="false" value="${S.esc(curTitle)}" />
        </div>
        <footer class="title-dialog-foot">
          <button type="button" class="ide-link-pill" data-rename-cancel="1">Cancel</button>
          <button type="submit" class="ide-link-pill active" id="session-rename-save">Save title</button>
        </footer>
      </form>
    `;
    const input = dlg.querySelector('#session-rename-input');
    const closeDlg = () => {
      if (dlg.open) dlg.close();
      dlg.remove();
      if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
        prevFocus.focus({ preventScroll: true });
      }
    };
    dlg.querySelectorAll('[data-rename-cancel]').forEach((b) => {
      b.onclick = (ev) => {
        ev.preventDefault();
        closeDlg();
      };
    });
    dlg.querySelector('[data-rename-form]').onsubmit = async (ev) => {
      ev.preventDefault();
      const val = String(input?.value || '').replace(/\s+/g, ' ').trim();
      closeDlg();
      if (val && val !== curTitle) {
        await commitSessionRename(id, val);
      }
    };
    dlg.oncancel = (ev) => {
      ev.preventDefault();
      closeDlg();
    };
    if (!dlg.open) dlg.showModal();
    input?.focus();
    input?.select();
    return true;
  }

  let lastTitleUndoBatch = null;
  function getLastTitleUndoBatch() {
    return lastTitleUndoBatch;
  }

  function collectAllKnownSessionRows() {
    const base = Array.isArray(S.appState?.rows) ? S.appState.rows.slice() : [];
    const seen = new Set(base.map((r) => r && r.id).filter(Boolean));
    for (const view of historyViews.values()) {
      if (!view?.rows) continue;
      for (const r of view.rows.values()) {
        if (r?.id && !seen.has(r.id)) {
          seen.add(r.id);
          base.push(r);
        }
      }
    }
    return base.filter((r) => r && r.id && !r.draft && r.id !== '__new__' && !String(r.id).startsWith('draft-'));
  }

  function getTitleUpgradeScope(preferredHostId = '') {
    const rows = collectAllKnownSessionRows();
    const fallbackHost = String(S.appState?.device?.id || '').trim();
    const filterHost =
      preferredHostId ||
      (S.prefs?.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all' ? S.prefs.selectedDeviceFilter : '');
    const hostMap = new Map();
    for (const r of rows) {
      const hid = String(r.deviceId || fallbackHost || '__default__').trim();
      if (!hostMap.has(hid)) {
        const dev = S.fleetDevicesMap?.get?.(hid);
        hostMap.set(hid, {
          hostId: hid === '__default__' ? '' : hid,
          key: hid,
          label: r.deviceName || dev?.name || (hid === '__default__' ? 'This host' : hid),
          modern: false,
          rows: []
        });
      }
      const entry = hostMap.get(hid);
      entry.rows.push(r);
      if (hasModernTitleMeta(r)) entry.modern = true;
    }
    const isEligiblePreviewRow = (r) =>
      hasModernTitleMeta(r) &&
      !isRowTitleLocked(r) &&
      r.titleSource !== 'generated' &&
      r.status !== 'working' &&
      r.status !== 'waiting';
    const modernHosts = [...hostMap.values()].filter((h) => h.modern);
    const chosen =
      (filterHost && hostMap.get(filterHost)) ||
      modernHosts.find((h) => h.rows.some(isEligiblePreviewRow)) ||
      modernHosts[0] ||
      [...hostMap.values()][0] ||
      null;
    if (!chosen || !chosen.modern) {
      return {
        supported: false,
        modernHosts,
        hostId: chosen?.hostId || '',
        hostKey: chosen?.key || '',
        hostLabel: chosen?.label || '',
        candidates: []
      };
    }
    const eligible = chosen.rows
      .filter(isEligiblePreviewRow)
      .sort((a, b) => (Boolean(b.archived) - Boolean(a.archived)) || (getRowLastWorkedMs(b) - getRowLastWorkedMs(a)))
      .slice(0, 20);
    return {
      supported: true,
      modernHosts,
      hostId: chosen.hostId,
      hostKey: chosen.key,
      hostLabel: chosen.label,
      candidates: eligible
    };
  }

  function syncHistoryBarTitleControls(bar) {
    if (!bar) return;
    const scope = getTitleUpgradeScope();
    let revBtn = bar.querySelector('[data-history-title-preview]');
    if (!revBtn) {
      revBtn = document.createElement('button');
      revBtn.type = 'button';
      revBtn.dataset.historyTitlePreview = '1';
      const anchor = bar.querySelector('[data-session-storage]') || bar.querySelector('span');
      if (anchor) anchor.after(revBtn);
      else bar.append(revBtn);
    }
    revBtn.textContent = 'Review titles';
    revBtn.disabled = !scope.supported;
    revBtn.setAttribute('aria-disabled', scope.supported ? 'false' : 'true');
    const tip = scope.supported
      ? 'Preview and selectively upgrade older session titles'
      : 'Title review requires an updated THEO Hub';
    revBtn.dataset.microTip = tip;

    let undoBtn = bar.querySelector('[data-history-title-undo]');
    if (lastTitleUndoBatch?.batchId) {
      if (!undoBtn) {
        undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.dataset.historyTitleUndo = '1';
        revBtn.after(undoBtn);
      }
      undoBtn.hidden = false;
      undoBtn.disabled = !scope.supported;
      undoBtn.setAttribute('aria-disabled', scope.supported ? 'false' : 'true');
      undoBtn.textContent = 'Undo titles';
      undoBtn.dataset.microTip = 'Restore titles from last batch apply';
    } else if (undoBtn) {
      undoBtn.hidden = true;
    }
  }

  function renderHistoryTitleBannerHtml() {
    const scope = getTitleUpgradeScope();
    const dis = !scope.supported ? ' disabled aria-disabled="true"' : '';
    const note = !scope.supported
      ? 'Updated Hub required for history title upgrades.'
      : scope.candidates.length > 0
        ? `${scope.candidates.length} older session${scope.candidates.length === 1 ? '' : 's'} ready for title preview.`
        : 'All unlocked sessions on this host already have upgraded titles.';
    const undoHtml = lastTitleUndoBatch?.batchId
      ? `<button type="button" class="ide-link-pill" data-history-title-undo="1"${dis}>Undo last apply</button>`
      : '';
    return `
      <div class="history-title-banner" role="region" aria-label="History title upgrades">
        <span class="history-title-banner-note">${S.esc(note)}</span>
        <div class="history-title-banner-acts">
          <button type="button" class="ide-link-pill" data-history-title-preview="1"${dis}>Review titles</button>
          ${undoHtml}
        </div>
      </div>
    `;
  }

  async function openHistoryTitlesReviewDialog(openerEl = null, forceHostKey = '') {
    if (S.isPinLocked?.()) return false;
    const scope = getTitleUpgradeScope(forceHostKey);
    if (!scope.supported) {
      S.showToast?.('History title review requires an updated THEO Hub');
      return false;
    }
    const prevFocus = openerEl || document.activeElement;
    let dlg = S.$('title-preview-dialog');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'title-preview-dialog';
      dlg.className = 'phone-sheet title-preview-dialog';
      dlg.setAttribute('aria-labelledby', 'title-preview-dialog-title');
      document.body.append(dlg);
    }
    const closeDlg = () => {
      if (dlg.open) dlg.close();
      dlg.remove();
      if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
        prevFocus.focus({ preventScroll: true });
      }
    };
    dlg.oncancel = (ev) => {
      ev.preventDefault();
      closeDlg();
    };
    const hostOptionsHtml =
      scope.modernHosts.length > 1
        ? `<label class="title-preview-host-wrap"><span>Host</span><select id="title-preview-host-select">${scope.modernHosts
            .map(
              (h) =>
                `<option value="${S.esc(h.key)}"${h.key === scope.hostKey ? ' selected' : ''}>${S.esc(h.label)}</option>`
            )
            .join('')}</select></label>`
        : '';

    if (scope.candidates.length === 0) {
      dlg.innerHTML = `
        <div class="title-dialog-form">
          <header class="title-dialog-head">
            <h2 id="title-preview-dialog-title">Review older session titles</h2>
            <button type="button" class="title-dialog-close" data-preview-close="1" aria-label="Close title review">Close</button>
          </header>
          ${hostOptionsHtml ? `<div class="title-preview-toolbar">${hostOptionsHtml}</div>` : ''}
          <div class="title-dialog-body">
            <p class="title-preview-empty">No unlocked prompt-named sessions need upgrading on ${S.esc(scope.hostLabel || 'this host')}.</p>
          </div>
          <footer class="title-dialog-foot">
            ${lastTitleUndoBatch?.batchId ? '<button type="button" class="ide-link-pill" data-preview-undo="1">Undo last apply</button>' : ''}
            <button type="button" class="ide-link-pill active" data-preview-close="1">Done</button>
          </footer>
        </div>
      `;
      dlg.querySelectorAll('[data-preview-close]').forEach((b) => {
        b.onclick = () => closeDlg();
      });
      const uBtn = dlg.querySelector('[data-preview-undo]');
      if (uBtn) {
        uBtn.onclick = async () => {
          closeDlg();
          await undoLastTitleApplyBatch(prevFocus);
        };
      }
      const hSel = dlg.querySelector('#title-preview-host-select');
      if (hSel) {
        hSel.onchange = () => openHistoryTitlesReviewDialog(prevFocus, hSel.value);
      }
      if (!dlg.open) dlg.showModal();
      dlg.querySelector('[data-preview-close]')?.focus();
      return true;
    }

    dlg.innerHTML = `
      <div class="title-dialog-form">
        <header class="title-dialog-head">
          <h2 id="title-preview-dialog-title">Review older session titles</h2>
          <button type="button" class="title-dialog-close" data-preview-close="1" aria-label="Close title review">Close</button>
        </header>
        <div class="title-dialog-body"><p class="title-preview-loading" role="status">Loading preview (up to 20 sessions)…</p></div>
      </div>
    `;
    dlg.querySelector('[data-preview-close]').onclick = () => closeDlg();
    if (!dlg.open) dlg.showModal();

    const firstRow = scope.candidates[0];
    const candidateIds = scope.candidates.map((r) => r.id).slice(0, 20);
    let previewRes = null;
    try {
      previewRes = await dispatchTitleAction({
        type: 'sessionAction',
        action: 'titlePreview',
        subAction: 'titlePreview',
        id: firstRow.id,
        ids: candidateIds,
        provider: firstRow.provider || 'antigravity',
        targetDeviceId: scope.hostId || ''
      });
    } catch (err) {
      previewRes = { ok: false, error: err?.message || 'Preview failed' };
    }
    if (!dlg.isConnected || !dlg.open) return false;
    if (!previewRes || previewRes.ok === false || !Array.isArray(previewRes.items)) {
      dlg.innerHTML = `
        <div class="title-dialog-form">
          <header class="title-dialog-head">
            <h2 id="title-preview-dialog-title">Review older session titles</h2>
            <button type="button" class="title-dialog-close" data-preview-close="1" aria-label="Close title review">Close</button>
          </header>
          <div class="title-dialog-body">
            <p class="title-preview-empty" role="alert">${S.esc(previewRes?.error || 'Could not load title preview.')}</p>
          </div>
          <footer class="title-dialog-foot">
            <button type="button" class="ide-link-pill active" data-preview-close="1">Close</button>
          </footer>
        </div>
      `;
      dlg.querySelectorAll('[data-preview-close]').forEach((b) => {
        b.onclick = () => closeDlg();
      });
      dlg.querySelector('[data-preview-close]')?.focus();
      return false;
    }

    const rowById = new Map(collectAllKnownSessionRows().map((r) => [r.id, r]));
    const items = previewRes.items
      .filter(it => it && candidateIds.includes(it.id) && Number.isSafeInteger(it.rev) &&
        typeof it.previewId === 'string' && it.previewId.length > 0 && it.previewId.length <= 128)
      .slice(0, 20)
      .map((it) => {
        const current = cleanSafeSessionTitle(it.current || rowById.get(it.id)?.title || '', 'Untitled Session');
        const proposed = cleanSafeSessionTitle(it.proposed || '', current);
        const liveRow = rowById.get(it.id);
        const staleOrLocked = Boolean(
          liveRow && (isRowTitleLocked(liveRow) || (hasModernTitleMeta(liveRow) && liveRow.titleRev !== it.rev))
        );
        const changed = Boolean(proposed && proposed !== current && !staleOrLocked);
        return { id: String(it.id), rev: it.rev, previewId: it.previewId, current, proposed, changed, staleOrLocked };
      });

    const listHtml = items.length
      ? items
          .map(
            (it) => `
          <label class="title-preview-item${it.staleOrLocked ? ' is-stale' : ''}${!it.changed ? ' is-unchanged' : ''}">
            <input type="checkbox" class="title-preview-check" data-preview-id="${S.esc(it.id)}" value="${S.esc(it.id)}"${it.changed ? ' checked' : ''}${it.staleOrLocked || !it.proposed || it.proposed === it.current ? ' disabled' : ''} />
            <span class="title-preview-copy">
              <span class="title-preview-proposed" dir="auto">${S.esc(it.proposed)}</span>
              <span class="title-preview-current" dir="auto">Was: ${S.esc(it.current)}${it.staleOrLocked ? ' · Changed or locked' : it.proposed === it.current ? ' · Unchanged' : ''}</span>
            </span>
          </label>
        `
          )
          .join('')
      : '<p class="title-preview-empty">No title changes suggested for these sessions.</p>';

    dlg.innerHTML = `
      <form method="dialog" class="title-dialog-form" data-preview-form="1">
        <header class="title-dialog-head">
          <h2 id="title-preview-dialog-title">Review older session titles</h2>
          <button type="button" class="title-dialog-close" data-preview-close="1" aria-label="Close title review">Cancel</button>
        </header>
        <div class="title-preview-toolbar">
          ${hostOptionsHtml}
          <div class="title-preview-bulk-btns">
            <button type="button" class="ide-link-pill" data-preview-select="all">Select all</button>
            <button type="button" class="ide-link-pill" data-preview-select="none">Clear</button>
          </div>
        </div>
        <div class="title-dialog-body title-preview-list" role="group" aria-label="Proposed session titles">
          ${listHtml}
        </div>
        <footer class="title-dialog-foot">
          ${lastTitleUndoBatch?.batchId ? '<button type="button" class="ide-link-pill" data-preview-undo="1">Undo last apply</button>' : ''}
          <button type="button" class="ide-link-pill" data-preview-close="1">Cancel</button>
          <button type="submit" class="ide-link-pill active" id="btn-title-preview-apply">Apply selected</button>
        </footer>
      </form>
    `;

    const checks = () => [...dlg.querySelectorAll('.title-preview-check:not(:disabled)')];
    const applyBtn = dlg.querySelector('#btn-title-preview-apply');
    const syncApplyCount = () => {
      const selectedCount = checks().filter((c) => c.checked).length;
      if (applyBtn) {
        applyBtn.disabled = selectedCount === 0;
        applyBtn.textContent = selectedCount > 0 ? `Apply selected (${selectedCount})` : 'Apply selected';
      }
    };
    dlg.querySelectorAll('.title-preview-check').forEach((c) => {
      c.onchange = syncApplyCount;
    });
    dlg.querySelectorAll('[data-preview-select]').forEach((b) => {
      b.onclick = () => {
        const want = b.dataset.previewSelect === 'all';
        checks().forEach((c) => {
          c.checked = want;
        });
        syncApplyCount();
      };
    });
    dlg.querySelectorAll('[data-preview-close]').forEach((b) => {
      b.onclick = (ev) => {
        ev.preventDefault();
        closeDlg();
      };
    });
    const undoInDlg = dlg.querySelector('[data-preview-undo]');
    if (undoInDlg) {
      undoInDlg.onclick = async () => {
        closeDlg();
        await undoLastTitleApplyBatch(prevFocus);
      };
    }
    const hostSel = dlg.querySelector('#title-preview-host-select');
    if (hostSel) {
      hostSel.onchange = () => openHistoryTitlesReviewDialog(prevFocus, hostSel.value);
    }
    syncApplyCount();

    const itemById = new Map(items.map((it) => [it.id, it]));
    dlg.querySelector('[data-preview-form]').onsubmit = async (ev) => {
      ev.preventDefault();
      const chosenIds = checks().filter((c) => c.checked).map((c) => c.value);
      const liveRowsNow = new Map(collectAllKnownSessionRows().map((r) => [r.id, r]));
      const sendItems = [];
      let localSkipped = 0;
      for (const cid of chosenIds) {
        const it = itemById.get(cid);
        if (!it) continue;
        const curLive = liveRowsNow.get(cid);
        if (curLive && (isRowTitleLocked(curLive) || (hasModernTitleMeta(curLive) && curLive.titleRev !== it.rev))) {
          localSkipped += 1;
          continue;
        }
        sendItems.push({ id: it.id, rev: it.rev, title: it.proposed, previewId: it.previewId });
      }
      if (sendItems.length === 0) {
        closeDlg();
        S.showToast?.(localSkipped > 0 ? 'Skipped sessions changed or locked since preview' : 'No titles selected');
        return;
      }
      if (applyBtn) {
        applyBtn.disabled = true;
        applyBtn.textContent = 'Applying…';
      }
      try {
        const applyRes = await dispatchTitleAction({
          type: 'sessionAction',
          action: 'titleApply',
          subAction: 'titleApply',
          id: sendItems[0].id,
          items: sendItems,
          provider: firstRow.provider || 'antigravity',
          targetDeviceId: scope.hostId || ''
        });
        if (!applyRes || applyRes.ok === false) {
          closeDlg();
          S.showToast?.(applyRes?.error || 'Could not apply title updates');
          return;
        }
        const appliedIds = Array.isArray(applyRes.applied) ? applyRes.applied : [];
        const skippedIds = Array.isArray(applyRes.skipped) ? applyRes.skipped : [];
        const appliedSet = new Set(appliedIds);
        for (const sent of sendItems) {
          if (!appliedSet.has(sent.id)) continue;
          const lr = (S.appState?.rows || []).find((r) => r && r.id === sent.id);
          if (lr && !isRowTitleLocked(lr) && lr.titleRev === sent.rev) {
            const prevClean = getCanonicalSessionTitle(lr, '');
            lr.title = sent.title;
            lr.titleSource = 'generated';
            lr.titleRev = sent.rev + 1;
            if (prevClean && prevClean !== sent.title) {
              const prevAliases = Array.isArray(lr.titleAliases) ? lr.titleAliases : [];
              lr.titleAliases = [prevClean, ...prevAliases.filter((a) => a !== prevClean)].slice(0, 5);
            }
          }
        }
        if (applyRes.batchId && appliedIds.length > 0) {
          lastTitleUndoBatch = {
            batchId: String(applyRes.batchId),
            id: appliedIds[0] || sendItems[0].id,
            provider: firstRow.provider || 'antigravity',
            targetDeviceId: scope.hostId || '',
            count: appliedIds.length
          };
        }
        S.persistCache();
        closeDlg();
        renderIdeSidebar();
        syncAndRenderEditorTabs();
        S.renderSessionsView?.();
        if (S.prefs.activeTab === 'chat') S.renderChatView?.();
        const totalSkipped = skippedIds.length + localSkipped;
        const msg =
          totalSkipped > 0
            ? `Updated ${appliedIds.length} title${appliedIds.length === 1 ? '' : 's'} (${totalSkipped} skipped)`
            : `Updated ${appliedIds.length} session title${appliedIds.length === 1 ? '' : 's'}`;
        S.showToast?.(
          msg,
          null,
          lastTitleUndoBatch?.batchId ? { undo: () => undoLastTitleApplyBatch() } : null
        );
        await S.syncData?.({ force: true })?.catch?.(() => {});
      } catch {
        closeDlg();
        S.showToast?.('Could not apply title updates');
      }
    };
    const firstFocus = checks()[0] || dlg.querySelector('[data-preview-close]');
    firstFocus?.focus();
    return true;
  }

  async function undoLastTitleApplyBatch(openerEl = null) {
    if (S.isPinLocked?.() || !lastTitleUndoBatch?.batchId) return false;
    const batch = lastTitleUndoBatch;
    try {
      const res = await dispatchTitleAction({
        type: 'sessionAction',
        action: 'titleUndo',
        subAction: 'titleUndo',
        id: batch.id,
        batchId: batch.batchId,
        provider: batch.provider || 'antigravity',
        targetDeviceId: batch.targetDeviceId || ''
      });
      if (!res || res.ok === false) {
        S.showToast?.(res?.error || 'Could not undo title updates');
        return false;
      }
      lastTitleUndoBatch = null;
      await S.syncData?.({ force: true })?.catch?.(() => {});
      renderIdeSidebar();
      syncAndRenderEditorTabs();
      S.renderSessionsView?.();
      if (S.prefs.activeTab === 'chat') S.renderChatView?.();
      const applied = Array.isArray(res.applied) ? res.applied.length : 0;
      const skipped = Array.isArray(res.skipped) ? res.skipped.length : 0;
      S.showToast?.(
        skipped > 0
          ? `Restored ${applied} title${applied === 1 ? '' : 's'} (${skipped} skipped)`
          : `Restored ${applied} title${applied === 1 ? '' : 's'}`
      );
      if (openerEl && typeof openerEl.focus === 'function' && openerEl.isConnected) {
        openerEl.focus({ preventScroll: true });
      }
      return true;
    } catch {
      S.showToast?.('Could not undo title updates');
      return false;
    }
  }

  function linkedContextLine(row) {
    if (!row?.id) return '';
    const safeTitle =
      (familyShortTitle(row?.title || '') || '')
        .replace(/`/g, '')
        .replace(/\s+/g, ' ')
        .trim() || 'Parent Plan';
    return `Context: [Plan: ${safeTitle}](conversation://${row.id})`;
  }

  function openNewLinkedSession(sessionId, fallbackProv = '') {
    const sid = String(sessionId || '').trim();
    if (!sid || sid === '__new__' || S.isPinLocked?.()) return false;
    const gate = S.$('auth-first-gate');
    if (gate && !gate.hidden) return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const rRow = rows.find((x) => x && x.id === sid) || null;
    if (rRow?.archived) return false;
    const rootId = getEffectiveParentIdOrSelf(sid, rows) || sid;
    if (!rootId || rootId === '__new__' || rootId.startsWith('cmd-') || rootId.startsWith('__')) return false;
    if (rootId.startsWith('draft-')) {
      S.showToast?.('Wait a moment for this session to finish starting before linking under it.');
      return false;
    }
    const rootRow = rows.find((x) => x && x.id === rootId) || rRow;
    if (rootRow?.archived) return false;
    noteIdeTreeClick();
    closeIdeContextMenu();
    closeStatusPopovers();
    deactivateInbox();
    S.hideIdeMicroTip?.();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    S.clearLinkedChatRejection?.();
    S.flushComposerDraftSave?.();
    const savedMeta = S.getSavedNewDraftLinkMeta?.() || null;
    const curLinkedRoot = String(
      (isNewSessionMode() ? S.prefs.newSessionParentId : savedMeta?.parentId) || ''
    ).trim();
    if (curLinkedRoot && curLinkedRoot !== rootId) {
      S.parkLinkedDraft?.(curLinkedRoot);
    }
    if (S.resumeLinkedDraft(rootId, sid)) return true;
    const rootProv = rootRow?.provider || rRow?.provider || fallbackProv || 'antigravity';
    // A family whose root is read-only here (Codex until Phase 5) never starts a session of that provider: its new
    // linked session is the tapped row's provider when that one runs here, else Claude Code, as the read-only note's
    // "Continue in Claude Code" (chat.js continueReadOnlyInClaude), which puts Claude sessions in such families.
    // (Since Codex Phase 5 a Codex row its PC can send to, with a PC that can start one now, runs here too.)
    const tappedProv = rRow?.provider || fallbackProv || '';
    const startsHere = (row, p) =>
      S.isReadOnlyProvider(p) && Boolean(row) && !S.isReadOnlySessionRecord(row) && Boolean(S.canStartProviderSession?.(p));
    const tappedRunnable = Boolean(
      tappedProv &&
        (startsHere(rRow, tappedProv) ||
          (!S.isReadOnlyProvider(tappedProv) && S.liveProviderOf(tappedProv) !== S.REFUSED_PROVIDER))
    );
    const prov = sid !== rootId && isPlanLinkedPair(rootRow, rRow) && tappedRunnable
      ? tappedProv
      : !S.isReadOnlyProvider(rootProv) || startsHere(rootRow, rootProv)
        ? rootProv
        : tappedRunnable
          ? tappedProv
          : 'claude';
    const sameRootExisting = Boolean(curLinkedRoot && curLinkedRoot === rootId);
    const hasExplicitLiveOverride = Boolean(
      isNewSessionMode() && S.newDraftModelOverride && !S.newDraftModelOverride.autoPrestaged
    );
    const hasExplicitSavedOverride = Boolean(
      hasExplicitLiveOverride || (savedMeta?.modelOverride && !savedMeta.modelOverride.autoPrestaged)
    );
    const hasUserContent = Boolean(
      sameRootExisting && (S.hasProtectedNewDraftContent?.(rootId) || hasExplicitSavedOverride)
    );
    const hasUnlinkedUserContent = Boolean(
      !curLinkedRoot && (S.hasProtectedNewDraftContent?.('') || hasExplicitSavedOverride)
    );
    const effectiveSourceId = hasUserContent
      ? String((isNewSessionMode() ? S.prefs.newSessionSourceId : savedMeta?.sourceId) || sid || rootId).trim()
      : sid;
    const effectiveSourceRow = rows.find((x) => x && x.id === effectiveSourceId) || rRow;
    const prevSourceId = sameRootExisting
      ? String((isNewSessionMode() ? S.prefs.newSessionSourceId : savedMeta?.sourceId) || curLinkedRoot).trim()
      : '';
    const existingMode =
      sameRootExisting && (hasUserContent || prevSourceId === effectiveSourceId)
        ? String((isNewSessionMode() ? S.prefs.newSessionLinkedMode : savedMeta?.linkedMode) || '').trim()
        : '';
    const hasExplicitSavedMode = existingMode === 'chat' || existingMode === 'worker';
    const planLink = isPlanLinkedPair(rootRow, effectiveSourceRow) || hasExplicitSavedMode;
    const nextPlanMode = existingMode === 'worker' ? 'worker' : 'chat';
    const keptSavedProv =
      hasUserContent || hasUnlinkedUserContent
        ? (isNewSessionMode() ? S.newSessionProviderOfMode(S.prefs.composerMode) : '') ||
          S.newDraftModelOverride?.provider ||
          savedMeta?.modelOverride?.provider ||
          S.sharedNewDraftProvider?.() ||
          S.prefs.newDraftTabProv ||
          ''
        : '';
    const preselectClaudeForFreshPlanChat = Boolean(
      planLink &&
        nextPlanMode === 'chat' &&
        !hasUserContent &&
        !hasUnlinkedUserContent &&
        isClaudeSupportedOnOwningPc(rootRow, effectiveSourceRow)
    );
    const effectiveProv = preselectClaudeForFreshPlanChat
      ? 'claude'
      : (keptSavedProv && S.sessionProviderOf(keptSavedProv) !== S.REFUSED_PROVIDER ? keptSavedProv : '') || prov;
    if (planLink) {
      enterNewSessionMode(effectiveProv, {
        parentId: rootId,
        sourceId: effectiveSourceId,
        linkedMode: nextPlanMode,
        groupId: (hasUserContent && savedMeta?.groupId) || rootRow?.group || '',
        preserveDraftContent: hasUserContent || hasUnlinkedUserContent,
        stripAutoContext: true
      });
      return true;
    }
    enterNewSessionMode(prov, {
      parentId: rootId,
      sourceId: effectiveSourceId,
      linkedMode: '',
      groupId: (hasUserContent && savedMeta?.groupId) || rootRow?.group || '',
      preserveDraftContent: hasUserContent || hasUnlinkedUserContent,
      ...(hasUserContent
        ? {}
        : {
            prefillPrompt: `${linkedContextLine({ id: rootId, title: rootRow?.title })}\n\n`,
            ...(hasUnlinkedUserContent ? { replacePrefill: false, prefillPosition: 'prefix' } : {})
          })
    });
    return true;
  }

  function alignLinkedChildrenGroup(parentId, groupId, owner) {
    for (const kid of getLinkedChildrenForParent(parentId)) {
      if (owner !== undefined && (kid.deviceId || '') !== owner) continue;
      kid.group = groupId || '';
      noteRowOverride(kid.id, { group: groupId || '' });
    }
  }

  function handleSubSessionClick(e) {
    const subToggleBtn = e.target.closest('[data-sub-toggle]');
    if (subToggleBtn && subToggleBtn.dataset.subToggle) {
      e.preventDefault();
      e.stopPropagation();
      const pid = subToggleBtn.dataset.subToggle;
      const revealed = tabReveal?.parent === pid && !tabReveal.parentFolded && subToggleBtn.closest('#ide-sidebar-tree');
      if (revealed) tabReveal.parentFolded = true;
      toggleParentSubSessions(pid, subToggleBtn.getAttribute('aria-expanded') === 'true');
      return true;
    }
    if (e.target.closest('#link-parent-close') || e.target === S.$('link-parent-modal')) {
      closeLinkParentModal();
      return true;
    }
    const linkPickBtn = e.target.closest('[data-link-parent-pick]');
    if (linkPickBtn) {
      e.preventDefault();
      e.stopPropagation();
      const sid = linkParentModalSessionId || '';
      const pid = linkPickBtn.getAttribute('data-link-parent-pick') || '';
      closeLinkParentModal();
      if (sid === '__new__') {
        S.clearLinkedChatRejection?.();
        if (!pid) {
          S.prefs.newSessionParentId = '';
          S.prefs.newSessionSourceId = '';
          S.prefs.newSessionLinkedMode = '';
          S.clearSavedNewDraftLinkMeta?.({ keepGroup: true });
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
          S.renderChatView?.(true);
          renderIdeSidebar();
          S.renderSessionsView?.();
          S.showToast?.('Detached new draft from parent plan');
          return true;
        }
        const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
        const pickedRow = rows.find((r) => r && r.id === pid && !r.archived) || null;
        const rootId = getEffectiveParentIdOrSelf(pid, rows) || pid;
        const rootRow = rows.find((r) => r && r.id === rootId && !r.archived) || null;
        if (!rootRow) {
          S.showToast?.('Move the parent session to recent before linking');
          return true;
        }
        const sourceId = pickedRow ? pickedRow.id : rootId;
        const previousParent = String(S.prefs.newSessionParentId || '').trim();
        const hadExistingLinkBefore = Boolean(previousParent);
        const savedDraftMetaForPick = S.getSavedNewDraftLinkMeta?.() || null;
        const hasExplicitDraftChoice = Boolean(
          (S.newDraftModelOverride && !S.newDraftModelOverride.autoPrestaged) ||
            (savedDraftMetaForPick?.modelOverride && !savedDraftMetaForPick.modelOverride.autoPrestaged)
        );
        const isGenuinelyFreshUnlinkedDraft = Boolean(
          !hadExistingLinkBefore &&
            !hasExplicitDraftChoice &&
            !S.hasProtectedNewDraftContent?.('*')
        );
        const prevSourceForPick = String(S.prefs.newSessionSourceId || S.prefs.newSessionParentId || '').trim();
        const prevSameRootMode =
          S.prefs.newSessionParentId === rootId &&
          (S.prefs.newSessionLinkedMode === 'chat' || S.prefs.newSessionLinkedMode === 'worker')
            ? S.prefs.newSessionLinkedMode
            : '';
        const pairIsPlan = isPlanLinkedPair(rootRow, pickedRow);
        const planLink = pairIsPlan || Boolean(prevSameRootMode && prevSourceForPick === sourceId);
        const keepWorker = Boolean(planLink && prevSameRootMode === 'worker');
        const nextLinkedMode = planLink ? (keepWorker ? 'worker' : 'chat') : '';
        if (
          isGenuinelyFreshUnlinkedDraft &&
          nextLinkedMode === 'chat' &&
          isClaudeSupportedOnOwningPc(rootRow, pickedRow)
        ) {
          const claudeMode = S.newSessionModeOf('claude');
          if (claudeMode && S.prefs.composerMode !== claudeMode) {
            S.prefs.composerMode = claudeMode;
            S.newDraftModelOverride = null;
            S.syncSavedNewDraftModelOverride?.();
            S.updateComposerModePills?.();
          }
        }
        const nextGroup = String(rootRow.group || '').trim();
        const gKey = nextGroup || 'ungrouped';
        S.prefs.newSessionParentId = rootId;
        S.prefs.newSessionSourceId = sourceId;
        S.prefs.newSessionLinkedMode = nextLinkedMode;
        S.prefs.newSessionGroupId = nextGroup;
        S.prefs.newDraftTabClosed = false;
        S.prefs.newDraftTabProv = S.newSessionProviderOfMode(S.prefs.composerMode) || S.SESSION_PROVIDERS[0];
        S.setSavedNewDraftLinkMeta?.(rootId, nextGroup, undefined, sourceId, nextLinkedMode);
        // Picking an ordinary parent only changes the link, never the draft text.
        if (planLink) S.stripAutomaticLinkedContextFromDraft?.(previousParent);
        if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
          S.prefs.collapsedSessionGroups = {};
        }
        S.prefs.collapsedSessionGroups[gKey] = false;
        smartFoldOverrides.delete(gKey);
        lastRenderedSmartFoldCollapsed.delete(gKey);
        draftRevealParent = rootId;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        S.flushComposerDraftSave?.();
        S.renderChatView?.(true);
        renderIdeSidebar();
        S.renderSessionsView?.();
        if (!S.domPatch?.isPointerHeldWithin?.(S.$('ide-sidebar-tree'))) {
          document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.scrollIntoView({
            block: 'nearest'
          });
        }
        const chosenTitle = String((pickedRow || rootRow).title || 'plan').slice(0, 32);
        S.showToast?.(`Linked draft under ${chosenTitle}`);
        return true;
      }
      if (sid) setSessionParent(sid, pid).catch(() => {});
      return true;
    }
    return false;
  }

  async function handleSubSessionSessAct(action, id, targetRow) {
    if (!targetRow) return false;
    if (action === 'new-linked') {
      openNewLinkedSession(id, targetRow.provider || '');
      return true;
    }
    if (action === 'link-parent') {
      openLinkParentModal(id);
      return true;
    }
    if (action === 'unlink-parent') {
      await setSessionParent(id, '');
      return true;
    }
    if (action === 'archive-family') {
      const kids = getLinkedChildrenForParent(id);
      // The family can change while the menu is open. Confirm against the current rows.
      if (!kids.length || targetRow.archived) {
        S.showToast('Linked sessions changed. Reopen the menu to review them.');
        return true;
      }
      const active = kids.filter((kid) => isRowNeedsInputInGroup(kid) || S.isSessionActivelyRunning(kid.id) ||
        isLimitPausedRow(kid) || hasSessionDraft(kid.id));
      const warning = active.length
        ? `\n\n${active.length} linked session${active.length === 1 ? ' has' : 's have'} active work or a draft. Choose “This plan only” to keep linked sessions visible.`
        : '';
      if (confirm(`Move "${targetRow.title || 'Plan'}" and ${kids.length} linked session${kids.length === 1 ? '' : 's'} to history?\n\nThis closes their tabs and removes pins and group membership.${warning}`)) {
        await archivePlanWithChildren(id);
      }
      return true;
    }
    return false;
  }

  function showSidebarHoverCard(rowEl) {
    if (S.isPinLocked() || !rowEl || window.innerWidth <= 1024) return;
    const ctxMenu = S.$('ide-context-menu');
    if (ctxMenu && !ctxMenu.hidden) return;
    const sid = rowEl.dataset.ideOpenSession;
    const card = S.$('ide-hover-card');
    if (!sid || !card) return;
    const r = (S.appState?.rows || []).find((x) => x && x.id === sid);
    if (!r) return;
    const td = S.threadsCache[sid];
    const msgs = S.coalesceThreadMessages(td?.messages || []);
    const lastAsst = [...msgs].reverse().find((m) => m && m.role === 'assistant' && m.text);
    // Same markdown path as the transcript (Upgrade Plan Phase 4): bold, code and strikethrough render; underscores
    // in names survive.
    const snippetHtml = S.formatMarkdownExcerpt(String(lastAsst?.text || r.preview || r.summary || ''), { max: 180 });
    const { runningCount, totalCount } = S.getSessionBackgroundTasks(r, td);
    const qCnt = getSessionPendingQuestionCount(r);
    const rcView = S.getReleaseContinuityView?.(r) || null;
    const relMark = rcView ? null : getSessionReleaseMark(r);
    const limMark = getSessionLimitMark(r);
    const cutMark = getSessionCutOffMark(r);
    card.innerHTML = `
      <div class="hc-title" dir="auto">${S.esc(getCanonicalSessionTitle(r, 'Untitled Session'))}</div>
      ${limMark ? `<div class="hc-meta tabular"><span>${S.esc(limMark.line)}</span></div>` : ''}
      ${cutMark ? `<div class="hc-meta tabular"><span>${S.esc(cutMark.line)}</span></div>` : ''}
      ${rcView ? `<div class="hc-meta tabular"><span>Release: ${S.esc(rcView.badgeText)} · ${S.esc(rcView.verifiedText)} · ${S.esc(rcView.nextText)}</span></div>` : isReleaseMarkWord(relMark) ? `<div class="hc-meta tabular"><span>Release line: ${S.esc(relMark.cardText || relMark.text)}</span></div>` : ''}
      <div class="hc-meta tabular">
        <span>${/*parity:provider_ui_label*/ r.provider === 'claude' ? 'Claude Code' : r.provider === 'codex' ? 'Codex' : 'Antigravity'}</span>
        ${r.folder ? `<span>· ${S.esc(r.folder)}</span>` : ''}
        ${r.branch ? `<span>· ⎇ ${S.esc(r.branch)}</span>` : ''}
        ${r.at ? `<span>· ${S.esc(S.timeAgo(r.at))}</span>` : ''}
      </div>
      ${
        qCnt > 0 || runningCount > 0 || totalCount > 0
          ? `<div class="hc-meta tabular">${qCnt > 0 ? `<span style="color:var(--amber)">? ${qCnt} Question${qCnt > 1 ? 's' : ''}</span>` : ''}${runningCount > 0 ? `<span style="color:var(--emerald)">● ${runningCount} Live Agent/Task</span>` : totalCount > 0 ? `<span>${totalCount} Side Agent/Task</span>` : ''}</div>`
          : ''
      }
      ${snippetHtml ? `<div class="hc-snippet">${snippetHtml}</div>` : ''}
    `;
    card.hidden = false;
    const rRect = rowEl.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    const vw = window.innerWidth || 1280;
    const left = Math.min(vw - 304, Math.max(12, rRect.right + 10));
    const top = Math.min(vh - 150, Math.max(12, rRect.top - 4));
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  // ---- Background-task hover card (desktop pointer) -------------------------------------------------------------
  // Hovering a session's task pill (sidebar row or editor tab) shows what its task is doing, laid out as the VS Code
  // sidebar card (theo-hub 0e4a95b): state and age first, a folder / subagent / timer tag, the summary once, the
  // command with its leading cd and env lines peeled and both ends kept, and the last output line with its age, asked
  // of the host on hover only (S.getBgTaskPeek). Several live tasks list one line each. The card stays open while the
  // pointer rests on the pill: a re-render repaints it, a rebuilt row hands it to the pill now under the pointer, and
  // only a scroll that moves the pill closes it. Touch keeps the tap popover.
  let bgHoverCard = null;
  let bgHoverTimer = 0;
  let bgHoverTick = 0;
  let bgHoverPointerX = -1;
  let bgHoverPointerY = -1;
  let bgHoverPaintedHtml = '';

  function canShowBgHoverCard() {
    if (S.isPinLocked()) return false;
    return !window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  }

  function isBgHoverAnchorGone(el) {
    if (!el || !el.isConnected) return true;
    const rect = el.getBoundingClientRect?.();
    return Boolean(rect && (rect.width <= 0 || rect.height <= 0));
  }

  function findBgPillUnderPointer() {
    if (bgHoverPointerX < 0 || bgHoverPointerY < 0) return null;
    return document.elementFromPoint?.(bgHoverPointerX, bgHoverPointerY)?.closest?.('[data-pin-bg-session]') || null;
  }

  function hideBgHoverCard() {
    if (bgHoverTimer) {
      clearTimeout(bgHoverTimer);
      bgHoverTimer = 0;
    }
    if (bgHoverTick) {
      clearInterval(bgHoverTick);
      bgHoverTick = 0;
    }
    bgHoverCard = null;
    const card = S.$('ide-bg-hover-card');
    if (card && !card.hidden) card.hidden = true;
  }

  function scheduleBgHoverCard(anchorEl) {
    if (!anchorEl || !canShowBgHoverCard()) return;
    if (bgHoverCard && bgHoverCard.anchor === anchorEl) return;
    if (bgHoverTimer) clearTimeout(bgHoverTimer);
    bgHoverTimer = setTimeout(() => {
      bgHoverTimer = 0;
      showBgHoverCard(anchorEl);
    }, 120);
  }

  function showBgHoverCard(anchorEl) {
    // The row may have been rebuilt during the delay: use the pill now under the pointer.
    if (isBgHoverAnchorGone(anchorEl)) anchorEl = findBgPillUnderPointer();
    if (!anchorEl || !canShowBgHoverCard()) {
      hideBgHoverCard();
      return;
    }
    const ctxMenu = S.$('ide-context-menu');
    if (ctxMenu && !ctxMenu.hidden) return;
    S.hideIdeMicroTip?.();
    const rowCard = S.$('ide-hover-card');
    if (rowCard) rowCard.hidden = true;
    bgHoverCard = { anchor: anchorEl, anchorTop: 0, anchorLeft: 0 };
    if (!paintBgHoverCard()) {
      hideBgHoverCard();
      return;
    }
    if (!bgHoverTick) bgHoverTick = setInterval(reconcileBgHoverCard, 4000);
  }

  function reconcileBgHoverCard() {
    const card = S.$('ide-bg-hover-card');
    if (!bgHoverCard || !card || card.hidden) return;
    if (isBgHoverAnchorGone(bgHoverCard.anchor)) {
      const next = findBgPillUnderPointer();
      if (!next || isBgHoverAnchorGone(next)) {
        hideBgHoverCard();
        return;
      }
      bgHoverCard.anchor = next;
    }
    if (!paintBgHoverCard()) hideBgHoverCard();
  }

  // A scroll elsewhere (the chat streaming, another panel) leaves the card alone; one that moves its pill, down the
  // sidebar or along the tab strip, closes it.
  function hideBgHoverCardIfAnchorMoved() {
    if (!bgHoverCard) return;
    const rect = bgHoverCard.anchor?.getBoundingClientRect?.();
    if (
      !rect ||
      isBgHoverAnchorGone(bgHoverCard.anchor) ||
      Math.abs(rect.top - Number(bgHoverCard.anchorTop)) >= 1 ||
      Math.abs(rect.left - Number(bgHoverCard.anchorLeft)) >= 1
    ) {
      hideBgHoverCard();
    }
  }

  // Desktop pointer only; bound once from app.js beside the micro-tip listeners.
  function bindBgHoverCard() {
    document.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return;
      const pill = e.target?.closest?.('[data-pin-bg-session]');
      if (pill) scheduleBgHoverCard(pill);
    });
    document.addEventListener('pointerout', (e) => {
      const pill = e.target?.closest?.('[data-pin-bg-session]');
      if (!pill || (e.relatedTarget && pill.contains?.(e.relatedTarget))) return;
      hideBgHoverCard();
    });
    document.addEventListener(
      'pointermove',
      (e) => {
        bgHoverPointerX = e.clientX;
        bgHoverPointerY = e.clientY;
      },
      { passive: true }
    );
    document.addEventListener('pointerdown', hideBgHoverCard, true);
    document.addEventListener('scroll', hideBgHoverCardIfAnchorMoved, true);
    // A card left open in a hidden browser tab would keep asking the host.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hideBgHoverCard();
    });
  }

  const toMs = (t) => {
    const n = Number(t || 0);
    return n > 0 && n < 1e12 ? n * 1000 : n;
  };

  const spanText = (ms) => {
    const secs = Math.max(0, Math.round(ms / 1000));
    const mins = Math.floor(secs / 60);
    const hours = Math.floor(mins / 60);
    return hours ? `${hours}h ${mins % 60}m` : mins ? `${mins}m` : `${secs}s`;
  };

  function bgTaskStateTag(task) {
    const s = task.state;
    const label =
      s === 'running' ? (task.kind === 'timer' ? 'Waiting' : 'Running')
        : s === 'stalled' ? 'Stalled'
          : s === 'interrupted' ? 'Interrupted'
            : s === 'failed' ? 'Failed'
              : s === 'cancelled' ? 'Stopped'
                : 'Completed';
    const cls = s === 'running' ? 'ok' : s === 'failed' || s === 'stalled' || s === 'interrupted' ? 'err' : 'muted';
    const started = toMs(task.startedAt);
    const ended = toMs(task.completedAt);
    let when = '';
    if (s === 'running' || s === 'stalled' || s === 'interrupted') {
      if (started) {
        const age = shortSidebarAge(started);
        when = age === 'now' ? 'just started' : age;
      }
    } else if (started && ended > started) {
      when = `ran ${spanText(ended - started)}`;
    }
    return { cls, text: when ? `${label} · ${when}` : label };
  }

  // End of the first statement of a shell line, outside quotes (`;`, `&&` or a line break).
  function firstStatementCut(text) {
    let quote = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quote) {
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === ';' || ch === '\n') return { end: i, next: i + 1 };
      if (ch === '&' && text[i + 1] === '&') return { end: i, next: i + 2 };
    }
    return null;
  }

  // A background command usually opens with `cd <folder>;` and environment lines that push the part worth reading out
  // of view: they are peeled off the front (the folder is kept as a tag) and the rest is returned as written.
  function describeBgCommand(raw) {
    let rest = String(raw || '').trim();
    let cwd = '';
    for (let guard = 0; guard < 8 && rest; guard++) {
      const cut = firstStatementCut(rest);
      if (!cut) break;
      const stmt = rest.slice(0, cut.end).trim();
      const cd = /^(?:cd|chdir|pushd|sl|Set-Location)\s+(?:\/d\s+)?(?:-(?:LiteralPath|Path)\s+)?(\S.*)$/i.exec(stmt);
      if (cd) cwd = cd[1].trim().replace(/^["']|["']$/g, '');
      else if (
        stmt &&
        !/^(?:\$env:\w+\s*=|\$(?:ErrorActionPreference|ProgressPreference)\s*=|export\s+\w+=|set\s+\w+=)/i.test(stmt)
      ) break;
      rest = rest.slice(cut.next).trim();
    }
    const folder = cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';
    return { folder, main: rest.replace(/\s*;?\s*\n+\s*/g, '; ').replace(/\s+/g, ' ').trim() };
  }

  // Keeps both ends of a long line: the program at the start and the script it finally runs at the end.
  function middleEllipsis(text, budget) {
    if (text.length <= budget) return text;
    const headMax = Math.max(8, Math.floor(budget * 0.36));
    const tailMax = Math.max(8, budget - headMax - 3);
    let head = text.slice(0, headMax);
    const headSpace = head.lastIndexOf(' ');
    if (headSpace >= headMax * 0.5) head = head.slice(0, headSpace);
    let tail = text.slice(-tailMax);
    const stmt = /(?:;|&&)\s+/.exec(tail);
    if (stmt && tail.length - (stmt.index + stmt[0].length) >= 12) {
      tail = tail.slice(stmt.index + stmt[0].length);
    } else {
      const tailSpace = tail.indexOf(' ');
      if (tailSpace >= 0 && tailSpace <= tailMax * 0.5) tail = tail.slice(tailSpace + 1);
    }
    return `${head.trimEnd().replace(/[;&|]+$/, '').trimEnd()} … ${tail.trimStart()}`;
  }

  function bgHoverTaskHtml(card, row, task) {
    const tag = bgTaskStateTag(task);
    const isCommand = task.kind !== 'subagent' && task.kind !== 'timer';
    const cmd = isCommand
      ? describeBgCommand(task.command)
      : { folder: '', main: String(task.command || '').replace(/\s+/g, ' ').trim() };
    const peek = S.getBgTaskPeek?.(row, task) || null;
    const live = task.state === 'running';

    let context = '';
    if (task.kind === 'subagent') context = task.subagentType ? `Subagent · ${task.subagentType}` : 'Subagent';
    else if (task.kind === 'timer') {
      const mins = peek?.fireAt ? Math.ceil((peek.fireAt - Date.now()) / 60000) : 0;
      context = live && peek?.fireAt ? (mins > 0 ? `Fires in ${mins < 60 ? `${mins}m` : spanText(mins * 60000)}` : 'Firing now') : 'Timer';
    } else context = cmd.folder;

    // The summary falls back to the command when the task has no description: say it once.
    const summary = String(task.summary || '').replace(/\s+/g, ' ').trim();
    const summaryStem = summary.replace(/(?:…|\.\.\.)$/, '');
    const rawCommand = String(task.command || '').replace(/\s+/g, ' ').trim();
    const summaryIsCommand = Boolean(summaryStem) && rawCommand.startsWith(summaryStem);
    const headline = summaryIsCommand ? '' : summary || (cmd.main ? '' : String(task.id || ''));

    // Two lines of the command box, measured from the card; a command the host already cut short (320 chars on the
    // local state, 220 on the cloud copy) has no real ending to keep, so it is trimmed at the end instead.
    const perLine = Math.max(24, Math.floor(((card.clientWidth || 300) - 24) / 6.1));
    const budget = perLine * 2 - 4;
    const cmdLen = String(task.command || '').length;
    const cutShort = cmdLen === 220 || cmdLen >= 320;
    const cmdText = !cmd.main
      ? ''
      : isCommand && !cutShort
        ? middleEllipsis(cmd.main, budget)
        : cmd.main.length > budget
          ? `${cmd.main.slice(0, budget - 1).trimEnd()}…`
          : cmd.main;

    // No line is claimed when the host was not reached (peek.none): "No output yet" means the host said so. A command
    // the host marked silent (S.getBgTaskSilence) shows it in the box, in amber, with why it counts as silent, as the
    // VS Code card does; the box is drawn from the mark alone until the host answers.
    let outHtml = '';
    const sil = task.kind !== 'timer' ? S.getBgTaskSilence?.(task) || null : null;
    const silWhy = sil?.why ? ` · ${sil.why}` : '';
    const noun = task.kind === 'subagent' ? 'step' : 'output';
    if (peek && !peek.none && peek.lastLine && task.kind !== 'timer') {
      const age = peek.lastOutputAt ? shortSidebarAge(peek.lastOutputAt) : '';
      const when = age ? (age === 'now' ? 'just now' : `${age} ago`) : '';
      outHtml =
        `<div class="bgc-out${sil ? ' is-silent' : ''}"><div class="bgc-out-label tabular">Last ${noun}${live && when ? ` · ${S.esc(when)}` : ''}${S.esc(silWhy)}</div>` +
        `<div class="bgc-out-line">${S.esc(peek.lastLine)}</div></div>`;
    } else if (sil) {
      const label = peek && !peek.none && !peek.lastOutputAt ? `No ${noun} in ${sil.age}` : `Silent ${sil.age}`;
      outHtml = `<div class="bgc-out is-empty is-silent"><div class="bgc-out-label tabular">${S.esc(label + silWhy)}</div></div>`;
    } else if (peek && !peek.none && live && task.kind !== 'timer' && !peek.lastOutputAt) {
      outHtml = `<div class="bgc-out is-empty"><div class="bgc-out-label">No ${noun} yet</div></div>`;
    }

    return (
      `<div class="bgc-top"><span class="bgc-state ${tag.cls} tabular">${S.esc(tag.text)}</span>` +
      (context ? `<span class="bgc-context">${S.esc(context)}</span>` : '') +
      `</div>` +
      (headline ? `<div class="bgc-expl">${S.esc(headline)}</div>` : '') +
      (cmdText ? `<div class="bgc-cmd${isCommand ? ' is-shell' : ''}">${S.esc(cmdText)}</div>` : '') +
      outHtml
    );
  }

  // Several live tasks: one line each instead of the first standing in for all. A count the host reports beyond the
  // tasks this page knows shows as "+N more".
  function bgHoverListHtml(tasks, count) {
    const shown = tasks.slice(0, 5);
    const lines = shown
      .map((task) => {
        const started = toMs(task.startedAt);
        const age = started ? shortSidebarAge(started) : '';
        const icon = task.kind === 'subagent' ? S.UI_ICONS.subagent : task.kind === 'timer' ? S.UI_ICONS.timer : S.UI_ICONS.terminal;
        // A summary that only repeats the command is replaced by the command without its leading cd / env lines.
        const isCommand = task.kind !== 'subagent' && task.kind !== 'timer';
        const summary = String(task.summary || '').replace(/\s+/g, ' ').trim();
        const stem = summary.replace(/(?:…|\.\.\.)$/, '');
        const rawCommand = String(task.command || '').replace(/\s+/g, ' ').trim();
        const name =
          (isCommand && (!summary || (stem && rawCommand.startsWith(stem))) ? describeBgCommand(task.command).main : summary) ||
          rawCommand ||
          String(task.id || '');
        const sil = S.getBgTaskSilence?.(task) || null;
        return (
          `<div class="bgc-item${sil ? ' is-silent' : ''}"><span class="bgc-item-icon">${icon}</span>` +
          `<span class="bgc-item-name">${S.esc(name)}</span>` +
          (sil
            ? `<span class="bgc-item-age is-silent tabular">silent ${S.esc(sil.age)}</span>`
            : age
              ? `<span class="bgc-item-age tabular">${S.esc(age === 'now' ? '<1m' : age)}</span>`
              : '') +
          `</div>`
        );
      })
      .join('');
    // "+N more" only under listed tasks: a count this page has no task list for is said by the state pill alone.
    const more = shown.length ? count - shown.length : 0;
    return (
      `<div class="bgc-top"><span class="bgc-state ok tabular">${count} running</span></div>` +
      (lines ? `<div class="bgc-items">${lines}</div>` : '') +
      (more > 0 ? `<div class="bgc-more tabular">+${more} more</div>` : '')
    );
  }

  function paintBgHoverCard() {
    const card = S.$('ide-bg-hover-card');
    const anchorEl = bgHoverCard?.anchor;
    const sid = anchorEl?.dataset?.pinBgSession || '';
    const row = sid ? (S.appState?.rows || []).find((x) => x && x.id === sid) : null;
    if (!card || !row) return false;
    // The card counts what the pill counts; once no live task is left there is nothing for it to show.
    const info = getSessionRunningBgInfo(row);
    if (!info) return false;
    const { runningTasks } = S.getSessionBackgroundTasks(row, S.threadsCache[sid]);
    const count = Math.max(info.count, runningTasks.length);
    const wasHidden = card.hidden;
    card.hidden = false;
    const html =
      count === 1 && runningTasks.length === 1 ? bgHoverTaskHtml(card, row, runningTasks[0]) : bgHoverListHtml(runningTasks, count);
    if (wasHidden || bgHoverPaintedHtml !== html) {
      bgHoverPaintedHtml = html;
      card.innerHTML = html;
    }
    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const cardW = card.offsetWidth || 300;
    const cardH = card.offsetHeight || 96;
    const left = Math.round(Math.max(8, Math.min(rect.right - cardW, vw - cardW - 8)));
    const below = rect.bottom + 6;
    const top = below + cardH <= vh - 6 ? below : Math.max(6, rect.top - cardH - 6);
    card.style.left = `${left}px`;
    card.style.top = `${Math.round(top)}px`;
    bgHoverCard.anchorTop = rect.top;
    bgHoverCard.anchorLeft = rect.left;
    return true;
  }

  // A completed chat can still own a live side task. Keep its task badge and
  // protection from bulk actions, but count only live turns as running sessions.
  function isRunningSession(r) {
    if (S.isReleaseContinuityDisplacingRunning?.(r)) return false;
    return Boolean(r?.id && !r.archived && !r.draft && !S.isRowHostOffline?.(r) &&
      S.isSessionActivelyRunning(r.id, { foregroundOnly: true }));
  }

  function isRowActivelyWorkedOn(r) {
    if (!r || !r.id || r.archived || r.draft) return false;
    if (S.isRowHostOffline?.(r)) return false;
    if (S.isReleaseContinuityDisplacingRunning?.(r)) return false;
    if (isRowNeedsInputInGroup(r)) return false;
    const inState =
      Array.isArray(S.appState?.rows) && S.appState.rows.some((row) => row && row.id === r.id);
    if (inState) {
      return Boolean(S.isSessionActivelyRunning(r.id));
    }
    const effBgRunning = Number(
      S.getSessionBackgroundTasks?.(r, S.threadsCache?.[r.id])?.runningCount ??
        r.bgRunningCount ??
        0
    );
    const legacyBgTaskRunning = Boolean(
      r.bgTask?.state === 'running' &&
        !S.isExpiredOneShotBgTimer?.(r.bgTask) &&
        (!Array.isArray(r.bgTasks) || r.bgTasks.length === 0 || effBgRunning > 0)
    );
    return Boolean(
      r.status === 'working' ||
        r.dot === 'running' ||
        legacyBgTaskRunning ||
        effBgRunning > 0
    );
  }

  function countCollapsedGroupWorking(items, isCollapsed, secKey = '') {
    if (!isCollapsed || secKey === 'archived' || !Array.isArray(items) || items.length === 0) return 0;
    let cnt = 0;
    for (const r of items) {
      if (isRunningSession(r)) cnt += 1;
    }
    return cnt;
  }

  function renderCollapsedGroupWorkingBadgeHtml(
    items,
    isCollapsed,
    clsName,
    dotClsName = 'group-work-dot',
    secKey = ''
  ) {
    const cnt = countCollapsedGroupWorking(items, isCollapsed, secKey);
    if (cnt <= 0) return '';
    const tip = cnt === 1 ? '1 session running' : `${cnt} sessions running`;
    return `<span class="${clsName} tabular" role="img" aria-label="${tip}" data-micro-tip="${tip}"><span class="${dotClsName}" aria-hidden="true"></span><span class="group-work-cnt">${cnt}</span></span>`;
  }

  function isRowNeedsInputInGroup(r) {
    if (!r || !r.id || r.archived || r.draft) return false;
    return r.status === 'waiting' || r.category === 'needs_input' || getSessionPendingQuestionCount(r) > 0;
  }

  function countCollapsedGroupNeedsInput(items, isCollapsed, secKey = '') {
    if (!isCollapsed || secKey === 'archived' || !Array.isArray(items) || items.length === 0) return 0;
    let cnt = 0;
    for (const r of items) {
      if (isRowNeedsInputInGroup(r)) cnt += 1;
    }
    return cnt;
  }

  function renderCollapsedGroupInputBadgeHtml(items, isCollapsed, clsName, secKey = '') {
    const cnt = countCollapsedGroupNeedsInput(items, isCollapsed, secKey);
    if (cnt <= 0) return '';
    const tip = cnt === 1 ? '1 session needs input' : `${cnt} sessions need input`;
    return `<span class="${clsName} tabular" role="img" aria-label="${tip}" data-micro-tip="${tip}">${S.UI_ICONS.question}<span class="group-input-cnt">${cnt}</span></span>`;
  }

  function isRowUnreadInGroup(r) {
    if (!isUnreadConversation(r) || r.releaseHold) return false;
    if (isRowActivelyWorkedOn(r)) return false;
    if (isRowNeedsInputInGroup(r)) return false;
    return true;
  }

  function countCollapsedGroupUnread(items, isCollapsed, secKey = '') {
    if (!isCollapsed || secKey === 'archived' || !Array.isArray(items) || items.length === 0) return 0;
    let cnt = 0;
    for (const r of items) {
      if (isRowUnreadInGroup(r)) cnt += 1;
    }
    return cnt;
  }

  function renderCollapsedGroupUnreadBadgeHtml(
    items,
    isCollapsed,
    clsName,
    dotClsName = 'group-unread-dot',
    secKey = ''
  ) {
    const cnt = countCollapsedGroupUnread(items, isCollapsed, secKey);
    if (cnt <= 0) return '';
    const tip = cnt === 1 ? '1 unread session' : `${cnt} unread sessions`;
    return `<span class="${clsName} tabular" role="img" aria-label="${tip}" data-micro-tip="${tip}"><span class="${dotClsName}" aria-hidden="true"></span><span class="group-unread-cnt">${cnt}</span></span>`;
  }

  // Unsent drafts inside a collapsed group (v149): the rows that carry the v147 pencil are out of sight, so the
  // header says how many there are. Muted like the row mark; archived chats do not count, and neither does the
  // open chat: its draft is in the composer in front of you, and counting it would flash the badge with every
  // prompt typed.
  function countCollapsedGroupDrafts(items, isCollapsed, secKey = '') {
    if (!isCollapsed || secKey === 'archived' || !Array.isArray(items) || items.length === 0) return 0;
    let cnt = 0;
    for (const r of items) {
      if (r && r.id && !r.archived && isLeftBehindDraft(r.id)) cnt += 1;
    }
    return cnt;
  }

  function collapsedGroupDraftTip(cnt) {
    return cnt === 1 ? '1 unsent draft' : `${cnt} unsent drafts`;
  }

  function renderCollapsedGroupDraftBadgeHtml(items, isCollapsed, clsName, secKey = '') {
    const cnt = countCollapsedGroupDrafts(items, isCollapsed, secKey);
    if (cnt <= 0) return '';
    const tip = collapsedGroupDraftTip(cnt);
    return `<span class="${clsName} tabular" role="img" aria-label="${tip}" data-micro-tip="${tip}">${S.UI_ICONS.pencil}<span class="group-draft-cnt">${cnt}</span></span>`;
  }

  function renderCollapsedGroupPinBadgeHtml(items, isCollapsed, clsName) {
    if (!isCollapsed || !Array.isArray(items) || items.length === 0) return '';
    const cnt = items.filter((r) => r && r.id && S.isRowPinned(r)).length;
    if (cnt <= 0) return '';
    const tip = cnt === 1 ? '1 pinned chat' : `${cnt} pinned chats`;
    return `<span class="${clsName} tabular" role="img" aria-label="${tip}" data-micro-tip="${tip}">${S.PIN_FILLED_SVG}<span>${cnt}</span></span>`;
  }

  function applyFrozenIdeOrder(secKey, rows, qActive) {
    const freezeOn = Boolean(isIdeTreeFrozen() && !qActive);
    if (!freezeOn) {
      ideFrozenOrderByGroup.set(secKey, rows.map((r) => r.id));
      return rows;
    }
    const frozenIds = ideFrozenOrderByGroup.get(secKey);
    if (!frozenIds || frozenIds.length === 0) {
      ideFrozenOrderByGroup.set(secKey, rows.map((r) => r.id));
      return rows;
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    // A draft row adopted by its real id keeps the draft's frozen place, so it never jumps under the pointer
    const realByDraft = new Map();
    for (const [realId, draftId] of draftAliasByRealId) if (byId.has(realId)) realByDraft.set(draftId, realId);
    const ordered = [];
    const seen = new Set();
    for (const frozenId of frozenIds) {
      const id = byId.has(frozenId) ? frozenId : realByDraft.get(frozenId);
      if (id && byId.has(id) && !seen.has(id)) {
        ordered.push(byId.get(id));
        seen.add(id);
      }
    }
    // A session this page just started goes where the live order puts it (ahead of the row that follows it there), not
    // after every held row: parked at the end while the pointer rested on the list, the owner's new chat read as "goes
    // down instead of instantly being linked" (owner 2026-12-11). Never while a press is held on the list (the rows
    // under it must not move before the release), and from then on it is part of the hold, so it stays put too.
    const placeNow = (id) => isRowPlacedAtOnce(id) && !isIdeTreePressHeld();
    for (const r of rows) {
      if (!seen.has(r.id) && !placeNow(r.id)) {
        ordered.push(r);
        seen.add(r.id);
      }
    }
    const placedIds = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (seen.has(r.id)) continue;
      let at = ordered.length;
      for (let j = i + 1; j < rows.length; j++) {
        const nextIdx = ordered.indexOf(rows[j]);
        if (nextIdx >= 0) {
          at = nextIdx;
          break;
        }
      }
      ordered.splice(at, 0, r);
      seen.add(r.id);
      placedIds.push(r.id);
    }
    if (placedIds.length > 0) {
      const draftByReal = new Map();
      for (const [realId, draftId] of draftAliasByRealId) draftByReal.set(realId, draftId);
      const held = [...frozenIds];
      for (const pid of placedIds) {
        const pos = ordered.findIndex((r) => r.id === pid);
        let insertAt = held.length;
        for (let k = pos + 1; k < ordered.length; k++) {
          const nid = ordered[k].id;
          let hIdx = held.indexOf(nid);
          if (hIdx < 0 && draftByReal.has(nid)) hIdx = held.indexOf(draftByReal.get(nid));
          if (hIdx >= 0) {
            insertAt = hIdx;
            break;
          }
        }
        held.splice(insertAt, 0, pid);
      }
      ideFrozenOrderByGroup.set(secKey, held);
    }
    const liveIds = rows.map((r) => r.id);
    const frozenOutIds = ordered.map((r) => r.id);
    if (
      liveIds.length !== frozenOutIds.length ||
      liveIds.some((id, idx) => id !== frozenOutIds[idx])
    ) {
      ideDeferredTreeOrderChanged = true;
    }
    return ordered;
  }

  function formatSearchSnippetHtml(snippet) {
    if (!snippet) return '';
    if (typeof snippet === 'string') return S.esc(snippet);
    const before = S.esc(snippet.before || '');
    const match = S.esc(snippet.match || '');
    const after = S.esc(snippet.after || '');
    if (!match) return before + after;
    return `${before}<mark class="search-hit-mark">${match}</mark>${after}`;
  }

  function formatSearchOfflineNote(offlineHosts, loading, hasAnyResults) {
    const list = Array.isArray(offlineHosts) ? offlineHosts : [];
    if (loading && !hasAnyResults) {
      return 'Searching conversations…';
    }
    if (!list.length) return '';
    const n = list.length;
    const hasRecent = list.some((h) => h && h.mode === 'recent_only');
    return `${n} PC${n === 1 ? '' : 's'} offline · ${hasRecent ? 'recent chats & names' : 'names only'}`;
  }

  function getFilteredTranscriptHits({
    query = '',
    providerFilter = 'all',
    deviceFilter = 'all',
    excludeIds = null
  } = {}) {
    const ts = S.transcriptSearchState || {};
    const q = String(query || '').trim().toLowerCase();
    if (q.length < 3 || String(ts.query || '').trim().toLowerCase() !== q) return [];
    const hideDesktop = Boolean(S.appState?.hideClaudeDesktop);
    const rowsById = new Map((S.appState?.rows || []).filter((r) => r?.id).map((r) => [r.id, r]));
    const out = [];
    for (const hit of Array.isArray(ts.results) ? ts.results : []) {
      if (!hit || !hit.sessionId) continue;
      if (excludeIds && excludeIds.has(hit.sessionId)) continue;
      const prov = S.providerOfFeature(hit.provider, 'provider_ui_label');
      if (providerFilter && providerFilter !== 'all' && prov !== providerFilter) continue;
      if (deviceFilter && deviceFilter !== 'all' && hit.deviceId && hit.deviceId !== deviceFilter) {
        continue;
      }
      const row = rowsById.get(hit.sessionId);
      const isDesktop = row ? S.isClaudeDesktopRow(row) : Boolean(hit.claudeDesktop);
      if (hideDesktop && isDesktop && !row?.open) continue;
      out.push(hit);
    }
    return out;
  }

  // A search lists each match by its own activity. Grouping or promoting pins after
  // sorting would bury a recent child or conversation hit under older sessions.
  function organizeSessionSearch(matches, contentHits, linkedDraft, variant) {
    const rows = [...matches];
    const metaById = new Map();
    const rowsById = buildAllRowsMap();
    for (const r of matches) {
      const pid = resolveRowCanonicalParentId(r, rowsById);
      if (!pid) continue;
      const title = rowsById.get(pid)?.title || linkedParentTitles.get(pid) || S.threadsCache?.[pid]?.title;
      if (title) metaById.set(r.id, { orphanParentTitle: title });
    }
    const multiHost = (S.getUnifiedFleetDevices?.() || []).length > 1;
    // The caller excludes title matches so their in-chat jump stays on the session row.
    for (const hit of contentHits) {
      const provKey = S.providerOfFeature(hit.provider, 'provider_ui_label');
      // The hit shows its session's light, as that session's row or card would (user 2026-12-06: the hits all
      // looked the same). Desktop: the sidebar row's light, none when closed. Phone: the Sessions card's dot.
      // An archived session also gets the archive box.
      const liveRow = rowsById.get(hit.sessionId) || null;
      const row = liveRow && (S.providerOfFeature(liveRow.provider, 'provider_ui_label')) === provKey ? liveRow : null;
      const isArc = Boolean(row ? row.archived : hit.archived);
      let dotHtml = '';
      if (row && variant === 'mobile') {
        const st = S.sessionCardDotClass(row);
        dotHtml = `<span class="sess-status-dot ${st}" aria-label="${S.esc(row.status || 'idle')}"></span>`;
      } else if (row) {
        const st = ideRowDotClass(row);
        if (st !== 'closed') dotHtml = `<span class="ide-dot ${st}"></span>`;
      }
      const arcHtml = isArc
        ? `<span class="search-hit-arch" role="img" aria-label="In history" data-micro-tip="In history">${S.UI_ICONS.history}</span>`
        : '';
      const leadCls = `${dotHtml ? ' lead-dot' : ''}${isArc ? ' lead-arch' : ''}`;
      const titleTxt = hit.title || hit.fallbackTitle || String(hit.sessionId || '').slice(0, 8);
      const countBadge =
        Number(hit.matchCount || 0) > 1
          ? `<span class="search-hit-count tabular">${hit.matchCount}</span>`
          : '';
      const devTag =
        multiHost && hit.deviceName
          ? `<span class="search-hit-dev">${S.esc(hit.deviceName)}</span>`
          : '';
      const at = getRowLastWorkedMs(row) || getRowLastWorkedMs({ at: hit.lastActivityMs });
      const ageTxt = shortSidebarAge(at);
      const snippetHtml = formatSearchSnippetHtml(hit.bestHit?.snippet);
      const cls = variant === 'mobile' ? 'mobile-search-hit-card' : 'ide-search-hit-row';
      const hitHtml = `
        <button type="button" class="${cls}${isArc ? ' is-archived' : ''}${leadCls}" data-open-search-hit="${S.esc(hit.sessionId)}" data-session-prov="${provKey}">
          <span class="search-hit-head">
            ${dotHtml}${arcHtml}
            <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
            <span class="search-hit-title">${S.esc(titleTxt)}</span>
            ${countBadge}
            ${devTag}
            ${ageTxt ? `<span class="search-hit-age tabular">${S.esc(ageTxt)}</span>` : ''}
          </span>
          <span class="search-hit-snippet">${snippetHtml}</span>
        </button>
      `;
      rows.push({ id: hit.sessionId, lastWorkedAt: at });
      metaById.set(hit.sessionId, { hitHtml });
    }
    rows.sort((a, b) => getRowLastWorkedMs(b) - getRowLastWorkedMs(a) || String(a.id).localeCompare(String(b.id)));
    // An unsent draft belongs to its matching parent and has no activity time of its own.
    if (linkedDraft) {
      const index = rows.findIndex(r => r.id === linkedDraft.parentId);
      if (index >= 0) {
        rows.splice(index + 1, 0, linkedDraft);
        metaById.set(linkedDraft.id, {
          isSubRow: true, isLinkedDraft: true, parentId: linkedDraft.parentId, parentTitle: rows[index].title || 'Plan'
        });
      }
    }
    return { rows, metaById };
  }

  function buildSearchFooterHtml(query, contentHits, retry = false) {
    const ts = S.transcriptSearchState || {};
    const includeOutput = Boolean(ts.includeOutput);
    const current = String(ts.query || '').trim().toLowerCase() === query.toLowerCase();
    const loading = current && ts.loading;
    const offlineNote = current ? [
      formatSearchOfflineNote(ts.offlineHosts, loading, contentHits.length > 0),
      ts.indexing ? 'Still indexing conversations' : ''
    ].filter(Boolean).join(' · ') : '';
    const loadingHtml =
      loading && contentHits.length === 0 && typeof S.renderSurfaceStateHtml === 'function'
        ? S.renderSurfaceStateHtml({ kind: 'loading', skeletonRows: 2, title: 'Searching conversations...' })
        : '';
    const pillLabel = includeOutput ? '✓ Including command output' : '+ Search command output too';
    const footerHtml = `
      <div class="search-band-footer">
        <button type="button" class="search-output-pill" data-toggle-search-output="1" aria-pressed="${includeOutput ? 'true' : 'false'}">${pillLabel}</button>
        ${retry ? '<button type="button" class="search-output-pill" data-ui-state-act="retry-session-search">Retry search</button>' : ''}
        ${offlineNote ? `<span class="search-offline-note">${S.esc(offlineNote)}</span>` : ''}
      </div>
    `;
    return `${loadingHtml}${footerHtml}`;
  }

  // Unsent-draft mark (v147): a passive pencil left of the name, like the pin, on sidebar rows, editor tabs and
  // Sessions cards whose session holds unsent text or files (the drafts live in js/chat.js).
  function hasSessionDraft(id) {
    try {
      return typeof S.sessionHasComposerDraft === 'function' && Boolean(S.sessionHasComposerDraft(id));
    } catch {
      return false;
    }
  }

  // A draft left in a chat other than the one open in the composer (v149).
  function isLeftBehindDraft(id) {
    const clean = String(id || '').trim();
    if (!clean || !hasSessionDraft(clean)) return false;
    if (clean === '__new__') return !isNewSessionMode();
    return isNewSessionMode() || clean !== String(S.prefs.selectedThreadId || '').trim();
  }

  // A session's waiting prompt in a word (js/chat.js deliverySummary): where it is, from evidence only. Nothing
  // while no prompt waits, so a running or idle row reads as before.
  function renderDeliveryPillHtml(id) {
    const d = S.deliverySummary?.(id);
    if (!d) return '';
    return `<span class="ide-delivery-pill" data-delivery-stage="${S.esc(d.stage)}" data-micro-tip="${S.esc(d.label)}" aria-label="${S.esc(`Prompt: ${d.label}`)}">${S.esc(d.label)}</span>`;
  }

  function renderDraftMarkHtml() {
    return `<span class="ide-draft-mark" role="img" aria-label="Unsent draft" data-micro-tip="Unsent draft">${S.UI_ICONS.pencil}</span>`;
  }

  // SESSIONS header Drafts pill (v149): shown while a chat other than the open one holds an unsent draft, or while
  // its filter is on (typing in the open chat alone never brings it up). Its number is every chat the filter lists,
  // the open one included. Pressing it lists just those chats, whatever the groups' fold or Smart Fold; pressing
  // again shows all.
  function syncIdeDraftsChip(count, leftBehindCount) {
    const chip = S.$('ide-drafts-chip');
    if (!chip) return;
    const on = S.prefs.sidebarFilter === 'drafts';
    const show = leftBehindCount > 0 || on;
    if (chip.hidden === show) chip.hidden = !show;
    chip.classList.toggle('active', on);
    const pressed = on ? 'true' : 'false';
    if (chip.getAttribute('aria-pressed') !== pressed) chip.setAttribute('aria-pressed', pressed);
    const cntTxt = count > 99 ? '99' : String(count);
    const cntEl = chip.querySelector('.ide-drafts-chip-cnt');
    if (cntEl && cntEl.textContent !== cntTxt) cntEl.textContent = cntTxt;
    const tip = on
      ? 'Show all chats'
      : count === 1
        ? 'Show the chat with an unsent draft'
        : `Show the ${count} chats with unsent drafts`;
    if (chip.dataset.microTip !== tip) chip.dataset.microTip = tip;
    if (chip.getAttribute('aria-label') !== tip) chip.setAttribute('aria-label', tip);
  }

  function toggleSidebarDraftsFilter() {
    S.prefs.sidebarFilter = S.prefs.sidebarFilter === 'drafts' ? 'all' : 'drafts';
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    renderIdeSidebar();
  }

  // Adds or removes the mark right before the row's title without touching anything else in the row.
  function syncRowDraftMark(rowEl, hasDraft) {
    const titleEl = rowEl.querySelector(':scope > .ide-tree-title');
    if (!titleEl) return;
    const markEl = rowEl.querySelector(':scope > .ide-draft-mark');
    if (hasDraft) {
      if (!markEl) titleEl.insertAdjacentHTML('beforebegin', renderDraftMarkHtml());
      else if (markEl.nextElementSibling !== titleEl) rowEl.insertBefore(markEl, titleEl);
    } else if (markEl) {
      markEl.remove();
    }
  }

  // A hovered row shows Stop, New linked session or Unlink, Pin and the menu only. Below 300 px rows
  // without an account still hide the link action. The is-extra buttons
  // (close tab, rename, archive) stay in the DOM, hidden by CSS, because the Delete key and the close-tab handlers
  // press them; every one of them is also in the session menu.
  function buildIdeTreeRowInnerHtml(
    r,
    provKey,
    dotCls,
    isPinnedRow,
    qCnt,
    bgInfo,
    age,
    isOpenTab,
    relMark = null,
    inChatCount = 0,
    hasDraft = false,
    subMeta = null,
    hasEndPill = false,
    rcView = null,
    modernMeta = false,
    compactRows = false,
    actInfo = null
  ) {
    const isLinkedDraft = Boolean(r.isLinkedDraft || r.id === '__new__');
    if (isLinkedDraft) {
      return `
      <span class="ide-dot open"></span>
      <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
      ${renderDraftMarkHtml()}
      <span class="ide-tree-title" dir="auto" data-dp-key="title">${S.esc(cleanSafeSessionTitle(r.title, 'New linked session'))}</span>
      ${
        subMeta?.orphanParentTitle
          ? `<span class="ide-orphan-parent-pill" data-micro-tip="${S.esc(`Linked under ${subMeta.orphanParentTitle}`)}">↳ ${S.esc(subMeta.orphanParentTitle)}</span>`
          : ''
      }
      <span class="ide-tree-age tabular" data-dp-key="age">${S.esc(age)}</span>
      <span class="ide-tree-acts" data-dp-key="acts">
        <button type="button" class="ide-row-act" data-dp-key="act:close" data-close-editor-tab="__new__" data-micro-tip="Close linked draft" aria-label="Close linked draft">${S.UI_ICONS.close}</button>
      </span>
    `;
    }
    const isArc = Boolean(r.archived);
    const account = isArc ? null : getSessionAccountMark(r);
    const isDesktop = S.isClaudeDesktopRow(r);
    const isLocked = isRowTitleLocked(r);
    const canonicalTitle = modernMeta || isLocked || r.titleSource === 'generated'
      ? getCanonicalSessionTitle(r)
      : cleanSafeSessionTitle(r.title, 'Untitled Session');
    const subCount = Number(subMeta?.subCount || 0);
    const subCollapsed = Boolean(subMeta?.subCollapsed);
    const subWorking = Number(subMeta?.subWorking || 0);
    const subInput = Number(subMeta?.subInput || 0);
    const subUnread = Number(subMeta?.subUnread || 0);
    const subDotsHtml = subCollapsed
      ? `${subWorking > 0 ? '<span class="ide-sub-dot working" aria-hidden="true"></span>' : ''}${subInput > 0 ? '<span class="ide-sub-dot waiting" aria-hidden="true"></span>' : ''}${subUnread > 0 ? '<span class="ide-sub-dot unread" aria-hidden="true"></span>' : ''}`
      : '';
    const subToggleHtml =
      subCount > 0
        ? `<button type="button" class="ide-sub-toggle tabular${subCollapsed ? ' is-collapsed' : ''}" data-sub-toggle="${S.esc(r.id)}" aria-expanded="${!subCollapsed}" data-micro-tip="${S.esc(subCollapsed ? `Show ${subCount} linked session${subCount === 1 ? '' : 's'}` : `Hide ${subCount} linked session${subCount === 1 ? '' : 's'}`)}" aria-label="${S.esc(subCollapsed ? `Show ${subCount} linked sessions` : `Hide ${subCount} linked sessions`)}"><span class="ide-sub-chev" aria-hidden="true">${subCollapsed ? '▸' : '▾'}</span><span>${subCount}</span>${subDotsHtml}${subMeta?.subDraft ? renderDraftMarkHtml() : ''}</button>`
        : '';
    const subLineHtml =
      modernMeta && !compactRows
        ? `<span class="ide-tree-sub${actInfo?.kind ? ` is-${actInfo.kind}` : ''}" data-dp-key="sub">${S.esc(actInfo?.text || '')}</span>`
        : '';
    return `
      ${
        dotCls === 'elsewhere'
          ? '<svg class="ide-other-window" role="img" aria-label="Open in another THEO tab or window" data-micro-tip="Open in another THEO tab or window" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1" y="5" width="10" height="10" rx="1.5"/><path d="M5 3V2a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-1"/></svg>'
          : `<span class="ide-dot ${dotCls}"></span>`
      }
      <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
      ${
        isPinnedRow
          ? `<span class="ide-pin-ind" aria-label="Pinned chat">${S.PIN_FILLED_SVG}</span>`
          : ''
      }
      ${
        isLocked && (modernMeta || r.titleLocked)
          ? `<span class="ide-title-lock" data-dp-key="lock" aria-hidden="true" data-micro-tip="Manual title locked">${S.UI_ICONS.lock || ''}</span>`
          : ''
      }
      ${hasDraft ? renderDraftMarkHtml() : ''}
      ${subToggleHtml}
      <span class="ide-tree-title" dir="auto" data-dp-key="title">${S.esc(canonicalTitle)}</span>
      ${renderDeliveryPillHtml(r.id)}
      ${
        subMeta?.orphanParentTitle
          ? `<span class="ide-orphan-parent-pill" data-micro-tip="${S.esc(`Linked under ${subMeta.orphanParentTitle}`)}">↳ ${S.esc(subMeta.orphanParentTitle)}</span>`
          : ''
      }
      ${
        inChatCount > 0
          ? `<button type="button" class="search-in-chat-pill tabular" data-open-search-hit="${S.esc(r.id)}" data-micro-tip="Jump to match in chat">${inChatCount} in chat</button>`
          : ''
      }
      ${
        isDesktop
          ? `<span class="session-origin-pill" aria-label="Claude Desktop session">Desktop</span>`
          : ''
      }
      ${
        !isArc && S.shouldShowSessionNeonPill(r, provKey)
          ? `<button type="button" class="session-neon-pill" data-switch-neon-carbon="${S.esc(r.id)}" data-micro-tip="Switch session from Neon to Carbon" aria-label="Neon model active — switch to Carbon">Neon</button>`
          : ''
      }
      ${isArc ? '' : renderLimitPillHtml(r)}
      ${isArc ? '' : renderCutOffPillHtml(r)}
      ${
        rcView
          ? S.renderReleaseContinuityPillHtml?.(rcView) || ''
          : relMark
            ? renderReleasePillHtml(relMark)
            : ''
      }
      ${S.activityBadge?.(r) || ''}
      ${S.waitWatchHtml?.(r) || ''}
      ${bgInfo ? renderBgRowPillHtml(r.id, bgInfo) : ''}
      ${account ? '<span class="ide-account-end" data-dp-key="account-end">' : ''}
      ${renderAccountPillHtml(account, true)}
      <span class="ide-tree-age tabular" data-dp-key="age">${S.esc(age)}</span>
      <span class="ide-tree-acts" data-dp-key="acts">
        ${
          dotCls === 'working' && !S.isReadOnlySessionRecord(r)
            ? `<button type="button" class="ide-row-act stop" data-dp-key="act:stop" data-sess-act="stop" data-id="${S.esc(r.id)}" data-micro-tip="Stop session" aria-label="Stop session">${S.UI_ICONS.stop}</button>`
            : isLimitPausedRow(r)
              ? `<button type="button" class="ide-row-act stop" data-dp-key="act:stop" data-sess-act="stop" data-id="${S.esc(r.id)}" data-micro-tip="${S.esc(LIMIT_STOP_TIP)}" aria-label="${S.esc(LIMIT_STOP_TIP)}">${S.UI_ICONS.stop}</button>`
            : hasEndPill
              ? '<span class="ide-row-act stop-slot" data-dp-key="act:stop-slot" aria-hidden="true"></span>'
              : ''
        }
        ${
          isOpenTab
            ? `<button type="button" class="ide-row-act close-tab is-extra" data-dp-key="act:close" data-close-editor-tab="${S.esc(r.id)}" data-micro-tip="Close open tab" aria-label="Close open tab">${S.UI_ICONS.close}</button>`
            : ''
        }
        ${
          !isArc &&
          (subMeta?.isSubRow || subMeta?.orphanParentTitle) &&
          (isPlanRootRow((S.appState?.rows || []).find((x) => x && x.id === subMeta?.parentId)) || isPlanRootRow(r))
            ? `<button type="button" class="ide-row-act is-extra" data-dp-key="act:sub-new-linked" data-sess-act="new-linked" data-id="${S.esc(r.id)}" data-micro-tip="New linked session (Alt+L)" aria-label="New linked session">${S.UI_ICONS.branchPlus}</button>`
            : ''
        }
        ${
          isArc
            ? ''
            : subMeta?.isSubRow || subMeta?.orphanParentTitle
              ? `<button type="button" class="ide-row-act link-act" data-dp-key="act:unlink-parent" data-sess-act="unlink-parent" data-id="${S.esc(r.id)}" data-micro-tip="Unlink from parent" aria-label="Unlink from parent">${S.UI_ICONS.branchMinus}</button>`
              : `<button type="button" class="ide-row-act link-act" data-dp-key="act:new-linked" data-sess-act="new-linked" data-id="${S.esc(r.id)}" data-micro-tip="New linked session (Alt+L)" aria-label="New linked session">${S.UI_ICONS.branchPlus}</button>`
        }
        ${
          !isArc
            ? `<button type="button" class="ide-row-act pin-act${isPinnedRow ? ' active' : ''}" data-dp-key="act:pin" data-sess-act="pin" data-id="${S.esc(r.id)}" data-val="${isPinnedRow ? 'false' : 'true'}" data-micro-tip="${isPinnedRow ? 'Unpin chat' : 'Pin chat'}" aria-pressed="${isPinnedRow}" aria-label="${isPinnedRow ? 'Unpin chat' : 'Pin chat'}">${isPinnedRow ? S.PIN_FILLED_SVG : S.PIN_OUTLINE_SVG}</button>`
            : ''
        }
        <button type="button" class="ide-row-act is-extra" data-dp-key="act:rename" data-sess-inline-rename="1" data-id="${S.esc(r.id)}" data-micro-tip="Rename session (F2)" aria-label="Rename session">${S.UI_ICONS.pencil}</button>
        <button type="button" class="ide-row-act" data-dp-key="act:menu" data-sess-ctx-menu="${S.esc(r.id)}" data-micro-tip="Session actions" aria-label="Session actions">${S.UI_ICONS.more}</button>
        <button type="button" class="ide-row-act${isArc ? '' : ' is-extra'}" data-dp-key="act:archive" data-sess-act="archive" data-id="${S.esc(r.id)}" data-val="${isArc ? 'false' : 'true'}" data-micro-tip="${isArc ? 'Move to recent' : 'Move to history'}" aria-label="${isArc ? 'Move to recent' : 'Move to history'}">${isArc ? S.UI_ICONS.arrowUp : S.UI_ICONS.history}</button>
      </span>
      ${account ? '</span>' : ''}
      ${subLineHtml}
    `;
  }

  // A sidebar row's light: working, waiting, unread, open in a tab, or closed (no light). Session rows and the
  // "Mentioned in conversation" hits both read it here, so a hit shows the same light as its session's row.
  function ideRowDotClass(r, qCnt = getSessionPendingQuestionCount(r), isOpenTab = isSessionOpenTab(r)) {
    return tabNeedsAnswer(r, qCnt)
      ? 'waiting'
      : isRunningSession(r)
        ? 'working'
        : r.limitWait && !r.archived
          ? 'limit'
          : hasUnresolvedCutOff(r) && !r.archived
            ? 'cutoff'
            : r.unread
              ? 'unread'
              : isOpenTab
                ? 'open'
                : 'closed';
  }

  let ideRowDeferSeq = 0;
  function patchIdeTreeRowNode(rowEl, r, curSelected, subMeta = null) {
    const isLinkedDraft = Boolean(r.isLinkedDraft || r.id === '__new__');
    const provKey = S.providerOfFeature(r.provider, 'provider_ui_label');
    const isSelected = r.id === curSelected;
    const canCloseTab = isLinkedDraft || isSessionOpenTab(r);
    const isOpenTab = canCloseTab || (!r.archived && S.isOpenInOtherWindow?.(r.id));
    const isPinnedRow = isLinkedDraft ? false : S.isRowPinned(r);
    const qCnt = isLinkedDraft ? 0 : getSessionPendingQuestionCount(r);
    // Idle grey dots follow this window's close action. Keep activity and unread states ahead of presence.
    const status = isLinkedDraft ? 'open' : ideRowDotClass(r, qCnt, canCloseTab);
    const dotCls = status === 'closed' && isOpenTab ? 'elsewhere' : status;
    const age = isLinkedDraft ? 'draft' : shortSidebarAge(getRowLastWorkedMs(r));
    const bgInfo = isLinkedDraft ? null : getSessionRunningBgInfo(r);
    const bgSig = isLinkedDraft ? '' : bgInfoSig(bgInfo) + JSON.stringify([r.waitWatch, r.waitReviews, S.activityBadge?.(r)]);
    const isArc = Boolean(r.archived);
    const isSubRow = Boolean(subMeta?.isSubRow);
    const neon = Boolean(!isLinkedDraft && !isArc && S.shouldShowSessionNeonPill(r, provKey));
    const desk = isLinkedDraft ? false : S.isClaudeDesktopRow(r);
    const rcView = isLinkedDraft || isArc ? null : S.getReleaseContinuityView?.(r) || null;
    const relMark = isLinkedDraft || rcView ? null : getSessionReleaseMark(r);
    const limMark = isLinkedDraft || isArc ? null : getSessionLimitMark(r);
    const cutMark = isLinkedDraft || isArc ? null : getSessionCutOffMark(r);
    const acctMark = isLinkedDraft || isArc ? null : getSessionAccountMark(r);
    const qCur = (S.$('ide-sidebar-search')?.value || '').trim().toLowerCase();
    const hitGroup =
      !isLinkedDraft &&
      qCur.length >= 3 &&
      String(S.transcriptSearchState?.query || '').trim().toLowerCase() === qCur
        ? S.transcriptSearchState?.hitBySessionId?.get?.(r.id)
        : null;
    const inChatCount = Number(hitGroup?.matchCount || 0);
    // Keep search titles and badges in place when the age gives way to row actions.
    // A row with an interactive pill keeps the width of its hover buttons at rest (css .has-end-pill), so the
    // pill stays where the pointer found it when the row turns to its hover look (2026-12-08).
    // Upgrade Plan Phase 2: a pending question no longer draws a pill on the row (its count is the Needs-you row's)
    const hasEndPill = isLinkedDraft
      ? Boolean(subMeta?.orphanParentTitle)
      : Boolean(
          qCur || bgInfo || rcView || relMark || limMark || cutMark || neon || desk || subMeta?.orphanParentTitle
        );
    const modernMeta = !isLinkedDraft && hasModernTitleMeta(r);
    const compactRows = isCompactRowsEnabled();
    const isLocked = !isLinkedDraft && isRowTitleLocked(r);
    const actInfo = modernMeta ? deriveSessionActivity(r) : null;
    const canonicalTitle = isLinkedDraft
      ? cleanSafeSessionTitle(r.title, 'New linked session')
      : modernMeta || isLocked || r.titleSource === 'generated'
        ? getCanonicalSessionTitle(r)
        : cleanSafeSessionTitle(r.title, 'Untitled Session');
    const desiredClass = `ide-tree-row${qCur ? ' is-search-result' : ''}${isSelected ? ' active' : ''}${isPinnedRow ? ' is-pinned' : ''}${isOpenTab ? ' is-open-tab' : ''}${r.unread ? ' is-unread' : ''}${isArc ? ' is-archived' : ''}${isSubRow ? ' is-sub-row' : ''}${isLinkedDraft ? ' is-linked-draft' : ''}${hasEndPill ? ' has-end-pill' : ''}${modernMeta ? ' has-modern-title' : ''}${compactRows ? ' is-compact-row' : ''}${isLocked ? ' is-title-locked' : ''}`;
    if (rowEl.className !== desiredClass) rowEl.className = desiredClass;
    if (rowEl.getAttribute('role') !== 'button') rowEl.setAttribute('role', 'button');
    if (rowEl.getAttribute('tabindex') !== '0') rowEl.setAttribute('tabindex', '0');
    if (!isLinkedDraft && (modernMeta || compactRows || isLocked)) {
      const srLabel = buildSessionAccessibleLabel(r, provKey, actInfo || deriveSessionActivity(r), age);
      if (rowEl.getAttribute('aria-label') !== srLabel) rowEl.setAttribute('aria-label', srLabel);
    } else if (rowEl.hasAttribute('aria-label')) {
      rowEl.removeAttribute('aria-label');
    }
    if (rowEl.dataset.ideOpenSession !== r.id) rowEl.dataset.ideOpenSession = r.id;
    if (rowEl.dataset.sessionProv !== provKey) rowEl.dataset.sessionProv = provKey;
    const wantDrag = Boolean(!isArc && !isLinkedDraft && r.id && !String(r.id).startsWith('draft-'));
    if (wantDrag) {
      if (rowEl.getAttribute('draggable') !== 'true') rowEl.setAttribute('draggable', 'true');
    } else if (rowEl.hasAttribute('draggable')) {
      rowEl.removeAttribute('draggable');
    }

    const hasDraft = isLinkedDraft ? true : hasSessionDraft(r.id);
    if (activeIdeRename && activeIdeRename.kind === 'session' && activeIdeRename.id === r.id) {
      syncRowDraftMark(rowEl, hasDraft);
      return;
    }

    const relSig = rcView ? `rc:${rcView.sig}` : relMark ? `${relMark.cls}:${relMark.text}:${relMark.tip}` : '';
    const limSig = limMark ? `${limMark.text}:${limMark.tip}` : '';
    const cutSig = cutMark ? `${cutMark.text}:${cutMark.tip}` : '';
    const acctSig = acctMark ? `${acctMark.label}:${acctMark.tip}` : '';
    const subSig = subMeta
      ? `${isSubRow ? 1 : 0}:${subMeta.subCount || 0}:${subMeta.subCollapsed ? 1 : 0}:${subMeta.subWorking || 0}:${subMeta.subInput || 0}:${subMeta.subUnread || 0}:${subMeta.subDraft ? 1 : 0}:${subMeta.orphanParentTitle || ''}`
      : '';
    // The draft mark is not part of the signature: it is added or removed in place below, so a mark that appears
    // when a press on one of this row's buttons blurs the composer (and saves its draft) never rebuilds the row
    // under that press.
    // r.id leads the signature: a draft row's node adopted by its real id (keyed alias) redraws its buttons' ids.
    // Where the session's waiting prompt is (renderDeliveryPillHtml): the row redraws when that changes.
    const dlvSig = isLinkedDraft ? '' : S.deliverySummary?.(r.id)?.stage || '';
    const sig = `${r.id}|${provKey}|${dotCls}|${isPinnedRow ? 1 : 0}|${canonicalTitle}|${modernMeta ? 1 : 0}|${compactRows ? 1 : 0}|${isLocked ? 1 : 0}|${actInfo?.text || ''}|${actInfo?.kind || ''}|${desk ? 1 : 0}|${neon ? 1 : 0}|${qCnt}|${bgSig}|${age}|${isOpenTab ? 1 : 0}|${canCloseTab ? 1 : 0}|${isArc ? 1 : 0}|${r.unread ? 1 : 0}|${relSig}|${limSig}|${cutSig}|${acctSig}|${hasEndPill ? 1 : 0}|${inChatCount}|${subSig}|${dlvSig}`;
    // Held redraws are keyed by the row node, not the session id, so a draft row adopted by its real id never
    // leaves a draft-id redraw behind.
    if (!rowEl.__dpRowKey) rowEl.__dpRowKey = `row-inner:${++ideRowDeferSeq}`;
    const deferKey = rowEl.__dpRowKey;
    if (rowEl.dataset.rowRenderSig === sig) {
      // This frame matches what the row shows: a redraw held from an earlier frame of this press is stale
      S.domPatch.cancelDeferred(deferKey);
    } else {
      // Patched in place (js/dom-patch.js): the buttons and text nodes that did not change stay the same nodes, and
      // the title, age, hover-button group and each hover button are keyed, so a frame that adds Stop or a pill never
      // turns the pressed node into a different button. While a press is held on this row the patch waits for its
      // release (newest frame wins), except when the row's session id itself changed (a draft adopted by its real
      // id): its buttons must carry the real id before the click lands, and their nodes are kept by key.
      const prevSigId = String(rowEl.dataset.rowRenderSig || '').split('|')[0];
      const idChanged = Boolean(prevSigId) && prevSigId !== String(r.id);
      const html = buildIdeTreeRowInnerHtml(
        r,
        provKey,
        dotCls,
        isPinnedRow,
        qCnt,
        bgInfo,
        age,
        canCloseTab,
        relMark,
        inChatCount,
        hasDraft,
        subMeta,
        hasEndPill,
        rcView,
        modernMeta,
        compactRows,
        actInfo
      );
      const apply = () => {
        rowEl.dataset.rowRenderSig = sig;
        S.domPatch.morphInner(rowEl, html);
        syncRowDraftMark(rowEl, isLinkedDraft ? true : hasSessionDraft(r.id));
      };
      if (idChanged) {
        S.domPatch.cancelDeferred(deferKey);
        apply();
      } else {
        S.domPatch.runWhenPointerFree(rowEl, deferKey, apply);
      }
    }
    syncRowDraftMark(rowEl, hasDraft);
  }

  // A draft row ("draft-new-…") whose real session id has arrived: its tree node is adopted by the real row
  // (keyed patch alias), so a press on the row while the id changes is not lost. Set in bindDraftThreadToRealSession.
  const draftAliasByRealId = new Map();

  // Sessions this page just started (a draft bound to its real id): while the list holds its order under the pointer,
  // these still take their real place at once (applyFrozenIdeOrder, organizeSectionRowsOneLevel), for two minutes.
  const rowPlacedAtOnceUntil = new Map();
  function noteRowPlacedAtOnce(id) {
    const clean = String(id || '').trim();
    if (!clean) return;
    rowPlacedAtOnceUntil.delete(clean);
    rowPlacedAtOnceUntil.set(clean, Date.now() + 120000);
    while (rowPlacedAtOnceUntil.size > 20) rowPlacedAtOnceUntil.delete(rowPlacedAtOnceUntil.keys().next().value);
  }
  // The real id a draft was bound to on this page, or '' (the last bind wins: a certain bind after a guess).
  function realIdBoundFromDraft(draftId) {
    const d = String(draftId || '').trim();
    if (!d) return '';
    let realId = '';
    for (const [rid, did] of draftAliasByRealId) if (did === d) realId = rid;
    return realId;
  }
  // A send that failed after its draft was already bound to a real id (a PC lists a run the moment it starts, and the
  // run can still die before its first message): the real id goes the way the draft does. Returns that id, or ''.
  function undoDraftBind(draftId) {
    const realId = realIdBoundFromDraft(draftId);
    if (!realId) return '';
    draftAliasByRealId.delete(realId);
    rowPlacedAtOnceUntil.delete(realId);
    pendingRowOverrides.delete(realId);
    S.forgetSessionStartDevice(realId);
    const thr = S.threadsCache[realId];
    if (thr && !(Array.isArray(thr.messages) && thr.messages.some((m) => m && !m.optimistic))) delete S.threadsCache[realId];
    if (S.prefs.threadModelConfig) delete S.prefs.threadModelConfig[realId];
    S.liveStreamsByThreadId?.delete?.(realId);
    if (S.pinnedNavThreadId === realId) S.clearPinnedNav?.();
    return realId;
  }
  function isRowPlacedAtOnce(id) {
    const until = rowPlacedAtOnceUntil.get(String(id || ''));
    if (!until) return false;
    if (Date.now() > until) {
      rowPlacedAtOnceUntil.delete(String(id || ''));
      return false;
    }
    return true;
  }

  function reconcileIdeRowsContainer(itemsEl, rows, curSelected, metaById = null) {
    S.domPatch.patchKeyed(itemsEl, rows, {
      key: (r) => metaById?.get(r.id)?.hitHtml ? `hit:${r.id}` :
        metaById?.get(r.id)?.missingParent ? `missing:${r.id}` : `row:${r.id}`,
      alias: (r) => {
        if (metaById?.get(r.id)?.hitHtml) return '';
        const draftId = draftAliasByRealId.get(r.id);
        return draftId ? `row:${draftId}` : '';
      },
      create: () => document.createElement('div'),
      update: (rowEl, r) => {
        const meta = metaById?.get(r.id);
        if (meta?.hitHtml) {
          S.domPatch.setHtml(rowEl, meta.hitHtml);
          return;
        }
        if (meta?.missingParent) {
          S.domPatch.setHtml(rowEl, missingParentHtml(r, meta));
          return;
        }
        patchIdeTreeRowNode(rowEl, r, curSelected, meta || null);
      }
    });
  }

  const IDE_TREE_GROUP_SKELETON_HTML = `
    <div class="ide-tree-group">
      <div class="ide-tree-group-hdr">
        <button type="button" class="ide-tree-group-btn" data-group-act="toggle" aria-expanded="true">
          <span class="ide-chevron-sm"></span>
          <span class="ide-tree-group-name"></span>
          <span class="ide-group-work-slot"></span>
          <span class="ide-group-input-slot"></span>
          <span class="ide-group-unread-slot"></span>
          <span class="ide-group-draft-slot"></span>
          <span class="ide-group-pin-slot"></span>
        </button>
        <div class="ide-tree-group-acts"></div>
        <span class="ide-group-pill tabular"></span>
      </div>
      <div class="ide-tree-group-items"></div>
    </div>`;

  // The tree's direct children, all drawn through one keyed patch (Upgrade Plan Phase 2, B13): group blocks
  // (grp:<id>), the flat search/filter list (tree:flat), the empty line (tree:empty) and the transcript search band
  // (tree:search-band). A state frame never rebuilds the container; only the nodes that changed are touched.
  function reconcileIdeTreeDOM(treeEl, groupSpecs, flatRows, curSelected, flatMetaById = null, extras = {}) {
    const DP = S.domPatch;
    const nodes = (extras.localTabs || []).map(tab => ({ key: 'local:' + tab.id, kind: 'local', tab }));
    if ((!nodes.length || extras.showStatus) && (extras.emptyHtml || extras.emptyText)) {
      nodes.push({
        key: 'tree:empty',
        kind: 'empty',
        html: String(extras.emptyHtml || ''),
        text: String(extras.emptyText || '')
      });
    } else if (groupSpecs) {
      for (const spec of groupSpecs) nodes.push({ key: `grp:${spec.key}`, kind: 'group', spec });
    } else if (Array.isArray(flatRows) && flatRows.length > 0) {
      nodes.push({ key: 'tree:flat', kind: 'flat' });
    }
    if (extras.searchBandHtml) nodes.push({ key: 'tree:search-band', kind: 'band', html: extras.searchBandHtml });
    DP.patchKeyed(treeEl, nodes, {
      key: (n) => n.key,
      create: (n) => {
        if (n.kind === 'group') return DP.elementFromHtml(IDE_TREE_GROUP_SKELETON_HTML);
        const el = document.createElement('div');
        if (n.kind === 'empty') el.className = 'ide-tree-empty';
        if (n.kind === 'band') {
          el.className = 'ide-search-band';
          el.dataset.ideSearchBand = '1';
        }
        if (n.kind === 'flat') {
          el.className = 'ide-tree-group-items';
          el.dataset.flatRoot = '1';
        }
        return el;
      },
      update: (el, n) => {
        if (n.kind === 'local') {
          const { id, title, provider, label } = n.tab;
          const selected = id === curSelected;
          el.className = 'ide-tree-row' + (selected ? ' active' : '');
          const html = `<button type="button" class="ide-local-tab" data-local-tab="${S.esc(id)}"
              data-session-prov="${S.esc(provider)}" aria-current="${selected}" data-micro-tip="${S.esc(title + ' ? ' + label)}">
            <span class="ide-dot open"></span><span class="prov-glyph">${S.PROVIDER_ICONS[provider] || ''}</span>
            <span class="ide-tree-title">${S.esc(title)}</span><span class="ide-tree-age">${S.esc(label)}</span>
          </button><span class="ide-tree-acts"><button type="button" class="ide-row-act"
            data-close-editor-tab="${S.esc(id)}" aria-label="Close ${S.esc(title)}">${S.UI_ICONS.close}</button></span>`;
          if (el.dataset.renderSig !== html) {
            DP.setHtml(el, html);
            el.dataset.renderSig = html;
          }
        } else if (n.kind === 'empty') {
          if (n.html) DP.setHtml(el, n.html);
          else if (el.textContent !== n.text) el.textContent = n.text;
        } else if (n.kind === 'band') {
          DP.setHtml(el, n.html);
        } else if (n.kind === 'flat') {
          reconcileIdeRowsContainer(el, flatRows, curSelected, flatMetaById);
        } else {
          patchIdeTreeGroupNode(el, n.spec, curSelected);
        }
      }
    });
  }

  function patchIdeTreeGroupNode(grpEl, spec, curSelected) {
    const DP = S.domPatch;
    const wantGrpCls = `ide-tree-group${spec.collapsed ? ' collapsed' : ''}`;
    if (grpEl.className !== wantGrpCls) grpEl.className = wantGrpCls;
    if (grpEl.dataset.ideGroup !== spec.key) grpEl.dataset.ideGroup = spec.key;

    const hdrEl = grpEl.querySelector(':scope > .ide-tree-group-hdr');
    if (hdrEl) {
      if (spec.draggable) {
        if (hdrEl.getAttribute('draggable') !== 'true') hdrEl.setAttribute('draggable', 'true');
      } else if (hdrEl.hasAttribute('draggable')) {
        hdrEl.removeAttribute('draggable');
      }
    }

    // The header button is never rebuilt (a press on it is not lost); each badge slot is patched in place and
    // left untouched when its markup did not change.
    const hdrBtn = grpEl.querySelector(':scope > .ide-tree-group-hdr > .ide-tree-group-btn');
    if (hdrBtn) {
      const wantExpanded = spec.collapsed ? 'false' : 'true';
      if (hdrBtn.getAttribute('aria-expanded') !== wantExpanded) hdrBtn.setAttribute('aria-expanded', wantExpanded);
      if (hdrBtn.dataset.groupId !== spec.key) hdrBtn.dataset.groupId = spec.key;
      const slot = (cls) => {
        let el = hdrBtn.querySelector(`:scope > .${cls}`);
        if (!el) {
          el = document.createElement('span');
          el.className = cls;
          hdrBtn.appendChild(el);
        }
        return el;
      };
      DP.setHtml(slot('ide-chevron-sm'), spec.collapsed ? S.CHEVRON_RIGHT_SVG : S.CHEVRON_DOWN_SVG);
      const nameEl = slot('ide-tree-group-name');
      if (!(activeIdeRename && activeIdeRename.kind === 'group' && activeIdeRename.id === spec.key)) {
        if (nameEl.textContent !== spec.name) nameEl.textContent = spec.name;
      }
      const workCnt = countCollapsedGroupWorking(spec.items, spec.collapsed, spec.key);
      const workTip = workCnt === 1 ? '1 session running' : `${workCnt} sessions running`;
      DP.setHtml(
        slot('ide-group-work-slot'),
        workCnt > 0
          ? `<span class="ide-group-work-badge tabular" role="img" aria-label="${workTip}" data-micro-tip="${workTip}"><span class="ide-group-work-dot" aria-hidden="true"></span><span class="ide-group-work-cnt">${workCnt}</span></span>`
          : ''
      );
      const inputCnt = countCollapsedGroupNeedsInput(spec.items, spec.collapsed, spec.key);
      const inputTip = inputCnt === 1 ? '1 session needs input' : `${inputCnt} sessions need input`;
      DP.setHtml(
        slot('ide-group-input-slot'),
        inputCnt > 0
          ? `<span class="ide-group-input-badge tabular" role="img" aria-label="${inputTip}" data-micro-tip="${inputTip}">${S.UI_ICONS.question}<span class="ide-group-input-cnt">${inputCnt}</span></span>`
          : ''
      );
      const unreadCnt = countCollapsedGroupUnread(spec.items, spec.collapsed, spec.key);
      const unreadTip = unreadCnt === 1 ? '1 unread session' : `${unreadCnt} unread sessions`;
      DP.setHtml(
        slot('ide-group-unread-slot'),
        unreadCnt > 0
          ? `<span class="ide-group-unread-badge tabular" role="img" aria-label="${unreadTip}" data-micro-tip="${unreadTip}"><span class="ide-group-unread-dot" aria-hidden="true"></span><span class="ide-group-unread-cnt">${unreadCnt}</span></span>`
          : ''
      );
      const draftCnt = countCollapsedGroupDrafts(spec.items, spec.collapsed, spec.key);
      DP.setHtml(
        slot('ide-group-draft-slot'),
        draftCnt > 0 ? renderCollapsedGroupDraftBadgeHtml(spec.items, spec.collapsed, 'ide-group-draft-badge', spec.key) : ''
      );
      DP.setHtml(
        slot('ide-group-pin-slot'),
        renderCollapsedGroupPinBadgeHtml(spec.items, Boolean(spec.collapsed && spec.key !== 'archived'), 'ide-group-pin-badge')
      );
    }
    const pillEl = grpEl.querySelector(':scope > .ide-tree-group-hdr > .ide-group-pill');
    // A compact snapshot contains only part of History.
    const countTxt = spec.key === 'archived' ? '' : String(spec.items.length);
    if (pillEl && pillEl.hidden !== !countTxt) pillEl.hidden = !countTxt;
    if (pillEl && pillEl.textContent !== countTxt) pillEl.textContent = countTxt;

    const actsEl = grpEl.querySelector(':scope > .ide-tree-group-hdr > .ide-tree-group-acts');
    if (actsEl) {
      const pinnedCls = `ide-tree-group-acts${spec.alwaysShowActions ? ' is-pinned-visible' : ''}`;
      if (actsEl.className !== pinnedCls) actsEl.className = pinnedCls;
      DP.setHtml(actsEl, String(spec.actionsHtml || '').trim());
    }

    let itemsEl = grpEl.querySelector(':scope > .ide-tree-group-items');
    if (spec.collapsed) {
      if (itemsEl) itemsEl.remove();
    } else {
      if (!itemsEl) {
        itemsEl = document.createElement('div');
        itemsEl.className = 'ide-tree-group-items';
        grpEl.appendChild(itemsEl);
      }
      reconcileIdeRowsContainer(itemsEl, spec.displayItems || spec.items, curSelected, spec.metaById || null);
    }
  }

  let lastReleaseLineHtml = '';
  // ISABI release line (v105, user 2026-11-29): every change in line and its place, from the host's poll of the
  // Cloudflare release room (theo-hub unsaved-work.js). appState.releaseQueue = { lock, releasing[], waiting[{pos}],
  // waitingTotal, nextBatchSize, stale[], leftOut[], changedAt, offline } or null. Position 1 is the change the next
  // batch takes first; a holder named after its session ("agy-1a2b3c4d (...)", "claude-1a2b3c4d-...") opens it.
  // Upgrade Plan Phase 2: the line is one status-bar item with a count (#ide-status-release); a click opens the same
  // list as a popover (#ide-sec-release, body #ide-sidebar-release), patched in place through js/dom-patch.js.
  function renderIdeReleaseLine() {
    const secEl = S.$('ide-sec-release');
    const bodyEl = S.$('ide-sidebar-release');
    const countEl = S.$('ide-release-count');
    const statusBtn = S.$('ide-status-release');
    if (!secEl || !bodyEl) return;
    const speed = S.pwaAudit.button();
    // Browser tasks of the paired PC sit under PWA Speed (views.js createBrowserWorkView); '' from an older Hub.
    S.domPatch.setHtml(S.$('ide-pwa-speed'), speed + S.browserWork.activityHtml('ide'));
    const q = releaseQueueWithShipNext(S.appState?.releaseQueue) || (speed ? {} : null);
    const list = (k) => (Array.isArray(q?.[k]) ? q[k] : []);
    const releasing = list('releasing');
    const waiting = list('waiting');
    const stale = list('stale');
    const leftOut = list('leftOut');
    const apps = getAppReleaseRows(q);
    // Release Lanes Phase 5 (views.js buildReleaseTiersView): its block ends the popover. With nothing in line the item
    // still shows, but only while the tiers have news for the owner (a tier ready, a miss, a drill no phone took).
    const tv = q && typeof S.buildReleaseTiersView === 'function' ? S.buildReleaseTiersView(q) : null;
    const progress = S.buildReleaseProgressView(q);
    const lineEmpty = !q || (!progress && !q.lock && !releasing.length && !waiting.length && !stale.length && !leftOut.length && !apps.length);
    const tiersOnly = lineEmpty && Boolean(tv && tv.news > 0);
    if (lineEmpty && !tiersOnly && !speed) {
      if (!secEl.hidden) secEl.hidden = true;
      if (statusBtn) {
        if (!statusBtn.hidden) statusBtn.hidden = true;
        statusBtn.setAttribute('aria-expanded', 'false');
      }
      S.domPatch.clear(bodyEl);
      lastReleaseLineHtml = '';
      return;
    }
    const waitingTotal = Math.max(waiting.length, Number(q.waitingTotal) || 0);
    // App releases count beside the ISABI changes: releasing and left out (no speed counts since 2026-12-18).
    const appsReleasing = apps.filter((e) => e.stage === 'releasing').length;
    const appsLeftOut = apps.filter((e) => e.stage === 'left_out').length;
    const isabiShown = Boolean(q.lock || releasing.length || waiting.length || stale.length || leftOut.length);
    const relCount = releasing.length + appsReleasing;
    const countWords = [];
    if (progress && !isabiShown) countWords.push(progress.summary);
    if (relCount) countWords.push(`${relCount} releasing`);
    if (isabiShown) countWords.push(`${waitingTotal} waiting`);
    const countTxt = tiersOnly
      ? 'Release tiers'
      : countWords.length
        ? countWords.join(' · ')
        : `${apps.length} app release${apps.length > 1 ? 's' : ''}`;
    if (countEl && countEl.textContent !== countTxt) countEl.textContent = countTxt;
    if (statusBtn) {
      if (statusBtn.hidden) statusBtn.hidden = false;
      const n = tiersOnly ? tv.news : releasing.length + waitingTotal + stale.length + leftOut.length + apps.length || progress?.count || 0;
      const cntEl = statusBtn.querySelector('.ide-status-cnt');
      if (cntEl && cntEl.textContent !== String(n)) cntEl.textContent = String(n);
      statusBtn.classList.toggle('is-releasing', relCount > 0 || Boolean(q.lock && !q.lock.expired && !q.lock.stuck));
      statusBtn.classList.toggle(
        'is-attention',
        progress?.attention || leftOut.length > 0 || stale.length > 0 || appsLeftOut > 0 || (tiersOnly && tv.tone === 'is-partial')
      );
      statusBtn.classList.toggle('is-ready', tiersOnly && tv.tone === 'is-ready');
      const tip = tiersOnly
        ? `Release tiers · ${tv.sub}`
        : `Release line · ${countTxt}${leftOut.length + appsLeftOut ? ` · ${leftOut.length + appsLeftOut} left out` : ''}${stale.length ? ` · ${stale.length} stale` : ''}`;
      if (statusBtn.dataset.microTip !== tip) statusBtn.dataset.microTip = tip;
      statusBtn.setAttribute('aria-label', `${tip}. Show the line`);
      statusBtn.setAttribute('aria-expanded', secEl.hidden ? 'false' : 'true');
    }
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
    const rowHtml = (e, cls, badge, right, extraTip, glyph = '', waitingRow = false) => {
      const linked = findRow(e.session);
      const prov = e.session ? (S.liveProviderOf(e.session.provider)) : '';
      // A left-out row draws the host's word for its auto-wake or for the batch it waits for (getReleaseEntryMark).
      const lm = cls === 'is-left' ? getReleaseEntryMark(e, 'wake', 'wait') : null;
      const toneCls = lm?.kind === 'wake' && lm.tone === 'amber' ? ' is-amber' : '';
      const tip = [e.summary, e.branch, e.holder, lm?.tip, extraTip].filter(Boolean).join(' · ');
      const openAttrs = linked
        ? ` role="button" tabindex="0" data-ide-open-session="${S.esc(linked.id)}" data-session-prov="${prov}"`
        : '';
      const retryDev = e.wakeDeviceId || linked?.deviceId || q.bestReleaseQueueDeviceId || '';
      const wakeCtrl = lm
        ? `<span class="ide-rl-wake-pill is-${lm.tone || 'wait'}" data-micro-tip="${S.esc(lm.tip)}">${S.esc(lm.label)}</span>` +
          (lm.retry
            ? `<button type="button" class="ide-link-pill ide-rl-retry-btn" data-rl-retry="${S.esc(e.id)}" data-rl-device="${S.esc(retryDev)}" data-micro-tip="Reset auto-wake guard and retry headless wake now">Retry</button>`
            : '')
        : waitingRow
          ? renderReleaseShipNextHtml(e, q.bestReleaseQueueDeviceId || linked?.deviceId || '', waitingTotal)
          : '';
      return `
        <div class="ide-bg-row ide-rl-row ${cls}${toneCls}" data-dp-key="rl:${S.esc(e.id || e.label || '')}"${openAttrs} data-micro-tip="${S.esc(tip)}">
          ${renderReleaseBadgeHtml(badge, lm?.icon || glyph)}
          ${S.PROVIDER_ICONS[prov] ? `<span class="prov-glyph">${S.PROVIDER_ICONS[prov]}</span>` : ''}
          <span class="ide-bg-copy">
            <span class="ide-bg-title">${S.esc(e.label || e.id)}</span>
            <span class="ide-bg-sub">${S.esc(e.summary || e.branch || '')}</span>
          </span>
          <span class="ide-bg-right tabular">${wakeCtrl}<span class="ide-bg-age">${S.esc(right || '')}</span></span>
        </div>
      `;
    };
    const parts = [];
    if (q.offline) {
      const lastOk = Number(q.lastOkAt) || 0;
      parts.push(
        `<div class="ide-rl-caption is-offline"><span>Cloudflare not reached${lastOk ? `: line as read ${S.esc(shortSidebarAge(lastOk))} ago` : ''}</span></div>`
      );
    }
    const holdCaptions = renderReleaseHoldCaptionsHtml(q);
    if (progress) parts.push(progress.html);
    if (holdCaptions) parts.push(holdCaptions);
    if (q.lock) {
      const l = q.lock;
      const what = l.stuck ? `Lock left by v${l.version || '?'}` : l.version ? `Releasing v${l.version}` : 'Release lock held';
      // v113 (user 2026-12-01): the line reads version + how long only. The holder's name crowded out the duration and
      // the batch rows under it already name the sessions; who holds the lock stays in the hover tip.
      const when = l.stuck ? 'free to take over' : l.expired ? 'lock expired' : shortSidebarAge(l.acquiredAt);
      const lockTip = [l.label, [l.holder, l.pc].filter(Boolean).join(' on ')].filter(Boolean).join(' · ');
      parts.push(
        `<div class="ide-rl-caption" data-micro-tip="${S.esc(lockTip)}"><span>${S.esc(what)}</span><span class="tabular">${S.esc(when || '')}</span></div>`
      );
      for (const e of releasing) parts.push(rowHtml(e, 'is-releasing', 'Releasing', 'in batch', '', 'relShip'));
    }
    if (waiting.length) {
      const cap = Math.max(1, Number(q.nextBatchSize) || 3);
      const activeLock = Boolean(q.lock && !q.lock.expired && !q.lock.stuck);
      const waitCaption = activeLock
        ? (waitingTotal > 1 ? `Waiting · next batch takes up to ${cap}` : 'Waiting · releases next')
        : (q.driverBlocked
            ? `Ready · host driver paused (${S.esc(q.driverBlocked)})`
            : (waitingTotal === 1 ? 'Ready · starting solo release' : `Ready · starting next ${Math.min(waitingTotal, cap)}`));
      parts.push(
        `<div class="ide-rl-caption"><span>${waitCaption}</span><span class="tabular">${waitingTotal}</span></div>`
      );
      waiting.forEach((e, i) => {
        if (i === cap && waiting.length > cap) parts.push('<div class="ide-rl-cut" aria-hidden="true"></div>');
        const pos = Number(e.pos) || i + 1;
        const cliTip = e.cliPos ? `${e.cliPos} of ${waitingTotal + releasing.length} in the release CLI's count` : '';
        const soloTip = !activeLock && q.driverBlocked
          ? `host driver paused (${q.driverBlocked})`
          : (!activeLock && waitingTotal === 1 ? 'solo release, starts without waiting for other changes' : '');
        const hold = getReleaseEntryMark(e, 'hold');
        if (hold) {
          parts.push(
            rowHtml(
              e,
              `is-left${hold.tone === 'amber' ? ' is-amber' : ''}`,
              hold.label,
              hold.label,
              [hold.tip, `${pos} of ${waitingTotal} in line, place kept`, e.drivenBy ? `kept in line by ${e.drivenBy}` : '']
                .filter(Boolean)
                .join(' · '),
              hold.icon,
              true
            )
          );
          return;
        }
        parts.push(
          rowHtml(
            e,
            pos <= cap ? 'is-next' : '',
            `#${pos}`,
            shortSidebarAge(e.queuedAt),
            [e.priority ? 'put first by you: leads the next batch, alone' : '', soloTip, cliTip, e.drivenBy ? `kept in line by ${e.drivenBy}` : '']
              .filter(Boolean)
              .join(' · '),
            '',
            true
          )
        );
      });
      if (waitingTotal > waiting.length) {
        parts.push(`<div class="ide-rl-caption"><span>+${waitingTotal - waiting.length} more waiting</span></div>`);
      }
    } else if (q.lock) {
      parts.push('<div class="ide-rl-caption"><span>Nothing else waiting</span></div>');
    }
    if (stale.length || leftOut.length) {
      parts.push('<div class="ide-rl-caption"><span>Skipped until their session acts</span></div>');
      for (const e of leftOut) parts.push(rowHtml(e, 'is-left', 'Left out', shortSidebarAge(e.leftOutAt), e.why, 'relLeft'));
      for (const e of stale) {
        const h = Number(e.quietHours) || 0;
        const quiet = h >= 24 ? `${Math.floor(h / 24)}d+ quiet` : h ? `${h}h+ quiet` : 'quiet';
        parts.push(rowHtml(e, 'is-stale', 'Stale', quiet, 'no heartbeat from its session for 3h or more', 'relStale'));
      }
    }
    const appRowsHtml = renderAppReleaseRowsHtml(q);
    if (appRowsHtml) parts.push(appRowsHtml);
    if (tv) {
      if (tiersOnly) parts.push('<div class="ide-rl-caption"><span>Nothing in line</span></div>');
      parts.push(`<div class="ide-rl-cut" aria-hidden="true"></div><div class="ide-rl-caption ide-rl-tiers-head"><span>Release tiers · Phase 5</span></div>${tv.html}`);
    }
    const html = parts.join('');
    if (lastReleaseLineHtml !== html || !bodyEl.firstChild) {
      S.domPatch.runWhenPointerFree(bodyEl, 'release-line', () => S.domPatch.setHtml(bodyEl, html));
      lastReleaseLineHtml = html;
    }
  }

  // ---------- Inbox (Upgrade Plan Phase 2) ----------
  // Every request waiting on the owner has one home: the Inbox workbench tab. Pending questions, tool permissions,
  // Claude Code dialogs, plain approvals and sessions waiting for a reply, across sessions and PCs, are listed on the
  // left; the selected one is shown at full width with rendered markdown and its real option buttons. Answers go
  // through the same paths as everywhere else (submitInteractiveQuestionCard, [data-approve-act]): an answer reaches
  // only the request its card showed, an answered card locks, a Claude dialog takes only its own choices.
  // The Inbox is a view over the workbench, not a session: prefs.selectedThreadId and the composer binding (v144)
  // stay with the session underneath while it is shown.
  const INBOX_ANSWERED_KEEP_MS = 12000;
  const inboxAnswered = new Map(); // item key -> { item, at } (an answered card stays, locked, for a short while)
  const inboxApprovalPick = new Map(); // approval key -> 'approve' | 'reject' (keys 1 / 2, then Enter)
  let inboxSelectedKey = '';
  let pendingInboxTarget = null; // { selectKey, approvalId, sessionId, until }
  let lastInboxItemsByKey = new Map();

  function normalizeInboxTargetArg(target) {
    if (!target) return null;
    if (typeof target === 'string') {
      const clean = target.trim();
      return clean ? { selectKey: clean, approvalId: '', sessionId: '' } : null;
    }
    if (typeof target === 'object') {
      const selectKey = String(target.selectKey || target.key || '').trim();
      const approvalId = String(target.approvalId || '').trim();
      const sessionId = String(target.sessionId || target.threadId || '').trim();
      if (selectKey || approvalId || sessionId) {
        return { selectKey, approvalId, sessionId };
      }
    }
    return null;
  }

  function resolveInboxItemKey(items, target) {
    if (!Array.isArray(items) || !items.length || !target) return '';
    if (target.selectKey) {
      const byKey = items.find((it) => it && it.key === target.selectKey);
      if (byKey) return byKey.key;
    }
    if (target.approvalId && target.approvalId !== '1') {
      const byApp = items.find(
        (it) =>
          it &&
          (it.key === `a:${target.approvalId}` ||
            it.meta?.approvalId === target.approvalId ||
            it.approval?.approvalId === target.approvalId ||
            it.approval?.id === target.approvalId)
      );
      if (byApp) return byApp.key;
    }
    if (target.sessionId) {
      const bySess = items.find((it) => it && it.sessionId === target.sessionId);
      if (bySess) return bySess.key;
    }
    return '';
  }

  function inboxProvKey(p) {
    // The Inbox lists requests of any provider THEO answers them for (Codex's since Codex Phase 5).
    return S.providerOfFeature(p, 'headless_approvals');
  }

  function inboxPcName(deviceId) {
    const fleet = typeof S.getUnifiedFleetDevices === 'function' ? S.getUnifiedFleetDevices() : [];
    if (!deviceId || fleet.length <= 1) return '';
    const d = fleet.find((x) => x && x.id === deviceId);
    return d ? String(d.name || d.hostname || '').trim() : '';
  }

  // A question, tool permission or Claude Code dialog: answered only through its own question card (the same test
  // getSessionPendingQuestionsMeta, chat and Pulse use, plus isDialog), never through Approve / Deny.
  function isQuestionLikeApproval(a) {
    return Boolean(
      a &&
        (a.kind === 'question' ||
          a.isToolPermission ||
          a.isDialog ||
          /question/i.test(String(a.toolName || '')) ||
          (Array.isArray(a.questions) && a.questions.length > 0) ||
          (Array.isArray(a.options) && a.options.length > 0))
    );
  }

  function inboxQuestionItem(meta, row, fallback = {}) {
    const qs = meta.questions;
    const kind = S.isAnswerOnPcQuestionList(qs)
      ? 'pc'
      : S.isDialogQuestionList(qs)
        ? 'dialog'
        : qs.some((q) => q && q.isToolPermission)
          ? 'permission'
          : 'question';
    return {
      key: `q:${meta.cardKey}`,
      kind,
      sessionId: meta.sessionId,
      provider: meta.provider,
      title: meta.sessionTitle || 'Session',
      deviceId: String(row?.deviceId || fallback.deviceId || ''),
      at: getRowLastWorkedMs(row) || Number(fallback.at || 0),
      meta,
      prompt: String(qs[0]?.question || '').trim()
    };
  }

  function collectInboxItems() {
    // Claude Desktop chats the owner has hidden stay out of the count and the list (the tree and the host drop them too).
    const hideDesktop = Boolean(S.isClaudeDesktopHidden?.());
    const isHiddenDesktop = (r) => hideDesktop && Boolean(S.isClaudeDesktopRow?.(r));
    const rows = (S.appState?.rows || []).filter((r) => r && r.id && !r.archived && !r.draft && !isHiddenDesktop(r));
    const rowById = new Map(rows.map((r) => [r.id, r]));
    const approvals = Array.isArray(S.appState?.approvals) ? S.appState.approvals : [];
    const items = [];
    // One item per waiting request: a session with two requests lists both. A session's question cards cover its
    // "waiting for a reply" entry; a plain approval of the same session is still its own item.
    const coveredSessions = new Set();
    const coveredRequests = new Set();
    const requestKeyOf = (sessionId, approvalId) => `${sessionId}\u0001${approvalId}`;
    for (const r of rows) {
      for (const meta of getSessionPendingQuestionsMetas(r)) {
        coveredSessions.add(meta.sessionId);
        coveredRequests.add(requestKeyOf(meta.sessionId, meta.approvalId));
        items.push(inboxQuestionItem(meta, r));
      }
    }
    for (const a of approvals) {
      if (!a || !a.sessionId || !a.approvalId || coveredRequests.has(requestKeyOf(a.sessionId, a.approvalId))) continue;
      const row = rowById.get(a.sessionId) || null;
      if (!row && isHiddenDesktop({ id: a.sessionId, claudeDesktop: a.claudeDesktop, origin: a.origin, source: a.source })) continue;
      const sessionCovered = coveredSessions.has(a.sessionId);
      coveredSessions.add(a.sessionId);
      const waitingItem = () => ({
        key: `w:${a.sessionId}`,
        kind: 'waiting',
        sessionId: a.sessionId,
        provider: inboxProvKey(a.provider || row?.provider),
        title: row ? getCanonicalSessionTitle(row, 'Session') : cleanSafeSessionTitle(a.title, 'Session'),
        deviceId: String(a.deviceId || row?.deviceId || ''),
        at: getRowLastWorkedMs(row) || Number(a.at || a.createdAt || 0),
        prompt: 'Waiting for your reply'
      });
      const pushWaitingOnce = () => {
        if (sessionCovered || items.some((it) => it.key === `w:${a.sessionId}`)) return;
        items.push(waitingItem());
      };
      // The host lists a session that waits for a typed reply as a `waiting_session` entry (theo-hub remote.js):
      // it is answered by opening the session, never by Approve / Deny (chat, Pulse and the old banner did the same).
      if (a.kind === 'waiting_session') {
        pushWaitingOnce();
        continue;
      }
      if (isQuestionLikeApproval(a)) {
        // A session the tree does not list (archived, or not in this frame's rows) still gets this request's card,
        // built from the request itself under the same card key the row would use.
        const meta = row
          ? null
          : getSessionPendingQuestionsMetas({ id: a.sessionId, provider: a.provider, title: a.title, deviceId: a.deviceId }).find(
              (m) => m.approvalId === a.approvalId
            ) || null;
        if (meta) {
          coveredRequests.add(requestKeyOf(meta.sessionId, meta.approvalId));
          items.push(inboxQuestionItem(meta, null, { deviceId: a.deviceId, at: a.at || a.createdAt }));
          continue;
        }
        // No card to draw: answered here a moment ago (its locked ghost shows it), or the answered record already
        // holds this text. Never Approve / Deny: the session itself is the only way in.
        if (S.getQuestionDraft(`q-side-${a.sessionId}-${a.approvalId}`)?.submitted) continue;
        pushWaitingOnce();
        continue;
      }
      items.push({
        key: `a:${a.approvalId}`,
        kind: 'approval',
        sessionId: a.sessionId,
        provider: inboxProvKey(a.provider || row?.provider),
        title: row ? getCanonicalSessionTitle(row, 'Session') : cleanSafeSessionTitle(a.title, 'Session'),
        deviceId: String(a.deviceId || row?.deviceId || ''),
        at: Number(a.at || a.createdAt || 0) || getRowLastWorkedMs(row),
        approval: a,
        prompt: String(a.detail || a.toolName || a.title || 'Pending action').trim()
      });
    }
    for (const r of rows) {
      if (coveredSessions.has(r.id) || r.status !== 'waiting' || S.isRowHostOffline?.(r)) continue;
      items.push({
        key: `w:${r.id}`,
        kind: 'waiting',
        sessionId: r.id,
        provider: inboxProvKey(r.provider),
        title: getCanonicalSessionTitle(r, 'Session'),
        deviceId: String(r.deviceId || ''),
        at: getRowLastWorkedMs(r),
        prompt: 'Waiting for your reply'
      });
    }
    items.sort(compareInboxItems);
    return items;
  }

  // Newest first, ties by key: live items and locked ghosts share it, so an answered request keeps its place.
  function compareInboxItems(a, b) {
    return Number(b.at || 0) - Number(a.at || 0) || String(a.key).localeCompare(String(b.key));
  }

  // The live items plus locked ghosts: one answered here a moment ago ("Answered"), and the selected one when it
  // vanished for another reason, answered on another device or closed ("No longer waiting"), so the selection never
  // jumps to a different request under the reader's hands. Ghosts carry no live controls and age out.
  function getInboxDisplayItems() {
    const live = collectInboxItems();
    const now = Date.now();
    const liveKeys = new Set(live.map((i) => i.key));
    for (const [key, prev] of lastInboxItemsByKey) {
      if (liveKeys.has(key) || inboxAnswered.has(key)) continue;
      const answered =
        prev.meta?.cardKey ? Boolean(S.getQuestionDraft(prev.meta.cardKey)?.submitted) : inboxApprovalPick.has(`done:${key}`);
      if (answered) inboxAnswered.set(key, { item: { ...prev, answered: true }, at: now });
      else if (key === inboxSelectedKey) inboxAnswered.set(key, { item: { ...prev, gone: true }, at: now });
    }
    lastInboxItemsByKey = new Map(live.map((i) => [i.key, i]));
    const ghosts = [];
    for (const [key, g] of inboxAnswered) {
      if (liveKeys.has(key) || now - g.at > INBOX_ANSWERED_KEEP_MS) {
        inboxAnswered.delete(key);
        continue;
      }
      ghosts.push(g.item);
    }
    // A pick belongs to one showing of one request: it is forgotten once the request leaves the list, and a request
    // that comes back (the PC refused the answer) needs a fresh pick.
    for (const k of Array.from(inboxApprovalPick.keys())) {
      const isDone = k.startsWith('done:');
      const itemKey = isDone ? k.slice(5) : k;
      if (isDone ? liveKeys.has(itemKey) || !inboxAnswered.has(itemKey) : !liveKeys.has(itemKey)) {
        inboxApprovalPick.delete(k);
        if (isDone && liveKeys.has(itemKey)) inboxApprovalPick.delete(itemKey);
      }
    }
    // Ghosts keep their place in the list (same order as live items), so J / K and the reader's eye never jump.
    return { live, all: ghosts.length ? [...live, ...ghosts].sort(compareInboxItems) : live };
  }

  // An Approve / Deny click inside the Inbox locks its card before the click handler redraws the list, so a
  // double-click never lands on the next request's button (capture phase, ahead of the document handler).
  function noteInboxApprovalClick(e) {
    const btn = e.target?.closest?.('[data-approve-act]');
    const wrap = btn?.closest?.('[data-inbox-detail-key]');
    if (!btn || !wrap) return;
    const key = wrap.dataset.inboxDetailKey || '';
    if (!key || inboxAnswered.has(key) || !lastInboxItemsByKey.has(key)) {
      // A card that is no longer live (or already answered) answers nothing more
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    inboxApprovalPick.set(`done:${key}`, btn.dataset.approveAct === 'reject' ? 'reject' : 'approve');
  }
  S.$('ide-inbox-detail')?.addEventListener('click', noteInboxApprovalClick, true);

  // Desktop only (css hides the pane at 1024 px and below). A window narrowed below that ends the Inbox's turn as
  // the shown editor at once (its tab stays), so widening again never brings it back over a composer in use: the
  // owner reopens it from its tab or the Needs-you row.
  function inboxFitsWidth() {
    return !window.matchMedia || window.matchMedia('(min-width: 1025px)').matches;
  }
  function isInboxActive() {
    return Boolean(S.prefs.inboxOpen && S.prefs.inboxActive && inboxFitsWidth());
  }
  try {
    window.matchMedia?.('(min-width: 1025px)')?.addEventListener?.('change', (e) => {
      const ended = !e.matches && Boolean(S.prefs.inboxActive) && deactivateInbox();
      // The Inbox tab shows only at desktop width: redraw the strip either way while it is open
      if (S.prefs.inboxOpen) syncAndRenderEditorTabs();
      if (ended) S.renderChatView?.(false);
    });
  } catch {}

  // Navigation away (another session, a new session, Home) ends the Inbox's turn as the shown editor; the tab
  // stays in the strip until it is closed.
  function syncInboxView() {
    // The session underneath got its real id (a draft bound to its new session): the Inbox stays over it.
    const selNow = String(S.prefs.selectedThreadId || '');
    if (
      S.prefs.inboxActive &&
      selNow &&
      String(S.prefs.inboxOverThreadId || '') !== selNow &&
      draftAliasByRealId.get(selNow) === String(S.prefs.inboxOverThreadId || '')
    ) {
      S.prefs.inboxOverThreadId = selNow;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    if (
      S.prefs.inboxActive &&
      (!S.prefs.inboxOpen ||
        !inboxFitsWidth() ||
        String(S.prefs.selectedThreadId || '') !== String(S.prefs.inboxOverThreadId || '') ||
        String(S.prefs.composerMode || '') !== String(S.prefs.inboxOverMode || ''))
    ) {
      S.prefs.inboxActive = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    const active = isInboxActive();
    S.$('view-chat')?.classList.toggle('is-inbox-active', active);
    const pane = S.$('ide-inbox-pane');
    if (pane && pane.hidden === active) pane.hidden = !active;
    return active;
  }

  function openInbox(selectKey = '') {
    if (!inboxFitsWidth()) return false;
    const normTarget = normalizeInboxTargetArg(selectKey);
    S.prefs.inboxOpen = true;
    S.prefs.inboxActive = true;
    S.prefs.inboxOverThreadId = String(S.prefs.selectedThreadId || '');
    S.prefs.inboxOverMode = String(S.prefs.composerMode || '');
    if (normTarget) {
      const immediateMatch = resolveInboxItemKey(getInboxDisplayItems().all, normTarget);
      if (immediateMatch) {
        inboxSelectedKey = immediateMatch;
        pendingInboxTarget = null;
      } else {
        pendingInboxTarget = { ...normTarget, until: Date.now() + 15000 };
        if (normTarget.selectKey) inboxSelectedKey = normTarget.selectKey;
      }
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    if (S.prefs.activeTab !== 'chat') S.switchTab('chat');
    syncInboxView();
    syncAndRenderEditorTabs();
    renderInboxPane();
    if (!S.isPinLocked?.()) S.$('ide-inbox-list')?.focus({ preventScroll: true });
    return true;
  }

  function deactivateInbox() {
    if (!S.prefs.inboxActive) return false;
    S.prefs.inboxActive = false;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    syncInboxView();
    return true;
  }

  function closeInbox() {
    const wasActive = isInboxActive();
    S.prefs.inboxOpen = false;
    S.prefs.inboxActive = false;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    syncInboxView();
    syncAndRenderEditorTabs();
    if (wasActive) S.renderChatView(false);
  }

  const INBOX_KIND_LABELS = {
    question: 'Question',
    permission: 'Permission',
    dialog: 'Needs your choice',
    pc: 'Answer on the PC',
    approval: 'Approval',
    waiting: 'Waiting for reply'
  };

  // A one-line cut of text that must not be reformatted (a command, a path); a line break shows as " ↵ ".
  function clipVerbatim(text, max) {
    const s = String(text || '')
      .replace(/\r?\n/g, ' ↵ ')
      .replace(/[ \t\r]+/g, ' ')
      .trim();
    return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
  }

  function inboxItemHtml(it, isSelected) {
    const pc = inboxPcName(it.deviceId);
    const age = shortSidebarAge(it.at);
    // One excerpt path for model text (js/chat.js formatMarkdownExcerpt): never half a code span or bold run (B5).
    // An approval's or a tool permission's line names the command, file or rule it allows, shown verbatim.
    const excerpt =
      it.kind === 'waiting'
        ? S.esc(it.prompt)
        : it.kind === 'approval' || it.kind === 'permission'
          ? `<span class="mono">${S.esc(clipVerbatim(it.prompt, 220))}</span>`
          : S.formatMarkdownExcerpt(it.prompt, { max: 220 });
    return `
      <div class="ide-inbox-item${isSelected ? ' is-selected' : ''}${it.answered ? ' is-answered' : ''}" role="option" aria-selected="${isSelected ? 'true' : 'false'}" data-inbox-select="${S.esc(it.key)}">
        <span class="ide-dot ${it.answered ? 'open' : 'waiting'}"></span>
        <span class="prov-glyph">${S.PROVIDER_ICONS[it.provider]}</span>
        <span class="ide-inbox-item-copy">
          <span class="ide-inbox-item-title">${S.esc(it.title)}</span>
          <span class="ide-inbox-item-sub">${it.answered ? 'Answered' : S.esc(INBOX_KIND_LABELS[it.kind] || 'Request')}${pc ? ` · ${S.esc(pc)}` : ''}</span>
          <span class="ide-inbox-item-prompt">${excerpt}</span>
        </span>
        <span class="ide-inbox-item-age tabular">${S.esc(age)}</span>
      </div>
    `;
  }

  function inboxApprovalCardHtml(it) {
    const a = it.approval || {};
    const prov = inboxProvKey(a.provider || it.provider);
    const pick = inboxApprovalPick.get(it.key) || '';
    const attrs = `data-app-id="${S.esc(a.approvalId)}" data-sess-id="${S.esc(a.sessionId)}" data-prov="${prov}" data-sel="${S.esc(a.selector || '')}"`;
    return `
      <div class="vs-question-card ide-inbox-approval" data-inbox-approval="${S.esc(it.key)}">
        <div class="vs-q-card-top">
          <span class="approval-prov"><span class="prov-glyph">${S.PROVIDER_ICONS[prov]}</span><span>${/*parity:provider_ui_label*/ prov === 'claude' ? 'Claude Code' : prov === 'codex' ? 'Codex' : 'Antigravity'} · Approval</span></span>
          <span class="approval-tool-badge tabular">${S.esc(a.toolName || 'Action')}</span>
        </div>
        ${
          // The command or path being approved is shown exactly as it will run (no markdown: a backslash, "*" or
          // "__" in it must never change), as in the chat and Pulse approval cards; only the title is prose.
          a.detail
            ? `${a.title ? `<div class="vs-q-prompt">${S.formatTurnMarkdown(String(a.title), { inline: true })}</div>` : ''}<div class="approval-detail mono">${S.esc(String(a.detail))}</div>`
            : `<div class="vs-q-prompt">${S.formatTurnMarkdown(String(a.title || a.toolName || 'Pending action'), { inline: true })}</div>`
        }
        <div class="vs-q-actions">
          <button type="button" class="btn-approve${pick === 'approve' ? ' is-picked' : ''}" data-approve-act="approve" ${attrs} data-lbl="${S.esc(a.toolName || 'Accept')}"><span class="vs-q-num tabular">1</span> Approve</button>
          <button type="button" class="btn-reject${pick === 'reject' ? ' is-picked' : ''}" data-approve-act="reject" ${attrs}><span class="vs-q-num tabular">2</span> Deny</button>
        </div>
      </div>
    `;
  }

  function inboxWaitingCardHtml(it) {
    const msgs = S.coalesceThreadMessages(S.threadsCache[it.sessionId]?.messages || []);
    const lastAsst = [...msgs].reverse().find((m) => m && m.role === 'assistant' && String(m.text || '').trim());
    const text = String(lastAsst?.text || '').trim();
    const clipped = text.length > 1600 ? `${text.slice(0, 1600)}…` : text;
    return `
      <div class="vs-question-card ide-inbox-waiting">
        <div class="vs-q-card-top">
          <span class="approval-prov"><span class="prov-glyph">${S.PROVIDER_ICONS[it.provider]}</span><span>${/*parity:provider_ui_label*/ it.provider === 'claude' ? 'Claude Code' : it.provider === 'codex' ? 'Codex' : 'Antigravity'} · Waiting for your reply</span></span>
        </div>
        ${clipped ? `<div class="ide-inbox-last-turn">${S.formatTurnMarkdown(clipped)}</div>` : '<div class="vs-q-opt-desc">Open the session to reply.</div>'}
        <div class="vs-q-actions">
          <button type="button" class="btn-approve" data-ide-open-session="${S.esc(it.sessionId)}" data-session-prov="${it.provider}">Open session to reply</button>
        </div>
      </div>
    `;
  }

  function inboxDetailHtml(it) {
    if (!it) {
      const inner = S.renderSurfaceStateHtml({
        kind: 'empty',
        title: 'Nothing needs you',
        detail: 'Questions, approvals and sessions waiting for a reply show up here.',
        actionLabel: 'Open Home',
        actionAttrs: 'data-ui-state-act="open-home"'
      });
      return `<div class="ide-inbox-empty" data-dp-key="detail:empty">${inner}</div>`;
    }
    const pc = inboxPcName(it.deviceId);
    let body = '';
    if (it.gone) {
      // The selected request left the list without an answer from here: answered on another device or closed.
      body = `<div class="vs-answered-q vs-question-card is-answered ide-inbox-gone"><span class="vs-answered-badge">No longer waiting</span><span class="vs-q-opt-desc">Answered on another device or closed.</span></div>`;
    } else if (it.meta) {
      body = S.renderInteractiveQuestionCardHtml({
        cardKey: it.meta.cardKey,
        sessionId: it.meta.sessionId,
        provider: it.meta.provider,
        approvalId: it.meta.approvalId,
        turnId: it.meta.turnId,
        stepIndex: it.meta.stepIndex,
        selector: it.meta.selector,
        questions: it.meta.questions,
        fromRequest: Boolean(it.meta.fromRequest),
        plainQuestionFallback: Boolean(it.meta.plainQuestionFallback),
        sessionTitle: '',
        isLastTurn: true
      });
    } else if (it.kind === 'approval') {
      body = it.answered
        ? `<div class="vs-answered-q vs-question-card is-answered"><span class="vs-answered-badge">✓ Resolved</span></div>`
        : inboxApprovalCardHtml(it);
    } else {
      body = inboxWaitingCardHtml(it);
    }
    // One wrapper per request (data-dp-key): moving to another request replaces the nodes instead of morphing the
    // pressed button or the focused write-in of one request into those of the next.
    return `
      <div class="ide-inbox-detail-inner" data-dp-key="detail:${S.esc(it.key)}">
        <div class="ide-inbox-detail-head">
          <span class="prov-glyph">${S.PROVIDER_ICONS[it.provider]}</span>
          <span class="ide-inbox-detail-title">${S.esc(it.title)}</span>
          ${pc ? `<span class="ide-inbox-detail-pc">${S.esc(pc)}</span>` : ''}
          <button type="button" class="ide-link-pill" data-ide-open-session="${S.esc(it.sessionId)}" data-session-prov="${it.provider}">Open session</button>
        </div>
        <div class="ide-inbox-detail-body" data-inbox-detail-key="${S.esc(it.key)}">${body}</div>
      </div>
    `;
  }

  // The whole pane redraws at once, from the state of the moment it runs: while a press is held inside the pane the
  // redraw waits for its release (a held redraw is replaced by the newest, never replayed stale).
  function renderInboxPane() {
    return S.runViewBoundary('inbox', 'Inbox', { elId: 'ide-inbox-detail', mode: 'replace', whenVisibleOnly: isInboxActive }, () => {
    const pane = S.$('ide-inbox-pane');
    const listEl = S.$('ide-inbox-list');
    const detailEl = S.$('ide-inbox-detail');
    if (!pane || !listEl || !detailEl || !isInboxActive()) return;
    const DP = S.domPatch;
    DP.runWhenPointerFree(pane, 'inbox-pane', () => {
      if (!isInboxActive()) return;
      const { live, all } = getInboxDisplayItems();
      if (pendingInboxTarget) {
        if (Date.now() >= Number(pendingInboxTarget.until || 0)) {
          pendingInboxTarget = null;
        } else {
          const matchedTarget = resolveInboxItemKey(all, pendingInboxTarget);
          if (matchedTarget) {
            inboxSelectedKey = matchedTarget;
            pendingInboxTarget = null;
          }
        }
      }
      if (!all.some((i) => i.key === inboxSelectedKey)) inboxSelectedKey = all[0]?.key || '';
      const countEl = S.$('ide-inbox-count');
      if (countEl) {
        const txt = live.length === 1 ? '1 waiting' : `${live.length} waiting`;
        if (countEl.textContent !== txt) countEl.textContent = txt;
      }
      if (all.length === 0) {
        const isOffline = Boolean(S.isSurfaceOffline?.());
        const isLoading = !S.appState && !isOffline;
        const listStateHtml = isOffline
          ? S.renderSurfaceStateHtml({
              kind: 'offline',
              title: 'Bridge offline',
              detail: 'Live questions and approvals need a connection.',
              actionLabel: 'Reconnect',
              actionAttrs: 'data-ui-state-act="reconnect"'
            })
          : isLoading
            ? S.renderSurfaceStateHtml({ kind: 'loading', skeletonRows: 3, title: 'Checking requests...' })
            : S.renderSurfaceStateHtml({
                kind: 'empty',
                title: 'Queue clear',
                detail: 'No sessions are waiting on input.'
              });
        const detailStateHtml = isOffline
          ? `<div class="ide-inbox-empty" data-dp-key="detail:offline">${listStateHtml}</div>`
          : isLoading
            ? `<div class="ide-inbox-empty" data-dp-key="detail:loading">${S.renderSurfaceStateHtml({ kind: 'loading', skeletonRows: 2, title: 'Loading request detail...' })}</div>`
            : inboxDetailHtml(null);
        DP.patchKeyed(listEl, [{ key: 'inbox:state', stateHtml: listStateHtml }], {
          key: (it) => it.key,
          create: () => document.createElement('div'),
          update: (el, it) => DP.setOuterHtml(el, `<div class="ide-inbox-list-state">${it.stateHtml}</div>`)
        });
        DP.setHtml(detailEl, detailStateHtml);
      } else {
        DP.patchKeyed(listEl, all, {
          key: (it) => it.key,
          create: () => document.createElement('div'),
          update: (el, it) => DP.setOuterHtml(el, inboxItemHtml(it, it.key === inboxSelectedKey).trim())
        });
        DP.setHtml(detailEl, inboxDetailHtml(all.find((i) => i.key === inboxSelectedKey) || null));
      }
      S.reconcileIdeMicroTip?.();
    });
    });
  }

  function selectInboxItem(key) {
    pendingInboxTarget = null;
    if (!key || key === inboxSelectedKey) return;
    inboxSelectedKey = String(key);
    renderInboxPane();
    const inboxListEl = S.$('ide-inbox-list');
    const doInboxScroll = () => {
      inboxListEl?.querySelector(`[data-inbox-select="${CSS.escape(inboxSelectedKey)}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    if (inboxListEl && S.domPatch?.isPointerHeldWithin?.(inboxListEl)) {
      S.domPatch.runWhenPointerFree(inboxListEl, 'inbox-keep-in-view', doInboxScroll);
    } else {
      doInboxScroll();
    }
  }

  function moveInboxSelection(delta) {
    pendingInboxTarget = null;
    const { all } = getInboxDisplayItems();
    if (!all.length) return;
    const idx = Math.max(0, all.findIndex((i) => i.key === inboxSelectedKey));
    const next = all[Math.max(0, Math.min(all.length - 1, idx + delta))];
    if (next) selectInboxItem(next.key);
  }

  function getSelectedInboxItem() {
    const { all } = getInboxDisplayItems();
    return all.find((i) => i.key === inboxSelectedKey) || null;
  }

  // The detail body of exactly this request, redrawn first if the screen still shows another one.
  function inboxDetailBodyFor(it) {
    const detailEl = S.$('ide-inbox-detail');
    if (!detailEl || !it) return null;
    const find = () =>
      Array.from(detailEl.querySelectorAll('[data-inbox-detail-key]')).find((el) => el.dataset.inboxDetailKey === it.key) || null;
    let body = find();
    if (!body) {
      renderInboxPane();
      body = find();
    }
    return body;
  }

  // Keys 1..9 pick an option of the selected request (in the question block that holds focus, else the first one
  // that offers options); for a plain approval 1 picks Approve and 2 picks Deny. Nothing is sent until Enter.
  function pickInboxOption(optIdx) {
    const it = getSelectedInboxItem();
    if (!it || it.answered || it.gone) return false;
    if (it.kind === 'approval') {
      const act = optIdx === 0 ? 'approve' : optIdx === 1 ? 'reject' : '';
      if (!act) return false;
      inboxApprovalPick.set(it.key, act);
      renderInboxPane();
      return true;
    }
    if (!it.meta) return false;
    const body = inboxDetailBodyFor(it);
    if (!body) return false;
    const focusBlock = document.activeElement?.closest?.('[data-q-block]');
    const blocks = Array.from(body.querySelectorAll('[data-q-block]'));
    const block = (focusBlock && body.contains(focusBlock) ? focusBlock : null) || blocks.find((b) => b.querySelector('[data-q-opt-toggle]')) || null;
    const btn = block?.querySelector(`[data-q-opt-toggle][data-opt-idx="${optIdx}"]`);
    if (!btn) return false;
    S.handleQuestionOptToggle(btn);
    return true;
  }

  // Enter sends only what the owner picked or typed: with nothing chosen it does nothing (the card's own Submit
  // button keeps its Recommended fallback, which for a Claude tool permission is "Yes").
  async function submitInboxSelection() {
    const it = getSelectedInboxItem();
    if (!it || it.answered || it.gone) return false;
    if (it.meta) {
      const body = inboxDetailBodyFor(it);
      if (!body || !body.querySelector('[data-q-submit]')) return false;
      const qs = Array.isArray(it.meta.questions) ? it.meta.questions : [];
      if (S.countDraftSelections(S.getQuestionDraft(it.meta.cardKey), qs.length) === 0) {
        S.showToast(qs.some((q) => Array.isArray(q?.options) && q.options.length) ? 'Pick an option first (1 to 9)' : 'Type an answer first');
        return false;
      }
      await S.submitInteractiveQuestionCard(it.meta.cardKey, false);
      renderInboxPane();
      return true;
    }
    if (it.kind === 'approval') {
      const pick = inboxApprovalPick.get(it.key);
      if (!pick) {
        S.showToast('Press 1 to approve or 2 to deny first');
        return false;
      }
      const btn = inboxDetailBodyFor(it)?.querySelector(`[data-approve-act="${pick}"]`);
      if (!btn) return false;
      inboxApprovalPick.set(`done:${it.key}`, pick);
      btn.click();
      return true;
    }
    const openBtn = inboxDetailBodyFor(it)?.querySelector('[data-ide-open-session]');
    openBtn?.click();
    return Boolean(openBtn);
  }

  // Status-bar popovers (Upgrade Plan Phase 2): the background-task list and the release line open above their
  // count in the sidebar status bar. One is open at a time; an outside click, Escape or opening a session closes it.
  const STATUS_POPOVERS = {
    bgtasks: { pop: 'ide-sec-bgtasks', btn: 'ide-status-bgtasks' },
    release: { pop: 'ide-sec-release', btn: 'ide-status-release' }
  };

  function positionStatusPopover(popEl, btnEl) {
    const sideRect = S.$('ide-explorer-sidebar')?.getBoundingClientRect();
    const btnRect = btnEl?.getBoundingClientRect();
    const vh = window.innerHeight || 800;
    const left = sideRect && sideRect.width > 0 ? sideRect.left + 6 : Math.max(6, btnRect?.left || 6);
    const width = sideRect && sideRect.width > 0 ? sideRect.width - 12 : 288;
    const bottom = btnRect && btnRect.height > 0 ? vh - btnRect.top + 6 : 40;
    popEl.style.left = `${Math.round(left)}px`;
    popEl.style.width = `${Math.round(width)}px`;
    popEl.style.bottom = `${Math.round(bottom)}px`;
    popEl.style.maxHeight = `${Math.max(160, Math.round(vh - bottom - 48))}px`;
  }

  // A popover is placed against the status bar when it opens; a resized window closes it rather than leave it adrift.
  window.addEventListener('resize', () => {
    closeStatusPopovers();
    updateEditorTabsOverflowUi();
  });

  function closeStatusPopovers(except = '') {
    let closed = false;
    for (const [name, ids] of Object.entries(STATUS_POPOVERS)) {
      if (name === except) continue;
      const pop = S.$(ids.pop);
      if (pop && !pop.hidden) {
        pop.hidden = true;
        closed = true;
      }
      S.$(ids.btn)?.setAttribute('aria-expanded', 'false');
    }
    return closed;
  }

  function toggleStatusPopover(which, force = null) {
    const ids = STATUS_POPOVERS[which];
    if (!ids) return false;
    const pop = S.$(ids.pop);
    const btn = S.$(ids.btn);
    if (!pop) return false;
    const open = force === null ? pop.hidden : Boolean(force);
    closeStatusPopovers(which);
    if (open) {
      if (which === 'release') renderIdeReleaseLine();
      pop.hidden = false;
      positionStatusPopover(pop, btn);
    } else {
      pop.hidden = true;
    }
    btn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    return open;
  }

  function getWcoRunningRows() {
    const hideDesktop = Boolean(S.isClaudeDesktopHidden?.());
    return (S.appState?.rows || [])
      .filter(
        (r) =>
          isRunningSession(r) && !(hideDesktop && S.isClaudeDesktopRow?.(r))
      )
      .sort((a, b) => getRowLastWorkedMs(b) - getRowLastWorkedMs(a));
  }

  function syncWcoTitlebarStatus(inboxItems = null) {
    const runBtn = S.$('wco-status-running');
    const runCntEl = S.$('wco-running-count');
    const waitBtn = S.$('wco-status-waiting');
    const waitCntEl = S.$('wco-waiting-count');
    if (!runBtn && !waitBtn) return;
    const runningRows = getWcoRunningRows();
    const runCnt = runningRows.length;
    if (runBtn) {
      runBtn.hidden = runCnt === 0;
      if (runCntEl && runCntEl.textContent !== String(runCnt)) runCntEl.textContent = String(runCnt);
      runBtn.setAttribute('aria-label', runCnt === 1 ? '1 running session' : `${runCnt} running sessions`);
    }
    const items = Array.isArray(inboxItems) ? inboxItems : collectInboxItems();
    const waitCnt = items.length;
    if (waitBtn) {
      waitBtn.hidden = waitCnt === 0;
      if (waitCntEl && waitCntEl.textContent !== String(waitCnt)) waitCntEl.textContent = String(waitCnt);
      waitBtn.setAttribute('aria-label', waitCnt === 1 ? '1 waiting session: open Inbox' : `${waitCnt} waiting sessions: open Inbox`);
    }
  }

  // Clicks of the navigator parts (called from the document click handler in js/app.js; true when handled): the
  // Needs-you row opens the Inbox tab; an Inbox list item selects that request; a status-bar count opens its list as
  // a popover; a sidebar account row pins its floating details;
  // editor-tab overflow & title-bar status pills.
  function handleSidebarNavigatorClick(e) {
    const tabsOverflowBtn = e.target.closest('#btn-editor-tabs-overflow');
    if (tabsOverflowBtn) {
      e.preventDefault();
      e.stopPropagation();
      const menuEl = S.$('ide-context-menu');
      if (menuEl && !menuEl.hidden && Boolean(menuEl.querySelector('.ctx-menu-tab-row'))) {
        closeIdeContextMenu();
        return true;
      }
      if (menuEl && !menuEl.hidden) closeIdeContextMenu(true);
      const specs = Array.isArray(S._lastEditorTabSpecs) ? S._lastEditorTabSpecs : [];
      const reopenId = getReopenableClosedTabId();
      if (menuEl && (specs.length > 0 || reopenId)) {
        resetIdeContextMenuSurface(menuEl);
        const rowsHtml = specs
          .map((sp) => {
            const pCls = sp.isActive ? ' active' : '';
            const checkSvg = sp.isActive ? `<span class="ctx-menu-tab-check">${S.UI_ICONS.check}</span>` : '';
            const subFolder = sp.folder ? `<span class="ctx-menu-tab-sub">${S.esc(sp.folder)}</span>` : '';
            return `<div class="ctx-menu-tab-row${pCls}"><button type="button" class="ctx-menu-item ctx-menu-tab-jump" data-ctx-tab-jump="${S.esc(sp.id)}" data-session-prov="${S.esc(sp.provKey)}">${checkSvg}<span class="ctx-menu-label"><span class="prov-glyph">${sp.provKey === 'home' ? S.UI_ICONS.home : sp.provKey === 'inbox' ? S.UI_ICONS.inbox : S.PROVIDER_ICONS[sp.provKey]}</span><span class="ctx-menu-tab-title">${S.esc(sp.rawTitle)}</span>${subFolder}</span></button>${
              (!sp.isDraft && !sp.isHome) || sp.isInbox
                ? `<button type="button" class="ide-tab-close ctx-menu-tab-close" data-ctx-tab-close="${S.esc(sp.id)}" aria-label="Close ${S.esc(sp.rawTitle)}">${S.UI_ICONS.close}</button>`
                : ''
            }</div>`;
          })
          .join('');
        const reopenRow = reopenId
          ? `<div class="ctx-menu-sep"></div><button type="button" class="ctx-menu-item" data-ctx-menu-act="reopen-closed-tab"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.restore}</span><span>Reopen Closed Tab</span></span><span class="meta-timestamp">Alt+Shift+T</span></button>`
          : '';
        menuEl.innerHTML = rowsHtml + reopenRow;
        const rect = tabsOverflowBtn.getBoundingClientRect();
        // v155.38.4: with no tab cap the list can be taller than the window. It opens just below the button and scrolls
        // within the space left there (css: --tab-menu-max-h on the tab-row menu only), so it never covers the title
        // bar, the phone's status bar or the tab strip, and the open tab is scrolled into view.
        menuEl.style.setProperty('--tab-menu-max-h', `${Math.max(120, Math.floor(window.innerHeight - rect.bottom - 12))}px`);
        menuEl.hidden = false;
        const mRect = menuEl.getBoundingClientRect();
        const mW = mRect.width || 240;
        menuEl.style.left = `${Math.max(8, Math.min(rect.right - mW, window.innerWidth - mW - 8))}px`;
        menuEl.style.top = `${Math.max(0, rect.bottom + 4)}px`;
        menuEl.scrollTop = 0;
        menuEl.querySelector('.ctx-menu-tab-row.active')?.scrollIntoView({ block: 'nearest' });
      }
      return true;
    }
    const ctxTabCloseBtn = e.target.closest('[data-ctx-tab-close]');
    if (ctxTabCloseBtn) {
      e.preventDefault();
      e.stopPropagation();
      closeEditorTab(ctxTabCloseBtn.dataset.ctxTabClose || '');
      closeIdeContextMenu();
      return true;
    }
    const ctxTabJumpBtn = e.target.closest('[data-ctx-tab-jump]');
    if (ctxTabJumpBtn) {
      e.preventDefault();
      e.stopPropagation();
      const tid = ctxTabJumpBtn.dataset.ctxTabJump || '';
      const prov = ctxTabJumpBtn.dataset.sessionProv || '';
      closeIdeContextMenu();
      activateEditorTabById(tid, prov);
      return true;
    }
    const wcoPill = e.target.closest('[data-wco-act]');
    if (wcoPill) {
      e.preventDefault();
      const act = wcoPill.dataset.wcoAct || '';
      closeStatusPopovers();
      if (act === 'waiting') {
        if (!openInbox()) {
          const first = collectInboxItems()[0];
          if (first?.sessionId) activateEditorTabById(first.sessionId, first.provider || '');
          else S.switchTab('pulse');
        }
      } else if (act === 'running') {
        const running = getWcoRunningRows();
        if (running.length > 0) {
          const curIdx = running.findIndex((r) => r.id === S.prefs.selectedThreadId);
          const pick = running[(curIdx + 1) % running.length];
          if (pick) activateEditorTabById(pick.id, pick.provider || '');
        }
      }
      return true;
    }
    const homeInboxBtn = e.target.closest('[data-home-inbox-key]');
    if (homeInboxBtn) {
      e.preventDefault();
      S.haptic?.(8);
      closeStatusPopovers();
      const key = homeInboxBtn.dataset.homeInboxKey || '';
      const sid = homeInboxBtn.dataset.sessionId || '';
      const prov = homeInboxBtn.dataset.sessionProv || '';
      if (!openInbox(key) && sid) {
        activateEditorTabById(sid, prov);
      }
      return true;
    }
    const openInboxBtn = e.target.closest('[data-open-inbox]');
    if (openInboxBtn) {
      e.preventDefault();
      S.haptic?.(8);
      closeStatusPopovers();
      if (!openInbox()) S.switchTab?.('pulse');
      return true;
    }
    const inboxSelectEl = e.target.closest('[data-inbox-select]');
    if (inboxSelectEl) {
      selectInboxItem(inboxSelectEl.dataset.inboxSelect || '');
      return true;
    }
    const statusPopBtn = e.target.closest('[data-status-pop]');
    if (statusPopBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleStatusPopover(statusPopBtn.dataset.statusPop || '');
      return true;
    }
    const refresh = e.target.closest('[data-refresh-usage]');
    if (refresh) {
      e.preventDefault();
      void refreshUsage(refresh);
      return true;
    }
    if (e.target.closest('[data-edit-account-order]')) {
      e.preventDefault();
      setAccountPreview();
      S.openAccountOrder();
      return true;
    }
    if (e.target.closest('#acct-options-btn')) {
      e.preventDefault();
      const options = S.$('acct-options');
      options.hidden = !options.hidden;
      S.$('acct-options-btn').setAttribute('aria-expanded', String(!options.hidden));
      return true;
    }
    const group = e.target.closest('[data-acct-group]');
    if (group) {
      e.preventDefault();
      const key = group.dataset.acctGroup;
      const folded = new Set(S.prefs.foldedAccountProviders);
      if (folded.has(key)) folded.delete(key);
      else folded.add(key);
      S.prefs.foldedAccountProviders = [...folded];
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      setAccountPreview();
      renderIdeSidebar();
      S.renderPulseView();
      return true;
    }
    const sideAcctToggle = e.target.closest('[data-side-acct-toggle]');
    if (sideAcctToggle) {
      e.preventDefault();
      const id = sideAcctToggle.dataset.sideAcctToggle;
      sideAcctToggle.focus({ preventScroll: true });
      if (previewPinned && previewAccount === id) setAccountPreview();
      else setAccountPreview(id, true);
      return true;
    }
    return false;
  }

  const INBOX_MODAL_IDS = [
    'cmd-modal',
    'conn-modal',
    'notif-modal',
    'acct-signin-modal',
    'acct-details-modal',
    'link-parent-modal',
    'shortcuts-modal'
  ];

  function handleEditorTabKeydown(e) {
    if (S.isPinLocked?.() || e.defaultPrevented) return false;
    const gate = S.$('auth-first-gate');
    if (gate && !gate.hidden) return false;
    const ae = document.activeElement;
    const inField = Boolean(
      ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
    );
    const anyModalOpen =
      Boolean(S.$('title-preview-dialog')?.open || S.$('session-rename-dialog')?.open) ||
      INBOX_MODAL_IDS.some((id) => {
        const el = S.$(id);
        return Boolean(el && !el.hidden);
      });
    const shortcutsEl = S.$('shortcuts-modal');
    const shortcutsOpen = Boolean(shortcutsEl && !shortcutsEl.hidden);
    if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (inField) return false;
      if (anyModalOpen && !shortcutsOpen) return false;
      e.preventDefault();
      S.toggleShortcutsModal?.();
      return true;
    }
    if (anyModalOpen) return false;
    const lowKey = String(e.key || '').toLowerCase();
    if (
      lowKey === 't' &&
      e.shiftKey &&
      ((e.altKey && !e.ctrlKey && !e.metaKey) || ((e.ctrlKey || e.metaKey) && !e.altKey))
    ) {
      if (inField && !ae?.closest?.('.main-stage')) return false;
      if (reopenClosedEditorTab()) {
        e.preventDefault();
        return true;
      }
      return false;
    }
    const isCtrlTab = e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Tab';
    const isAltBacktick =
      e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'Backquote' || e.key === '`' || e.key === '~');
    if (isCtrlTab || isAltBacktick) {
      if (switchMruEditorTab(Boolean(e.shiftKey))) {
        e.preventDefault();
        return true;
      }
    }
    return false;
  }

  function handleEditorTabKeyup(e) {
    if (!mruCycleOrder.length) return;
    if (e.key === 'Control' || e.key === 'Alt' || e.type === 'blur') {
      mruCycleOrder = [];
      mruCycleIdx = 0;
      const activeId = isInboxActive() ? '__inbox__' : String(S.prefs.selectedThreadId || '').trim();
      if (activeId && activeId !== '__new__') noteActiveEditorTabMru(activeId);
    }
  }

  // Keys (called from the window keydown handler in js/app.js; true when the key is taken). Escape closes a
  // status-bar popover. While the Inbox is shown, J / K (or the arrows) move between requests, 1..9 pick an option
  // of the selected one and Enter sends it through the same answer path as a click. They act only when focus is on
  // the page itself or inside the Inbox; a control elsewhere keeps its own keys.
  function handleInboxKeydown(e) {
    if (e.key === 'Escape' && closeStatusPopovers()) {
      e.preventDefault();
      return true;
    }
    if (S.prefs.activeTab !== 'chat' || !isInboxActive() || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) {
      return false;
    }
    const ae = document.activeElement;
    const inField = Boolean(
      ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
    );
    const onPage = !ae || ae === document.body || ae === document.documentElement;
    const inPane = Boolean(ae?.closest?.('#ide-inbox-pane'));
    const anyModalOpen =
      Boolean(S.$('title-preview-dialog')?.open || S.$('session-rename-dialog')?.open) ||
      INBOX_MODAL_IDS.some((id) => {
        const el = S.$(id);
        return Boolean(el && !el.hidden);
      });
    if (inField || anyModalOpen || !(onPage || inPane)) return false;
    const k = e.key;
    if (k === 'j' || k === 'J' || k === 'ArrowDown') {
      e.preventDefault();
      moveInboxSelection(1);
      return true;
    }
    if (k === 'k' || k === 'K' || k === 'ArrowUp') {
      e.preventDefault();
      moveInboxSelection(-1);
      return true;
    }
    if (/^[1-9]$/.test(k) && !e.shiftKey) {
      if (pickInboxOption(Number(k) - 1)) e.preventDefault();
      return true;
    }
    if (k === 'Enter' && !e.shiftKey) {
      // A focused option sends the pick (its own Enter would only toggle it off again); any other focused button,
      // link or role=button keeps its own Enter; otherwise Enter sends the selected request's pick.
      const isOption = Boolean(ae?.matches?.('[data-q-opt-toggle]'));
      if (!isOption && ae?.matches?.('button, a, [role="button"], summary')) return true;
      e.preventDefault();
      submitInboxSelection();
      return true;
    }
    return false;
  }

  // The `Needs you · N` row in the sidebar opens the Inbox; hidden when nothing waits.
  function renderNeedsYouRow() {
    const rowEl = S.$('ide-needs-you-row');
    const { live } = isInboxActive() ? getInboxDisplayItems() : { live: collectInboxItems() };
    if (rowEl) {
      const n = live.length;
      const wantHidden = n === 0;
      if (rowEl.hidden !== wantHidden) rowEl.hidden = wantHidden;
      const cntEl = S.$('ide-needs-you-count');
      if (cntEl && cntEl.textContent !== String(n)) cntEl.textContent = String(n);
      const peekEl = S.$('ide-needs-you-peek');
      const peek = n > 0 ? live[0].title : '';
      if (peekEl && peekEl.textContent !== peek) peekEl.textContent = peek;
      const tip = n === 0 ? '' : n === 1 ? `1 request waits on you · ${peek}` : `${n} requests wait on you · Open the Inbox`;
      if (rowEl.dataset.microTip !== tip) rowEl.dataset.microTip = tip;
      rowEl.setAttribute('aria-label', n === 1 ? 'Needs you: 1 request. Open the Inbox' : `Needs you: ${n} requests. Open the Inbox`);
      rowEl.classList.toggle('is-active', isInboxActive());
    }
    syncWcoTitlebarStatus(live);
    if (isInboxActive()) renderInboxPane();
    return live.length;
  }

  function renderIdeSidebar() {
    syncLeftSessionRead();
    return S.runViewBoundary('sidebar', 'Explorer Sidebar', { elId: 'ide-sidebar-tree', mode: 'replace' }, () => {
    const accountsEl = S.$('ide-sidebar-accounts');
    const acctsCountEl = S.$('ide-accounts-count');
    const secBgTasksEl = S.$('ide-sec-bgtasks');
    const bgHeadingEl = S.$('ide-bgtasks-heading');
    const bgCountEl = S.$('ide-bgtasks-count');
    const bgUnpinBtn = S.$('ide-bgtasks-unpin');
    const bgStopAllBtn = S.$('ide-bgtasks-stop-all');
    const sidebarBgEl = S.$('ide-sidebar-bgtasks');
    const countEl = S.$('ide-sidebar-count');
    const treeEl = S.$('ide-sidebar-tree');
    if (!treeEl) return;
    const treeHeld = Boolean(S.domPatch?.isPointerHeldWithin?.(treeEl));
    // A start can bind before the press but first appear in a frame during it.
    // Recompute placement on release, retaining the hover order of older rows.
    if (treeHeld && [...rowPlacedAtOnceUntil.keys()].some(isRowPlacedAtOnce)) {
      S.domPatch.runWhenPointerFree(treeEl, 'place-started-session', renderIdeSidebar);
    }
    const prevTreeScrollTop = treeEl.scrollTop;
    const scrollHostEl = treeEl.closest('.ide-sidebar-scroll');
    const prevHostScrollTop = scrollHostEl ? scrollHostEl.scrollTop : 0;
    treeEl.classList.toggle('is-press-held', treeHeld);
    const finishTreeScroll = () => {
      if ((treeHeld || prevTreeScrollTop > 0) && treeEl.scrollTop !== prevTreeScrollTop) treeEl.scrollTop = prevTreeScrollTop;
      if (scrollHostEl && prevHostScrollTop > 0 && scrollHostEl.scrollTop !== prevHostScrollTop) {
        scrollHostEl.scrollTop = prevHostScrollTop;
      }
      if (tabReveal?.scroll) {
        tabReveal.scroll = false;
        scrollIdeTreeRowIntoView(tabReveal.id, { block: 'center' });
      }
    };

    // 1. Accounts & Usage compact VS Code Hub cards + Pending Login + Exception Host Health Cards
    renderIdePendingLoginBanner();
    renderAccountDetailsModal();
    renderIdeHostHealthCards();
    const hide3pSide = S.isThirdPartyQuotaHidden();
    const sideSortBtn = S.$('ide-acct-sort-btn');
    const syncSideSortBtn = (sortByHeadroom, hasMultiPerProvider) => {
      if (!sideSortBtn) return;
      sideSortBtn.hidden = !(hasMultiPerProvider || sortByHeadroom);
      sideSortBtn.setAttribute('aria-pressed', sortByHeadroom ? 'true' : 'false');
      sideSortBtn.classList.toggle('active', sortByHeadroom);
      sideSortBtn.dataset.microTip = sortByHeadroom
        ? 'By headroom: on (click for manual order)'
        : 'By headroom: off (manual order · click to sort by remaining quota)';
      sideSortBtn.setAttribute(
        'aria-label',
        sortByHeadroom ? 'Sorted by headroom (click for manual order)' : 'Sort accounts by remaining quota headroom'
      );
    };
    if (accountsEl) {
      const { ordered, sameProvCounts, sortByHeadroom, hasMultiPerProvider } = S.getOrderedPulseQuotaCards();
      syncSideSortBtn(sortByHeadroom, hasMultiPerProvider);
      S.$('ide-acct-order-btn').hidden = !S.canEditAccountOrder(ordered);
      accountsEl.dataset.acctSort = sortByHeadroom ? 'headroom' : 'manual';
      const signedInCards = ordered.filter(({ acct }) => S.isSignedInQuotaCard(acct));
      const configuredCards = ordered.filter(
        ({ acct, provKey }) => S.isSignedInQuotaCard(acct) || S.hasConfiguredAccountIdentity?.(acct, provKey)
      );
      const currentHost = accountHost();
      if (accountViewHost && currentHost !== accountViewHost) {
        previewAccount = '';
        previewPinned = false;
        clearTimeout(previewTimer);
        accountRefreshState = null;
      }
      accountViewHost = currentHost;
      const selected = signedInCards.find(entry => entry.id === previewAccount);
      if (acctsCountEl) {
        acctsCountEl.hidden = configuredCards.length === 0;
        acctsCountEl.textContent = String(configuredCards.length);
      }
      const nowMs = Date.now();
      const canReorderSide =
        !sortByHeadroom &&
        ordered.length > 1 &&
        ordered.every(({ acct, provKey }) => S.isSignedInQuotaCard(acct) || S.hasConfiguredAccountIdentity?.(acct, provKey));
      const toneOf = (pct, provKey, isThirdParty = false, isStale = false) =>
        isStale
          ? 'stale'
          : pct >= 90
            ? 'crit'
            : pct >= 78
              ? 'warn'
              : isThirdParty
                ? 'third-party'
                : /*parity:provider_quota_bars*/ (provKey === 'claude' ? 'claude' : provKey === 'antigravity' ? 'agy' : provKey === 'codex' ? 'codex' : '');
      const renderSidePoolChip = (pool) => {
        if (!pool) return '';
        if (!pool.eligible) {
          return `<span class="ide-pool-tag is-ineligible" data-pool-status="${S.esc(pool.key)}:ineligible">${S.esc(pool.ineligibleReason || 'Ineligible')}</span>`;
        }
        if (pool.stale) {
          return `<span class="ide-pool-tag is-stale" data-pool-status="${S.esc(pool.key)}:stale">${S.esc(pool.staleLabel)}</span>`;
        }
        if (pool.unknown) {
          return `<span class="ide-pool-tag is-unknown" data-pool-status="${S.esc(pool.key)}:unknown">Unknown</span>`;
        }
        if (pool.resetPassed) {
          return `<span class="ide-pool-tag is-reset" data-pool-status="${S.esc(pool.key)}:reset">Window idle</span>`;
        }
        if (pool.exhausted) {
          return `<span class="ide-pool-tag is-crit" data-pool-status="${S.esc(pool.key)}:exhausted">Exhausted</span>`;
        }
        return `<span class="ide-pool-tag is-fresh" data-pool-status="${S.esc(pool.key)}:fresh">Eligible</span>`;
      };
      const cardHtmlFor = (entry) => {
        const { acct, provKey, isArraySource, snapshotStale, snapshotAt } = entry;
        const sameProvCards = ordered.filter((x) => x.provKey === provKey).map((x) => x.acct);
        const info = S.inspectAccountUsageCard(acct, provKey, {
          nowMs,
          hide3p: /*parity:third_party_quota_toggle*/ provKey === 'antigravity' && hide3pSide,
          sameProvCards,
          isArraySource: isArraySource !== false,
          snapshotStale: Boolean(snapshotStale),
          snapshotAt: Number(snapshotAt || 0)
        });
        const acctId = info.id;
        const label = info.providerLabel || S.providerLabel(provKey);
        if (!info.signedIn) {
          if (info.hasIdentity) {
            const runTagHtml =
              info.runningCount > 0
                ? `<span class="ide-acct-badge is-running tabular" data-acct-badge="running">Running ${info.runningCount}</span>`
                : '';
            const signedOutTip = `${label} · ${info.identityFull} · ${info.eligibilityLabel}`;
            return `
              <div class="ide-acct-card is-compact is-offline is-signed-out" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${provKey}">
                <div class="ide-acct-row">
                  <span class="ide-acct-toggle is-static" data-micro-tip="${S.esc(signedOutTip)}" aria-label="${S.esc(`${label} account ${info.identityShort}: ${signedOutTip}`)}">
                    <span class="ide-acct-line-top">
                      <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                      <span class="ide-acct-plan">${S.esc(label)}</span>
                      ${info.identityShort ? `<span class="ide-acct-role"><span class="ide-acct-role-inner"><span class="ide-acct-role-text">${S.esc(info.identityShort)}</span></span></span>` : ''}
                    </span>
                    <span class="ide-acct-line-badges">
                      <span class="ide-acct-badge is-ineligible" data-acct-badge="eligibility">${S.esc(info.recoverLogin ? 'Signed out' : info.eligibilityLabel)}</span>
                      ${runTagHtml}
                    </span>
                  </span>
                  <div class="ide-acct-actions">
                    <button type="button" class="ide-acct-use-btn" data-account-add-remote="${provKey}" ${info.recoverLogin ? 'data-recover-login="1"' : ''}>${info.recoverLogin ? 'Sign in again' : '+ Sign in'}</button>
                    <button type="button" class="ide-acct-icon-btn" data-acct-ctx-menu="${S.esc(acctId)}" data-acct-prov="${provKey}" data-micro-tip="Account actions" aria-label="Account actions">${S.UI_ICONS.more}</button>
                  </div>
                </div>
              </div>
            `;
          }
          return `
            <div class="ide-acct-card is-compact is-offline" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${provKey}">
              <div class="ide-acct-row">
                <span class="ide-acct-toggle is-static">
                  <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                  <span class="ide-acct-plan">${S.esc(label)}</span>
                </span>
                <div class="ide-acct-actions">
                  <button type="button" class="ide-acct-use-btn" data-account-add-remote="${provKey}">+ Sign in</button>
                </div>
              </div>
            </div>
          `;
        }
        const isActive = info.isDefault;
        const multi = (sameProvCounts[provKey] || 1) > 1;
        const isExpanded = selected === entry;
        const plan = info.shortPlan;
        const nick = info.nickname;
        const badgeTxt = info.identityShort;
        const limits = info.limits;
        const compact = S.compactAccount(info);
        const allStale = info.pools.length > 0 && info.pools.every((p) => p.stale);
        const refresh = accountRefreshState?.id === acctId ? accountRefreshState : null;
        const renderSideRow = (bEval, isThirdParty) => {
          const l = bEval.raw || bEval;
          const known = bEval.known;
          const pct = bEval.resetPassed || !known ? 0 : bEval.pct ?? 0;
          const current = known && !bEval.stale;
          const pctTxt = current ? `${pct}% used` : '—';
          const last = bEval.stale && known ? `Last reading ${pct}%` : '';
          const meta = (!refresh?.failed && bEval.renewalText) || [last, bEval.resetText].filter(Boolean).join(' · ');
          return `
            <div class="ide-qrow tabular${bEval.stale ? ' is-stale' : ''}">
              <div class="ide-qlabels">
                <span class="ide-qlbl">${S.esc(stripLedgerSuffix(l.label || bEval.label))}</span>
                <strong>${pctTxt}</strong>
              </div>
              ${current ? `<div class="ide-qtrack"><div class="ide-qfill ${toneOf(pct, provKey, isThirdParty)}" style="width:${pct}%"></div></div>` : ''}
              ${meta ? `<span class="ide-qrst">${S.esc(meta)}</span>` : ''}
            </div>
          `;
        };
        let barsHtml = '';
        if (!limits.length && info.pools.every((p) => !p.bars.length && p.eligible)) {
          const emptyTxt = info.accountUsageStale
            ? `${info.freshnessLabel || 'Stale'} · Refresh required`
            : acct?.usageMessage || 'Usage unknown';
          barsHtml = `<div class="ide-acct-empty-usage">${S.esc(emptyTxt)}</div>`;
        } else if (/*parity:third_party_quota_toggle*/ provKey === 'antigravity') {
          const gemPool = info.pools.find((p) => p.key === 'gemini') || null;
          const tpPool = info.pools.find((p) => p.key === '3p') || null;
          const rawTpBars = limits.filter((l) => S.isThirdPartyQuotaBar(l));
          if (hide3pSide) {
            if ((!gemPool || !gemPool.bars.length) && rawTpBars.length) {
              barsHtml = `<div class="q-pool-hidden-note"><span>Claude &amp; GPT hidden</span><button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="show" aria-label="Show Claude and GPT quota bars">Show</button></div>`;
            } else if (rawTpBars.length && gemPool) {
              barsHtml = `<div class="ide-qpool-group" data-quota-pool="gemini"><div class="ide-qpool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderSidePoolChip(gemPool)}<button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="show" aria-label="Show Claude and GPT quota bars">+ Claude &amp; GPT</button></div>${gemPool.bars.map((b) => renderSideRow(b, false)).join('')}</div>`;
            } else {
              barsHtml =
                gemPool && gemPool.bars.length
                  ? `<div class="ide-qpool-group" data-quota-pool="gemini"><div class="ide-qpool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderSidePoolChip(gemPool)}</div>${gemPool.bars.map((b) => renderSideRow(b, false)).join('')}</div>`
                  : `<div class="ide-acct-empty-usage">${S.esc(gemPool?.summaryText || acct?.usageMessage || 'Usage unknown')}</div>`;
            }
          } else if (tpPool) {
            const gemBody =
              gemPool && gemPool.bars.length
                ? gemPool.bars.map((b) => renderSideRow(b, false)).join('')
                : `<div class="ide-acct-empty-usage">${S.esc(gemPool?.summaryText || 'Usage unknown')}</div>`;
            const tpBody = tpPool.bars.length
              ? tpPool.bars.map((b) => renderSideRow(b, true)).join('')
              : `<div class="ide-acct-empty-usage">${S.esc(tpPool.summaryText || 'Usage unknown')}</div>`;
            const gemHtml = `<div class="ide-qpool-group" data-quota-pool="gemini"><div class="ide-qpool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderSidePoolChip(gemPool)}</div>${gemBody}</div>`;
            const tpHtml = `<div class="ide-qpool-3p" data-quota-pool="3p"><div class="ide-qpool-head"><span class="q-pool-dot third-party"></span><span class="q-pool-title">Claude &amp; GPT pool</span>${renderSidePoolChip(tpPool)}<button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="hide" aria-label="Hide Claude and GPT quota bars">Hide</button></div>${tpBody}</div>`;
            barsHtml = gemHtml + tpHtml;
          } else {
            barsHtml =
              gemPool && gemPool.bars.length
                ? `<div class="ide-qpool-group" data-quota-pool="gemini"><div class="ide-qpool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span>${renderSidePoolChip(gemPool)}</div>${gemPool.bars.map((b) => renderSideRow(b, false)).join('')}</div>`
                : `<div class="ide-acct-empty-usage">${S.esc(gemPool?.summaryText || 'Usage unknown')}</div>`;
          }
        } else if (info.pools.length > 1) {
          barsHtml = info.pools
            .map((pool) => {
              const pBody = pool.bars.length
                ? pool.bars.map((b) => renderSideRow(b, false)).join('')
                : `<div class="ide-acct-empty-usage">${S.esc(pool.summaryText)}</div>`;
              return `<div class="ide-qpool-group" data-quota-pool="${S.esc(pool.key)}"><div class="ide-qpool-head"><span class="q-pool-title">${S.esc(pool.label)}</span>${renderSidePoolChip(pool)}</div>${pBody}</div>`;
            })
            .join('');
        } else {
          const onlyPool = info.pools[0] || null;
          barsHtml =
            onlyPool && onlyPool.bars.length
              ? onlyPool.bars.map((b) => renderSideRow(b, false)).join('')
              : `<div class="ide-acct-empty-usage">${S.esc(onlyPool?.summaryText || 'Usage unknown')}</div>`;
        }
        const isEditingLabel = Boolean(
          activeInlineAcctEdit && activeInlineAcctEdit.accountId === acctId && activeInlineAcctEdit.surface === 'sidebar'
        );
        const editRowHtml = isEditingLabel
          ? `<form class="ide-acct-edit-row" data-acct-label-form="${S.esc(acctId)}" data-acct-prov="${provKey}"><input type="text" class="ide-acct-inline-edit" value="${S.esc(activeInlineAcctEdit.value ?? nick)}" placeholder="Label (e.g. Work, Personal)" maxlength="32" autocomplete="off"><button type="submit" class="ide-link-pill">Save</button><button type="button" class="ide-link-pill" data-acct-label-cancel="1">Cancel</button></form>`
          : '';
        const defaultTag = isActive ? '<span data-acct-badge="default">Default</span>' : '';
        const running = info.runningCount > 0
          ? `<span data-acct-badge="running">Running ${info.runningCount}</span>` : '';
        const restriction = info.quotaNotice ? `<span class="acct-warning">${S.esc(info.quotaNotice)}</span>` : info.allPoolsEligible && info.eligible ? ''
          : `<span data-acct-badge="eligibility">${S.esc(info.eligibilityLabel)}</span>`;
        const freshness = refresh?.busy ? 'Refreshing…' : refresh?.failed ? 'Refresh failed' :
          info.quotaNotice || (allStale ? info.freshnessLabel || 'Stale' : info.accountUsageStale ? '' : info.freshnessLabel);
        const actions = `<div class="acct-tools">
          ${!isActive ? `<button type="button" data-account-switch="${S.esc(acctId)}" data-account-prov="${provKey}">Set as default</button>` : ''}
          <button type="button" data-acct-ctx-menu="${S.esc(acctId)}" data-acct-prov="${provKey}">More actions ⋯</button>
        </div>`;
        return `
          <div class="ide-acct-card is-compact acct-entry${isActive ? ' is-active' : ''}${multi ? ' is-multi' : ''}${isExpanded ? ' is-expanded' : ' collapsed'}${allStale ? ' all-stale' : ''}" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${provKey}"${canReorderSide ? ' draggable="true"' : ''}>
            <div class="ide-acct-row">
              <button type="button" class="acct-disclosure" data-side-acct-toggle="${S.esc(acctId)}" aria-expanded="${isExpanded}" aria-haspopup="dialog" aria-label="${S.esc(label)} account: ${S.esc(compact.description)}">
                ${compact.html}
              </button>
            </div>
            ${editRowHtml}
            ${isExpanded ? `<div class="acct-preview" popover="manual" role="dialog" aria-label="${S.esc(label)} usage">
              <div class="acct-profile">
                <button type="button" class="acct-close" aria-label="Close account details">${S.UI_ICONS.close}</button>
                <strong>${S.esc(badgeTxt || label)}</strong> ${running}
                <div>${S.esc(label)} · ${S.esc(plan)} ${defaultTag}</div>
                ${info.identityFull !== badgeTxt ? S.esc(info.identityFull) : ''}
                ${restriction}
                ${compact.warning && compact.warning !== info.eligibilityLabel ? `<span class="acct-warning">${S.esc(compact.warning)}</span>` : ''}
              </div>
              <div class="acct-reading"><span role="status">${S.esc(freshness)}</span>
                <button type="button" data-refresh-usage="${S.esc(acctId)}" data-account-prov="${provKey}" aria-disabled="${Boolean(refresh?.busy)}">${refresh?.failed ? 'Retry' : 'Refresh'}</button>
              </div>
              <div class="ide-qstack">${info.quotaNotice && !limits.length ? '' : barsHtml}</div>
              ${actions}
            </div>` : actions}
          </div>
        `;
      };
      const typingSidebarLabel = Boolean(
        activeInlineAcctEdit &&
          activeInlineAcctEdit.surface === 'sidebar' &&
          document.activeElement &&
          accountsEl.contains(document.activeElement) &&
          document.activeElement.matches('.ide-acct-inline-edit')
      );
      if (!typingSidebarLabel) {
        const focused = document.activeElement;
        const focusId = focused?.closest?.('.acct-entry')?.dataset.quotaCardId;
        const focusAttr = ['data-side-acct-toggle', 'data-refresh-usage', 'data-acct-ctx-menu', 'data-account-switch']
          .find((attr) => focused?.hasAttribute(attr));
        const rows = [];
        for (const [i, entry] of ordered.entries()) {
          const provider = entry.provKey;
          if (ordered[i - 1]?.provKey !== provider) rows.push({ group: provider });
          if (!S.prefs.foldedAccountProviders.includes(provider)) rows.push(entry);
        }
        S.domPatch.patchKeyed(accountsEl, rows, {
          key: entry => entry.group ? `provider:${entry.group}` : `acct:${entry.id}`,
          create: () => document.createElement('div'),
          update: (el, entry) => S.domPatch.setOuterHtml(el, entry.group
            ? S.accountGroupHeader(entry.group, sameProvCounts[entry.group]) : cardHtmlFor(entry).trim())
        });
        if (previewAccount) positionAccountPreview(accountsEl);
        if (focusId && focusAttr && !focused.isConnected) {
          Array.from(accountsEl.querySelectorAll('.acct-entry')).find((c) => c.dataset.quotaCardId === focusId)
            ?.querySelector(`[${focusAttr}]`)?.focus({ preventScroll: true });
        }
      }
    } else {
      if (sideSortBtn) {
        const { sortByHeadroom, hasMultiPerProvider } = S.getOrderedPulseQuotaCards();
        syncSideSortBtn(sortByHeadroom, hasMultiPerProvider);
      }
    }

    // 2. Needs you (Upgrade Plan Phase 2): one row counts every request waiting on the owner across sessions and PCs
    // and opens the Inbox tab, their one home. The sidebar no longer repeats them as a banner or a QUESTIONS card.
    const devFilter =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? S.prefs.selectedDeviceFilter
        : '';
    renderNeedsYouRow();

    // 3. Session Manager Tree + Interactive QUESTIONS & SIDE AGENTS Sections
    const hideDesktop = S.isClaudeDesktopHidden();
    const query = (S.$('ide-sidebar-search')?.value || '').trim().toLowerCase();
    const rawHostRows = historySource(false, query).filter(
      (r) => r && r.id && (!devFilter || !r.deviceId || r.deviceId === devFilter)
    );
    const hasDesktopRows = rawHostRows.some(S.isClaudeDesktopRow);
    // The phone's copy sits with the list's other tools in Filters.
    for (const hideDesktopChip of [S.$('ide-hide-desktop-chip'), S.$('btn-sess-hide-desktop')]) {
      if (!hideDesktopChip) continue;
      hideDesktopChip.hidden = !(hasDesktopRows || hideDesktop);
      hideDesktopChip.classList.toggle('active', hideDesktop);
      hideDesktopChip.setAttribute('aria-pressed', hideDesktop ? 'true' : 'false');
      hideDesktopChip.textContent = hideDesktop ? 'Desktop Hidden' : 'Hide Desktop';
      hideDesktopChip.dataset.microTip = hideDesktop
        ? 'Show Claude Desktop app chats'
        : 'Hide Claude Desktop app chats';
    }
    const smartFoldOn = Boolean(S.isSmartFoldEnabled?.());
    const smartFoldBtn = S.$('ide-smart-fold-btn');
    if (smartFoldBtn) {
      smartFoldBtn.classList.toggle('active', smartFoldOn);
      smartFoldBtn.setAttribute('aria-pressed', smartFoldOn ? 'true' : 'false');
      smartFoldBtn.dataset.microTip = smartFoldOn
        ? 'Smart Fold on: showing open tab chats only'
        : 'Smart Fold: hide chats not open in a tab';
    }
    syncCompactSidebarButton();
    const visibleHostRows = withLinkedGroups(hideDesktop ? rawHostRows.filter((r) => !S.isClaudeDesktopRow(r)) : rawHostRows);
    const dates = recentSections(visibleHostRows);
    const allRows = visibleHostRows.filter(r => !r.archived && (S.prefs.sidebarFilter !== 'all' || dates.get(r.id) !== 'archived'));
    const archivedRows = visibleHostRows.filter(r => dates.get(r.id) === 'archived').map(r => r.archived ? r : { ...r, archived: true });
    const filterSourceRows = S.prefs.sidebarFilter === 'archived' ? archivedRows : query && S.prefs.sidebarFilter === 'all' ? visibleHostRows : allRows;
    // Rows per provider (Codex rows since Codex Phase 4); a saved filter for a provider with no rows reads All.
    // A saved send can have a tab for days without receiving a session id.
    // Give local tabs navigation only, never host commands or a second session row.
    const localCandidates = [];
    if (['all', 'open'].includes(S.prefs.sidebarFilter)) {
      const host = new Map((S.appState?.rows || []).filter(Boolean).map(r => [r.id, r]));
      const listed = new Set(filterSourceRows.map(r => r.id));
      for (const id of S.prefs.openEditorTabs || []) {
        if (listed.has(id)) continue;
        const row = host.get(id);
        const thread = row || S.threadsCache[id];
        if (!thread || (hideDesktop && S.isClaudeDesktopRow(thread))) continue;
        const delivery = thread.cloudSend;
        const device = thread.deviceId || delivery?.deviceId || delivery?.targetDeviceId;
        if (devFilter && device && device !== devFilter) continue;
        if (row ? dates.get(id) !== 'archived' || (row.archived && !S.prefs.historyTabs?.includes(id))
          : !id.startsWith('draft-new-') && !isRealCachedThread(thread)) continue;
        const title = editorTabTitle(thread);
        const provider = S.providerOfFeature(thread.provider, 'provider_ui_label');
        const label = row ? 'History' : delivery?.state === 'failed' ? 'Saved prompt' :
          S.deliverySummary?.(id)?.label || (id.startsWith('draft-new-') ? 'Draft' : '');
        // Keep cache-only conversations in the tab strip until the Hub lists them.
        if (!label) continue;
        localCandidates.push({ id, title, provider, label });
      }
    }
    const provCounts = S.countRowsByProvider([...filterSourceRows, ...localCandidates]);
    const provScope = S.providerScopeFor(S.prefs.sidebarProvider, provCounts);
    const localTabs = localCandidates.filter(tab => S.rowInProviderScope(tab, provScope) &&
      (!query || [tab.title, tab.provider, tab.label].join(' ').toLowerCase().includes(query)));
    const provCountAll = provCounts.all;
    const provBarEl = S.$('ide-provider-bar');
    // The bar shows when two providers or more have sessions; each provider's button only when it has some.
    const provShown = S.providersWithRows(provCounts).length;
    if (provBarEl) {
      provBarEl.hidden = provShown < 2;
      // Four buttons (All and three providers) leave no room for names: marks and counts, as the narrow sidebar does.
      if (provBarEl.classList.contains('is-crowded') !== provShown > 2) provBarEl.classList.toggle('is-crowded', provShown > 2);
    }
    // The total shows once: the provider row's "All N" carries it, so the SESSIONS header count appears only
    // while that row is hidden (one provider has no sessions). Both read the same number (archived rows too).
    if (countEl) {
      countEl.textContent = String(provCountAll);
      const showHeaderCount = !provBarEl || provBarEl.hidden;
      if (countEl.hidden === showHeaderCount) countEl.hidden = !showHeaderCount;
    }
    if (S.$('ide-prov-count-all')) S.$('ide-prov-count-all').textContent = String(provCountAll);
    document.querySelectorAll('#ide-provider-bar .ide-provider-tab[data-side-prov]').forEach((btn) => {
      const prov = btn.dataset.sideProv;
      if (prov !== 'all') {
        const n = Number(provCounts[prov] || 0);
        const cntEl = btn.querySelector('.ide-prov-count');
        if (cntEl && cntEl.textContent !== String(n)) cntEl.textContent = String(n);
        if (btn.hidden !== (n === 0)) btn.hidden = n === 0;
      }
      const on = prov === provScope;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    // 3B. Background tasks (Upgrade Plan Phase 2): one status-bar item with a count; a click opens the same list as a
    // popover (#ide-sec-bgtasks, body #ide-sidebar-bgtasks). Pinning a session's tasks still narrows the list.
    const curSelected = isNewSessionMode() ? '__new__' : String(S.prefs.selectedThreadId || '');
    if (tabReveal && tabReveal.id !== curSelected) tabReveal = null;
    if (secBgTasksEl && sidebarBgEl) {
      let pinnedRow = S.prefs.pinnedBgSessionId
        ? allRows.find((r) => r.id === S.prefs.pinnedBgSessionId)
        : null;
      if (S.prefs.pinnedBgSessionId && !pinnedRow) {
        S.prefs.pinnedBgSessionId = '';
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
      const bgEntries = [];
      let cappedExtraRunning = 0;
      if (pinnedRow) {
        const { allTasks, runningCount } = S.getSessionBackgroundTasks(pinnedRow, S.threadsCache[pinnedRow.id]);
        for (const t of allTasks.slice(0, 12)) {
          bgEntries.push({ row: pinnedRow, task: t });
        }
        const shownRun = allTasks.slice(0, 12).filter((t) => t.state === 'running').length;
        cappedExtraRunning = Math.max(0, runningCount - shownRun);
      } else {
        const seenEntryKeys = new Set();
        for (const r of allRows) {
          if (S.isRowHostOffline?.(r)) continue;
          if (!S.rowInProviderScope(r, provScope)) continue;
          const { allTasks, runningCount } = S.getSessionBackgroundTasks(r, S.threadsCache[r.id]);
          let rowRunningSeen = 0;
          for (const t of allTasks) {
            const isActiveTask =
              t.state === 'running' || t.state === 'stalled' || t.state === 'interrupted';
            if (isActiveTask) {
              const eKey = `${r.id}:${t.id}`;
              if (!seenEntryKeys.has(eKey)) {
                seenEntryKeys.add(eKey);
                bgEntries.push({ row: r, task: t });
                if (t.state === 'running') rowRunningSeen++;
              }
            }
          }
          cappedExtraRunning += Math.max(0, runningCount - rowRunningSeen);
        }
      }
      const runningBgCount =
        bgEntries.filter((e) => e.task.state === 'running').length + cappedExtraRunning;
      if (bgHeadingEl) {
        const head = pinnedRow ? `PINNED · ${String(pinnedRow.title || 'Session').slice(0, 14)}` : 'BACKGROUND TASKS';
        if (bgHeadingEl.textContent !== head) bgHeadingEl.textContent = head;
      }
      if (bgUnpinBtn) bgUnpinBtn.hidden = !pinnedRow;
      if (bgStopAllBtn) bgStopAllBtn.hidden = runningBgCount === 0;
      if (bgCountEl) {
        bgCountEl.textContent = runningBgCount > 0 ? `${runningBgCount} live` : String(bgEntries.length);
        bgCountEl.classList.toggle('is-live', runningBgCount > 0);
      }
      const hasAnyBg = Boolean(pinnedRow || bgEntries.length);
      const statusBgBtn = S.$('ide-status-bgtasks');
      if (statusBgBtn) {
        if (statusBgBtn.hidden === hasAnyBg) statusBgBtn.hidden = !hasAnyBg;
        const n = runningBgCount > 0 ? runningBgCount : bgEntries.length;
        const cntEl = statusBgBtn.querySelector('.ide-status-cnt');
        if (cntEl && cntEl.textContent !== String(n)) cntEl.textContent = String(n);
        statusBgBtn.classList.toggle('is-live', runningBgCount > 0);
        // v155.12.0 silent-task cue: the count turns amber while a live command's output has gone silent
        const silentLead = S.getLongestBgSilence?.(bgEntries.map((e) => e.task)) || null;
        statusBgBtn.classList.toggle('is-silent', Boolean(silentLead));
        const tip = `${
          pinnedRow
            ? `Background tasks of ${pinnedRow.title || 'the pinned session'}`
            : runningBgCount === 1
              ? '1 background task running'
              : runningBgCount > 1
                ? `${runningBgCount} background tasks running`
                : `${bgEntries.length} background task${bgEntries.length === 1 ? '' : 's'} need a look`
        }${silentLead ? ` · one silent for ${silentLead.age}` : ''}`;
        if (statusBgBtn.dataset.microTip !== tip) statusBgBtn.dataset.microTip = tip;
        statusBgBtn.setAttribute('aria-label', `${tip}. Show the list`);
        statusBgBtn.setAttribute('aria-expanded', secBgTasksEl.hidden ? 'false' : 'true');
      }
      if (!hasAnyBg) {
        if (!secBgTasksEl.hidden) secBgTasksEl.hidden = true;
        statusBgBtn?.setAttribute('aria-expanded', 'false');
        S.domPatch.clear(sidebarBgEl);
      } else {
        const bgItems = bgEntries.length
          ? bgEntries.slice(0, 10).map(({ row, task }) => ({ key: `bg:${row.id}:${task.id}`, row, task }))
          : [{ key: 'bg:empty' }];
        S.domPatch.patchKeyed(sidebarBgEl, bgItems, {
          key: (x) => x.key,
          create: () => document.createElement('div'),
          update: (el, x) => {
            if (!x.task) {
              const bgEmptyInner = S.renderSurfaceStateHtml({
                kind: 'empty',
                title: 'No side agents or tasks in pinned session.',
                actionLabel: 'Show all',
                actionAttrs: 'data-bg-side-act="unpin"'
              });
              return S.domPatch.setOuterHtml(
                el,
                `<div class="ide-tree-empty ide-bg-empty">${bgEmptyInner}</div>`
              );
            }
            const { row, task } = x;
            const provKey = S.providerOfFeature(row.provider, 'provider_ui_label');
            const isRun = task.state === 'running';
            const bgIcon =
              task.kind === 'subagent'
                ? S.UI_ICONS.subagent
                : task.kind === 'timer' || task.kind === 'cron'
                  ? S.UI_ICONS.timer
                  : S.UI_ICONS.terminal;
            const rawTaskTitle = String(task.subagentRole || task.summary || task.command || task.id || '').trim();
            const titleTxt = (rawTaskTitle ? redactSessionTitleSecrets(rawTaskTitle) : '') || 'Side Agent';
            const subTxt = `${S.getBgKindLabel(task.kind)} · ${getCanonicalSessionTitle(row, 'Session')}`;
            const ageStr = task.startedAt ? shortSidebarAge(task.startedAt) : isRun ? 'live' : 'done';
            // v155.12.0 silent-task cue: a live command gone silent reads "silent 25m" (the ticker keeps the minutes)
            const silence = typeof S.silentAgeHtml === 'function' ? S.getBgTaskSilence?.(task) || null : null;
            const ageHtml = silence
              ? `<span class="ide-bg-age is-silent">silent ${S.silentAgeHtml(silence)}</span>`
              : `<span class="ide-bg-age">${S.esc(ageStr)}</span>`;
            return S.domPatch.setOuterHtml(
              el,
              `<div class="ide-bg-row${isRun ? ' is-running' : ''}${silence ? ' is-silent' : ''}" role="button" tabindex="0" data-insp-open-agent="${S.esc(task.id)}" data-sess-id="${S.esc(row.id)}" data-session-prov="${provKey}"><span class="ide-bg-ico${isRun ? ' is-running' : ''}">${bgIcon}</span><span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span><span class="ide-bg-copy"><span class="ide-bg-title">${S.esc(titleTxt)}</span><span class="ide-bg-sub">${S.esc(subTxt)}</span></span><span class="ide-bg-right tabular">${ageHtml}${
                isRun
                  ? `<button type="button" class="ide-bg-stop" data-bg-act="stop-task" data-sess-id="${S.esc(row.id)}" data-task-id="${S.esc(task.fullId || task.id)}" data-prov="${provKey}" aria-label="Stop ${S.esc(titleTxt)}">${S.UI_ICONS.stop}</button>`
                  : ''
              }</span></div>`
            );
          }
        });
      }
    }

    // 3C. ISABI release line (fleet-wide: the same line whichever PC is shown)
    renderIdeReleaseLine();

    const provActiveRows = allRows.filter((r) => S.rowInProviderScope(r, provScope));
    const isRowNeedsInput = (r) => r.status === 'waiting' || getSessionPendingQuestionCount(r) > 0;
    // Drafts filter (v149): the filter ends by itself once no chat in the whole list holds a draft (the last one was
    // sent), counted across providers, hosts and hidden Desktop chats so a narrower view never switches it off for
    // good. An empty list means rows have not arrived yet, and a pointer in the tree means a press may be under way
    // (its blur can save the draft that empties the list), so the filter is kept until both have passed.
    const draftsFreeze = isIdeTreeFrozen();
    const linkedDraftAny = getLinkedNewDraftRow(allRows);
    const linkedDraftInProv = Boolean(linkedDraftAny && S.rowInProviderScope(linkedDraftAny, provScope));
    const everyLiveRow = (S.appState?.rows || []).filter((r) => r && r.id && !r.archived);
    const linkedDraftAll = getLinkedNewDraftRow(everyLiveRow);
    const hasLinkedNewDraft = hasSessionDraft('__new__');
    const draftRowCount = provActiveRows.filter((r) => hasSessionDraft(r.id)).length + (linkedDraftInProv && hasLinkedNewDraft ? 1 : 0);
    const draftsAnywhere = everyLiveRow.some((r) => hasSessionDraft(r.id)) || Boolean(linkedDraftAll && hasLinkedNewDraft);
    if (S.prefs.sidebarFilter === 'drafts' && everyLiveRow.length > 0 && !draftsAnywhere) {
      if (draftsFreeze) {
        ideDeferredTreeOrderChanged = true;
      } else {
        S.prefs.sidebarFilter = 'all';
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
    }
    const draftsFilterOn = S.prefs.sidebarFilter === 'drafts';
    syncIdeDraftsChip(
      draftRowCount,
      provActiveRows.filter((r) => isLeftBehindDraft(r.id)).length +
        (linkedDraftInProv && isLeftBehindDraft('__new__') ? 1 : 0)
    );
    // The desktop sidebar has no separate Active toggle: the chips below are its status filters. Input keeps its
    // filter but carries no count, because the Needs you row above is the one place that counts waiting requests.
    const filterChipCounts = {
      working: provActiveRows.filter(isRunningSession).length,
      unread: provActiveRows.filter(isUnreadConversation).length
    };
    const FILTER_CHIP_LABELS = {
      all: 'All',
      working: 'Running',
      needs_input: 'Input',
      unread: 'Unread',
      open: 'Open',
      archived: 'History'
    };
    document.querySelectorAll('#ide-sidebar-filters .ide-fchip[data-side-filter]').forEach((btn) => {
      const key = btn.dataset.sideFilter || '';
      btn.classList.toggle('active', key === S.prefs.sidebarFilter);
      const baseLbl = FILTER_CHIP_LABELS[key];
      if (!baseLbl) return;
      const cnt = Number(filterChipCounts[key] || 0);
      const cntTxt = cnt > 99 ? '99' : String(cnt);
      const wantHtml =
        cnt > 0
          ? `<span>${baseLbl}</span><span class="ide-fchip-cnt tabular">${cntTxt}</span>`
          : `<span>${baseLbl}</span>`;
      if (btn.dataset.chipRenderSig !== `${baseLbl}:${cntTxt}:${cnt > 0 ? 1 : 0}`) {
        btn.dataset.chipRenderSig = `${baseLbl}:${cntTxt}:${cnt > 0 ? 1 : 0}`;
        btn.innerHTML = wantHtml;
      }
    });

    const groups = Array.isArray(S.appState?.groups) ? S.appState.groups : [];
    const groupIds = new Set(groups.map((g) => g.id));
    for (const gid of Array.from(sessionCreatedGroupIds)) {
      if (!groupIds.has(gid)) sessionCreatedGroupIds.delete(gid);
    }
    const searchEl = S.$('ide-sidebar-search');
    const q = (searchEl?.value || '').trim().toLowerCase();
    searchEl?.closest('.ide-search-wrap')?.classList.toggle('has-query', Boolean(q));

    const smartFoldActive = Boolean(S.isSmartFoldEnabled?.()) && !q && S.prefs.sidebarFilter === 'all';
    const linkedDraftAllowOrphan = Boolean(
      !q &&
        linkedDraftInProv &&
        (S.prefs.sidebarFilter === 'all' ||
          S.prefs.sidebarFilter === 'open' ||
          (S.prefs.sidebarFilter === 'drafts' && (hasLinkedNewDraft || isNewSessionMode())))
    );
    const linkedDraftParentId =
      S.prefs.sidebarFilter !== 'archived' && linkedDraftInProv ? linkedDraftAny?.parentId || '' : '';
    // The new tab drops its recent row beside the open desktop sidebar (css/theo.css) only while this list is not
    // narrowed by Smart Fold, a status chip, a provider, a PC or a search (a collapsed group still badges its rows).
    // A provider counts only while its row is shown: with the row hidden one provider has no sessions, so a provider
    // saved earlier still lists everything.
    document.documentElement.classList.toggle(
      'sidebar-list-narrowed',
      Boolean(
        smartFoldActive ||
          q ||
          S.prefs.sidebarFilter !== 'all' ||
          (provScope !== 'all' && provBarEl && !provBarEl.hidden) ||
          (S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all')
      )
    );
    const freezeSmartFold = Boolean(smartFoldActive && isIdeTreeFrozen());
    if (!smartFoldActive) {
      lastRenderedSmartFoldSections.clear();
      lastContextParents.clear();
    }
    const nextDraftsFilterIds = new Set();

    const contextParents = new Set();
    let rawFiltered = filterSourceRows.filter((r) => {
      if (!S.rowInProviderScope(r, provScope)) return false;
      if (S.prefs.sidebarFilter === 'working' && !isRunningSession(r)) return false;
      if (S.prefs.sidebarFilter === 'needs_input' && !isRowNeedsInput(r)) return false;
      if (S.prefs.sidebarFilter === 'unread' && !isUnreadConversation(r)) return false;
      if (S.prefs.sidebarFilter === 'open' && !isSidebarTab(r) && !(linkedDraftAllowOrphan && r.id === linkedDraftParentId)) return false;
      if (draftsFilterOn) {
        // Like Smart Fold's hover freeze: a row drawn last time stays while the pointer is in the tree, so a
        // draft cleared by a press's blur never pulls a row out from under that press.
        if (hasSessionDraft(r.id)) {
          nextDraftsFilterIds.add(r.id);
        } else if (draftsFreeze && !q && lastRenderedDraftsFilterIds.has(r.id)) {
          ideDeferredTreeOrderChanged = true;
          nextDraftsFilterIds.add(r.id);
        } else {
          return false;
        }
      }
      if (q) {
        const grpName = r.group ? groups.find((g) => g.id === r.group)?.name || '' : '';
        const aliases = getSafeSessionAliases(r).join(' ');
        const hay = `${getCanonicalSessionTitle(r, '')} ${aliases} ${r.folder || ''} ${r.branch || ''} ${r.model || ''} ${r.provider || ''} ${grpName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (smartFoldActive) {
      rawFiltered = smartFoldRows(rawFiltered, dates, linkedDraftAllowOrphan ? linkedDraftParentId : '',
        groupIds, { contextParents, desktop: true, freeze: freezeSmartFold });
    }
    if (smartFoldActive && !freezeSmartFold) {
      lastContextParents = contextParents;
      lastRenderedSmartFoldSections.clear();
      for (const row of rawFiltered) {
        if (!contextParents.has(row.id)) lastRenderedSmartFoldSections.set(row.id, dates.get(row.id));
      }
    }
    if (!draftsFilterOn) {
      lastRenderedDraftsFilterIds.clear();
    } else if (!draftsFreeze || q) {
      lastRenderedDraftsFilterIds.clear();
      for (const id of nextDraftsFilterIds) lastRenderedDraftsFilterIds.add(id);
    }

    const priorityIds = q ? null : getPrioritySessionIds(S.appState?.rows, isSidebarTab);
    const filtered = q ? rawFiltered : rawFiltered.sort(makeSessionListComparator(priorityIds));
    const linkedDraftParentVisible = Boolean(
      linkedDraftAny &&
        linkedDraftInProv &&
        S.prefs.sidebarFilter !== 'archived' &&
        filtered.some((r) => r && r.id === linkedDraftAny.parentId)
    );
    const linkedDraftRow = linkedDraftParentVisible || linkedDraftAllowOrphan ? linkedDraftAny : null;
    const showContentSearch = q.length >= 3;
    const contentHits = showContentSearch
      ? getFilteredTranscriptHits({
          query: q,
          providerFilter: provScope,
          deviceFilter: S.prefs.selectedDeviceFilter || 'all',
          excludeIds: new Set(filtered.map((r) => r.id).filter(Boolean))
        })
      : [];
    const tsState = S.transcriptSearchState || {};
    const searchIsLoading = Boolean(
      showContentSearch &&
        tsState.loading &&
        String(tsState.query || '').trim().toLowerCase() === q
    );
    const partialSearch = showContentSearch && (tsState.partial || historyViews.get(false)?.partial);

    const hasVisibleSmartFoldEmptyGroup = Boolean(
      !q &&
        S.prefs.sidebarFilter !== 'archived' &&
        groups.some(
          (g) =>
            g &&
            ((activeIdeRename && activeIdeRename.kind === 'group' && activeIdeRename.id === g.id) ||
              sessionCreatedGroupIds.has(g.id))
        )
    );

    if (
      filtered.length === 0 &&
      !linkedDraftRow &&
      !hasVisibleSmartFoldEmptyGroup &&
      !contentHits.length &&
      !searchIsLoading
    ) {
      const emptyTxt =
        S.prefs.sidebarFilter === 'archived'
          ? 'No sessions in history.'
          : allRows.length === 0
            ? 'No sessions synced yet.'
            : showContentSearch
              ? partialSearch
                ? 'No matches in the sessions searched so far.'
                : tsState.includeOutput
                  ? 'No matches in titles or conversations.'
                  : 'No matches in titles or messages.'
              : smartFoldActive && S.prefs.sidebarFilter === 'all'
                ? 'No open session tabs · Turn off Smart Fold to view all chats.'
                : S.prefs.sidebarFilter === 'drafts'
                  ? draftsAnywhere
                    ? 'No unsent drafts here · Other providers, hosts or hidden Desktop chats hold some.'
                    : 'No unsent drafts.'
                  : 'No matching sessions.';
      const isOfflineEmpty = allRows.length === 0 && Boolean(S.isSurfaceOffline?.());
      const isLoadingEmpty = !S.appState && !isOfflineEmpty;
      const hasResettableFilter = Boolean(
        q ||
          S.prefs.sidebarFilter !== 'all' ||
          provScope !== 'all' ||
          draftsFilterOn ||
          (S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all')
      );
      const emptyStateHtml = isOfflineEmpty
        ? S.renderSurfaceStateHtml({
            kind: 'offline',
            title: 'Bridge offline',
            detail: 'Cached sessions will appear once reconnected.',
            actionLabel: 'Reconnect',
            actionAttrs: 'data-ui-state-act="reconnect"'
          })
        : isLoadingEmpty
          ? S.renderSurfaceStateHtml({ kind: 'loading', skeletonRows: 4, title: 'Loading sessions...' })
          : S.renderSurfaceStateHtml({
              kind: 'empty',
              title: emptyTxt,
              ...(smartFoldActive && S.prefs.sidebarFilter === 'all' && !draftsFilterOn && !q
                ? { actionLabel: 'Show all sessions', actionAttrs: 'data-toggle-smart-fold="1"' }
                : hasResettableFilter
                  ? { actionLabel: 'Reset filters', actionAttrs: 'data-ui-state-act="reset-side-filters"' }
                  : { actionLabel: 'New session', actionAttrs: 'data-ui-state-act="new-session"' })
            });
      reconcileIdeTreeDOM(treeEl, null, null, curSelected, null, {
        localTabs,
        showStatus: isLoadingEmpty || isOfflineEmpty,
        emptyText: emptyTxt,
        emptyHtml: emptyStateHtml,
        searchBandHtml: showContentSearch
          ? buildSearchFooterHtml(q, [], partialSearch)
          : ''
      });
      S.reconcileIdeMicroTip();
      finishTreeScroll();
      return;
    }

    if (!q && S.prefs.sidebarFilter !== 'archived') {
      const smartFoldScope = S.prefs.sidebarFilter !== 'archived';
      const linkedDraftGroupKey = linkedDraftRow
        ? linkedDraftRow.group && groupIds.has(linkedDraftRow.group)
          ? linkedDraftRow.group
          : 'ungrouped'
        : '';
      const orderedGroups = sortGroupsByOrder(groups, S.prefs.groupOrder);
      const visibleCustom = [];
      for (const g of orderedGroups) {
        const gItems = applyFrozenIdeOrder(
          g.id,
          filtered.filter((r) => r.group === g.id),
          false
        );
        if (
          (S.prefs.sidebarFilter !== 'all' || smartFoldActive) &&
          gItems.length === 0 &&
          linkedDraftGroupKey !== g.id &&
          !(activeIdeRename && activeIdeRename.kind === 'group' && activeIdeRename.id === g.id) &&
          !sessionCreatedGroupIds.has(g.id)
        ) {
          continue;
        }
        visibleCustom.push({ g, gItems });
      }
      const groupSpecs = [];
      for (let gi = 0; gi < visibleCustom.length; gi++) {
        const { g, gItems } = visibleCustom[gi];
        const canMoveUp = gi > 0;
        const canMoveDown = gi < visibleCustom.length - 1;
        const manualCollapsed =
          S.prefs.sidebarFilter !== 'all'
            ? false
            : S.isSessionGroupCollapsed(g.id, gItems.length === 0 && linkedDraftGroupKey !== g.id ? true : Boolean(g.collapsed));
        // The Drafts filter opens every group it lists, a group folded under Smart Fold included (v149).
        const collapsed = resolveSmartFoldCollapsed(g.id, manualCollapsed, gItems, {
          groupId: g.id,
          smartFoldScope,
          excluded: draftsFilterOn,
          allowHoverFreeze: true,
          qActive: false
        });
        const moveUpHtml = canMoveUp
          ? `<button type="button" class="ide-group-act-btn" data-group-act="move-up" data-group-id="${S.esc(g.id)}" data-micro-tip="Move group up (Alt+Up)" aria-label="Move ${S.esc(g.name || 'group')} up">${S.UI_ICONS.arrowUp}</button>`
          : '';
        const moveDownHtml = canMoveDown
          ? `<button type="button" class="ide-group-act-btn" data-group-act="move-down" data-group-id="${S.esc(g.id)}" data-micro-tip="Move group down (Alt+Down)" aria-label="Move ${S.esc(g.name || 'group')} down">${S.UI_ICONS.arrowDown}</button>`
          : '';
        const orgGrp = organizeSectionRowsOneLevel(gItems, {
          tabReveal,
          forceExpand: S.prefs.sidebarFilter !== 'all' || draftsFilterOn,
          freezeOrder: isIdeTreeFrozen(),
          linkedDraftRow: linkedDraftGroupKey === g.id ? linkedDraftRow : null,
          includeOrphanLinkedDraft: Boolean(linkedDraftAllowOrphan && linkedDraftGroupKey === g.id)
        });
        if (!isIdeTreeFrozen()) ideFrozenOrderByGroup.set(g.id, orgGrp.fullOrderIds);
        groupSpecs.push({
          key: g.id,
          name: g.name || 'Group',
          collapsed,
          draggable: visibleCustom.length > 1,
          items: gItems,
          displayItems: orgGrp.rows,
          metaById: orgGrp.metaById,
          alwaysShowActions: false,
          actionsHtml: `
            ${moveUpHtml}
            ${moveDownHtml}
            <button type="button" class="ide-group-act-btn" data-group-act="new-in-group" data-group-id="${S.esc(g.id)}" data-micro-tip="New session in group" aria-label="New session in ${S.esc(g.name || 'group')}">${S.UI_ICONS.plus}</button>
            <button type="button" class="ide-group-act-btn" data-group-ctx-menu="${S.esc(g.id)}" data-micro-tip="Group actions" aria-label="Group actions for ${S.esc(g.name || 'group')}">${S.UI_ICONS.more}</button>
          `
        });
      }
      const free = filtered.filter(r => !r.group || !groupIds.has(r.group));
      const activeFilter = S.prefs.sidebarFilter !== 'all';
      for (const section of dateGroups(free, dates, linkedDraftGroupKey === 'ungrouped' ? linkedDraftRow : null, activeFilter)) {
        const { key, name, linked, collapsed } = section;
        const items = applyFrozenIdeOrder(key, section.items, false);
        const org = organizeSectionRowsOneLevel(items, {
          tabReveal,
          forceExpand: activeFilter, freezeOrder: isIdeTreeFrozen(),
          linkedDraftRow: linked, includeOrphanLinkedDraft: Boolean(linked && linkedDraftAllowOrphan)
        });
        if (!isIdeTreeFrozen()) ideFrozenOrderByGroup.set(key, org.fullOrderIds);
        const ids = filterArchivableUngroupedRows(items).filter(id => !contextParents.has(id));
        const spec = { key, name, collapsed, items, displayItems: org.rows, metaById: org.metaById,
          alwaysShowActions: false, actionsHtml: ids.length ?
            '<button type="button" class="ide-group-act-btn" data-group-act="archive-closed" data-archive-ids="' +
            S.esc(ids.join(',')) + '" data-micro-tip="Move ' + ids.length + ' closed sessions to history" aria-label="Move ' + ids.length + ' closed sessions to history">' +
            S.UI_ICONS.archive + '</button>' : '' };
        if (key === 'recent:pinned') groupSpecs.unshift(spec);
        else groupSpecs.push(spec);
      }
      if (tabReveal) {
        const group = groupSpecs.find(spec => spec.items.some(r => r.id === tabReveal.id));
        if (group) {
          tabReveal.group = group.key;
          group.collapsed = false;
        }
      }
      reconcileIdeTreeDOM(treeEl, groupSpecs, null, curSelected, null, { localTabs });
      S.reconcileIdeMicroTip();
      finishTreeScroll();
      return;
    }

    if (!q && S.prefs.sidebarFilter === 'archived') filtered.sort((a,b) => getRowLastWorkedMs(b) - getRowLastWorkedMs(a));
    const orgFlat = q
      ? organizeSessionSearch(filtered, contentHits, linkedDraftRow, 'ide')
      : organizeSectionRowsOneLevel(filtered, {
          forceExpand: true,
          freezeOrder: isIdeTreeFrozen(),
          linkedDraftRow,
          includeOrphanLinkedDraft: Boolean(linkedDraftAllowOrphan && linkedDraftRow)
        });
    if (!q && !isIdeTreeFrozen()) ideFrozenOrderByGroup.set('__flat__', orgFlat.fullOrderIds);
    reconcileIdeTreeDOM(treeEl, null, orgFlat.rows, curSelected, orgFlat.metaById, {
      localTabs,
      searchBandHtml: showContentSearch
        ? buildSearchFooterHtml(q, contentHits)
        : ''
    });
    S.reconcileIdeMicroTip();
    finishTreeScroll();
    });
  }

  function isNewSessionMode() {
    return Boolean(
      S.prefs.selectedThreadId === '__new__' || S.isNewSessionComposerMode(S.prefs.composerMode)
    );
  }

  function resolveCurrentActiveSessionGroupId() {
    const hasGroups = Array.isArray(S.appState?.groups);
    const validGroupIds = hasGroups
      ? new Set(S.appState.groups.map((g) => g?.id).filter(Boolean))
      : null;
    const validateGroup = (gid) => {
      const clean = String(gid || '').trim();
      if (!clean || clean === 'ungrouped') return '';
      return validGroupIds ? (validGroupIds.has(clean) ? clean : '') : clean;
    };
    if (isNewSessionMode()) {
      return validateGroup(S.prefs.newSessionGroupId);
    }
    const curTid = String(S.prefs.selectedThreadId || '').trim();
    if (!curTid || curTid === '__new__') return '';
    if (
      pendingNewSessionBinds.get(curTid)?.groupId
    ) {
      return validateGroup(pendingNewSessionBinds.get(curTid).groupId);
    }
    if (pendingRowOverrides.has(curTid)) {
      const ov = pendingRowOverrides.get(curTid);
      if (ov && Date.now() - Number(ov.at || 0) <= PENDING_OVERRIDE_TTL_MS && ov.group !== undefined) {
        return validateGroup(ov.group);
      }
    }
    const curRow = (S.appState?.rows || []).find((r) => r && r.id === curTid);
    if (curRow && !curRow.archived) {
      return validateGroup(curRow.group);
    }
    return '';
  }

  function enterNewSessionMode(provider = 'antigravity', opts = {}) {
    // No new-session tab for a provider this app does not run (it would be the Antigravity tab): refused before
    // anything changes.
    if (S.sessionProviderOf(provider) === S.REFUSED_PROVIDER) {
      S.showToast?.(S.commandProviderRefusal({ provider })?.error || 'THEO does not run that provider.');
      return;
    }
    // A Codex session starts only on a PC that runs Codex and holds a signed-in Codex account: said here, before a
    // tab opens that could send nothing.
    if (/*parity:open_session_and_draft*/ S.sessionProviderOf(provider) === 'codex' && S.canStartProviderSession && !S.canStartProviderSession('codex')) {
      S.showToast?.(S.codexStartBlockedNote?.() || 'Codex is not ready on a PC yet.');
      return;
    }
    const wasNewMode = isNewSessionMode();
    const previousParent = String(S.prefs.newSessionParentId || S.getSavedNewDraftLinkMeta?.()?.parentId || '').trim();
    if (!wasNewMode) S.flushComposerDraftSave?.();
    const explicitClearParent = Boolean(opts && opts.clearParent);
    if (!opts.inPlace && (opts.phoneAutoDraft !== undefined || opts.parentId || opts.prefillPrompt ||
        (!wasNewMode && !S.getSavedNewDraftLinkMeta?.()?.hasContent))) {
      S.prefs.phoneAutoDraft = Boolean(opts.phoneAutoDraft);
      S.prefs.phoneDraftDeviceId = '';
    }
    const hasGroups = Array.isArray(S.appState?.groups);
    const validGroupIds = hasGroups
      ? new Set(S.appState.groups.map((g) => g?.id).filter(Boolean))
      : null;
    const validateExplicitGroup = (gid) => {
      const clean = String(gid || '').trim();
      if (!clean || clean === 'ungrouped') return '';
      return validGroupIds ? (validGroupIds.has(clean) ? clean : '') : clean;
    };
    const savedDraftMeta = !wasNewMode ? S.getSavedNewDraftLinkMeta?.() : null;
    const preExistingModelOverride = wasNewMode
      ? S.newDraftModelOverride
        ? { ...S.newDraftModelOverride }
        : S.getSavedNewDraftLinkMeta?.()?.modelOverride || null
      : savedDraftMeta?.modelOverride || S.getSavedNewDraftLinkMeta?.()?.modelOverride || null;
    const savedNewLink = !wasNewMode && !explicitClearParent && opts.parentId === undefined
      ? savedDraftMeta
      : null;
    const restoredParentRaw =
      savedNewLink?.hasContent && savedNewLink?.parentId
        ? getEffectiveParentIdOrSelf(savedNewLink.parentId) || String(savedNewLink.parentId).trim()
        : '';
    const restoredParentRow = restoredParentRaw
      ? (S.appState?.rows || []).find((r) => r && r.id === restoredParentRaw) || null
      : null;
    const restoredSourceRaw =
      savedNewLink?.hasContent && savedNewLink?.sourceId ? String(savedNewLink.sourceId).trim() : '';
    const restoredSourceRow = restoredSourceRaw
      ? (S.appState?.rows || []).find((r) => r && r.id === restoredSourceRaw) || null
      : null;
    const restoredParentArchived = Boolean(restoredParentRow?.archived);
    const keepArchivedPlanParent = Boolean(
      restoredParentArchived &&
        (savedNewLink?.linkedMode || isPlanRootRow(restoredParentRow) || isPlanRootRow(restoredSourceRow))
    );
    const nextParentId =
      opts.parentId !== undefined
        ? opts.parentId
          ? getEffectiveParentIdOrSelf(opts.parentId) || String(opts.parentId).trim()
          : ''
        : explicitClearParent
          ? ''
          : wasNewMode
            ? S.prefs.newSessionParentId
              ? getEffectiveParentIdOrSelf(S.prefs.newSessionParentId) || String(S.prefs.newSessionParentId).trim()
              : ''
            : restoredParentArchived && !keepArchivedPlanParent
              ? ''
              : restoredParentRaw;
    const prevNewParentId = String(S.prefs.newSessionParentId || '').trim();
    // Switching model/provider on an already-linked new draft keeps both its parent link and any in-flight handoff.
    if (!wasNewMode || nextParentId !== prevNewParentId || Boolean(opts.prefillPrompt)) {
      S.notePhaseHandoffDraftReplaced?.();
    }
    const prov = S.sessionProviderOf(provider);
    if (!opts.preserveOpusRoute) {
      const wasOpusRoute = Boolean(S.activeOpusRouteWorkload);
      S.activeOpusRouteWorkload = '';
      const canPreserveDraftMod =
        !explicitClearParent &&
        (Boolean(opts.preserveDraftContent) || (opts.parentId === undefined && !opts.prefillPrompt)) &&
        !wasOpusRoute;
      const candidateOv = canPreserveDraftMod
        ? opts.preserveDraftContent || wasNewMode
          ? preExistingModelOverride
          : savedNewLink?.hasContent
            ? savedNewLink.modelOverride
            : null
        : null;
      const restoreSavedMod = candidateOv && candidateOv.provider === prov ? { ...candidateOv } : null;
      if (restoreSavedMod && restoreSavedMod.autoPrestaged) {
        delete restoreSavedMod.accountId;
        delete restoreSavedMod.ownFolder;
        delete restoreSavedMod.autoPrestaged;
      }
      S.newDraftModelOverride =
        restoreSavedMod &&
        (restoreSavedMod.modelId || restoreSavedMod.customModel || restoreSavedMod.effort || restoreSavedMod.accountId)
          ? restoreSavedMod
          : null;
      S.syncSavedNewDraftModelOverride?.();
    }
    // An entry the app makes in place (the kept tab shown after the last tab closed or the shown session was archived, a
    // Home send going out as its draft) leaves push navigation alone: the owner did not ask for a new session there
    // (red-team round 3).
    if (!opts.inPlace) {
      S.clearPinnedNav();
      S.recentResumeUntil = 0;
      if ('caches' in window) {
        caches
          .open(S.NAV_HANDOFF_CACHE)
          .then((c) => c.delete(S.LAST_PUSH_NAV_CACHE_URL))
          .catch(() => {});
      }
    }
    const parentRow = nextParentId
      ? (S.appState?.rows || []).find((r) => r && r.id === nextParentId) || null
      : null;
    const resolveSourceForParent = (candidateSource) => {
      const cleanSrc = String(candidateSource || '').trim();
      if (!nextParentId) return '';
      return cleanSrc || nextParentId;
    };
    const nextSourceId = !nextParentId
      ? ''
      : opts.sourceId !== undefined
        ? resolveSourceForParent(opts.sourceId)
        : wasNewMode && prevNewParentId === nextParentId
          ? resolveSourceForParent(S.prefs.newSessionSourceId)
          : resolveSourceForParent(savedNewLink?.sourceId);
    const sourceRow = nextSourceId
      ? (S.appState?.rows || []).find((r) => r && r.id === nextSourceId) || null
      : null;
    const linkIsPlan = isPlanLinkedPair(parentRow, sourceRow);
    const rawLinkedMode = !nextParentId
      ? ''
      : opts.linkedMode !== undefined
        ? String(opts.linkedMode || '').trim()
        : wasNewMode && prevNewParentId === nextParentId
          ? String(S.prefs.newSessionLinkedMode || '').trim()
          : String(savedNewLink?.linkedMode || '').trim();
    const nextLinkedMode = !nextParentId
      ? ''
      : linkIsPlan
        ? rawLinkedMode === 'worker'
          ? 'worker'
          : 'chat'
        : rawLinkedMode === 'chat' || rawLinkedMode === 'worker'
          ? rawLinkedMode
          : '';
    const nextGroupId =
      opts.groupId !== undefined
        ? validateExplicitGroup(opts.groupId)
        : wasNewMode && !opts.clearGroup && S.prefs.newSessionGroupId
          ? validateExplicitGroup(S.prefs.newSessionGroupId)
          : savedNewLink?.hasContent && savedNewLink?.groupId && !restoredParentArchived
            ? validateExplicitGroup(savedNewLink.groupId)
            : nextParentId && parentRow?.group && !parentRow.archived
              ? validateExplicitGroup(parentRow.group)
              : resolveCurrentActiveSessionGroupId();
    if (
      S.prefs.selectedThreadId &&
      S.prefs.selectedThreadId !== '__new__' &&
      S.prefs.selectedThreadId !== '__home__' &&
      !String(S.prefs.selectedThreadId).startsWith('draft-new-')
    ) {
      S.prefs.lastReplyThreadId = S.prefs.selectedThreadId;
    }
    const nextMode = S.newSessionModeOf(prov) || 'new-antigravity';
    S.prefs.composerMode = nextMode;
    S.prefs.selectedThreadId = '__new__';
    S.prefs.newSessionGroupId = nextGroupId;
    S.prefs.newSessionParentId = nextParentId;
    S.prefs.newSessionSourceId = nextSourceId;
    S.prefs.newSessionLinkedMode = nextLinkedMode;
    S.prefs.newDraftTabProv = prov;
    S.prefs.newDraftTabClosed = false;
    S.noteSplitEnteredNewSessionMode?.(nextMode, {
      ...opts,
      parentId: nextParentId,
      sourceId: nextSourceId,
      linkedMode: nextLinkedMode
    });
    if (nextParentId || nextGroupId) {
      S.setSavedNewDraftLinkMeta?.(nextParentId, nextGroupId, undefined, nextSourceId, nextLinkedMode);
    } else if (explicitClearParent) {
      S.clearSavedNewDraftLinkMeta?.();
    }
    if (nextGroupId || nextParentId) {
      if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
        S.prefs.collapsedSessionGroups = {};
      }
      const gKey = nextGroupId || 'ungrouped';
      S.prefs.collapsedSessionGroups[gKey] = false;
      smartFoldOverrides.delete(gKey);
      lastRenderedSmartFoldCollapsed.delete(gKey);
    }
    draftRevealParent = nextParentId;
    if (opts.repoPrefix !== undefined) {
      S.prefs.composerRepoPrefix = opts.repoPrefix;
      S.syncSavedNewDraftRepoPrefix?.();
    } else if ((!wasNewMode || opts.preserveDraftContent) && !opts.prefillPrompt && savedDraftMeta?.hasContent) {
      if (savedDraftMeta.repoKnown) {
        S.prefs.composerRepoPrefix = savedDraftMeta.repoPrefix || '';
        S.syncSavedNewDraftRepoPrefix?.();
      }
    } else {
      S.syncSavedNewDraftRepoPrefix?.();
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    // In place (showNoSessionTabInPlace): the prefs only; the caller draws, and the owner stays on the view they are on.
    if (opts.inPlace) return;
    S.switchTab('chat');
    S.updateComposerModePills();
    S.renderChatView(true);
    if (opts.clearPrefillForPlan || opts.stripAutoContext) {
      S.stripAutomaticLinkedContextFromDraft?.(previousParent);
    } else if (opts.prefillPrompt) {
      const inpEl = S.$('composer-input');
      if (inpEl && opts.replacePrefill !== false) inpEl.value = '';
      const prefilled = S.insertComposerPrefill?.(
        opts.prefillPrompt,
        opts.prefillPosition ? { position: opts.prefillPosition } : undefined
      );
      prefilled?.dispatchEvent(new Event('input', { bubbles: true }));
      S.flushComposerDraftSave?.();
    }
    if (nextGroupId || nextParentId || prevNewParentId) {
      renderIdeSidebar();
      S.renderSessionsView?.();
    }
    if (nextParentId && !S.domPatch?.isPointerHeldWithin?.(S.$('ide-sidebar-tree'))) {
      document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="__new__"]')?.scrollIntoView({
        block: 'nearest'
      });
    }
    if (S.isPhoneHome() && opts.phoneAutoDraft && opts.groupId) S.$('composer-input')?.focus({ preventScroll:true });
    setTimeout(() => S.$('composer-input')?.focus(), 30);
  }

  function openQuickNewSession(rawProv = '', groupId) {
    S.flushComposerDraftSave?.();
    const cleanRaw = String(rawProv || '').trim();
    const linkedParent = (isNewSessionMode() && S.prefs.newSessionParentId) ||
      S.getSavedNewDraftLinkMeta?.()?.parentId;
    const targetProv = !cleanRaw || cleanRaw === 'auto'
      ? S.resolveDefaultNewSessionProvider(Boolean(linkedParent))
      : cleanRaw;
    if (linkedParent) {
      const parked = S.parkLinkedDraft(linkedParent);
      enterNewSessionMode(targetProv, { clearParent: true, groupId: groupId || '', repoPrefix: '', phoneAutoDraft: S.isPhoneHome() && cleanRaw === 'auto' });
      if (parked) S.showToast('Draft saved. Use New linked session on its parent to reopen it.');
      return;
    }
    const savedMeta = S.getSavedNewDraftLinkMeta?.();
    const peek = S.peekNewSessionDraft?.();
    const hasKeptDraft = Boolean(
      savedMeta?.hasContent ||
        (peek && (String(peek.text || '').trim() || Number(peek.atts) > 0))
    );
    const freshPhoneDraft = !hasKeptDraft && S.isPhoneHome() && cleanRaw === 'auto';
    enterNewSessionMode(targetProv, hasKeptDraft ? { groupId } : {
      groupId, repoPrefix: '',
      clearParent: freshPhoneDraft, phoneAutoDraft: freshPhoneDraft
    });
  }

  // No session tab left to show (the last tab closed, or the session shown archived or gone; owner 2026-12-12: "you can
  // never get to zero open tabs"). The kept new-session tab, when the strip shows one (`parkedProv`, read while the
  // session that was shown was still selected), is an open tab, so it is shown next, entered as its own tab click enters
  // it (its provider, link and model). Otherwise Home, the page with no tab open. Never the new-session view by itself:
  // it would bring back a draft the owner hid, and new-session mode reads as the owner composing (a push no longer jumps
  // to its session); red-team round 2. Prefs only: the caller draws, and the owner stays on the view they are on (the
  // phone keeps its Sessions list).
  function showNoSessionTabInPlace(parkedProv) {
    // (A kept Codex tab with no PC to start it now is not entered: the entry would be refused and leave no tab and
    // no Home, with the draft in a box that sends as Antigravity; red-team 2026-12-13. Home shows it as Codex's.)
    if (parkedProv && (S.LIVE_PROVIDERS.includes(parkedProv) || S.canStartProviderSession?.(parkedProv))) {
      S.prefs.selectedThreadId = '';
      enterNewSessionMode(parkedProv, { inPlace: true });
      return;
    }
    const savedMeta = S.getSavedNewDraftLinkMeta?.();
    const homeRepo = savedMeta?.hasContent
      ? savedMeta.repoKnown
        ? savedMeta.repoPrefix || ''
        : String(S.prefs.composerRepoPrefix || '').trim()
      : '';
    if (!savedMeta?.hasContent) S.clearSavedNewDraftLinkMeta?.({ clearRepo: true });
    S.activeOpusRouteWorkload = '';
    S.newDraftModelOverride = null;
    Object.assign(S.prefs, {
      selectedThreadId: '__home__',
      composerMode: 'reply',
      newSessionGroupId: '',
      newSessionParentId: '',
      newSessionSourceId: '',
      newSessionLinkedMode: '',
      composerRepoPrefix: homeRepo
    });
    S.noteSplitActiveThreadSelected?.('__home__');
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
  }

  function exitNewSessionModeToReply(explicitThreadId = '', opts = {}) {
    syncClosedEditorTabIds();
    // Closing the new-session tab (fromTabClose) goes back only to a session whose tab is open (a strip tab, or open in
    // VS Code and not closed here, as isSessionOpenTab lights it); with none, Home. It never opens another session's
    // tab: closing the last tabs one by one must end with none open (owner 2026-12-12).
    const fromTabClose = opts.fromTabClose === true;
    const rows = (S.appState?.rows || []).filter((r) => r && r.id && !r.draft && !r.archived);
    const openTabsNow = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : [];
    const roots = rows.filter(canAutoOpenTab);
    const isUsableReplyTarget = (id, respectClosed = true) => {
      const clean = String(id || '').trim();
      if (!clean || clean === '__new__') return false;
      if (respectClosed && S.isTabClosedHere(clean)) return false;
      const row = rows.find((x) => x.id === clean);
      if (respectClosed && !openTabsNow.includes(clean) && !canAutoOpenTab(row || S.threadsCache[clean])) return false;
      if (row) return true;
      return Boolean(
        S.threadsCache[clean] &&
          !(S.appState?.rows || []).some((x) => x && x.id === clean && x.archived)
      );
    };
    const openTabsRev = [...openTabsNow].reverse();
    const isOpenTabTarget = (id) =>
      isUsableReplyTarget(id, true) && (openTabsNow.includes(id) || rows.some((x) => x.id === id && x.open));
    const candidateId =
      (explicitThreadId && isUsableReplyTarget(explicitThreadId, false) ? explicitThreadId : '') ||
      [S.prefs.lastReplyThreadId, ...openTabsRev].find(isOpenTabTarget) ||
      roots.find((r) => r.open && !S.isTabClosedHere(r.id))?.id ||
      '';

    S.activeOpusRouteWorkload = '';
    S.newDraftModelOverride = null;
    if (!candidateId && fromTabClose && typeof S.openHomeTab === 'function') {
      // Home, the strip's page with no tab open. Its box is the same new-session draft, so the text is kept; the x still
      // closes the tab (red-team round 2: refusing it while a draft had text left a tab that could not be closed).
      S.openHomeTab({ inPlace: Boolean(opts.inPlace) });
      return;
    }
    if (!candidateId) {
      S.prefs.composerMode = S.hasSignedInProviderRemote('antigravity') ? 'new-antigravity' : 'new-claude';
      S.prefs.selectedThreadId = '__new__';
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.updateComposerModePills();
      S.renderChatView(true);
      return;
    }

    S.flushComposerDraftSave?.();
    ensureEditorTabOpen(candidateId, { explicit: candidateId === explicitThreadId });
    S.prefs.composerMode = 'reply';
    S.prefs.selectedThreadId = candidateId;
    S.prefs.lastReplyThreadId = candidateId;
    S.prefs.newSessionGroupId = '';
    S.prefs.newSessionParentId = '';
    S.prefs.newSessionSourceId = '';
    S.prefs.newSessionLinkedMode = '';
    S.noteSplitExitedNewSessionMode?.(candidateId);
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.updateComposerModePills();
    S.renderChatView(true);
    renderIdeSidebar();
    S.fetchThreadDetail(candidateId);
  }

  // `opts.certain`: the real id came from the send's answer, the command's queue result or a stream naming the draft,
  // not from a guess (the first new row, any stream of that provider).
  function bindDraftThreadToRealSession(draftId, realId, provider = 'antigravity', opts = {}) {
    const pendingNewSessionBind = pendingNewSessionBinds.get(draftId);
    const cleanReal = String(realId || '').trim();
    if (!cleanReal) return false;
    const delivery = S.threadsCache[draftId]?.cloudSend;
    if (delivery && ['cancelled', 'failed'].includes(delivery.state)) return false;
    // A draft that waits for its id is bound only by what names it: the send's answer or its command's result
    // (`certain`), or a listed run carrying its draft id (`exact`). Another provider's session, another command's
    // result, or a guess (a stream that names no draft could be any waiting draft's) is refused: several drafts can
    // wait at once, and none is ever bound by the order things arrive in.
    if (pendingNewSessionBind && (pendingNewSessionBind.provider !== provider ||
        (opts.cmdId && pendingNewSessionBind.cmdId && opts.cmdId !== pendingNewSessionBind.cmdId) ||
        (!opts.certain && !opts.exact))) return false;
    // One session per draft and one draft per session. Only the send's own answer replaces an earlier, tentative id.
    const earlierBound = draftId ? realIdBoundFromDraft(draftId) : '';
    if (draftId && ((earlierBound && earlierBound !== cleanReal && !opts.certain) ||
        (draftAliasByRealId.has(cleanReal) && draftAliasByRealId.get(cleanReal) !== draftId))) return false;
    if (opts.certain && draftId) S.sendTimings?.bind(draftId, cleanReal);
    if (pendingNewSessionBind?.accountChoice) S.rememberAccountChoice?.(cleanReal, pendingNewSessionBind.accountChoice);
    // A grouping button's draft (v155.19.0): a certain id records its start before the draft goes.
    if (draftId && draftId !== cleanReal) {
      S.noteGroupingDraftBound?.(draftId, cleanReal, provider, { certain: Boolean(opts && opts.certain) });
    }
    // The same pair told again (the PC's run list or a stream frame, then the send's answer): nothing left to move, and
    // redoing the tab step would reopen a tab the owner closed in between.
    if (draftId && draftId !== cleanReal && draftAliasByRealId.get(cleanReal) === draftId && !S.threadsCache[draftId]) {
      pendingNewSessionBinds.delete(draftId);
      return true;
    }
    // The session keeps the PC its draft was sent to (models.js noteSessionStartDevice).
    if (draftId && draftId !== cleanReal) {
      // (A draft bound before to another id by a guess: that session was never this draft's.)
      const earlierReal = realIdBoundFromDraft(draftId);
      if (earlierReal && earlierReal !== cleanReal) S.forgetSessionStartDevice(earlierReal);
      S.noteSessionStartDevice(cleanReal, S.sessionStartDeviceOf(draftId));
    }
    // A delivery can be recovered again after a reload, when the in-memory
    // draft alias is gone. Settle it without reopening a closed real tab.
    syncClosedEditorTabIds();
    const realClosed = closedEditorTabIds.has(cleanReal);
    const draftThread = draftId ? S.threadsCache[draftId] : null;
    if (draftThread && Array.isArray(draftThread.messages)) {
      if (!S.threadsCache[cleanReal]) {
        S.threadsCache[cleanReal] = {
          id: cleanReal,
          provider,
          // The session this page started, under the id its PC gave it: it takes messages, as its draft did, on the
          // PC it was started on.
          readOnly: false,
          title: draftThread.title || 'New Session',
          model: draftThread.model || '',
          effort: draftThread.effort || '',
          messages: []
        };
      } else {
        if (draftThread.model && !S.threadsCache[cleanReal].model) {
          S.threadsCache[cleanReal].model = draftThread.model;
        }
        if (draftThread.effort && !S.threadsCache[cleanReal].effort) {
          S.threadsCache[cleanReal].effort = draftThread.effort;
        }
      }
      const existingMsgs = Array.isArray(S.threadsCache[cleanReal].messages)
        ? S.threadsCache[cleanReal].messages
        : [];
      for (const m of draftThread.messages) {
        if (
          m &&
          !existingMsgs.some(
            (em) => em.role === m.role && String(em.text || '').trim() === String(m.text || '').trim()
          )
        ) {
          existingMsgs.push(m);
        }
      }
      S.threadsCache[cleanReal].messages = existingMsgs;
    }
    if (draftId && draftId !== cleanReal) {
      draftAliasByRealId.set(cleanReal, draftId);
      while (draftAliasByRealId.size > 40) draftAliasByRealId.delete(draftAliasByRealId.keys().next().value);
      noteRowPlacedAtOnce(cleanReal);
      S.movePendingDelivery?.(draftId, cleanReal, Boolean(opts?.certain));
      S.migrateComposerDraftKey?.(draftId, cleanReal);
      const draftLive = S.liveStreamsByThreadId.get(draftId);
      if (draftLive && !S.liveStreamsByThreadId.has(cleanReal)) {
        S.liveStreamsByThreadId.set(cleanReal, draftLive);
      }
      S.liveStreamsByThreadId.delete(draftId);
      if (S.chatOpenDetailsByThread.has(draftId)) {
        if (!S.chatOpenDetailsByThread.has(cleanReal)) {
          S.chatOpenDetailsByThread.set(cleanReal, S.chatOpenDetailsByThread.get(draftId));
        }
        S.chatOpenDetailsByThread.delete(draftId);
      }
      if (pendingRowOverrides.has(draftId)) {
        const draftOv = pendingRowOverrides.get(draftId);
        pendingRowOverrides.delete(draftId);
        noteRowOverride(cleanReal, draftOv);
      }
      if (S.prefs.threadModelConfig && S.prefs.threadModelConfig[draftId]) {
        S.prefs.threadModelConfig[cleanReal] = {
          ...S.prefs.threadModelConfig[draftId],
          updatedAt: Date.now()
        };
        delete S.prefs.threadModelConfig[draftId];
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
      delete S.threadsCache[draftId];
      if (Array.isArray(S.prefs.openEditorTabs)) {
        const idx = S.prefs.openEditorTabs.indexOf(draftId);
        if (idx >= 0 && !realClosed) {
          S.prefs.openEditorTabs[idx] = cleanReal;
          S.prefs.openEditorTabs = Array.from(new Set(S.prefs.openEditorTabs));
          if (recoveredTabs.delete(draftId)) {
            recoveredTabs.add(cleanReal);
            S.saveWindowCloses(S.prefs.closedEditorTabIds);
          }
        }
      }
    }
    // v155.36.3: a sent session whose tab the owner closed before its real id arrived stays closed under the real id
    // (a rowless live tab is now kept, so reopening it here would bring back a tab the owner closed).
    syncClosedEditorTabIds();
    const draftTabClosedHere = Boolean(draftId && draftId !== cleanReal && closedEditorTabIds.has(draftId));
    if (realClosed) {
      if (draftId && draftId !== cleanReal && (S.prefs.openEditorTabs?.includes(draftId) ||
          S.prefs.selectedThreadId === draftId || S.prefs.splitLeftThreadId === draftId ||
          S.prefs.splitRightThreadId === draftId)) removeEditorTabIds([draftId], true);
    } else if (draftTabClosedHere) {
      closedEditorTabIds.add(cleanReal);
      S.recordTabDecision(cleanReal, true);
      persistClosedEditorTabIds();
    } else {
      ensureEditorTabOpen(cleanReal);
    }
    if (!realClosed && !draftTabClosedHere && draftId && draftId !== cleanReal) {
      S.replaceSplitPaneThreadId?.(draftId, cleanReal);
    }
    const splitHoldingOtherFocus = Boolean(
      S.prefs.splitViewOpen &&
        S.prefs.selectedThreadId &&
        S.prefs.selectedThreadId !== draftId &&
        S.prefs.selectedThreadId !== '__new__' &&
        S.prefs.selectedThreadId !== '__home__'
    );
    // Nor does it take the view: closing that tab left the owner on the new-session view or Home (the last tab closed),
    // and the real id arriving seconds later must not pull them away (red-team round 1 on the last-tab fix).
    if (
      !splitHoldingOtherFocus &&
      !realClosed && !draftTabClosedHere &&
      (S.prefs.selectedThreadId === draftId || !draftId)
    ) {
      S.prefs.selectedThreadId = cleanReal;
      S.prefs.lastReplyThreadId = cleanReal;
      S.prefs.composerMode = 'reply';
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.setPinnedNav({
        threadId: cleanReal,
        provider,
        title: draftThread?.title || '',
        durationMs: 60000
      });
    }
    const boundGroupId = String(
      (pendingNewSessionBind && (!draftId || pendingNewSessionBind.draftThreadId === draftId)
        ? pendingNewSessionBind.groupId
        : '') ||
        (draftId && pendingRowOverrides.has(draftId) ? pendingRowOverrides.get(draftId)?.group : '') ||
        ''
    ).trim();
    if (boundGroupId) {
      noteRowOverride(cleanReal, { group: boundGroupId });
      const existingRealRow = (S.appState?.rows || []).find((r) => r && r.id === cleanReal);
      if (existingRealRow) {
        existingRealRow.group = boundGroupId;
      }
      if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
        S.prefs.collapsedSessionGroups = {};
      }
      S.prefs.collapsedSessionGroups[boundGroupId] = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    const boundParentId = String(
      (pendingNewSessionBind && (!draftId || pendingNewSessionBind.draftThreadId === draftId)
        ? pendingNewSessionBind.parentId
        : '') ||
        (draftId && pendingRowOverrides.has(draftId) ? pendingRowOverrides.get(draftId)?.parentId : '') ||
        ''
    ).trim();
    if (boundParentId && boundParentId !== cleanReal) {
      const parentUpd = Date.now();
      noteRowOverride(cleanReal, { parentId: boundParentId, parentUpdatedAt: parentUpd });
      const existingRealRow = (S.appState?.rows || []).find((r) => r && r.id === cleanReal);
      if (existingRealRow) {
        existingRealRow.parentId = boundParentId;
        existingRealRow.parentUpdatedAt = parentUpd;
      }
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    } else if (draftId && draftId !== cleanReal && !pendingRowOverrides.get(cleanReal)?.parentId) {
      // Start a new root folded before its first worker arrives. A late receipt
      // must respect a choice already made on the real row.
      if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
        S.prefs.collapsedParentSessions = {};
      }
      if (S.prefs.collapsedParentSessions[cleanReal] == null) {
        S.prefs.collapsedParentSessions[cleanReal] = true;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
    }
    pendingNewSessionBinds.delete(draftId);
    S.persistCache();
    S.renderAll();
    S.fetchThreadDetail(cleanReal, provider).catch(() => {});
    return true;
  }

  // The new session's group and parent go on its row as soon as the row is known to be the draft's.
  const shownRenewals = new Set();
  S.showRenewalDecision = function(resEntry) {
    // Only trusted local wording, even when a remote receipt is malformed.
    const entry = resEntry?.outcome || resEntry?.result || resEntry;
    const decision = resEntry?.quotaDecision || entry?.quotaDecision || (entry?.renewalReason && {
      policy:'renewal', reason:entry.renewalReason,
      warning:{kind:entry.lowWindow,remainingPct:entry.lowRemainingPct,resetMs:entry.lowResetMs}
    });
    if (decision?.policy === 'renewal') {
      const key = entry.sessionId || entry.threadId || entry.id || resEntry.id;
      if (key && shownRenewals.has(key)) return;
      if (key) shownRenewals.add(key);
      if (shownRenewals.size > 256) shownRenewals.delete(shownRenewals.values().next().value);
      const w = decision.warning;
      if (Number.isFinite(w?.remainingPct) && w.remainingPct > 0 && w.remainingPct < 10) {
        const kind = w.kind === 'weekly' ? 'weekly' : w.kind === 'short' ? 'short-window' : 'available';
        const reset = Number.isSafeInteger(w.resetMs) && w.resetMs > Date.now() && w.resetMs < 8640000000000000
          ? ' Resets ' + new Date(w.resetMs).toLocaleString() + '.' : '';
        const pct = w.remainingPct < 1 ? '<1' : Math.floor(w.remainingPct);
        S.showToast?.('Auto started with ' + pct + '% of ' + kind + ' quota left. This task may reach the limit.' + reset);
        return;
      }
      const why = decision.reason === 'weekly_priority' ? 'weekly balance and time to reset'
        : decision.reason === 'short_priority' ? 'short-window balance and time to reset'
        : decision.reason === 'load' ? 'fewer active starts' : 'available quota';
      S.showToast?.('Account selected by ' + why);
    }
  };

  function applyPendingNewSessionLinkToRow(row, pendingNewSessionBind) {
    if (!row || !pendingNewSessionBind) return;
    if (pendingNewSessionBind.groupId) {
      row.group = pendingNewSessionBind.groupId;
      noteRowOverride(row.id, { group: pendingNewSessionBind.groupId });
    }
    if (pendingNewSessionBind.parentId && pendingNewSessionBind.parentId !== row.id) {
      const pUpd = Date.now();
      row.parentId = pendingNewSessionBind.parentId;
      row.parentUpdatedAt = pUpd;
      noteRowOverride(row.id, { parentId: pendingNewSessionBind.parentId, parentUpdatedAt: pUpd });
    }
  }

  function reconcilePendingNewSessionBind(stateObj, queueObj = null) {
    for (const pending of [...pendingNewSessionBinds.values()]) {
      // A draft that is gone (refused, dismissed, bound under its real id) or a day old waits for nothing.
      if (!S.threadsCache[pending.draftThreadId] || Date.now() - Number(pending.createdAt || 0) > 24 * 3600000) {
        pendingNewSessionBinds.delete(pending.draftThreadId);
        continue;
      }
      reconcileDraft(pending, stateObj, queueObj);
    }
  }

  function reconcileDraft(pendingNewSessionBind, stateObj, queueObj) {
    const matches = record => (!record?.deviceId || !pendingNewSessionBind.targetDeviceId ||
        record.deviceId === pendingNewSessionBind.targetDeviceId) &&
      (!record?.draftId || record.draftId === pendingNewSessionBind.draftThreadId) &&
      (!record?.cmdId || record.cmdId === pendingNewSessionBind.cmdId) &&
      (!record?.provider || S.sessionProviderOf(record.provider) === pendingNewSessionBind.provider);
    const wantProv = pendingNewSessionBind.provider || 'antigravity';
    const rows = Array.isArray(stateObj?.rows) ? stateObj.rows : [];
    // A session another draft already answers to is never this draft's.
    const claimedByOtherDraft = (realId) =>
      draftAliasByRealId.has(realId) && draftAliasByRealId.get(realId) !== pendingNewSessionBind.draftThreadId;

    // 1. Authoritative bind from Cloud Relay command execution result
    if (queueObj && queueObj.results && typeof queueObj.results === 'object') {
      const cmdId = pendingNewSessionBind.cmdId || '';
      const resEntry = cmdId ? queueObj.results[cmdId] : null;
      const resolvedId = S.cleanTargetThreadId(
        resEntry?.threadId || resEntry?.result?.threadId || resEntry?.id ||
          resEntry?.result?.id ||
          resEntry?.result?.sessionId ||
          resEntry?.result?.opened?.id ||
          ''
      );
      if (resolvedId && !claimedByOtherDraft(resolvedId) && matches(resEntry) && matches(resEntry.result) &&
          !S.deliveryUncertain?.(resEntry) && resEntry.ok !== false && resEntry.started !== false && resEntry.status !== 'error' &&
          resEntry.result?.ok !== false && resEntry.result?.started !== false) {
        S.showRenewalDecision?.(resEntry);
        const matchedRow = rows.find((r) => r && r.id === resolvedId);
        applyPendingNewSessionLinkToRow(matchedRow, pendingNewSessionBind);
        const confirmedMode = resEntry?.linkedMode || resEntry?.result?.linkedMode || '';
        const confirmedSource = String(
          resEntry?.linkedSourceId || resEntry?.result?.linkedSourceId || ''
        ).trim();
        bindDraftThreadToRealSession(
          pendingNewSessionBind.draftThreadId,
          resolvedId,
          wantProv,
          { certain: true, cmdId }
        );
        if (confirmedMode === 'chat') {
          S.noteConfirmedLinkedChatSession?.(
            resolvedId,
            confirmedSource || pendingNewSessionBind.linkedSourceId || pendingNewSessionBind.parentId,
            pendingNewSessionBind.parentId || '',
            resEntry?.deviceId || matchedRow?.deviceId || pendingNewSessionBind.targetDeviceId || ''
          );
        }
        return;
      }
    }

    // 2. Certain bind from the PC's own run list: a headless run names the draft it was started from and its real id
    //    (theo-hub direct-runner _serializeRunSummary), so the first frame that shows the new session already says it
    //    is this draft. Before, such a frame could land ahead of the send's answer and draw the row unlinked
    //    (Ungrouped, at the bottom) until the answer came (owner 2026-12-11: "when i start a new linked session it
    //    goes down instead of instantly being linked"). A live frame is merged with its own PC as the primary snapshot
    //    (transport.js rebuildUnifiedAppState), so the list read here is that PC's; the cloud copy carries none.
    const draftKey = String(pendingNewSessionBind.draftThreadId || '').trim();
    const runList = Array.isArray(stateObj?.activeDirectRuns) ? stateObj.activeDirectRuns : [];
    const startedRun = draftKey
      ? runList.find(
          (run) =>
            run &&
            matches(run) && String(run.draftId || '').trim() === draftKey &&
            S.sessionProviderOf(run.provider) === wantProv &&
            S.cleanTargetThreadId(run.threadId || '')
        )
      : null;
    const runRealId = startedRun ? S.cleanTargetThreadId(startedRun.threadId || '') : '';
    if (runRealId && runRealId !== draftKey && !claimedByOtherDraft(runRealId)) {
      applyPendingNewSessionLinkToRow(rows.find((r) => r && r.id === runRealId), pendingNewSessionBind);
      // Not `certain` for grouping starts: a listed run can still die before its first message (the send then fails),
      // so a grouping button's start is recorded by the send's answer or a stream frame naming the draft, as before.
      // `exact`: the run names this draft, so it is not a guess.
      bindDraftThreadToRealSession(draftKey, runRealId, wantProv, { certain: false, exact: true });
      return;
    }

    // A fresh row on the right PC is insufficient evidence of this draft's identity.
  }

  function ensureSelectedThread() {
    if (isNewSessionMode()) {
      if (S.prefs.selectedThreadId !== '__new__') {
        S.prefs.selectedThreadId = '__new__';
      }
      return;
    }
    if (S.prefs.selectedThreadId === '__home__') {
      return;
    }
    if (String(S.prefs.selectedThreadId || '').startsWith('draft-new-')) {
      return;
    }
    syncClosedEditorTabIds();
    const smartFoldOn = isSmartFoldEnabled();
    const rows = (S.appState?.rows || []).filter((r) => r.id && !r.draft && !r.archived);
    const curRowObj = (S.appState?.rows || []).find((r) => r && r.id === S.prefs.selectedThreadId);
    const hadSelection = Boolean(String(S.prefs.selectedThreadId || '').trim());
    // The kept new-session tab shows only beside a selected session, so it is read before the selection is cleared.
    let parkedProv = null;
    if (curRowObj?.archived && S.prefs.historyTabs?.includes(curRowObj.id)) return;
    if (curRowObj?.archived) {
      parkedProv = getParkedNewDraftProv();
      S.prefs.selectedThreadId = '';
    }
    const hasPinned =
      Boolean(S.pinnedNavThreadId) &&
      S.prefs.selectedThreadId === S.pinnedNavThreadId &&
      Date.now() < S.pinnedNavUntil &&
      !curRowObj?.archived;
    const hasCachedThread = Boolean(
      S.prefs.selectedThreadId &&
        (Boolean(curRowObj) || isRealCachedThread(S.threadsCache[S.prefs.selectedThreadId])) &&
        !curRowObj?.archived
    );
    if (hasPinned || hasCachedThread) {
      return;
    }
    if (!S.prefs.selectedThreadId || (rows.length > 0 && !rows.some((r) => r.id === S.prefs.selectedThreadId))) {
      const rowById = new Map(rows.map((r) => [r.id, r]));
      const existingTabRow = (Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : [])
        .map((id) => rowById.get(id))
        .find(Boolean);
      const roots = rows.filter(canAutoOpenTab);
      const openCandidates = roots.filter((r) => (r.active || r.open) && !S.isTabClosedHere(r.id));
      // A session whose tab is not open is never picked to fill the view once the session shown is gone (archived by the
      // owner elsewhere or by the PC, or off the PC's list) or a tab was closed here: showNoSessionTabInPlace, as with
      // Smart Fold (red-team rounds 1 and 2: it opened another session, even one closed here; the closed list can be
      // empty again after reopening, so it alone is no test). Only a first start (nothing selected, no tab ever closed
      // here) opens on the first session.
      const openTabsOnly = smartFoldOn || hadSelection || closedEditorTabIds.size > 0;
      const openOrRecent =
        existingTabRow ||
        openCandidates.find((r) => r.active) ||
        openCandidates.find((r) => r.open) ||
        (openTabsOnly ? null : roots.find(r => !S.isTabClosedHere(r.id)));
      if (openOrRecent) {
        S.prefs.selectedThreadId = openOrRecent.id;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      } else if (rows.length > 0 || hadSelection) {
        // The last session archived leaves no rows: Home too, so a row arriving later is not taken as a first start.
        showNoSessionTabInPlace(parkedProv ?? getParkedNewDraftProv());
      }
    }
  }

  const stoppedSessionsById = new Map();

  // Optimistic session/group edits made on this device (unread, archive, group moves,
  // group create/rename/delete) are re-applied on top of every incoming SSE / local /
  // cloud snapshot until the workstation state agrees, or until they expire. Without
  // this, a cloud poll that lands before the relay drains the command queue silently
  // reverts the toggle (e.g. "○ Read" flips back to "● Unread").
  const PENDING_OVERRIDE_TTL_MS = 240000;
  const pendingRowOverrides = new Map();
  const pendingGroupOverrides = new Map();

  function noteRowOverride(id, patch) {
    const cleanId = String(id || '').trim();
    if (!cleanId || !patch) return;
    const prev = pendingRowOverrides.get(cleanId) || {};
    pendingRowOverrides.set(cleanId, { ...prev, ...patch, at: Date.now() });
  }

  async function toggleSessionPin(sessionId, forceVal) {
    if (S.isPinLocked()) return;
    const id = S.cleanTargetThreadId(sessionId);
    if (!id || id === '__new__') {
      S.showToast('Select an active session first to pin');
      return;
    }
    const targetRow = (S.appState?.rows || []).find((r) => r && r.id === id);
    if (!targetRow || targetRow.archived) return;
    const val = typeof forceVal === 'boolean' ? forceVal : !S.isRowPinned(targetRow);
    const ts = Date.now();
    targetRow.pinned = val;
    targetRow.pinnedAt = val ? ts : 0;
    targetRow.pinUpdatedAt = ts;
    noteRowOverride(id, {
      pinned: val,
      pinnedAt: val ? ts : 0,
      pinUpdatedAt: ts
    });
    if (Array.isArray(S.appState?.rows)) {
      S.appState.rows.sort(S.compareRowsPinnedFirst);
    }
    S.haptic(12);
    S.persistCache();
    ideFrozenOrderByGroup.clear();
    ideFrozenKidOrderByParent.clear();
    ideDeferredTreeOrderChanged = false;
    S.renderAll();
    await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'pin',
      subAction: 'pin',
      id,
      ids: [id],
      provider: targetRow.provider || 'antigravity',
      value: val,
      updatedAt: ts,
      targetDeviceId: targetRow.deviceId || undefined
    });
    S.showToast(val ? 'Pinned chat' : 'Unpinned chat', null, {undo: () => {
      const row = S.appState?.rows?.find(r => r.id === id);
      if (row && S.isRowPinned(row) === val) toggleSessionPin(id, !val);
    }});
  }

  function sortGroupsByOrder(groups, orderIds) {
    const list = Array.isArray(groups) ? groups.slice() : [];
    const order = Array.isArray(orderIds) ? orderIds : [];
    if (!list.length || !order.length) return list;
    const rank = new Map();
    order.forEach((rawId, idx) => {
      const id = String(rawId || '').trim();
      if (id && !rank.has(id)) rank.set(id, idx);
    });
    if (!rank.size) return list;
    return list
      .map((g, origIdx) => ({
        g,
        origIdx,
        r: g && rank.has(g.id) ? rank.get(g.id) : Number.MAX_SAFE_INTEGER
      }))
      .sort((a, b) => (a.r !== b.r ? a.r - b.r : a.origIdx - b.origIdx))
      .map((entry) => entry.g);
  }

  function computeNextGroupOrder(currentIds, opts = {}) {
    const ids = [];
    const seen = new Set();
    for (const rawId of currentIds || []) {
      const id = String(rawId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    const groupId = String(opts.group || opts.groupId || '').trim();
    if (!groupId || !seen.has(groupId) || ids.length < 2) return null;
    const next = [...ids];
    const targetId = String(opts.targetGroup || opts.targetGroupId || '').trim();
    if (targetId && targetId !== groupId && seen.has(targetId)) {
      const fromIdx = next.indexOf(groupId);
      next.splice(fromIdx, 1);
      const targetIdx = next.indexOf(targetId);
      if (targetIdx === -1) return null;
      const insertAt = opts.position === 'after' ? targetIdx + 1 : targetIdx;
      next.splice(insertAt, 0, groupId);
    } else {
      const dir = opts.direction === 'up' ? 'up' : opts.direction === 'down' ? 'down' : '';
      if (!dir) return null;
      const vis = [];
      const visSeen = new Set();
      for (const rawId of Array.isArray(opts.visibleGroupIds) && opts.visibleGroupIds.length ? opts.visibleGroupIds : next) {
        const id = String(rawId || '').trim();
        if (!id || visSeen.has(id) || !seen.has(id)) continue;
        visSeen.add(id);
        vis.push(id);
      }
      if (!visSeen.has(groupId)) return null;
      const vIdx = vis.indexOf(groupId);
      const swapIdx = dir === 'up' ? vIdx - 1 : vIdx + 1;
      if (swapIdx < 0 || swapIdx >= vis.length) return null;
      const partnerId = vis[swapIdx];
      const without = next.filter((id) => id !== groupId);
      const nIdx = without.indexOf(partnerId);
      if (nIdx === -1) return null;
      without.splice(dir === 'up' ? nIdx : nIdx + 1, 0, groupId);
      next.splice(0, next.length, ...without);
    }
    const changed = next.some((id, idx) => id !== ids[idx]);
    return changed ? next : null;
  }

  function noteGroupOverride(gId, patch) {
    const cleanId = String(gId || '').trim();
    if (!cleanId || !patch) return;
    pendingGroupOverrides.set(cleanId, {
      ...patch,
      nameKey: String(patch.name || patch.nameKey || '')
        .trim()
        .toLowerCase(),
      at: Date.now()
    });
  }

  let pendingGroupOrderOverride = null;

  function noteGroupOrderOverride(orderIds, updatedAt) {
    const clean = Array.from(
      new Set((Array.isArray(orderIds) ? orderIds : []).map((x) => String(x || '').trim()).filter(Boolean))
    );
    pendingGroupOrderOverride = {
      order: clean,
      updatedAt: Number(updatedAt) || Date.now(),
      at: Date.now()
    };
  }

  async function reorderSessionGroup(groupId, opts = {}) {
    if (S.isPinLocked() || !groupId || !Array.isArray(S.appState?.groups) || S.appState.groups.length < 2) {
      return false;
    }
    const currentGroups = S.appState.groups;
    const currentIds = [];
    const seen = new Set();
    for (const id of Array.isArray(S.prefs.groupOrder) ? S.prefs.groupOrder : []) {
      const clean = String(id || '').trim();
      if (clean && !seen.has(clean) && currentGroups.some((g) => g && g.id === clean)) {
        seen.add(clean);
        currentIds.push(clean);
      }
    }
    for (const g of currentGroups) {
      if (g?.id && !seen.has(g.id)) {
        seen.add(g.id);
        currentIds.push(g.id);
      }
    }
    const nextOrder = computeNextGroupOrder(currentIds, {
      groupId,
      direction: opts.direction,
      targetGroup: opts.targetGroup,
      position: opts.position,
      visibleGroupIds: opts.visibleGroupIds
    });
    if (!nextOrder) return false;
    const ts = Math.max(
      Date.now(),
      Number(S.prefs.groupOrderUpdatedAt || 0) + 1,
      Number(S.appState?.groupOrderUpdatedAt || 0) + 1
    );
    S.prefs.groupOrder = nextOrder;
    S.prefs.groupOrderUpdatedAt = ts;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    noteGroupOrderOverride(nextOrder, ts);
    S.appState.groups = sortGroupsByOrder(currentGroups, nextOrder);
    S.appState.groupOrder = [...nextOrder];
    S.appState.groupOrderUpdatedAt = ts;
    S.haptic?.(10);
    S.persistCache();
    S.renderSessionsView();
    S.renderIdeSidebar();
    if (opts.restoreFocus) {
      for (const el of document.querySelectorAll('#ide-sidebar-tree .ide-tree-group-btn[data-group-id]')) {
        if (el.dataset.groupId === groupId) {
          el.focus({ preventScroll: true });
          break;
        }
      }
    }
    await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'groupReorder',
      subAction: 'groupReorder',
      group: groupId,
      direction: opts.direction || '',
      targetGroup: opts.targetGroup || '',
      targetGroupId: opts.targetGroup || '',
      position: opts.position || '',
      visibleGroupIds: Array.isArray(opts.visibleGroupIds) ? opts.visibleGroupIds : [],
      updatedAt: ts
    });
    return true;
  }

  function applyPendingLocalOverrides(stateObj) {
    if (!stateObj || typeof stateObj !== 'object') return;
    if (pendingRowOverrides.size === 0 && pendingGroupOverrides.size === 0 && !pendingGroupOrderOverride) return;
    const now = Date.now();
    if (!Array.isArray(stateObj.groups)) stateObj.groups = [];
    const rows = Array.isArray(stateObj.rows) ? stateObj.rows : [];
    const nameKeyOf = (g) =>
      String(g?.name || '')
        .trim()
        .toLowerCase();

    for (const [gId, rec] of Array.from(pendingGroupOverrides.entries())) {
      if (now - rec.at > PENDING_OVERRIDE_TTL_MS) {
        pendingGroupOverrides.delete(gId);
        continue;
      }
      if (rec.op === 'delete') {
        const before = stateObj.groups.length;
        stateObj.groups = stateObj.groups.filter(
          (g) => g && g.id !== gId && !(rec.nameKey && nameKeyOf(g) === rec.nameKey)
        );
        for (const r of rows) {
          if (r && r.group === gId) r.group = '';
        }
        if (before === stateObj.groups.length) pendingGroupOverrides.delete(gId);
      } else if (rec.op === 'create') {
        const byId = stateObj.groups.find((g) => g && g.id === gId);
        if (byId) {
          pendingGroupOverrides.delete(gId);
          continue;
        }
        const byName = rec.nameKey ? stateObj.groups.find((g) => g && nameKeyOf(g) === rec.nameKey) : null;
        if (byName) {
          // Workstation minted its own id for the same group — re-point pending row moves and group order.
          for (const rr of pendingRowOverrides.values()) {
            if (rr.group === gId) rr.group = byName.id;
          }
          for (const r of rows) {
            if (r && r.group === gId) r.group = byName.id;
          }
          const remapOrder = (arr) =>
            Array.from(new Set((arr || []).map((x) => (x === gId ? byName.id : x)).filter(Boolean)));
          if (Array.isArray(S.prefs.groupOrder) && S.prefs.groupOrder.includes(gId)) {
            S.prefs.groupOrder = remapOrder(S.prefs.groupOrder);
            S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
          }
          if (pendingGroupOrderOverride && pendingGroupOrderOverride.order.includes(gId)) {
            pendingGroupOrderOverride.order = remapOrder(pendingGroupOrderOverride.order);
          }
          pendingGroupOverrides.delete(gId);
          continue;
        }
        stateObj.groups.push({ id: gId, name: rec.name || 'Group', collapsed: false });
      } else if (rec.op === 'rename') {
        const g = stateObj.groups.find((x) => x && x.id === gId);
        if (!g) continue;
        if (g.name === rec.name) pendingGroupOverrides.delete(gId);
        else g.name = rec.name;
      }
    }

    if (pendingGroupOrderOverride) {
      if (now - pendingGroupOrderOverride.at > PENDING_OVERRIDE_TTL_MS) {
        pendingGroupOrderOverride = null;
      } else {
        const srvOrderAt = Number(stateObj.groupOrderUpdatedAt || 0);
        if (srvOrderAt > pendingGroupOrderOverride.updatedAt) {
          pendingGroupOrderOverride = null;
        } else {
          const wantOrder = pendingGroupOrderOverride.order;
          stateObj.groups = sortGroupsByOrder(stateObj.groups, wantOrder);
          stateObj.groupOrder = [...wantOrder];
          stateObj.groupOrderUpdatedAt = Math.max(srvOrderAt, pendingGroupOrderOverride.updatedAt);
          if (srvOrderAt >= pendingGroupOrderOverride.updatedAt) {
            const wantPos = new Map(wantOrder.map((id, idx) => [id, idx]));
            const curKnown = stateObj.groups
              .map((g) => g?.id)
              .filter((id) => id && wantPos.has(id));
            const expectedKnown = wantOrder.filter((id) => stateObj.groups.some((g) => g && g.id === id));
            const matches =
              curKnown.length === expectedKnown.length && curKnown.every((id, idx) => id === expectedKnown[idx]);
            if (matches) pendingGroupOrderOverride = null;
          }
        }
      }
    }

    const groupIds = new Set(stateObj.groups.map((g) => g && g.id).filter(Boolean));
    for (const [id, rec] of Array.from(pendingRowOverrides.entries())) {
      if (now - rec.at > PENDING_OVERRIDE_TTL_MS) {
        pendingRowOverrides.delete(id);
        continue;
      }
      const r = rows.find((x) => x && x.id === id);
      if (!r) continue;
      const srvArchived = Boolean(r.archived);
      let settled = true;
      if ('unread' in rec) {
        if (Boolean(r.unread) !== rec.unread) {
          r.unread = rec.unread;
          if (!rec.unread && r.dot === 'unread') r.dot = r.open ? 'idle' : null;
          if (rec.unread && !r.dot && r.status !== 'working' && r.status !== 'waiting') r.dot = 'unread';
          settled = false;
        }
      }
      if ('title' in rec && rec.title) {
        const srvRev = hasModernTitleMeta(r) ? r.titleRev : null;
        if (srvRev !== null && typeof rec.titleBaseRev === 'number' && srvRev > rec.titleBaseRev) {
          delete rec.title;
          delete rec.titleLocked;
          delete rec.titleSource;
          delete rec.titleBaseRev;
        } else if (
          String(r.title || '').trim() === rec.title &&
          (!rec.titleLocked || r.titleLocked === true || srvRev === null)
        ) {
          delete rec.title;
          delete rec.titleLocked;
          delete rec.titleSource;
          delete rec.titleBaseRev;
        } else {
          r.title = rec.title;
          if (typeof rec.titleLocked === 'boolean') r.titleLocked = rec.titleLocked;
          if (rec.titleSource) r.titleSource = rec.titleSource;
          settled = false;
        }
      }
      if ('titleLockBaseRev' in rec) {
        const srvRev = hasModernTitleMeta(r) ? r.titleRev : null;
        if ((srvRev !== null && srvRev > rec.titleLockBaseRev) || r.titleLocked === false) {
          delete rec.titleLocked;
          delete rec.titleSource;
          delete rec.titleLockBaseRev;
        } else {
          r.titleLocked = false;
          if (rec.titleSource) r.titleSource = rec.titleSource;
          settled = false;
        }
      }
      if (rec.restoredAt && rec.archived === false && !r.restoredAt) {
        r.restoredAt = rec.restoredAt;
        settled = false;
      }
      if ('archived' in rec) {
        if (Boolean(r.archived) !== rec.archived) {
          r.archived = rec.archived;
          settled = false;
        }
      }
      if ('group' in rec) {
        const want = rec.group && groupIds.has(rec.group) ? rec.group : rec.group ? rec.group : '';
        if ((r.group || '') !== want) {
          r.group = want;
          settled = false;
        }
      }
      if ('lastWorkedAt' in rec) {
        const wantMs = Number(rec.lastWorkedAt || 0);
        if (wantMs > Number(r.at || 0)) {
          r.at = wantMs;
          r.lastWorkedAt = wantMs;
          settled = false;
        }
      }
      if ('model' in rec && rec.model) {
        if (r.model !== rec.model) {
          // The pick is shown over the PC's word, which the card still names as what the session ran on.
          if (!r.hostModel) r.hostModel = r.model;
          r.model = rec.model;
          if (rec.effort) r.effort = rec.effort;
          if (Number(rec.limitTokens || 0) > 0) {
            r.limitTokens = Number(rec.limitTokens);
            const rUsed = Math.max(0, Math.round(Number(r.usedTokens || 0)));
            r.contextPct =
              rUsed > 0 ? Math.min(100, Math.max(1, Math.round((rUsed / r.limitTokens) * 100))) : 0;
          }
          settled = false;
        }
      }
      if ('orchestratorModel' in rec) {
        const wantOrch = String(rec.orchestratorModel || '').trim();
        const curOrch = String(r.orchestratorModel || '').trim();
        if (curOrch !== wantOrch) {
          if (!Object.prototype.hasOwnProperty.call(r, 'hostOrchestratorModel')) {
            r.hostOrchestratorModel = curOrch;
          }
          if (wantOrch) r.orchestratorModel = wantOrch;
          else delete r.orchestratorModel;
          settled = false;
        }
      }
      if (typeof rec.neonWarning === 'boolean') {
        if (Boolean(r.neonWarning) !== rec.neonWarning) {
          r.neonWarning = rec.neonWarning;
          settled = false;
        }
      }
      if ('pinned' in rec) {
        const srvPinned = Boolean(r.pinned && !srvArchived);
        const srvPinUpd = Number(r.pinUpdatedAt || (r.pinned ? r.pinnedAt : 0) || 0);
        const recPinUpd = Number(rec.pinUpdatedAt || rec.pinnedAt || rec.at || 0);
        if (r.archived) {
          r.pinned = false;
          r.pinnedAt = 0;
          r.pinUpdatedAt = Math.max(srvPinUpd, recPinUpd);
          if (srvArchived || srvPinUpd >= recPinUpd) {
            delete rec.pinned;
            delete rec.pinnedAt;
            delete rec.pinUpdatedAt;
          } else {
            settled = false;
          }
        } else if (srvPinUpd > recPinUpd || (srvPinned === Boolean(rec.pinned) && srvPinUpd >= recPinUpd)) {
          delete rec.pinned;
          delete rec.pinnedAt;
          delete rec.pinUpdatedAt;
        } else {
          r.pinned = Boolean(rec.pinned);
          r.pinnedAt = rec.pinned ? Number(rec.pinnedAt || recPinUpd || Date.now()) : 0;
          r.pinUpdatedAt = recPinUpd;
          settled = false;
        }
      }
      if ('parentId' in rec) {
        const srvPid = String(r.parentId || '').trim();
        const srvParUpd = Number(r.parentUpdatedAt || 0);
        const recPid = String(rec.parentId || '').trim();
        const recParUpd = Number(rec.parentUpdatedAt || rec.at || 0);
        if (r.archived) {
          r.parentId = '';
          r.parentUpdatedAt = Math.max(srvParUpd, recParUpd);
          if (srvArchived || srvParUpd >= recParUpd) {
            delete rec.parentId;
            delete rec.parentUpdatedAt;
          } else {
            settled = false;
          }
        } else if (srvParUpd > recParUpd || (srvPid === recPid && srvParUpd >= recParUpd)) {
          delete rec.parentId;
          delete rec.parentUpdatedAt;
        } else {
          r.parentId = recPid;
          r.parentUpdatedAt = recParUpd;
          settled = false;
        }
      }
      if (settled) pendingRowOverrides.delete(id);
    }
    rows.sort(S.compareRowsPinnedFirst);
  }

  function recordCreatedGroupOrder(newId) {
    const cleanId = String(newId || '').trim();
    if (!cleanId) return;
    if (isSmartFoldEnabled()) sessionCreatedGroupIds.add(cleanId);
    const orderNow = Math.max(
      Date.now(),
      Number(S.prefs.groupOrderUpdatedAt || 0) + 1,
      Number(S.appState?.groupOrderUpdatedAt || 0) + 1
    );
    const baseIds = [];
    const seen = new Set();
    for (const id of [
      ...(Array.isArray(S.prefs.groupOrder) ? S.prefs.groupOrder : []),
      ...(Array.isArray(S.appState?.groups) ? S.appState.groups.map((g) => g?.id) : [])
    ]) {
      const gid = String(id || '').trim();
      if (gid && gid !== cleanId && !seen.has(gid)) {
        seen.add(gid);
        baseIds.push(gid);
      }
    }
    baseIds.push(cleanId);
    S.prefs.groupOrder = baseIds;
    S.prefs.groupOrderUpdatedAt = orderNow;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    noteGroupOrderOverride(S.prefs.groupOrder, orderNow);
    if (S.appState) {
      S.appState.groups = sortGroupsByOrder(S.appState.groups || [], S.prefs.groupOrder);
      S.appState.groupOrder = [...S.prefs.groupOrder];
      S.appState.groupOrderUpdatedAt = orderNow;
    }
  }

  function recordDeletedGroupOrder(gId) {
    sessionCreatedGroupIds.delete(gId);
    if (Array.isArray(S.prefs.groupOrder) && S.prefs.groupOrder.includes(gId)) {
      S.prefs.groupOrder = S.prefs.groupOrder.filter((id) => id !== gId);
      S.prefs.groupOrderUpdatedAt = Math.max(
        Date.now(),
        Number(S.prefs.groupOrderUpdatedAt || 0) + 1,
        Number(S.appState?.groupOrderUpdatedAt || 0) + 1
      );
      noteGroupOrderOverride(S.prefs.groupOrder, S.prefs.groupOrderUpdatedAt);
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    if (S.appState) {
      S.appState.groupOrder = Array.isArray(S.prefs.groupOrder) ? [...S.prefs.groupOrder] : [];
      if (S.prefs.groupOrderUpdatedAt) S.appState.groupOrderUpdatedAt = S.prefs.groupOrderUpdatedAt;
    }
  }

  async function handleGroupMoveAct(groupActEl, act, gId) {
    if (!gId || (act !== 'move-up' && act !== 'move-down')) return false;
    let visibleGroupIds = [];
    if (groupActEl?.closest?.('#ide-sidebar-tree')) {
      visibleGroupIds = Array.from(
        document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')
      )
        .map((el) => el.dataset.ideGroup)
        .filter((id) => id && !isRecentSection(id) && id !== 'archived');
    } else if (groupActEl?.closest?.('#view-sessions')) {
      visibleGroupIds = Array.from(
        document.querySelectorAll('#view-sessions .session-group-block[data-session-group]')
      )
        .map((el) => el.dataset.sessionGroup)
        .filter((id) => id && !isRecentSection(id) && id !== 'archived');
    }
    return reorderSessionGroup(gId, {
      direction: act === 'move-up' ? 'up' : 'down',
      visibleGroupIds
    });
  }

  async function handleSidebarGroupMoveKeydown(e, sideTree, grpBtn) {
    if (
      !e ||
      !e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') ||
      !grpBtn?.dataset?.groupId ||
      isRecentSection(grpBtn.dataset.groupId) ||
      grpBtn.dataset.groupId === 'archived'
    ) {
      return false;
    }
    e.preventDefault();
    const gid = grpBtn.dataset.groupId;
    const visibleGroupIds = Array.from(sideTree.querySelectorAll('.ide-tree-group[data-ide-group]'))
      .map((el) => el.dataset.ideGroup)
      .filter((id) => id && !isRecentSection(id) && id !== 'archived');
    await reorderSessionGroup(gid, {
      direction: e.key === 'ArrowUp' ? 'up' : 'down',
      visibleGroupIds,
      restoreFocus: true
    });
    return true;
  }

  let draggedAcctCardId = '';
  function attachAcctReorderDnd(container) {
    if (!container || container.dataset.acctDndAttached) return;
    container.dataset.acctDndAttached = '1';
    let dragDownX = 0;
    let dragDownY = 0;
    let hasDragDown = false;
    let dragDownBlocked = false;
    container.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragDownX = Number(e.clientX || 0);
        dragDownY = Number(e.clientY || 0);
        hasDragDown = true;
        dragDownBlocked = Boolean(
          e.target.closest?.('.ide-acct-actions, .acct-tools, .acct-reading, .quota-head-actions, input, textarea, [data-acct-label-form]')
        );
      },
      true
    );
    const clearDownPoint = () => {
      hasDragDown = false;
      dragDownBlocked = false;
    };
    container.addEventListener('pointerup', clearDownPoint, true);
    container.addEventListener('pointercancel', clearDownPoint, true);
    const clearDragClasses = () => {
      container.querySelectorAll('.is-dragging, .drag-over-before, .drag-over-after').forEach((el) => {
        el.classList.remove('is-dragging', 'drag-over-before', 'drag-over-after');
      });
    };
    container.addEventListener('dragstart', (e) => {
      if (hasDragDown && Math.hypot(Number(e.clientX || 0) - dragDownX, Number(e.clientY || 0) - dragDownY) < 4) {
        e.preventDefault();
        return;
      }
      if (
        dragDownBlocked ||
        e.target.closest?.('.ide-acct-actions, .acct-tools, .acct-reading, .quota-head-actions, input, textarea, [data-acct-label-form]')
      ) {
        e.preventDefault();
        return;
      }
      const card = e.target.closest?.('[data-quota-card-id][draggable="true"]');
      if (!card) return;
      const editingThisOrFocused = Boolean(
        activeInlineAcctEdit &&
          (document.activeElement?.matches?.('.ide-acct-inline-edit') ||
            activeInlineAcctEdit.accountId === card.dataset.quotaCardId)
      );
      if (S.isPinLocked() || S.prefs?.accountSortByHeadroom || editingThisOrFocused) {
        e.preventDefault();
        return;
      }
      draggedAcctCardId = card.dataset.quotaCardId || '';
      card.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', draggedAcctCardId);
        } catch {}
      }
    });
    container.addEventListener('dragover', (e) => {
      if (!draggedAcctCardId) return;
      const card = e.target.closest?.('[data-quota-card-id]');
      if (!card || card.classList.contains('is-offline') || card.dataset.quotaCardId === draggedAcctCardId) return;
      e.preventDefault();
      const rect = card.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      container.querySelectorAll('.drag-over-before, .drag-over-after').forEach((el) => {
        el.classList.remove('drag-over-before', 'drag-over-after');
      });
      card.classList.add(before ? 'drag-over-before' : 'drag-over-after');
    });
    container.addEventListener('drop', async (e) => {
      if (!draggedAcctCardId) return;
      const card = e.target.closest?.('[data-quota-card-id]');
      clearDragClasses();
      if (!card || card.classList.contains('is-offline') || !card.dataset.quotaCardId || card.dataset.quotaCardId === draggedAcctCardId) {
        draggedAcctCardId = '';
        return;
      }
      e.preventDefault();
      const targetId = card.dataset.quotaCardId;
      const rect = card.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      const srcId = draggedAcctCardId;
      draggedAcctCardId = '';
      await S.reorderPulseQuotaCard(srcId, {
        targetAccountId: targetId,
        position,
        provider: S.providerOfAccountId(srcId)
      });
    });
    container.addEventListener('dragend', () => {
      draggedAcctCardId = '';
      clearDownPoint();
      clearDragClasses();
    });
  }

  function attachSidebarAccountInteractions(accountsEl) {
    if (!accountsEl || accountsEl.dataset.acctInteractionsAttached) return;
    accountsEl.dataset.acctInteractionsAttached = '1';
    // Allow the pointer to cross the small gap between the row and its top-layer panel.
    accountsEl.addEventListener('pointerover', e => {
      if (e.pointerType !== 'mouse' || e.buttons || previewPinned || S.isPinLocked() || activeInlineAcctEdit) return;
      const card = e.target.closest('.acct-entry');
      if (!card) return;
      clearTimeout(previewTimer);
      if (card.dataset.quotaCardId === previewAccount) return;
      previewTimer = setTimeout(() => {
        if (card.isConnected && card.matches(':hover') && !draggedAcctCardId && !S.isPinLocked() && S.$('ide-context-menu')?.hidden)
          setAccountPreview(card.dataset.quotaCardId);
      }, 140);
    });
    accountsEl.addEventListener('pointerout', e => {
      const card = e.target.closest('.acct-entry');
      if (previewPinned || !card || card.contains(e.relatedTarget)) return;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => setAccountPreview(), 230);
    });
    const dismiss = () => setAccountPreview();
    const closeAndFocus = () => {
      const trigger = accountsEl.querySelector('.is-expanded .acct-disclosure');
      dismiss();
      trigger?.focus({ preventScroll: true });
    };
    accountsEl.addEventListener('click', e => {
      if (e.target.closest('.acct-close')) closeAndFocus();
    });
    accountsEl.addEventListener('dragstart', dismiss);
    const pin = S.$('pin-overlay');
    if (pin) new MutationObserver(() => {
      if (S.isPinLocked()) dismiss();
    }).observe(pin, { attributes: true, attributeFilter: ['hidden'] });
    accountsEl.addEventListener('scroll', dismiss);
    S.$('ide-sec-accounts')?.addEventListener('toggle', e => {
      if (!e.target.open) dismiss();
    });
    window.addEventListener('resize', dismiss);
    document.addEventListener('pointerdown', e => {
      if (e.target.closest('.acct-preview')) {
        clearTimeout(previewTimer);
        previewPinned = true;
      } else if (!e.target.closest('.acct-entry.is-expanded')) dismiss();
    }, true);
    document.addEventListener('focusin', e => {
      if (!previewAccount) return;
      if (!e.target.closest('.acct-entry.is-expanded')) dismiss();
      else if (e.target.closest('.acct-preview')) previewPinned = true;
    });
    document.addEventListener('keydown', e => {
      if (previewAccount && e.key === 'Escape' && !S.hasBlockingModalOpen?.()) {
        e.preventDefault();
        e.stopPropagation();
        if (accountsEl.contains(document.activeElement)) closeAndFocus();
        else dismiss();
      }
    }, true);
    accountsEl.addEventListener('input', (e) => {
      if (activeInlineAcctEdit && e.target?.matches?.('.ide-acct-inline-edit')) {
        activeInlineAcctEdit.value = e.target.value;
      }
    });
    accountsEl.addEventListener('contextmenu', (e) => {
      if (S.isPinLocked() || e.target.closest?.('input, textarea, [data-acct-label-form]')) return;
      const card = e.target.closest?.('.ide-acct-card[data-quota-card-id]:not(.is-offline)');
      if (!card) return;
      e.preventDefault();
      e.stopPropagation();
      openAccountContextMenu(
        card.dataset.quotaCardId || '',
        card.dataset.accountProv || 'antigravity',
        e.clientX,
        e.clientY
      );
    });
    accountsEl.addEventListener('keydown', async (e) => {
      if (S.isPinLocked() || e.target.closest?.('input, textarea')) return;
      const card =
        e.target.closest?.('.ide-acct-card[data-quota-card-id]:not(.is-offline)') ||
        document.activeElement?.closest?.('.ide-acct-card[data-quota-card-id]:not(.is-offline)');
      if (!card) return;
      const acctId = card.dataset.quotaCardId || '';
      const prov = S.accountProviderOf(card.dataset.accountProv);
      if (!acctId) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (S.prefs?.accountSortByHeadroom) return;
        const { ordered } = S.getOrderedPulseQuotaCards();
        const canReorder =
          ordered.length > 1 &&
          ordered.every((x) => S.isSignedInQuotaCard(x.acct) || S.hasConfiguredAccountIdentity?.(x.acct, x.provKey));
        const idx = ordered.findIndex((x) => x.id === acctId);
        const dir = e.key === 'ArrowUp' ? 'up' : 'down';
        if (!canReorder || idx < 0 || (dir === 'up' && idx === 0) || (dir === 'down' && idx >= ordered.length - 1)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const movePromise = S.reorderPulseQuotaCard(acctId, { direction: dir, provider: prov });
        const movedToggle = Array.from(accountsEl.querySelectorAll('.ide-acct-card[data-quota-card-id]'))
          .find((el) => el.dataset.quotaCardId === acctId)
          ?.querySelector('[data-side-acct-toggle]');
        movedToggle?.focus({ preventScroll: true });
        await movePromise;
        return;
      }
      if (e.key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey && !S.hasBlockingModalOpen?.()) {
        e.preventDefault();
        e.stopPropagation();
        const { ordered } = S.getOrderedPulseQuotaCards();
        const entry = ordered.find((x) => x.id === acctId);
        const curNick = String(entry?.acct?.nickname || entry?.acct?.account?.nickname || '').trim();
        activeInlineAcctEdit = { accountId: acctId, provider: prov, surface: 'sidebar', value: curNick };
        renderIdeSidebar();
        setTimeout(() => {
          const inp = accountsEl.querySelector('.ide-acct-inline-edit');
          inp?.focus({ preventScroll: true });
          inp?.select();
        }, 20);
        return;
      }
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        const rect = card.getBoundingClientRect();
        openAccountContextMenu(acctId, prov, rect.left + 24, rect.bottom + 2);
      }
    });
  }

  function handleSidebarTreeKeydown(e, sideTree, opts = {}) {
    if (!e || !sideTree || S.isPinLocked?.()) return false;
    const navBlocked = Boolean(opts.navBlocked);
    const modalOpen = Boolean(opts.modalOpen);
    if (activeIdeRename) {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        finishIdeInlineRename(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishIdeInlineRename(false);
      }
      return true;
    }
    const rowEl =
      e.target?.closest?.('.ide-tree-row[data-ide-open-session]') ||
      document.activeElement?.closest?.('.ide-tree-row[data-ide-open-session]') ||
      null;
    const grpBtn =
      e.target?.closest?.('.ide-tree-group-btn[data-group-id]') ||
      document.activeElement?.closest?.('.ide-tree-group-btn[data-group-id]') ||
      null;
    if (
      grpBtn &&
      e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
      grpBtn.dataset.groupId &&
      !isRecentSection(grpBtn.dataset.groupId) &&
      grpBtn.dataset.groupId !== 'archived'
    ) {
      handleSidebarGroupMoveKeydown(e, sideTree, grpBtn).catch(() => {});
      return true;
    }
    if (e.key === 'F2' && !modalOpen) {
      e.preventDefault();
      if (rowEl && rowEl.dataset.ideOpenSession && rowEl.dataset.ideOpenSession !== '__new__') {
        beginIdeInlineRename('session', rowEl.dataset.ideOpenSession);
      } else if (
        grpBtn &&
        grpBtn.dataset.groupId &&
        !isRecentSection(grpBtn.dataset.groupId) &&
        grpBtn.dataset.groupId !== 'archived'
      ) {
        beginIdeInlineRename('group', grpBtn.dataset.groupId);
      }
      return true;
    }
    const rawTreeKey = String(e.key || '');
    const isAltL =
      e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !e.getModifierState?.('AltGraph') &&
      (rawTreeKey.toLowerCase() === 'l' || (e.code === 'KeyL' && !/^[a-z]$/i.test(rawTreeKey)));
    if (isAltL && !navBlocked && !modalOpen) {
      const sid = rowEl?.dataset?.ideOpenSession || '';
      if (sid && sid !== '__new__') {
        const r = (S.appState?.rows || []).find((x) => x && x.id === sid);
        if (r && !r.archived) {
          e.preventDefault();
          e.stopPropagation();
          openNewLinkedSession(sid, r.provider || rowEl.dataset.sessionProv || '');
        }
      }
      return true;
    }
    if (
      (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) &&
      rowEl?.dataset?.ideOpenSession &&
      rowEl.dataset.ideOpenSession !== '__new__'
    ) {
      e.preventDefault();
      const rect = rowEl.getBoundingClientRect();
      openSessionContextMenu(rowEl.dataset.ideOpenSession, rect.left + 24, rect.bottom + 2);
      return true;
    }
    if (e.key === 'Delete' && rowEl?.dataset?.ideOpenSession && e.target === rowEl) {
      const sid = rowEl.dataset.ideOpenSession;
      const r = (S.appState?.rows || []).find((x) => x && x.id === sid);
      if (r && !r.archived) {
        e.preventDefault();
        rowEl.querySelector('[data-sess-act="archive"]')?.click();
      }
      return true;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rowEl && e.target === rowEl) {
      e.preventDefault();
      const allVisible = Array.from(sideTree.querySelectorAll('.ide-tree-row[data-ide-open-session]')).filter(
        (n) => !n.closest('.ide-tree-group.collapsed')
      );
      const idx = allVisible.indexOf(rowEl);
      const nextIdx = e.key === 'ArrowDown' ? idx + 1 : idx - 1;
      if (nextIdx >= 0 && nextIdx < allVisible.length) {
        allVisible[nextIdx].focus();
      }
      return true;
    }
    return false;
  }

  function attachGroupReorderDnd(treeEl) {
    if (!treeEl || treeEl.dataset.groupDndAttached) return;
    treeEl.dataset.groupDndAttached = '1';
    let draggedGroupId = '';
    let draggedSessionId = '';
    let dragDownX = 0;
    let dragDownY = 0;
    let hasDragDown = false;
    treeEl.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragDownX = Number(e.clientX || 0);
        dragDownY = Number(e.clientY || 0);
        hasDragDown = true;
      },
      true
    );
    const clearDownPoint = () => {
      hasDragDown = false;
    };
    treeEl.addEventListener('pointerup', clearDownPoint, true);
    treeEl.addEventListener('pointercancel', clearDownPoint, true);
    const clearDragState = () => {
      treeEl
        .querySelectorAll('.ide-tree-group-hdr.is-dragging, .ide-tree-group-hdr.drag-over-before, .ide-tree-group-hdr.drag-over-after, .ide-tree-group-hdr.drag-over-parent, .ide-tree-row.is-dragging, .ide-tree-row.drag-over-parent')
        .forEach((el) => el.classList.remove('is-dragging', 'drag-over-before', 'drag-over-after', 'drag-over-parent'));
    };
    treeEl.addEventListener('dragstart', (e) => {
      if (hasDragDown && Math.hypot(Number(e.clientX || 0) - dragDownX, Number(e.clientY || 0) - dragDownY) < 4) {
        e.preventDefault();
        return;
      }
      if (S.isPinLocked() || activeIdeRename) return;
      const hdr = e.target.closest?.('.ide-tree-group-hdr[draggable="true"]');
      if (hdr) {
        if (e.target.closest?.('.ide-group-act-btn, input, textarea, [contenteditable="true"]')) {
          e.preventDefault();
          return;
        }
        const grp = hdr.closest?.('.ide-tree-group[data-ide-group]');
        const gid = grp?.dataset?.ideGroup || '';
        if (!gid || isRecentSection(gid) || gid === 'archived') return;
        draggedGroupId = gid;
        draggedSessionId = '';
        hdr.classList.add('is-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try {
            e.dataTransfer.setData('text/plain', `group:${gid}`);
          } catch {}
        }
        return;
      }
      const rowEl = e.target.closest?.('.ide-tree-row[draggable="true"][data-ide-open-session]');
      if (!rowEl) return;
      if (e.target.closest?.('.ide-row-act, .ide-sub-toggle, input, textarea, [contenteditable="true"]')) {
        e.preventDefault();
        return;
      }
      const sid = rowEl.dataset?.ideOpenSession || '';
      if (!sid || sid.startsWith('draft-')) return;
      draggedSessionId = sid;
      draggedGroupId = '';
      rowEl.classList.add('is-dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', `session:${sid}`);
        } catch {}
      }
    });
    treeEl.addEventListener('dragover', (e) => {
      if (draggedSessionId) {
        const targetRow = e.target.closest?.('.ide-tree-row[data-ide-open-session]');
        const targetSid = targetRow?.dataset?.ideOpenSession || '';
        const targetRowObj = targetSid ? (S.appState?.rows || []).find((x) => x && x.id === targetSid) : null;
        if (
          targetRow &&
          targetSid &&
          targetSid !== draggedSessionId &&
          targetSid !== '__new__' &&
          targetRowObj &&
          !targetRowObj.archived &&
          !targetSid.startsWith('draft-')
        ) {
          e.preventDefault();
          treeEl.querySelectorAll('.ide-tree-row.drag-over-parent, .ide-tree-group-hdr.drag-over-parent').forEach((el) => {
            if (el !== targetRow) el.classList.remove('drag-over-parent');
          });
          targetRow.classList.add('drag-over-parent');
          return;
        }
        const hdr = e.target.closest?.('.ide-tree-group-hdr');
        const grp = hdr?.closest?.('.ide-tree-group[data-ide-group]');
        if (hdr && grp?.dataset?.ideGroup === 'ungrouped') {
          e.preventDefault();
          treeEl.querySelectorAll('.ide-tree-row.drag-over-parent, .ide-tree-group-hdr.drag-over-parent').forEach((el) => {
            if (el !== hdr) el.classList.remove('drag-over-parent');
          });
          hdr.classList.add('drag-over-parent');
        }
        return;
      }
      if (!draggedGroupId) return;
      const hdr = e.target.closest?.('.ide-tree-group-hdr');
      const grp = hdr?.closest?.('.ide-tree-group[data-ide-group]');
      const targetId = grp?.dataset?.ideGroup || '';
      if (!hdr || !targetId || isRecentSection(targetId) || targetId === 'archived' || targetId === draggedGroupId) return;
      e.preventDefault();
      const rect = hdr.getBoundingClientRect();
      const before = e.clientY < rect.top + rect.height / 2;
      treeEl.querySelectorAll('.ide-tree-group-hdr.drag-over-before, .ide-tree-group-hdr.drag-over-after').forEach((el) => {
        if (el !== hdr) el.classList.remove('drag-over-before', 'drag-over-after');
      });
      hdr.classList.toggle('drag-over-before', before);
      hdr.classList.toggle('drag-over-after', !before);
    });
    treeEl.addEventListener('dragleave', (e) => {
      const hdr = e.target.closest?.('.ide-tree-group-hdr');
      if (hdr && !hdr.contains(e.relatedTarget)) {
        hdr.classList.remove('drag-over-before', 'drag-over-after', 'drag-over-parent');
      }
      const rowEl = e.target.closest?.('.ide-tree-row');
      if (rowEl && !rowEl.contains(e.relatedTarget)) {
        rowEl.classList.remove('drag-over-parent');
      }
    });
    treeEl.addEventListener('drop', async (e) => {
      if (draggedSessionId) {
        const srcSid = draggedSessionId;
        draggedSessionId = '';
        const targetRow = e.target.closest?.('.ide-tree-row[data-ide-open-session]');
        const targetSid = targetRow?.dataset?.ideOpenSession || '';
        const hdr = e.target.closest?.('.ide-tree-group-hdr');
        const grp = hdr?.closest?.('.ide-tree-group[data-ide-group]');
        clearDragState();
        if (targetRow && targetSid && targetSid !== srcSid && targetSid !== '__new__') {
          e.preventDefault();
          await setSessionParent(srcSid, targetSid);
          return;
        }
        if (hdr && grp?.dataset?.ideGroup === 'ungrouped') {
          const srcRow = (S.appState?.rows || []).find((x) => x && x.id === srcSid);
          if (srcRow && getEffectiveParentId(srcRow)) {
            e.preventDefault();
            await setSessionParent(srcSid, '');
          }
        }
        return;
      }
      if (!draggedGroupId) return;
      const hdr = e.target.closest?.('.ide-tree-group-hdr');
      const grp = hdr?.closest?.('.ide-tree-group[data-ide-group]');
      const targetId = grp?.dataset?.ideGroup || '';
      const srcId = draggedGroupId;
      draggedGroupId = '';
      clearDragState();
      if (!hdr || !targetId || isRecentSection(targetId) || targetId === 'archived' || targetId === srcId) return;
      e.preventDefault();
      const rect = hdr.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      await reorderSessionGroup(srcId, { targetGroup: targetId, position });
    });
    treeEl.addEventListener('dragend', () => {
      hasDragDown = false;
      draggedGroupId = '';
      draggedSessionId = '';
      clearDragState();
    });
  }

  function applyStoppedSessionOverrides(stateObj) {
    if (!stateObj || !Array.isArray(stateObj.rows) || stoppedSessionsById.size === 0) return;
    const now = Date.now();
    for (const r of stateObj.rows) {
      if (!r || !r.id) continue;
      const stopRec = stoppedSessionsById.get(r.id);
      if (!stopRec) continue;
      if (now - stopRec.at > 300000) {
        stoppedSessionsById.delete(r.id);
        continue;
      }
      // A usage-limit stop that began after the Stop means the session ran again since: the Stop is history.
      if (r.limitWait && typeof r.limitWait === 'object' && Number(r.limitWait.since || 0) > stopRec.at) {
        stoppedSessionsById.delete(r.id);
        continue;
      }
      r.status = 'completed';
      r.statusLabel = 'Stopped';
      r.dot = r.open ? 'idle' : null;
      r.category = 'completed';
      r.unread = false;
      r.elsewhere = false;
      r.reason = null;
      r.bgTask = null;
      r.bgRunningCount = 0;
      if (Array.isArray(r.bgTasks)) {
        r.bgTasks = r.bgTasks.map((t) => (t && t.state === 'running' ? { ...t, state: 'cancelled' } : t));
      }
      // The usage-limit wait the owner stopped (it began before the Stop) stays gone while the PC's, or a peer's
      // relayed, copy catches up.
      if (r.limitWait) r.limitWait = null;
    }
  }

  function compareChronoRowsPinnedStable(a, b) {
    const aPin = S.isRowPinned(a) ? 1 : 0;
    const bPin = S.isRowPinned(b) ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    if (aPin && bPin) {
      return (
        Number(b?.pinnedAt || 0) - Number(a?.pinnedAt || 0) ||
        String(a?.id || a?.key || '').localeCompare(String(b?.id || b?.key || ''))
      );
    }
    return (
      getRowLastWorkedMs(b) - getRowLastWorkedMs(a) ||
      String(a?.id || a?.key || '').localeCompare(String(b?.id || b?.key || ''))
    );
  }

  // Desktop and phone rank parents and standalone sessions by their own open or running state and last work.
  // Children and linked drafts join their parent after sorting.
  function getPrioritySessionIds(allRows = S.appState?.rows || [], isOpen = isSessionOpenTab) {
    const ids = new Set();
    for (const r of allRows) {
      if (!r?.id || r.archived) continue;
      // A closed tab can still be working. Only consult the full running
      // check for rows with a possible foreground signal or cached turn.
      const candidate = r.status === 'working' || r.dot === 'running' ||
        S.liveStreamsByThreadId?.has(r.id) || S.threadsCache?.[r.id]?.messages?.length;
      if (isOpen(r) || (candidate && isRunningSession(r))) ids.add(r.id);
    }
    return ids;
  }

  function makeSessionListComparator(priorityIds) {
    return (a, b) => {
      if (priorityIds.size > 0 && !S.isRowPinned(a) && !S.isRowPinned(b)) {
        const d = (priorityIds.has(b?.id) ? 1 : 0) - (priorityIds.has(a?.id) ? 1 : 0);
        if (d) return d;
      }
      return compareChronoRowsPinnedStable(a, b);
    };
  }

  Object.assign(S, {
    alignLinkedChildrenGroup,
    applyPendingLocalOverrides,
    archivePlanWithChildren,
    attachAcctReorderDnd,
    attachGroupReorderDnd,
    attachSidebarAccountInteractions,
    closeLinkParentModal,
    compareChronoRowsPinnedStable,
    getPrioritySessionIds,
    makeSessionListComparator,
    organizeSessionSearch,
    computeNextGroupOrder,
    applyStoppedSessionOverrides,
    beginIdeInlineRename,
    pendingNewSessionBinds,
    bindDraftThreadToRealSession,
    buildSearchFooterHtml, retrySidebarSearch,
    closeAccountDetailsModal,
    closeAddAccountTray,
    clearSmartFoldOverrides,
    closeEditorTab,
    closeSessionTabs,
    syncLeftSessionRead,
    keepLeftSessionUnread,
    noteOwnerNavigation,
    forgetShownSessionForRead,
    closeIdeContextMenu,
    openCodexAccessMenu,
    openComposerAccessMenu,
    closeOtherEditorTabs,
    closeReadEditorTabs,
    canAutoOpenTab,
    ensureEditorTabOpen,
    ensureSelectedThread,
    enterNewSessionMode,
    openQuickNewSession,
    exitNewSessionModeToReply,
    familyShortTitle,
    sessionTitleFromPrompt,
    filterArchivableUngroupedRows,
    finishIdeInlineRename,
    flushDeferredIdeTreeOrder,
    getReleaseEntryMark,
    getAppReleaseRows,
    renderAppReleaseRowsHtml,
    renderReleaseHoldCaptionsHtml,
    formatSearchOfflineNote,
    formatSearchSnippetHtml,
    getEffectiveParentId,
    getEffectiveParentIdOrSelf,
    isPlanRootRow,
    isPlanLinkedPair,
    linkedContextLine,
    getFilteredTranscriptHits,
    getLinkedChildrenForParent,
    getLinkedNewDraftRenderSig,
    getLinkedNewDraftRow,
    openLinkedNewDraftRow,
    getOpenEditorTabSpecs: () => (Array.isArray(S._lastEditorTabSpecs) ? S._lastEditorTabSpecs : []),
    getRowLastWorkedMs, withLinkedGroups, recentSections, dateGroups, smartFoldRows, needsAttention, historySource, useHistoryRow, isRecentSection,
    getRawSessionReleaseMark,
    getSessionReleaseMark,
    getSessionLimitMark,
    getSessionAccountMark,
    renderAccountPillHtml,
    renderLimitPillHtml,
    resumeLimitWaitNow,
    isLimitPausedRow,
    LIMIT_STOP_TIP,
    getSessionCutOffMark,
    renderCutOffPillHtml,
    renderCutOffNoticeHtml,
    resumeCutOffSession,
    resolveCutOffSession,
    hasUnresolvedCutOff,
    handleSubSessionClick,
    handleSubSessionSessAct,
    isParentSubSessionsCollapsed,
    isRowOpenInSmartFold,
    isSessionCreatedGroup,
    isLeftBehindDraft,
    toggleSidebarDraftsFilter,
    renderReleasePillHtml,
    renderReleaseBadgeHtml,
    renderReleaseShipNextHtml,
    shipReleaseEntryNext,
    runReleaseEntryTicket,
    handleReleaseLineClick,
    releaseQueueWithShipNext,
    renderIdeReleaseLine,
    countCollapsedGroupNeedsInput,
    countCollapsedGroupUnread,
    countCollapsedGroupWorking,
    handleGroupMoveAct,
    handleSidebarGroupMoveKeydown,
    handleSidebarTreeKeydown,
    isNewSessionMode,
    isRunningSession,
    isRowActivelyWorkedOn,
    isRowNeedsInputInGroup,
    isUnreadConversation,
    isRowUnreadInGroup,
    isSessionOpenTab,
    tabNeedsAnswer,
    isRecoveredTab: id => recoveredTabs.has(String(id || '').trim()),
    isSmartFoldEnabled,
    noteGroupOrderOverride,
    recordCreatedGroupOrder,
    recordDeletedGroupOrder,
    noteGroupOverride,
    noteRowOverride,
    openAccountContextMenu,
    openAccountDetailsModal,
    renderAccountDetailsModal,
    selectDetailsView,
    openAddAccountTray,
    openBulkGroupSheet,
    openEditorTabContextMenu,
    openGroupContextMenu,
    openLinkParentModal,
    openNewLinkedSession,
    openSessionContextMenu,
    shortSidebarAge,
    organizeSectionRowsOneLevel,
    missingParentHtml,
    pendingRowOverrides,
    realIdBoundFromDraft,
    reconcilePendingNewSessionBind,
    undoDraftBind,
    markClosedTabSessionsRead,
    removeEditorTabIds,
    renderAddAccountTrayHtml,
    renderCollapsedGroupDraftBadgeHtml,
    renderCollapsedGroupInputBadgeHtml,
    renderCollapsedGroupPinBadgeHtml,
    renderCollapsedGroupUnreadBadgeHtml,
    renderCollapsedGroupWorkingBadgeHtml,
    renderIdeHostHealthCards,
    collectHostNotices,
    renderIdePendingLoginBanner,
    renderIdeSidebar,
    renderLinkParentModalList,
    reorderSessionGroup,
    resolveCurrentActiveSessionGroupId,
    resolveLiveAccountHostForAdd,
    hostOffersAccountProvider,
    resolveSmartFoldCollapsed,
    setSessionParent,
    setSmartFoldRemote,
    showSidebarHoverCard,
    bindBgHoverCard,
    hideBgHoverCard,
    reconcileBgHoverCard,
    sortGroupsByOrder,
    stoppedSessionsById,
    submitAddAccountTray,
    syncAndRenderEditorTabs,
    toggleParentSubSessions,
    toggleSessionGroupCollapsed,
    toggleSessionPin,
    toggleSmartFoldGroupOverride,
    getLinkParentModalSessionId: () => linkParentModalSessionId,
    // Upgrade Plan Phase 2 & 3: Inbox, Needs-you row, status-bar popovers, editor tab controls & title-bar status
    collectInboxItems,
    inboxApprovalCardHtml,
    inboxFitsWidth,
    openInbox,
    closeInbox,
    deactivateInbox,
    isInboxActive,
    syncInboxView,
    renderInboxPane,
    renderNeedsYouRow,
    selectInboxItem,
    moveInboxSelection,
    pickInboxOption,
    submitInboxSelection,
    toggleStatusPopover,
    closeStatusPopovers,
    handleSidebarNavigatorClick,
    getUsageRefresh: (id) => accountRefreshState?.id === id && accountRefreshState.host === accountHost() ? accountRefreshState : null,
    handleInboxKeydown,
    updateEditorTabsOverflowUi,
    getParkedNewDraftProv,
    getReopenableClosedTabId,
    reopenClosedEditorTab,
    reopenParkedNewDraftTab,
    activateEditorTabById,
    switchMruEditorTab,
    bindEditorTabEnhancements,
    bindSidebarResizer,
    resetSidebarWidth,
    setSidebarWidth,
    handleEditorTabKeydown,
    handleEditorTabKeyup,
    noteIdeTreeClick,
    requestTabReveal,
    scrollIdeTreeRowIntoView,
    redactSessionTitleSecrets,
    cleanSafeSessionTitle,
    hasModernTitleMeta,
    isRowTitleLocked,
    getCanonicalSessionTitle,
    getSafeSessionAliases,
    deriveSessionActivity,
    buildSessionAccessibleLabel,
    isCompactRowsEnabled,
    toggleCompactSessionRows,
    renderTitleLockMenuItemHtml,
    commitSessionRename,
    lockSessionTitle,
    resumeSessionAutoTitle,
    openSessionRenameDialog,
    getTitleUpgradeScope,
    syncHistoryBarTitleControls,
    renderHistoryTitleBannerHtml,
    openHistoryTitlesReviewDialog,
    undoLastTitleApplyBatch,
    getLastTitleUndoBatch
  });
  Object.defineProperties(S, {
    activeIdeRename: { get: () => activeIdeRename, set: (v) => { activeIdeRename = v; }, enumerable: true, configurable: true },
    activeInlineAcctEdit: { get: () => activeInlineAcctEdit, set: (v) => { activeInlineAcctEdit = v; }, enumerable: true, configurable: true },
    addAccountTrayState: { get: () => addAccountTrayState, set: (v) => { addAccountTrayState = v; }, enumerable: true, configurable: true },
    ideMenuPinFreeze: { get: () => ideMenuPinFreeze, set: (v) => { ideMenuPinFreeze = v; }, enumerable: true, configurable: true },
    idePointerInsideTree: { get: () => idePointerInsideTree, set: (v) => { idePointerInsideTree = v; }, enumerable: true, configurable: true },
    pendingNewSessionBind: { get: currentPendingBind, set: setPendingBind, enumerable: true, configurable: true },
    pendingSmartFold: { get: () => pendingSmartFold, set: (v) => { pendingSmartFold = v; }, enumerable: true, configurable: true }
  });

  });
})();
