(() => {
  'use strict';

  window.__theoRegisterModule('sidebar', (S) => {
  let pendingNewSessionBind = null;
  let lastRenderedActiveTabId = '';
  const closedEditorTabIds = new Set();
  let lastSyncedClosedPrefRef = null;
  let lastKnownReleaseQueue = null;
  const RELEASE_SHIPPED_KEEP_MS = 24 * 60 * 60 * 1000;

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
    while (closedEditorTabIds.size > 200) {
      const oldest = closedEditorTabIds.values().next().value;
      if (!oldest) break;
      closedEditorTabIds.delete(oldest);
    }
    const nextArr = Array.from(closedEditorTabIds);
    S.prefs.closedEditorTabIds = nextArr;
    lastSyncedClosedPrefRef = nextArr;
  }

  function isProtectedByReleaseQueueFallback(r, nowMs = Date.now()) {
    if (!r?.id || r.archived || S.appState?.releaseQueue || !lastKnownReleaseQueue) return false;
    const pfx = String(r.id).slice(0, 8).toLowerCase();
    if (!/^[0-9a-f]{8}$/.test(pfx)) return false;
    const prov = r.provider === 'claude' ? 'claude' : 'antigravity';
    const matchEntry = (e) => {
      const s = e?.session;
      if (!s || !/^[0-9a-f]{8}$/.test(String(s.idPrefix || ''))) return false;
      const eProv = s.provider === 'claude' ? 'claude' : 'antigravity';
      return eProv === prov && String(s.idPrefix).toLowerCase() === pfx;
    };
    const q = lastKnownReleaseQueue;
    for (const stage of ['releasing', 'waiting', 'leftOut', 'stale']) {
      if ((Array.isArray(q[stage]) ? q[stage] : []).some(matchEntry)) return true;
    }
    for (const e of Array.isArray(q.shipped) ? q.shipped : []) {
      if (!matchEntry(e)) continue;
      const speed = String(e.speed || e.speedCheck?.state || '').toLowerCase();
      const shippedMs = Number(e.shippedAt || 0);
      if (
        speed === 'waiting' ||
        speed === 'pending' ||
        speed === 'running' ||
        (shippedMs > 0 && nowMs - shippedMs < RELEASE_SHIPPED_KEEP_MS)
      ) {
        return true;
      }
    }
    return false;
  }

  function isEditorTabProtectedFromEviction(id, rowById = null) {
    const clean = String(id || '').trim();
    if (!clean) return false;
    if (clean.startsWith('draft-new-')) return Boolean(S.threadsCache[clean]);
    let r = rowById instanceof Map ? rowById.get(clean) : null;
    if (!r && Array.isArray(S.appState?.rows)) {
      r = S.appState.rows.find((item) => item && item.id === clean) || null;
    }
    if (!r || r.archived) return false;
    if (getRawSessionReleaseMark(r) || isProtectedByReleaseQueueFallback(r)) return true;
    const effBgRunning = Number(
      S.getSessionBackgroundTasks?.(r, S.threadsCache?.[clean])?.runningCount ??
        r.bgRunningCount ??
        0
    );
    if (
      r.status === 'working' ||
      r.status === 'waiting' ||
      Boolean(r.unread) ||
      Boolean(r.pinned) ||
      Boolean(r.pendingQuestion) ||
      effBgRunning > 0 ||
      S.isSessionActivelyRunning?.(clean)
    ) {
      return true;
    }
    return false;
  }

  function trimOpenEditorTabsList(list, { keepIds = [], rowById = null, maxTabs = 12 } = {}) {
    if (!Array.isArray(list) || list.length <= maxTabs) return list;
    const keepSet = new Set(
      (Array.isArray(keepIds) ? keepIds : [keepIds]).map((x) => String(x || '').trim()).filter(Boolean)
    );
    const out = [...list];
    let idx = 0;
    while (out.length > maxTabs && idx < out.length) {
      const cand = out[idx];
      if (keepSet.has(cand) || isEditorTabProtectedFromEviction(cand, rowById)) {
        idx += 1;
      } else {
        out.splice(idx, 1);
      }
    }
    return out;
  }

  function ensureEditorTabOpen(tid) {
    const clean = String(tid || '').trim();
    if (!clean || clean === '__new__' || clean === '__home__') return;
    syncClosedEditorTabIds();
    const wasClosed = closedEditorTabIds.delete(clean);
    if (wasClosed) persistClosedEditorTabIds();
    if (!Array.isArray(S.prefs.openEditorTabs)) S.prefs.openEditorTabs = [];
    let changed = wasClosed;
    if (!S.prefs.openEditorTabs.includes(clean)) {
      S.prefs.openEditorTabs.push(clean);
      const hasHydratedRows = Array.isArray(S.appState?.rows) && S.appState.rows.length > 0;
      if (hasHydratedRows && S.prefs.openEditorTabs.length > 12) {
        S.prefs.openEditorTabs = trimOpenEditorTabsList(S.prefs.openEditorTabs, {
          keepIds: [clean, S.prefs.selectedThreadId],
          maxTabs: 12
        });
      }
      changed = true;
    }
    if (changed) {
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
  }

  function removeEditorTabIds(idsToRemove, advanceIfActive = true) {
    const rmSet = new Set(
      (Array.isArray(idsToRemove) ? idsToRemove : [idsToRemove])
        .map((x) => String(x || '').trim())
        .filter(Boolean)
    );
    if (!rmSet.size) return;
    syncClosedEditorTabIds();
    for (const id of rmSet) {
      closedEditorTabIds.delete(id);
      closedEditorTabIds.add(id);
      lastRenderedSmartFoldOpenIds.delete(id);
    }
    persistClosedEditorTabIds();
    if (S.prefs.lastReplyThreadId && rmSet.has(S.prefs.lastReplyThreadId)) {
      S.prefs.lastReplyThreadId = '';
    }
    if (S.pinnedNavThreadId && rmSet.has(S.pinnedNavThreadId)) {
      S.clearPinnedNav?.();
    }
    const curList = Array.isArray(S.prefs.openEditorTabs) ? [...S.prefs.openEditorTabs] : [];
    const activeWasRemoved = Boolean(S.prefs.selectedThreadId && rmSet.has(S.prefs.selectedThreadId));
    const removedIdx = activeWasRemoved ? curList.indexOf(S.prefs.selectedThreadId) : -1;
    const nextList = curList.filter((id) => id && !rmSet.has(id));
    S.prefs.openEditorTabs = nextList;

    if (advanceIfActive && activeWasRemoved) {
      const smartFoldOn = isSmartFoldEnabled();
      const nonArchived = (S.appState?.rows || []).filter(
        (r) => r && r.id && !r.draft && !r.archived && !rmSet.has(r.id) && !closedEditorTabIds.has(r.id)
      );
      const openFallbackRow = nonArchived.find((r) => Boolean(r.open));
      const fallbackTabId =
        nextList.length > 0
          ? nextList[Math.max(0, Math.min(removedIdx, nextList.length - 1))]
          : openFallbackRow?.id || (smartFoldOn ? '' : nonArchived[0]?.id || '');
      if (fallbackTabId) {
        S.prefs.selectedThreadId = fallbackTabId;
        S.prefs.lastReplyThreadId = fallbackTabId;
        S.prefs.composerMode = 'reply';
        ensureEditorTabOpen(fallbackTabId);
        if (S.prefs.activeTab === 'chat') {
          S.fetchThreadDetail(fallbackTabId).catch(() => {});
        }
      } else {
        S.prefs.composerMode = S.hasSignedInProviderRemote('antigravity') ? 'new-antigravity' : 'new-claude';
        S.prefs.selectedThreadId = '__new__';
      }
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
  }

  function closeEditorTab(tid) {
    const clean = String(tid || '').trim();
    if (!clean || clean === '__home__') return;
    if (clean === '__new__') {
      exitNewSessionModeToReply('', { allowResurrectClosed: false });
      renderIdeSidebar();
      S.renderSessionsView();
      return;
    }
    removeEditorTabIds([clean], true);
    S.renderChatView(true);
    renderIdeSidebar();
    S.renderSessionsView();
  }

  function isRealCachedThread(td) {
    if (!td || typeof td !== 'object') return false;
    if (Array.isArray(td.messages) && td.messages.length > 0) return true;
    const t = String(td.title || '').trim();
    return Boolean(t && t !== 'Session');
  }

  function syncAndRenderEditorTabs() {
    const tabsEl = S.$('ide-editor-tabs');
    if (!tabsEl) return;
    syncClosedEditorTabIds();
    if (S.appState?.releaseQueue && typeof S.appState.releaseQueue === 'object') {
      lastKnownReleaseQueue = S.appState.releaseQueue;
    }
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
        if (r) return !r.archived;
        return Boolean(id === S.prefs.selectedThreadId && isRealCachedThread(S.threadsCache[id]));
      });
    }

    const smartFoldOn = isSmartFoldEnabled();
    if (list.length === 0 && rows.length > 0 && !(isNewDraft && (closedEditorTabIds.size > 0 || smartFoldOn))) {
      const candidates = rows
        .filter(
          (r) =>
            !r.archived &&
            !closedEditorTabIds.has(r.id) &&
            (smartFoldOn ? Boolean(r.open) : r.open || r.status === 'working' || r.status === 'waiting')
        )
        .slice(0, 6);
      const seedRows = candidates.length > 0
        ? candidates
        : !smartFoldOn && closedEditorTabIds.size === 0
          ? rows.filter((r) => !r.archived && !closedEditorTabIds.has(r.id)).slice(0, 4)
          : [];
      list = seedRows.map((r) => r.id);
    }

    const curTid = String(S.prefs.selectedThreadId || '').trim();
    if (!isNewDraft && curTid && curTid !== '__new__' && curTid !== '__home__') {
      const curRow = rowById.get(curTid);
      const hasRealCur = Boolean((curRow && !curRow.archived) || isRealCachedThread(S.threadsCache[curTid]));
      if (hasRealCur && !list.includes(curTid)) {
        list.push(curTid);
      }
    }

    if (rows.length > 0 && list.length > 12) {
      list = trimOpenEditorTabsList(list, {
        keepIds: [curTid],
        rowById,
        maxTabs: 12
      });
    }
    S.prefs.openEditorTabs = list;
    if (JSON.stringify(list) !== prevSerialized) {
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }

    const renderList = list.filter((id) => {
      if (String(id).startsWith('draft-new-')) return Boolean(S.threadsCache[id]);
      const r = rowById.get(id);
      if (r) return !r.archived;
      return isRealCachedThread(S.threadsCache[id]);
    });

    const newDraftProv = S.prefs.composerMode === 'new-claude' ? 'claude' : 'antigravity';
    const tabSpecs = renderList.map((id) => {
      const r = rowById.get(id) || S.threadsCache[id] || { id, title: 'Untitled Session', provider: 'antigravity' };
      const provKey = r.provider === 'claude' ? 'claude' : 'antigravity';
      const isActive = !isNewDraft && id === curTid;
      const isRunningNow = S.isSessionActivelyRunning(id);
      const qCnt = getSessionPendingQuestionCount(r);
      const stCls = isRunningNow
        ? 'working'
        : r.status === 'waiting' || qCnt > 0
          ? 'waiting'
          : r.unread
            ? 'unread'
            : '';
      const rawCandidateTitle = String(r.title || S.threadsCache[id]?.title || '').trim();
      const rawTitle = !rawCandidateTitle || rawCandidateTitle === 'Session' ? 'Untitled Session' : rawCandidateTitle;
      const folder = String(r.folder || S.threadsCache[id]?.folder || '').trim();
      const bgInfo = getSessionRunningBgInfo(r);
      return {
        id,
        isHome: false,
        isDraft: false,
        isActive,
        unread: Boolean(r.unread),
        provKey,
        stCls,
        rawTitle,
        folder,
        qCnt,
        bgInfo,
        closeLabel: `Close ${rawTitle}`
      };
    });
    if (!isNewDraft && (curTid === '__home__' || !curTid || !tabSpecs.some((s) => s.isActive))) {
      tabSpecs.unshift({
        id: '__home__',
        isHome: true,
        isDraft: true,
        isActive: true,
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
    if (isNewDraft) {
      tabSpecs.push({
        id: '__new__',
        isHome: false,
        isDraft: true,
        isActive: true,
        unread: false,
        provKey: newDraftProv,
        stCls: '',
        rawTitle: `New ${newDraftProv === 'claude' ? 'Claude' : 'Antigravity'} Session`,
        folder: String(S.prefs.composerRepoPrefix || '').trim(),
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

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'ide-tab-close';
        closeBtn.innerHTML = S.UI_ICONS.close;

        tabEl.append(provEl, titleEl, closeBtn);
      }

      const nextCls = `ide-editor-tab${spec.isActive ? ' active' : ''}${spec.unread ? ' is-unread' : ''}${spec.isDraft ? ' is-draft' : ''}${spec.isHome ? ' is-home' : ''}`;
      if (tabEl.className !== nextCls) tabEl.className = nextCls;
      const nextAriaSel = spec.isActive ? 'true' : 'false';
      if (tabEl.getAttribute('aria-selected') !== nextAriaSel) tabEl.setAttribute('aria-selected', nextAriaSel);
      if (tabEl.dataset.sessionProv !== spec.provKey) tabEl.dataset.sessionProv = spec.provKey;
      const tipTxt = `${spec.rawTitle}${spec.folder ? ` · ${spec.folder}` : ''}`;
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
        provEl.innerHTML = spec.provKey === 'home' ? S.UI_ICONS.home : S.PROVIDER_ICONS[spec.provKey];
      }

      const titleEl = tabEl.querySelector(':scope > .ide-tab-title');
      let draftMarkEl = tabEl.querySelector(':scope > .ide-draft-mark');
      if (!spec.isHome && hasSessionDraft(spec.id)) {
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

      let badgesEl = tabEl.querySelector(':scope > .ide-tab-badges');
      const closeBtn = tabEl.querySelector(':scope > .ide-tab-close');
      const badgeSig = `${spec.qCnt}|${bgInfoSig(spec.bgInfo)}`;
      if (badgeSig === '0|') {
        if (badgesEl) badgesEl.remove();
      } else {
        if (!badgesEl) {
          badgesEl = document.createElement('span');
          badgesEl.className = 'ide-tab-badges';
          tabEl.insertBefore(badgesEl, closeBtn || null);
        }
        if (badgesEl.dataset.slotSig !== badgeSig) {
          badgesEl.dataset.slotSig = badgeSig;
          badgesEl.innerHTML =
            (spec.qCnt > 0 ? `<span class="ide-row-pill q-pill tabular">${S.UI_ICONS.question}<span>${spec.qCnt}</span></span>` : '') +
            (spec.bgInfo ? renderBgRowPillHtml(spec.id, spec.bgInfo) : '');
        }
      }
      if (closeBtn) {
        if (closeBtn.dataset.closeEditorTab !== spec.id) closeBtn.dataset.closeEditorTab = spec.id;
        if (closeBtn.getAttribute('aria-label') !== spec.closeLabel) {
          closeBtn.setAttribute('aria-label', spec.closeLabel);
        }
      }

      if (tabsEl.children[idx] !== tabEl) {
        tabsEl.insertBefore(tabEl, tabsEl.children[idx] || null);
      }
      if (spec.isActive) {
        activeTabEl = tabEl;
        activeTabId = spec.id;
      }
    });

    if (activeTabEl && activeTabId !== lastRenderedActiveTabId) {
      lastRenderedActiveTabId = activeTabId;
      const barLeft = tabsEl.scrollLeft;
      const barRight = barLeft + tabsEl.clientWidth;
      const tabLeft = activeTabEl.offsetLeft;
      const tabRight = tabLeft + activeTabEl.offsetWidth;
      if (tabLeft < barLeft) {
        tabsEl.scrollTo({ left: tabLeft, behavior: 'smooth' });
      } else if (tabRight > barRight) {
        tabsEl.scrollTo({ left: Math.max(0, tabRight - tabsEl.clientWidth), behavior: 'smooth' });
      }
    } else if (!activeTabEl) {
      lastRenderedActiveTabId = '';
    }

    const activeSpec = tabSpecs.find((s) => s.isActive) || tabSpecs[tabSpecs.length - 1];
    const addTabBtn = S.$('ide-editor-tabs-add');
    if (addTabBtn && activeSpec) {
      const addProv = activeSpec.provKey === 'claude' ? 'claude' : 'antigravity';
      addTabBtn.dataset.quickNew = addProv;
      addTabBtn.setAttribute(
        'aria-label',
        addProv === 'claude' ? 'New Claude Code Session Tab' : 'New Antigravity Session Tab'
      );
      addTabBtn.dataset.microTip =
        addProv === 'claude' ? 'New Claude Code session tab' : 'New Antigravity session tab';
    }
    S._lastEditorTabSpecs = tabSpecs;
    const overflowBtn = S.$('btn-editor-tabs-overflow');
    if (overflowBtn) {
      const hasOverflow = tabsEl.scrollWidth > tabsEl.clientWidth + 2 || tabSpecs.length >= 2;
      overflowBtn.hidden = !hasOverflow;
    }
    reconcileBgHoverCard();
  }

  function isSessionOpenTab(r) {
    const sid = String(r?.id || '').trim();
    if (!sid) return false;
    syncClosedEditorTabIds();
    if (Array.isArray(S.prefs.openEditorTabs) && S.prefs.openEditorTabs.includes(sid)) {
      return true;
    }
    return Boolean(r?.open && !closedEditorTabIds.has(sid));
  }

  function getRowLastWorkedMs(r) {
    if (!r) return 0;
    const sid = String(r.id || '').trim();
    const overrideWorkMs = sid ? Number(pendingRowOverrides.get(sid)?.lastWorkedAt || 0) : 0;
    return Math.max(Number(r.at || 0), Number(r.lastWorkedAt || 0), overrideWorkMs);
  }

  function shortSidebarAge(ts) {
    const n = Number(ts || 0);
    if (!n) return '';
    const raw = String(S.timeAgo(n) || '').trim();
    if (!raw || raw === 'just now') return 'now';
    return raw.replace(/\s*ago$/i, '');
  }

  function getSessionPendingQuestionsMeta(r) {
    const sid = String(r?.id || '').trim();
    if (!sid) return null;
    const provKey = r?.provider === 'claude' ? 'claude' : 'antigravity';
    const sessMsgs = S.coalesceThreadMessages(S.threadsCache[sid]?.messages || []);
    const lastTurn = sessMsgs.length > 0 ? sessMsgs[sessMsgs.length - 1] : null;
    const lastTurnId = lastTurn && lastTurn.role === 'assistant' ? String(lastTurn.id || '') : '';
    const qApproval = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).find(
      (a) =>
        a &&
        a.sessionId === sid &&
        (a.kind === 'question' ||
          Boolean(a.isToolPermission) ||
          /question/i.test(String(a.toolName || '')) ||
          (Array.isArray(a.questions) && a.questions.length > 0) ||
          (Array.isArray(a.options) && a.options.length > 0))
    );
    let qList = [];
    if (qApproval) {
      qList = S.resolveQuestionsForApproval(qApproval, sessMsgs);
    } else if (r?.pendingQuestion?.questions?.length) {
      qList = S.normalizeFrontendQuestions(r.pendingQuestion.questions);
    } else if (lastTurn && lastTurn.role === 'assistant') {
      const alreadySrvAns =
        Array.isArray(lastTurn.questions) && lastTurn.questions.some((q) => Boolean(q?.answered));
      if (!alreadySrvAns) {
        qList = S.resolveQuestionsForTurn(lastTurn, null).questions;
      }
    }
    if (!qList.length) return null;
    const answered = S.lookupAnsweredQuestionState({
      sessionId: sid,
      approvalId: qApproval?.approvalId || '',
      turnId: lastTurnId,
      questions: qList,
      isLastTurn: true
    });
    if (answered?.answered) return null;
    const cardKey = `q-side-${sid}-${qApproval?.approvalId || lastTurnId || 'active'}`;
    if (S.getQuestionDraft(cardKey).submitted) return null;
    return {
      cardKey,
      sessionId: sid,
      sessionTitle: String(r?.title || qApproval?.title || 'Session').trim(),
      provider: provKey,
      // The row's own request id before the session id: a Claude Code dialog is answered by that id only.
      approvalId: qApproval?.approvalId || r?.pendingQuestion?.approvalId || sid,
      turnId: lastTurnId,
      stepIndex: qApproval?.stepIndex ?? r?.pendingQuestion?.stepIndex ?? null,
      selector: qApproval?.selector || '',
      questions: qList
    };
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
      // `?.`: a page that paired this file with an older cached views.js shows the plain pill.
      return { count: runningCount, isAgent, silence: S.getLongestBgSilence?.(runningTasks) || null };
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

  // A session with a change in the ISABI release line shows its place beside its name (user, 2026-11-29), as the
  // VS Code sidebar does: "#2" waiting, "Releasing", "Live", "Left out" or "Stale". Each stage has its own glyph
  // (mark.icon, UI_ICONS.rel*) and its own hue (user, 2026-11-30: they looked alike): grey waits (brighter inside
  // the next batch), sky blue releases, green is live, red was left out, amber is paused for the owner.
  // Keyed by provider + the 8-hex id prefix the entry carries; a session with several entries shows the one furthest
  // along. Rebuilt only when appState.releaseQueue changes.
  function formatReleaseWakeBadge(wakeState) {
    if (wakeState === 'paused_policy') {
      return { label: 'Needs decision', tone: 'amber', icon: 'relPaused', tip: 'Auto-wake paused: needs an owner policy decision' };
    }
    if (wakeState === 'wake_unconfirmed') {
      return { label: 'Wake failed', tone: 'crimson', icon: 'relAlert', tip: 'Auto-wake unconfirmed after 3 attempts' };
    }
    if (wakeState === 'circuit_breaker') {
      return { label: 'Loop paused', tone: 'amber', icon: 'relPaused', tip: 'Auto-wake paused after repeated branch wake loops' };
    }
    return null;
  }

  function formatReleaseLeftOutWait(e) {
    if (e?.wakeState || !e?.waitBatchVer) return null;
    const ver = String(e.waitBatchVer).trim();
    const cleanVer = ver.replace(/^v/i, '').trim();
    if (!ver || (ver !== 'batch' && !cleanVer)) return null;
    const target = ver === 'batch' ? 'active batch' : `v${cleanVer}`;
    const shortAfter = target === 'active batch' ? 'batch' : target;
    const isWake = e.waitBatchKind === 'wake';
    return {
      label: isWake ? `Wakes after ${shortAfter}` : `Rebases after ${shortAfter}`,
      cardText: isWake ? `Left out · wakes after ${shortAfter}` : `Left out · rebases after ${shortAfter}`,
      tip: isWake
        ? `Waiting for ${target} to finish before auto-wake`
        : `Waiting for ${target} to push main before auto-rebase`
    };
  }

  // v119 (owner 2026-12-01): why a waiting change is not led though its turn may have come (theo-hub unsaved-work.js
  // releaseWaitingHoldView). No entry ticket: its session has to run the entry check and join again. Held: it failed a
  // shared check alone and goes out beside another change, or when the hold runs out. Amber and the "paused" glyph,
  // like every stage that waits for somebody; the place in line is kept either way.
  function releaseUntilText(ts) {
    const m = Math.floor((Number(ts) - Date.now()) / 60000);
    return m <= 0 ? 'soon' : m < 60 ? `in ${m}m` : m < 1440 ? `in ${Math.floor(m / 60)}h` : `in ${Math.floor(m / 1440)}d`;
  }
  function formatReleaseWaitHold(e) {
    if (e?.noTicket) {
      return {
        label: 'No ticket',
        tip: e.ticketWhy
          ? `No entry ticket: its entry check failed (${e.ticketWhy}). Not released until its session runs the check again and joins`
          : 'No entry ticket: not released until its session runs the entry check and joins again'
      };
    }
    if (Number(e?.heldUntil) > Date.now()) {
      return {
        label: 'Held',
        tip: `Held: ${e.heldWhy || 'a shared check'} failed with nothing to compare it with. Goes out beside another change, or ${releaseUntilText(e.heldUntil)} at the latest`
      };
    }
    return null;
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

  let releaseMarksFor;
  let releaseMarks = new Map();
  function getRawSessionReleaseMark(r) {
    if (!r?.id || r.archived) return null;
    const q = S.appState?.releaseQueue || null;
    if (q && typeof q === 'object') {
      lastKnownReleaseQueue = q;
    }
    if (q !== releaseMarksFor) {
      releaseMarksFor = q;
      const m = new Map();
      if (q) {
        const cap = Math.max(1, Number(q.nextBatchSize) || 3);
        const total = Math.max(Array.isArray(q.waiting) ? q.waiting.length : 0, Number(q.waitingTotal) || 0);
        const keyOf = (e) => {
          const s = e?.session;
          if (!s || !/^[0-9a-f]{8}$/.test(String(s.idPrefix || ''))) return '';
          return `${s.provider === 'claude' ? 'claude' : 'antigravity'}:${s.idPrefix}`;
        };
        const put = (e, mark) => {
          const k = keyOf(e);
          if (!k) return;
          const prev = m.get(k);
          const tip = [mark.tip, e.label, e.summary].filter(Boolean).join(' · ');
          const at = Number(e.leftOutAt || e.queuedAt) || 0;
          if (!prev || mark.rank < prev.rank || (mark.rank === prev.rank && mark.pos < prev.pos)) m.set(k, { ...mark, tip, at });
        };
        const ver = q.lock?.version ? ` as v${q.lock.version}` : '';
        for (const e of Array.isArray(q.releasing) ? q.releasing : []) {
          put(e, { rank: 0, pos: 0, cls: 'is-releasing', icon: 'relShip', text: 'Releasing', tip: `In the batch releasing${ver}` });
        }
        (Array.isArray(q.waiting) ? q.waiting : []).forEach((e, i) => {
          const pos = Number(e.pos) || i + 1;
          const hold = formatReleaseWaitHold(e);
          if (hold) {
            put(e, {
              rank: 1,
              pos,
              cls: 'is-left is-amber',
              icon: 'relPaused',
              text: hold.label,
              tip: `${hold.tip} · ${pos} of ${total} in the release line, place kept`
            });
            return;
          }
          put(e, {
            rank: 1,
            pos,
            cls: pos <= cap ? 'is-next' : 'is-later',
            icon: 'relQueue',
            text: `#${pos}`,
            tip: `${pos} of ${total} waiting in the release line${pos <= cap ? ', in the next batch' : `, after the next batch of ${cap}`}`
          });
        });
        for (const e of Array.isArray(q.leftOut) ? q.leftOut : []) {
          const wb = formatReleaseWakeBadge(e.wakeState);
          const waitInfo = !wb ? formatReleaseLeftOutWait(e) : null;
          put(e, {
            rank: 2,
            pos: 0,
            cls: wb?.tone === 'amber' ? 'is-left is-amber' : 'is-left',
            icon: wb ? wb.icon : 'relLeft',
            text: wb ? wb.label : 'Left out',
            ...(waitInfo ? { cardText: waitInfo.cardText } : {}),
            tip: `${wb ? `${wb.tip} · ` : waitInfo ? `${waitInfo.tip} · ` : ''}Left out of the batch: ${e.why || 'no reason given'}`
          });
        }
        for (const e of Array.isArray(q.stale) ? q.stale : []) {
          put(e, { rank: 3, pos: 0, cls: 'is-stale', icon: 'relStale', text: 'Stale', tip: 'Skipped: no sign of this session for 3h or more' });
        }
        // Shipped (user, 2026-11-30: "I want to see live on the chats that are live"): "Live" unless the session has
        // a change still releasing or waiting, or one left out / stale AFTER this ship (an older one is history).
        for (const e of Array.isArray(q.shipped) ? q.shipped : []) {
          const k = keyOf(e);
          if (!k) continue;
          const prev = m.get(k);
          const shippedAt = Number(e.shippedAt) || 0;
          if (
            prev &&
            (prev.rank < 2 ||
              (prev.rank !== 4 && (prev.at || 0) > shippedAt) ||
              (prev.rank === 4 && prev.shippedAt >= shippedAt))
          ) {
            continue;
          }
          // The stopwatch half of the ISABI speed gate runs after the release (owner 2026-12-01): a live change still
          // to be timed, being timed, found slow, or that could not be timed carries a stopwatch after "Live". One
          // that passed shows "Live" alone.
          const speed =
            e.speed === 'waiting' || e.speed === 'running' || e.speed === 'slower' || e.speed === 'untimed' ? e.speed : '';
          const speedText =
            speed === 'running'
              ? 'Speed check running now'
              : speed === 'waiting'
                ? 'Speed check waiting for a quiet release line'
                : speed === 'slower'
                  ? `Speed check found slow screens${e.speedNote ? `: ${e.speedNote}` : ''}`
                  : speed === 'untimed'
                    ? `Speed check could not run${e.speedNote ? `: ${e.speedNote}` : ''}`
                    : '';
          const tip = [`Live${e.version ? ` in v${e.version}` : ''}`, speedText, e.label, e.summary].filter(Boolean).join(' · ');
          m.set(k, {
            rank: 4,
            pos: 0,
            cls: 'is-live',
            icon: 'relLive',
            text: 'Live',
            tip,
            at: shippedAt,
            shippedAt,
            ...(speed ? { speed, speedText } : {})
          });
        }
      }
      releaseMarks = m;
    }
    if (!releaseMarks.size) return null;
    const provKey = r.provider === 'claude' ? 'claude' : 'antigravity';
    return releaseMarks.get(`${provKey}:${String(r.id).slice(0, 8).toLowerCase()}`) || null;
  }

  function getSessionReleaseMark(r) {
    const mark = getRawSessionReleaseMark(r);
    // Shipped ("Live") shows only while the session is open; unfinished stages stay visible on closed rows too.
    if (mark && mark.cls === 'is-live' && !isSessionOpenTab(r)) return null;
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
    const watch = relMark.speed
      ? `<i class="rel-watch is-${S.esc(relMark.speed)}" aria-hidden="true">${S.UI_ICONS.relWatch || ''}</i>`
      : '';
    return `<span class="ide-row-pill rel-pill ${relMark.cls}${isReleaseMarkWord(relMark) ? ' rel-word' : ''} tabular" data-micro-tip="${S.esc(relMark.tip)}" aria-label="${S.esc(`Release line: ${relMark.tip}`)}">${S.UI_ICONS[relMark.icon] || ''}<span>${S.esc(relMark.text)}</span>${watch}</span>`;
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
      provider: row.provider === 'claude' ? 'claude' : 'antigravity',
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
  let activeInlineAcctEdit = null; // { accountId, provider, surface: 'sidebar'|'pulse', value }
  let addAccountTrayState = null; // { provider: 'antigravity'|'claude', label: '', surface: 'tray'|'modal' }
  let activeIdeRename = null; // { kind: 'session'|'group', id, origText, el }
  let idePointerInsideTree = false;
  let ideMenuPinFreeze = false;
  let ideDeferredTreeOrderChanged = false;
  const ideFrozenOrderByGroup = new Map();
  const ideFrozenKidOrderByParent = new Map();
  let pendingSmartFold = null;
  const smartFoldOverrides = new Map();
  const lastRenderedSmartFoldCollapsed = new Map();
  const lastRenderedSmartFoldOpenIds = new Set();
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
    const activeQuery = inMobileSess
      ? (S.$('sess-search-input')?.value || '').trim()
      : (S.$('ide-sidebar-search')?.value || '').trim();
    const activeStatusFilter = inMobileSess ? S.prefs.sessStatus : S.prefs.sidebarFilter;
    const smartFoldApplies =
      isSmartFoldEnabled() &&
      gId !== 'archived' &&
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
    if (gId !== 'ungrouped' && gId !== 'archived') {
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
    lastRenderedSmartFoldOpenIds.clear();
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
    // A chat holding an unsent draft stays in view (v149): Smart Fold would otherwise hide it once its tab is
    // closed, and the draft's pencil with it.
    if (isSessionOpenTab(r) || isRowSelectedInSmartFold(r) || isRenamingThisSession || hasSessionDraft(r.id)) {
      return true;
    }
    if (
      opts.allowHoverFreeze &&
      (idePointerInsideTree || ideMenuPinFreeze || activeIdeRename) &&
      lastRenderedSmartFoldOpenIds.has(r.id)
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
      const freezeOn = Boolean(
        (idePointerInsideTree || ideMenuPinFreeze || activeIdeRename) && !opts.qActive
      );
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
    if (!idePointerInsideTree && !ideMenuPinFreeze && !activeIdeRename && ideDeferredTreeOrderChanged) {
      ideDeferredTreeOrderChanged = false;
      ideFrozenOrderByGroup.clear();
      ideFrozenKidOrderByParent.clear();
      renderIdeSidebar();
    } else if (!idePointerInsideTree && !ideMenuPinFreeze && !activeIdeRename) {
      ideFrozenOrderByGroup.clear();
      ideFrozenKidOrderByParent.clear();
    }
  }

  function closeIdeContextMenu(skipFlush = false) {
    const ctxMenuEl = S.$('ide-context-menu');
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

  function renderAddAccountTrayHtml(targetMode = 'tray') {
    const st = addAccountTrayState || { provider: 'antigravity', label: '', surface: targetMode };
    const host = resolveLiveAccountHostForAdd();
    const hostTxt = host ? `on ${host.name || host.id}` : 'No PC online';
    return `
      <form class="ide-add-account-form" data-add-acct-form="1">
        <div class="ide-add-tray-prov">
          <button type="button" class="ide-add-tray-tab${st.provider === 'antigravity' ? ' active' : ''}" data-add-tray-prov="antigravity">Antigravity</button>
          <button type="button" class="ide-add-tray-tab claude${st.provider === 'claude' ? ' active' : ''}" data-add-tray-prov="claude">Claude Code</button>
        </div>
        <input type="text" class="ide-add-tray-input" id="${targetMode === 'modal' ? 'acct-modal-add-label' : 'ide-add-tray-label'}" placeholder="Optional label (e.g. Work, Personal)" value="${S.esc(st.label || '')}" maxlength="32" autocomplete="off">
        <div class="ide-add-tray-actions">
          <span class="meta-timestamp" style="margin-right:auto;font-size:var(--fs-2xs)">${S.esc(hostTxt)}</span>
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
    const prov =
      defaultProv === 'claude'
        ? 'claude'
        : defaultProv === 'antigravity'
          ? 'antigravity'
          : addAccountTrayState?.provider || 'antigravity';
    const trayEl = S.$('ide-add-account-tray');
    const sidebarHost = trayEl?.closest('#ide-explorer-sidebar');
    const sidebarVisible = Boolean(
      trayEl &&
        sidebarHost &&
        getComputedStyle(sidebarHost).display !== 'none' &&
        !S.prefs.sidebarCollapsed &&
        !opts.preferModal
    );
    if (sidebarVisible) {
      const sec = S.$('ide-sec-accounts');
      if (sec) sec.open = true;
      addAccountTrayState = { provider: prov, label: '', surface: 'tray' };
      trayEl.innerHTML = renderAddAccountTrayHtml('tray');
      trayEl.hidden = false;
      setTimeout(() => S.$('ide-add-tray-label')?.focus(), 20);
      return;
    }
    addAccountTrayState = { provider: prov, label: '', surface: 'modal' };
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
    const provider = addAccountTrayState.provider === 'claude' ? 'claude' : 'antigravity';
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
    closeAddAccountTray();
    if (acctSignInHost) {
      S.startAccountSignIn(provider, label, acctSignInHost);
      return;
    }
    const acctRes = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'accountAdd',
      subAction: 'accountAdd',
      provider,
      label,
      switchOnComplete: true
    }).catch(() => null);
    const acctProvName = provider === 'claude' ? 'Claude Code' : 'Antigravity';
    const acctReplyInfo = S.readDirectPcReply(acctRes);
    const acctReply = acctReplyInfo.reply || {};
    S.showToast(
      acctReplyInfo.mode === 'quarantined'
        ? `🔐 ${acctProvName} sign-in requested on the PC. Existing accounts stay signed in.`
        : acctReplyInfo.answered && acctReply.started === false
          ? String(acctReply.error || `The PC could not start the ${acctProvName} sign-in.`)
          : acctReplyInfo.answered
            ? `🔐 ${acctProvName} sign-in requested on the PC. Existing accounts stay signed in.`
            : `The PC did not answer directly. The ${acctProvName} sign-in opens there only if VS Code is running when the request arrives.`
    );
  }

  function renderIdePendingLoginBanner() {
    const slot = S.$('ide-pending-login-slot');
    if (!slot) return;
    const pl = S.appState?.pendingAccountLogin;
    const hasPending = Boolean(pl && pl.active);
    if (!hasPending) {
      slot.hidden = true;
      slot.innerHTML = '';
      return;
    }
    const provLabel = pl.provider === 'claude' ? 'Claude Code' : 'Antigravity';
    const labelBadge = pl.label ? ` (${S.esc(pl.label)})` : '';
    const msg =
      String(pl.error || pl.message || '').trim() ||
      (pl.awaitingCode
        ? 'Waiting for sign-in confirmation code.'
        : pl.awaitingVerification
          ? 'Waiting for browser verification.'
          : 'Sign-in in progress on PC.');
    slot.hidden = false;
    slot.innerHTML = `
      <div class="ide-pending-login-banner">
        <div class="ide-pending-login-head">
          <span>Signing in: ${S.esc(provLabel)}${labelBadge}</span>
        </div>
        <div class="ide-pending-login-copy">${S.esc(msg)}</div>
        <div class="ide-pending-login-acts">
          <button type="button" class="btn-brass-sm" data-pending-login-act="resume">Open Sign-In</button>
          <button type="button" class="btn-ghost-sm" data-pending-login-act="cancel">Cancel</button>
        </div>
      </div>
    `;
  }

  function openAccountDetailsModal() {
    const modal = S.$('acct-details-modal');
    if (!modal) return;
    renderAccountDetailsModal();
    const wasHidden = modal.hidden;
    modal.hidden = false;
    if (wasHidden) S.pushUiHistoryState('acct-details-modal');
  }

  function closeAccountDetailsModal() {
    const modal = S.$('acct-details-modal');
    if (modal) modal.hidden = true;
  }

  function renderAccountDetailsModal() {
    const bodyEl = S.$('acct-details-body');
    if (!bodyEl) return;
    const { ordered } = S.getOrderedPulseQuotaCards();
    const signedInRows = ordered.filter(({ acct }) => S.isSignedInQuotaCard(acct));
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
            return `<div class="acct-details-meta acct-host-row"><span>${d.online ? '●' : '○'} <strong>${S.esc(d.name || d.id)}</strong>${pwrTxt ? ` · ${S.esc(pwrTxt)}` : ''} · ${S.esc(setupTxt)}</span><button type="button" class="fleet-quiet-pill tabular ${isQuiet ? 'active' : ''}" data-quiet-toggle="${S.esc(d.id)}" data-quiet-variant="modal" aria-pressed="${isQuiet ? 'true' : 'false'}"${S.quietPillAria ? ` aria-label="${S.esc(S.quietPillAria(d))}"` : ''}>${S.esc(S.quietPillLabel ? S.quietPillLabel(d, 'modal') : isQuiet ? 'Quiet ON' : 'Quiet')}</button></div>`;
          })
          .join('')
      : '<div class="acct-details-meta">No paired host connected yet.</div>';

    const acctsHtml = signedInRows.length
      ? signedInRows
          .map(({ acct, provKey }) => {
            const label = provKey === 'claude' ? 'Claude Code' : 'Antigravity';
            const nick = String(acct?.nickname || acct?.account?.nickname || '').trim();
            const email = String(acct?.account?.email || acct?.email || '').trim();
            const plan = String(acct?.account?.plan || acct?.plan || (provKey === 'claude' ? 'Max' : 'Pro')).trim();
            const isActive = acct?.active !== false;
            const limits = acct?.usage?.limits?.length ? acct.usage.limits : acct?.usage?.allLimits || [];
            const limSummary = limits.length
              ? limits
                  .slice(0, 3)
                  .map((l) => `${String(l.label || '').trim()}: ${l.known === false ? '—' : `${Math.round(Number(l.pct ?? l.usedPercent ?? 0))}%`}`)
                  .join(' · ')
              : acct?.usageMessage || 'Window idle';
            return `
              <div class="acct-details-item">
                <div class="acct-details-top">
                  <span>${S.esc(label)}${nick ? ` · ${S.esc(nick)}` : ''}</span>
                  <span class="${isActive ? 'ide-acct-live-pill' : 'ide-plan-tag'}">${isActive ? '● Active' : 'Standby'}</span>
                </div>
                <div class="acct-details-meta">${email ? `${S.esc(email)} · ` : ''}${S.esc(plan)}</div>
                <div class="acct-details-meta">${S.esc(limSummary)}</div>
              </div>
            `;
          })
          .join('')
      : '<div class="acct-details-meta">No signed-in accounts synced yet.</div>';

    bodyEl.innerHTML = `
      <div class="acct-details-section">
        <div class="acct-details-heading">Connected accounts (${signedInRows.length})</div>
        ${acctsHtml}
      </div>
      <div class="acct-details-section">
        <div class="acct-details-heading">Host storage &amp; setup</div>
        <div class="acct-details-item">
          <div class="acct-details-meta">Tokens stay encrypted in host local vault storage; OAuth URLs and home paths are excluded from remote snapshots.</div>
          ${hostListHtml}
        </div>
      </div>
      <div class="acct-details-foot">
        <button type="button" class="btn-ghost-sm" data-acct-details-act="refresh">↻ Refresh Quotas</button>
        <button type="button" class="btn-brass-sm" data-acct-details-act="add">+ Add Account</button>
      </div>
    `;
  }

  function renderIdeHostHealthCards() {
    const stackEl = S.$('ide-host-health-stack');
    if (!stackEl) return;
    const devFilter =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? S.prefs.selectedDeviceFilter
        : '';
    const fleet = S.getUnifiedFleetDevices();
    const targetHosts = devFilter
      ? fleet.filter((d) => d && d.id === devFilter)
      : fleet.filter((d) => d && (d.online || d.local));
    const primaryHost = targetHosts[0] || fleet[0] || null;
    const primaryId = primaryHost?.id || '';
    const cards = [];

    // 1. This PC setup updates (scan every matching host so healthy peer never hides sibling alerts)
    const multiHostLabel = (d) =>
      targetHosts.length > 1 && (d?.name || d?.id) ? `${d.name || d.id} · ` : '';
    const setupHosts = targetHosts.filter(
      (d) => d.pcSetup && !d.pcSetup.ok && Number(d.pcSetup.pendingCount || 0) > 0
    );
    const fallbackPcSetup =
      S.appState?.pcSetup && typeof S.sanitizeFleetPcSetup === 'function'
        ? S.sanitizeFleetPcSetup(S.appState.pcSetup)
        : S.appState?.pcSetup || null;
    if (
      setupHosts.length === 0 &&
      !devFilter &&
      fallbackPcSetup &&
      !fallbackPcSetup.ok &&
      Number(fallbackPcSetup.pendingCount || 0) > 0
    ) {
      setupHosts.push({
        id: primaryId,
        name: primaryHost?.name || 'This PC',
        pcSetup: fallbackPcSetup,
        online: true,
        pwaReady: primaryHost?.pwaReady
      });
    }
    for (const setupHost of setupHosts) {
      const ps = setupHost.pcSetup;
      const hint =
        Array.isArray(ps.pendingTitles) && ps.pendingTitles.length
          ? ps.pendingTitles.slice(0, 2).join(', ')
          : `${ps.pendingCount} item(s) pending`;
      const canApply = Boolean(setupHost.online && setupHost.pwaReady);
      cards.push(`
        <div class="ide-health-card is-warn" data-health-kind="pc-setup">
          <div class="ide-health-head">
            <span>${S.esc(multiHostLabel(setupHost))}This PC · Setup Updates (${ps.okCount}/${ps.totalCount})</span>
          </div>
          <div class="ide-health-sub">${S.esc(hint)}</div>
          <div class="ide-health-acts">
            ${canApply ? S.renderApplyPcSetupButtonHtml(setupHost, 'ide-link-pill') : ''}
            <button type="button" class="ide-link-pill" data-host-act="checkPcSetup" data-device-id="${S.esc(setupHost.id || primaryId)}">Recheck</button>
          </div>
        </div>
      `);
    }

    // Read hot-swap hold, auto-reload, and bridge notices across ALL matching target hosts
    const healthSources = [];
    const seenHealthIds = new Set();
    for (const d of targetHosts) {
      if (d?.hostHealth) {
        seenHealthIds.add(d.id);
        healthSources.push({
          devId: d.id,
          prefix: multiHostLabel(d),
          hh: d.hostHealth
        });
      }
    }
    if (!devFilter && (S.appState?.hotSwapHold || S.appState?.autoReload || S.appState?.bridge)) {
      const topHh = {
        ...(S.appState.hotSwapHold ? { hotSwapHold: S.appState.hotSwapHold } : {}),
        ...(S.appState.autoReload ? { autoReload: S.appState.autoReload } : {}),
        ...(S.appState.bridge?.skipMessage || S.appState.bridge?.patchSkipNotice
          ? { skipMessage: S.appState.bridge.skipMessage || S.appState.bridge.patchSkipNotice }
          : {}),
        ...(S.appState.bridge?.attachFailed
          ? { attachFailed: true, bridgeMessage: S.appState.bridge.message || '' }
          : {})
      };
      if (!healthSources.length || (!seenHealthIds.has(primaryId) && (topHh.hotSwapHold?.held || topHh.autoReload || topHh.skipMessage || topHh.attachFailed))) {
        healthSources.push({ devId: primaryId, prefix: '', hh: topHh });
      }
    }

    for (const { devId: hhDevId, prefix, hh } of healthSources) {
      const hold = hh.hotSwapHold?.held ? hh.hotSwapHold : null;
      if (hold) {
        const holdLabel = hold.file || hold.stage || hold.version || '';
        cards.push(`
          <div class="ide-health-card is-crit" data-health-kind="hot-swap-hold">
            <div class="ide-health-head">
              <span>${S.esc(prefix)}THEO updates held${holdLabel ? ` (${S.esc(holdLabel)})` : ''}</span>
            </div>
            <div class="ide-health-sub">${S.esc(hold.error || hold.reason || 'A recent extension hot-swap failed verification.')}</div>
          </div>
        `);
      }

      const arRaw =
        hh.autoReload &&
        (hh.autoReload.pending || hh.autoReload.failure || hh.autoReload.pendingReload || hh.autoReload.canaryFailure)
          ? hh.autoReload
          : null;
      if (arRaw) {
        const isCanaryFail = Boolean(arRaw.failure || arRaw.canaryFailure || arRaw.state === 'failed');
        const arPending = Boolean(arRaw.pending ?? arRaw.pendingReload);
        const arReasons = Array.isArray(arRaw.reasons) && arRaw.reasons.length ? arRaw.reasons.join(' · ') : '';
        const arBlockers = Array.isArray(arRaw.blockers) && arRaw.blockers.length
          ? arRaw.blockers.map((b) => b.label || b.code).filter(Boolean).join(', ')
          : '';
        const arTitle = arPending
          ? `${prefix}THEO update ready`
          : isCanaryFail
            ? `${prefix}THEO auto-reload check failed`
            : `${prefix}THEO update status`;
        const arSub =
          arRaw.canaryFailure?.reason ||
          arRaw.reason ||
          arReasons ||
          (arBlockers ? `Waiting on: ${arBlockers}` : isCanaryFail ? 'Previous canary reload failed.' : 'Reload the VS Code window to finish applying the bundle.');
        cards.push(`
          <div class="ide-health-card ${isCanaryFail ? 'is-crit' : 'is-info'}" data-health-kind="auto-reload">
            <div class="ide-health-head">
              <span>${S.esc(arTitle)}</span>
            </div>
            <div class="ide-health-sub">${S.esc(arSub)}</div>
            <div class="ide-health-acts">
              <button type="button" class="ide-link-pill" data-host-act="reload" data-device-id="${S.esc(hhDevId)}">Reload Window</button>
              ${
                isCanaryFail
                  ? `<button type="button" class="ide-link-pill" data-host-act="dismissAutoReloadFailure" data-device-id="${S.esc(hhDevId)}">Dismiss</button>`
                  : ''
              }
            </div>
          </div>
        `);
      }

      const skipNotice =
        hh.skipMessage ||
        (hh.attachFailed ? hh.bridgeMessage || 'Bridge attach failed.' : '');
      if (skipNotice) {
        cards.push(`
          <div class="ide-health-card is-info" data-health-kind="patch-skip">
            <div class="ide-health-head">
              <span>${S.esc(prefix)}Bridge Notice</span>
            </div>
            <div class="ide-health-sub">${S.esc(skipNotice)}</div>
          </div>
        `);
      }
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
      const row = (S.appState?.rows || []).find((r) => r && r.id === id);
      if (row) {
        row.title = rawNext;
        noteRowOverride(id, { title: rawNext });
        S.persistCache();
      }
      renderIdeSidebar();
      S.renderSessionsView();
      if (S.prefs.selectedThreadId === id) S.renderChatView();
      S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'rename',
        subAction: 'rename',
        id,
        name: rawNext,
        provider: row?.provider || 'antigravity',
        targetDeviceId: row?.deviceId || ''
      }).catch(() => {});
      S.showToast(`Renamed to "${rawNext}"`);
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
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    S.hideIdeMicroTip();
    const { ordered } = S.getOrderedPulseQuotaCards();
    const idx = ordered.findIndex((x) => x.id === accountId);
    const entry = idx >= 0 ? ordered[idx] : null;
    if (!entry) return;
    const { acct } = entry;
    const prov = provKey === 'claude' ? 'claude' : 'antigravity';
    const isActive = acct?.active !== false;
    const email = String(acct?.account?.email || acct?.email || '').trim();
    const nick = String(acct?.nickname || acct?.account?.nickname || '').trim();
    const signedInCount = ordered.filter((x) => x.provKey === prov && S.isSignedInQuotaCard(x.acct)).length;
    const canUp = ordered.length > 1 && idx > 0;
    const canDown = ordered.length > 1 && idx < ordered.length - 1;
    menuEl.innerHTML = `
      ${
        !isActive
          ? `<button type="button" class="ctx-menu-item" data-acct-menu-act="switch" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.swap}</span><span>Set Active Account</span></span></button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-acct-menu-act="new-session" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.plus}</span><span>New Session with Account</span></span>
      </button>
      <button type="button" class="ctx-menu-item" data-acct-menu-act="label" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}" data-account-nick="${S.esc(nick)}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.pencil}</span><span>Edit Label…</span></span>
      </button>
      ${canUp ? `<button type="button" class="ctx-menu-item" data-account-move="up" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.arrowUp}</span><span>Move Up</span></span></button>` : ''}
      ${canDown ? `<button type="button" class="ctx-menu-item" data-account-move="down" data-account-id="${S.esc(accountId)}" data-account-prov="${prov}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.arrowDown}</span><span>Move Down</span></span></button>` : ''}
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
    S.hideIdeMicroTip();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    ideMenuPinFreeze = true;
    const visibleIds = Array.from(
      document.querySelectorAll('#ide-sidebar-tree .ide-tree-group[data-ide-group]')
    )
      .map((el) => el.dataset.ideGroup)
      .filter((id) => id && id !== 'ungrouped' && id !== 'archived');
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
    if (S.isPinLocked() || !tabId || tabId === '__new__' || tabId === '__home__') return;
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    S.hideIdeMicroTip();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    const r = (S.appState?.rows || []).find((x) => x && x.id === tabId);
    const provKey = r?.provider === 'claude' ? 'claude' : 'antigravity';
    const openTabs = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs.filter((id) => id && id !== '__new__') : [];
    const hasOthers = openTabs.some((id) => id !== tabId);
    const isPinned = Boolean(r && S.isRowPinned(r));
    menuEl.innerHTML = `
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
      </button>`
          : ''
      }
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
    if (!cleanKeep || cleanKeep === '__new__' || cleanKeep === '__home__') return;
    const curTabs = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : [];
    const victims = curTabs.filter((id) => id && id !== cleanKeep && id !== '__new__');
    if (!victims.length) {
      S.showToast?.('No other open tabs to close');
      return;
    }
    removeEditorTabIds(victims, false);
    if (S.prefs.selectedThreadId !== cleanKeep) {
      S.prefs.selectedThreadId = cleanKeep;
      S.prefs.lastReplyThreadId = cleanKeep;
      S.prefs.composerMode = 'reply';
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
      const r = rowById.get(id);
      if (!r) return true;
      if (S.isRowPinned(r) || isRowActivelyWorkedOn(r) || isRowNeedsInputInGroup(r) || r.unread) {
        return false;
      }
      return true;
    });
    if (!victims.length) {
      S.showToast?.('No idle read tabs to close');
      return;
    }
    removeEditorTabIds(victims, true);
    S.renderChatView(true);
    renderIdeSidebar();
    S.renderSessionsView();
    S.showToast?.(`Closed ${victims.length} read tab${victims.length === 1 ? '' : 's'}`);
  }

  function openSessionContextMenu(sessionId, clientX, clientY) {
    if (S.isPinLocked() || !sessionId) return;
    const menuEl = S.$('ide-context-menu');
    if (!menuEl) return;
    S.hideIdeMicroTip();
    const hoverCard = S.$('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    const r = (S.appState?.rows || []).find((x) => x && x.id === sessionId);
    if (!r) return;
    ideMenuPinFreeze = true;
    const provKey = r.provider === 'claude' ? 'claude' : 'antigravity';
    const isRunning = S.isSessionActivelyRunning(r.id);
    const isPinnedBg = S.prefs.pinnedBgSessionId === r.id;
    const hasCustomGroup = Boolean(
      r.group && (S.appState?.groups || []).some((g) => g && g.id === r.group)
    );
    const effParentId = getEffectiveParentId(r);
    const effParentRow = effParentId ? (S.appState?.rows || []).find((x) => x && x.id === effParentId) : null;
    const linkedKids = !r.archived ? getLinkedChildrenForParent(r.id) : [];
    // "Reveal in VS Code" is offered only when connected and that host reports VS Code open and online.
    const canRevealInVsCode = S.isHostVsCodeOpenForSession(r, false);
    menuEl.innerHTML = `
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="open" data-id="${S.esc(r.id)}" data-prov="${provKey}">
        <span>Open in Workbench</span><span class="meta-timestamp">↵</span>
      </button>
      ${
        !r.archived
          ? `<button type="button" class="ctx-menu-item" data-ctx-menu-act="new-linked" data-id="${S.esc(r.id)}" data-prov="${provKey}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.plus}</span><span>New Linked Session</span></span>
      </button>`
          : ''
      }
      ${
        isSessionOpenTab(r)
          ? `<button type="button" class="ctx-menu-item" data-ctx-menu-act="close-tab" data-id="${S.esc(r.id)}" data-prov="${provKey}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.close}</span><span>Close Tab</span></span>
      </button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="rename" data-id="${S.esc(r.id)}" data-prov="${provKey}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.pencil}</span><span>Rename Session</span></span><span class="meta-timestamp">F2</span>
      </button>
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="inspect-outline" data-id="${S.esc(r.id)}" data-prov="${provKey}">
        <span>Inspect Outline &amp; Files</span><span class="meta-timestamp">${S.MOD_KEY}I</span>
      </button>
      <button type="button" class="ctx-menu-item" data-ctx-menu-act="pin-bg" data-id="${S.esc(r.id)}">
        <span>${isPinnedBg ? 'Unpin Side Agents' : 'Pin Side Agents in Sidebar'}</span>
      </button>
      ${
        canRevealInVsCode
          ? `<button type="button" class="ctx-menu-item" data-ctx-menu-act="open-vscode" data-id="${S.esc(r.id)}" data-prov="${provKey}">
        <span>Reveal in Desktop VS Code</span>
      </button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-sess-act="pin" data-id="${S.esc(r.id)}" data-val="${S.isRowPinned(r) ? 'false' : 'true'}">
        <span>${S.isRowPinned(r) ? 'Unpin Chat' : 'Pin Chat'}</span>
      </button>
      <button type="button" class="ctx-menu-item" data-sess-act="group" data-id="${S.esc(r.id)}">
        <span>Move to Group…</span>
      </button>
      ${
        hasCustomGroup && !r.archived
          ? `<button type="button" class="ctx-menu-item" data-sess-act="group-remove" data-id="${S.esc(r.id)}"><span>Remove from Group</span></button>`
          : ''
      }
      ${
        !r.archived
          ? `<button type="button" class="ctx-menu-item" data-sess-act="link-parent" data-id="${S.esc(r.id)}"><span>${effParentId ? 'Change Parent Plan…' : 'Link under Plan…'}</span></button>`
          : ''
      }
      ${
        !r.archived && effParentId
          ? `<button type="button" class="ctx-menu-item" data-sess-act="unlink-parent" data-id="${S.esc(r.id)}"><span>Unlink from ${S.esc((effParentRow?.title || 'Plan').slice(0, 28))}</span></button>`
          : ''
      }
      <button type="button" class="ctx-menu-item" data-sess-act="unread" data-id="${S.esc(r.id)}" data-val="${r.unread ? 'false' : 'true'}">
        <span>${r.unread ? 'Mark as Read' : 'Mark as Unread'}</span>
      </button>
      ${
        isRunning
          ? `<button type="button" class="ctx-menu-item danger" data-sess-act="stop" data-id="${S.esc(r.id)}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.stop}</span><span>Stop Running Session</span></span></button>`
          : ''
      }
      ${
        !r.archived && linkedKids.length > 0
          ? `<button type="button" class="ctx-menu-item danger" data-sess-act="archive-family" data-id="${S.esc(r.id)}"><span class="ctx-menu-label"><span class="ctx-menu-ico">${S.UI_ICONS.archive}</span><span>Archive Plan &amp; ${linkedKids.length} Linked</span></span></button>`
          : ''
      }
      <button type="button" class="ctx-menu-item${r.archived ? '' : ' danger'}" data-sess-act="archive" data-id="${S.esc(r.id)}" data-val="${r.archived ? 'false' : 'true'}">
        <span class="ctx-menu-label"><span class="ctx-menu-ico">${r.archived ? S.UI_ICONS.restore : S.UI_ICONS.archive}</span><span>${r.archived ? 'Restore Session' : 'Archive Session'}</span></span>
      </button>
    `;
    menuEl.hidden = false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const rect = menuEl.getBoundingClientRect();
    const left = Math.max(8, Math.min(clientX, vw - (rect.width || 210) - 8));
    const top = Math.max(8, Math.min(clientY, vh - (rect.height || 240) - 8));
    menuEl.style.left = `${left}px`;
    menuEl.style.top = `${top}px`;
  }

  function isParentSubSessionsCollapsed(parentId) {
    const pid = String(parentId || '').trim();
    if (!pid) return false;
    return Boolean(S.prefs?.collapsedParentSessions && S.prefs.collapsedParentSessions[pid]);
  }

  function toggleParentSubSessions(parentId, force = null) {
    const pid = String(parentId || '').trim();
    if (!pid) return false;
    if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
      S.prefs.collapsedParentSessions = {};
    }
    const next = force === null ? !Boolean(S.prefs.collapsedParentSessions[pid]) : Boolean(force);
    S.prefs.collapsedParentSessions[pid] = next;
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

  function getLinkedChildrenForParent(parentId, allRows = S.appState?.rows || []) {
    const pid = String(parentId || '').trim();
    if (!pid) return [];
    const list = Array.isArray(allRows) ? allRows : [];
    const rowById = buildAllRowsMap(list);
    return list.filter((r) => r && r.id && r.id !== pid && !r.archived && resolveRowCanonicalParentId(r, rowById) === pid);
  }

  function organizeSectionRowsOneLevel(sectionRows, opts = {}) {
    const list = Array.isArray(sectionRows) ? sectionRows.filter((r) => r && r.id) : [];
    const allRows = Array.isArray(opts.allRows) ? opts.allRows : S.appState?.rows || list;
    const rowById = buildAllRowsMap(allRows);
    const inSecIds = new Set(list.map((r) => r.id));
    const roots = [];
    const childrenByRoot = new Map();
    const rootIdsInSec = new Set();

    for (const r of list) {
      const pid = resolveRowCanonicalParentId(r, rowById);
      if (pid && pid !== r.id && inSecIds.has(pid)) {
        let bucket = childrenByRoot.get(pid);
        if (!bucket) {
          bucket = [];
          childrenByRoot.set(pid, bucket);
        }
        bucket.push(r);
      } else {
        roots.push(r);
        rootIdsInSec.add(r.id);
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

    const ordered = [];
    const metaById = new Map();
    for (const root of roots) {
      ordered.push(root);
      const pid = resolveRowCanonicalParentId(root, rowById);
      const orphanParentRow = pid && pid !== root.id && !inSecIds.has(pid) ? rowById.get(pid) : null;
      const orphanParentTitle =
        orphanParentRow && !orphanParentRow.archived ? String(orphanParentRow.title || 'Plan') : '';
      const kids = childrenByRoot.get(root.id) || [];
      if (kids.length === 0) {
        if (orphanParentTitle) {
          metaById.set(root.id, { isSubRow: false, subCount: 0, orphanParentTitle });
        }
        continue;
      }
      let sortedKids;
      const frozenKidIds = freezeOrder ? ideFrozenKidOrderByParent.get(root.id) : null;
      if (frozenKidIds && frozenKidIds.length > 0) {
        const fRank = new Map(frozenKidIds.map((id, i) => [id, i]));
        sortedKids = [...kids].sort((a, b) => {
          const ai = fRank.has(a.id) ? fRank.get(a.id) : Number.MAX_SAFE_INTEGER;
          const bi = fRank.has(b.id) ? fRank.get(b.id) : Number.MAX_SAFE_INTEGER;
          return ai !== bi ? ai - bi : compareLinkedChildRows(a, b);
        });
      } else {
        sortedKids = [...kids].sort(compareLinkedChildRows);
        ideFrozenKidOrderByParent.set(root.id, sortedKids.map((k) => k.id));
      }
      const collapsed = !opts.forceExpand && isParentSubSessionsCollapsed(root.id);
      let subWorking = 0;
      let subInput = 0;
      let subUnread = 0;
      for (const k of sortedKids) {
        if (S.isSessionActivelyRunning(k.id)) subWorking++;
        else if (k.status === 'waiting' || getSessionPendingQuestionCount(k) > 0) subInput++;
        if (k.unread) subUnread++;
      }
      metaById.set(root.id, {
        isSubRow: false,
        subCount: sortedKids.length,
        subCollapsed: collapsed,
        subWorking,
        subInput,
        subUnread,
        orphanParentTitle
      });
      if (!collapsed) {
        for (const k of sortedKids) {
          ordered.push(k);
          metaById.set(k.id, {
            isSubRow: true,
            parentId: root.id,
            parentTitle: String(root.title || 'Plan')
          });
        }
      }
    }
    return { rows: ordered, metaById };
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
            isSessionOpenTab(m) ||
            m.status === 'working' ||
            m.status === 'waiting' ||
            S.isSessionActivelyRunning(m.id) ||
            m.unread ||
            hasSessionDraft(m.id))
      );
    const protectedFamilies = new Set();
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
        S.showToast?.('Cannot link under an archived session');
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
      if (nextGroup && S.prefs.collapsedSessionGroups) {
        S.prefs.collapsedSessionGroups[nextGroup] = false;
      }
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    S.persistCache();
    ideFrozenOrderByGroup.clear();
    ideFrozenKidOrderByParent.clear();
    ideDeferredTreeOrderChanged = false;
    S.renderAll();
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
        ? `Archived plan & ${kids.length} linked session${kids.length === 1 ? '' : 's'}`
        : 'Archived session'
    );
    return true;
  }

  let linkParentModalSessionId = '';

  function renderLinkParentModalList(query = '') {
    const listEl = S.$('link-parent-list');
    const modal = S.$('link-parent-modal');
    if (!listEl || !modal || modal.hidden) return;
    const sid = linkParentModalSessionId;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const targetRow = rows.find((r) => r && r.id === sid) || null;
    const effParentId = targetRow ? getEffectiveParentId(targetRow, rows) : '';
    const subEl = S.$('link-parent-modal-sub');
    if (subEl) {
      subEl.textContent = targetRow
        ? `Select parent plan for "${String(targetRow.title || 'Session').slice(0, 48)}"`
        : 'Choose a parent plan session';
    }
    const q = String(query || '').trim().toLowerCase();
    const rowById = buildAllRowsMap(rows);
    // Candidates: non-archived, non-draft, not self, not a child of another parent (show roots cleanly).
    const candidates = rows.filter((r) => {
      if (!r || !r.id || r.archived || r.draft || r.id === sid || String(r.id).startsWith('draft-')) return false;
      const cp = resolveRowCanonicalParentId(r, rowById);
      if (cp && cp !== sid) return false;
      if (!q) return true;
      return `${r.title || ''} ${r.folder || ''}`.toLowerCase().includes(q);
    });
    // Rank per Hard Rule 11: pinned / plan-owning / usage frequency + recency, never alphabetical.
    const ranked = typeof S.rankByFreq === 'function'
      ? S.rankByFreq(candidates, 'threads', (r) => r.id)
      : [...candidates];
    ranked.sort((a, b) => {
      const aPlan = a.phasePlan ? 1 : 0;
      const bPlan = b.phasePlan ? 1 : 0;
      if (aPlan !== bPlan) return bPlan - aPlan;
      const aPin = S.isRowPinned(a) ? 1 : 0;
      const bPin = S.isRowPinned(b) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      return 0;
    });

    const unlinkHtml = effParentId
      ? `<button type="button" class="link-parent-item is-unlink" data-link-parent-pick="" role="option" aria-selected="false">
          <span class="link-parent-item-main"><strong>Unlink from current plan</strong><small>Return session to top level</small></span>
        </button>`
      : '';
    const rowsHtml = ranked
      .slice(0, 40)
      .map((r) => {
        const isCurrent = r.id === effParentId;
        const provKey = r.provider === 'claude' ? 'claude' : 'antigravity';
        const kidCount = getLinkedChildrenForParent(r.id, rows).length;
        const planTag = r.phasePlan ? `${r.phasePlan.label || 'Plan'} ${r.phasePlan.finished || 0}/${r.phasePlan.total || 0}` : '';
        const metaParts = [r.folder || '', planTag, kidCount > 0 ? `${kidCount} linked` : ''].filter(Boolean);
        return `<button type="button" class="link-parent-item${isCurrent ? ' is-current' : ''}" data-link-parent-pick="${S.esc(r.id)}" role="option" aria-selected="${isCurrent ? 'true' : 'false'}">
          <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
          <span class="link-parent-item-main">
            <strong>${S.esc(r.title || 'Untitled Session')}</strong>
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
    if (!sid || sid === '__new__' || sid.startsWith('draft-')) return;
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

  function openNewLinkedSession(sessionId, fallbackProv = '') {
    const sid = String(sessionId || '').trim();
    if (!sid) return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const rRow = rows.find((x) => x && x.id === sid) || null;
    const rootId = getEffectiveParentIdOrSelf(sid, rows) || sid;
    const rootRow = rows.find((x) => x && x.id === rootId) || rRow;
    const safeTitle = String(rootRow?.title || 'Parent Plan').replace(/[\[\]]/g, '').trim() || 'Parent Plan';
    const prov = rootRow?.provider || rRow?.provider || fallbackProv || 'antigravity';
    enterNewSessionMode(prov, {
      parentId: rootId,
      groupId: rootRow?.group || '',
      prefillPrompt: `Context: [Plan: ${safeTitle}](conversation://${rootId})\n\n`
    });
    return true;
  }

  function alignLinkedChildrenGroup(parentId, groupId) {
    for (const kid of getLinkedChildrenForParent(parentId)) {
      kid.group = groupId || '';
      noteRowOverride(kid.id, { group: groupId || '' });
    }
  }

  function handleSubSessionClick(e) {
    const subToggleBtn = e.target.closest('[data-sub-toggle]');
    if (subToggleBtn && subToggleBtn.dataset.subToggle) {
      e.preventDefault();
      e.stopPropagation();
      toggleParentSubSessions(subToggleBtn.dataset.subToggle);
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
      if (!kids.length || confirm(`Archive "${targetRow.title || 'Plan'}" and its ${kids.length} linked session${kids.length === 1 ? '' : 's'}?`)) {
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
    const snippet = String(lastAsst?.text || r.preview || r.summary || '')
      .replace(/```[\s\S]*?```/g, '[code]')
      .replace(/[#*`_>\[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
    const { runningCount, totalCount } = S.getSessionBackgroundTasks(r, td);
    const qCnt = getSessionPendingQuestionCount(r);
    const relMark = getSessionReleaseMark(r);
    const limMark = getSessionLimitMark(r);
    card.innerHTML = `
      <div class="hc-title">${S.esc(r.title || 'Untitled Session')}</div>
      ${limMark ? `<div class="hc-meta tabular"><span>${S.esc(limMark.line)}</span></div>` : ''}
      ${isReleaseMarkWord(relMark) ? `<div class="hc-meta tabular"><span>Release line: ${S.esc(relMark.cardText || relMark.text)}</span></div>` : ''}
      <div class="hc-meta tabular">
        <span>${r.provider === 'claude' ? 'Claude Code' : 'Antigravity'}</span>
        ${r.folder ? `<span>· ${S.esc(r.folder)}</span>` : ''}
        ${r.branch ? `<span>· ⎇ ${S.esc(r.branch)}</span>` : ''}
        ${r.at ? `<span>· ${S.esc(S.timeAgo(r.at))}</span>` : ''}
      </div>
      ${
        qCnt > 0 || runningCount > 0 || totalCount > 0
          ? `<div class="hc-meta tabular">${qCnt > 0 ? `<span style="color:var(--amber)">? ${qCnt} Question${qCnt > 1 ? 's' : ''}</span>` : ''}${runningCount > 0 ? `<span style="color:var(--emerald)">● ${runningCount} Live Agent/Task</span>` : totalCount > 0 ? `<span>${totalCount} Side Agent/Task</span>` : ''}</div>`
          : ''
      }
      ${snippet ? `<div class="hc-snippet">${S.esc(snippet)}</div>` : ''}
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

  function isRowActivelyWorkedOn(r) {
    if (!r || !r.id || r.archived || r.draft) return false;
    if (S.isRowHostOffline?.(r)) return false;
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
      if (isRowActivelyWorkedOn(r)) cnt += 1;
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
    if (!r || !r.id || r.archived || r.draft || !r.unread || r.releaseHold) return false;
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
    const freezeOn = Boolean((idePointerInsideTree || ideMenuPinFreeze || activeIdeRename) && !qActive);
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
    const ordered = [];
    const seen = new Set();
    for (const id of frozenIds) {
      if (byId.has(id) && !seen.has(id)) {
        ordered.push(byId.get(id));
        seen.add(id);
      }
    }
    for (const r of rows) {
      if (!seen.has(r.id)) {
        ordered.push(r);
        seen.add(r.id);
      }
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
      const prov = hit.provider === 'claude' ? 'claude' : 'antigravity';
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

  function buildSearchBandHtml({ query, contentHits, showHeader = true, variant = 'ide' }) {
    const ts = S.transcriptSearchState || {};
    const includeOutput = Boolean(ts.includeOutput);
    const loading = Boolean(ts.loading && String(ts.query || '').trim().toLowerCase() === query.toLowerCase());
    const offlineNote = formatSearchOfflineNote(ts.offlineHosts, loading, contentHits.length > 0);
    const multiHost = (S.getUnifiedFleetDevices?.() || []).length > 1;
    const rowsById = new Map((S.appState?.rows || []).filter((r) => r?.id).map((r) => [r.id, r]));
    const rowsHtml = contentHits
      .map((hit) => {
        const provKey = hit.provider === 'claude' ? 'claude' : 'antigravity';
        // The hit shows its session's light, as that session's row or card would (user 2026-12-06: the hits all
        // looked the same). Desktop: the sidebar row's light, none when closed. Phone: the Sessions card's dot.
        // An archived session also gets the archive box.
        const liveRow = rowsById.get(hit.sessionId) || null;
        const row = liveRow && (liveRow.provider === 'claude' ? 'claude' : 'antigravity') === provKey ? liveRow : null;
        const isArc = Boolean(row ? row.archived : hit.archived);
        let dotHtml = '';
        if (row && variant === 'mobile') {
          const st = row.status === 'waiting' ? 'waiting' : row.status === 'working' ? 'working' : row.unread ? 'unread' : '';
          dotHtml = `<span class="sess-status-dot ${st}" aria-label="${S.esc(row.status || 'idle')}"></span>`;
        } else if (row) {
          const st = ideRowDotClass(row);
          if (st !== 'closed') dotHtml = `<span class="ide-dot ${st}"></span>`;
        }
        const arcHtml = isArc
          ? `<span class="search-hit-arch" role="img" aria-label="Archived" data-micro-tip="Archived">${S.UI_ICONS.archive}</span>`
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
        const ageTxt = hit.lastActivityMs ? shortSidebarAge(hit.lastActivityMs) : '';
        const snippetHtml = formatSearchSnippetHtml(hit.bestHit?.snippet);
        const cls = variant === 'mobile' ? 'mobile-search-hit-card' : 'ide-search-hit-row';
        return `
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
      })
      .join('');
    const headerHtml =
      showHeader && contentHits.length > 0
        ? `<div class="search-band-header"><span>Mentioned in conversation</span><span class="ide-group-pill tabular">${contentHits.length}</span></div>`
        : '';
    const pillLabel = includeOutput ? '✓ Including command output' : '+ Search command output too';
    const footerHtml = `
      <div class="search-band-footer">
        <button type="button" class="search-output-pill" data-toggle-search-output="1" aria-pressed="${includeOutput ? 'true' : 'false'}">${pillLabel}</button>
        ${offlineNote ? `<span class="search-offline-note">${S.esc(offlineNote)}</span>` : ''}
      </div>
    `;
    return `${headerHtml}${rowsHtml}${footerHtml}`;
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
    return isNewSessionMode() || clean !== String(S.prefs.selectedThreadId || '').trim();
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

  // A hovered row shows Stop, Pin and the menu only (user 2026-12-01: six buttons squeezed the session name to
  // nothing). The is-extra buttons (close tab, rename, archive) stay in the DOM, hidden by CSS, because the Delete key
  // and the close-tab handlers press them; every one of them is also in the session menu.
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
    hasEndPill = false
  ) {
    const isArc = Boolean(r.archived);
    const isDesktop = S.isClaudeDesktopRow(r);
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
        ? `<button type="button" class="ide-sub-toggle tabular${subCollapsed ? ' is-collapsed' : ''}" data-sub-toggle="${S.esc(r.id)}" aria-expanded="${!subCollapsed}" data-micro-tip="${S.esc(subCollapsed ? `Show ${subCount} linked session${subCount === 1 ? '' : 's'}` : `Hide ${subCount} linked session${subCount === 1 ? '' : 's'}`)}" aria-label="${S.esc(subCollapsed ? `Show ${subCount} linked sessions` : `Hide ${subCount} linked sessions`)}"><span class="ide-sub-chev" aria-hidden="true">${subCollapsed ? '▸' : '▾'}</span><span>${subCount}</span>${subDotsHtml}</button>`
        : '';
    return `
      <span class="ide-dot ${dotCls}"></span>
      <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
      ${
        isPinnedRow
          ? `<span class="ide-pin-ind" aria-label="Pinned chat">${S.PIN_FILLED_SVG}</span>`
          : ''
      }
      ${hasDraft ? renderDraftMarkHtml() : ''}
      ${subToggleHtml}
      <span class="ide-tree-title">${S.esc(r.title || 'Untitled Session')}</span>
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
        !isArc && provKey === 'antigravity' && (r.neonWarning || /neon/i.test(String(r.model || '')))
          ? `<button type="button" class="session-neon-pill" data-switch-neon-carbon="${S.esc(r.id)}" data-micro-tip="Switch session from Neon to Carbon" aria-label="Neon model active — switch to Carbon">Neon</button>`
          : ''
      }
      ${isArc ? '' : renderLimitPillHtml(r)}
      ${
        relMark
          ? renderReleasePillHtml(relMark)
          : ''
      }
      ${qCnt > 0 ? `<span class="ide-row-pill q-pill tabular">${S.UI_ICONS.question}<span>${qCnt}</span></span>` : ''}
      ${bgInfo ? renderBgRowPillHtml(r.id, bgInfo) : ''}
      <span class="ide-tree-age tabular">${S.esc(age)}</span>
      <span class="ide-tree-acts">
        ${
          dotCls === 'working'
            ? `<button type="button" class="ide-row-act stop" data-sess-act="stop" data-id="${S.esc(r.id)}" data-micro-tip="Stop session" aria-label="Stop session">${S.UI_ICONS.stop}</button>`
            : hasEndPill
              ? '<span class="ide-row-act stop-slot" aria-hidden="true"></span>'
              : ''
        }
        ${
          isOpenTab
            ? `<button type="button" class="ide-row-act close-tab is-extra" data-close-editor-tab="${S.esc(r.id)}" data-micro-tip="Close open tab" aria-label="Close open tab">${S.UI_ICONS.close}</button>`
            : ''
        }
        ${
          !isArc
            ? `<button type="button" class="ide-row-act pin-act${isPinnedRow ? ' active' : ''}" data-sess-act="pin" data-id="${S.esc(r.id)}" data-val="${isPinnedRow ? 'false' : 'true'}" data-micro-tip="${isPinnedRow ? 'Unpin chat' : 'Pin chat'}" aria-pressed="${isPinnedRow}" aria-label="${isPinnedRow ? 'Unpin chat' : 'Pin chat'}">${isPinnedRow ? S.PIN_FILLED_SVG : S.PIN_OUTLINE_SVG}</button>`
            : ''
        }
        <button type="button" class="ide-row-act is-extra" data-sess-inline-rename="1" data-id="${S.esc(r.id)}" data-micro-tip="Rename session (F2)" aria-label="Rename session">${S.UI_ICONS.pencil}</button>
        <button type="button" class="ide-row-act" data-sess-ctx-menu="${S.esc(r.id)}" data-micro-tip="Session actions" aria-label="Session actions">${S.UI_ICONS.more}</button>
        <button type="button" class="ide-row-act${isArc ? '' : ' is-extra'}" data-sess-act="archive" data-id="${S.esc(r.id)}" data-val="${isArc ? 'false' : 'true'}" data-micro-tip="${isArc ? 'Restore session' : 'Archive session'}" aria-label="${isArc ? 'Restore session' : 'Archive session'}">${isArc ? S.UI_ICONS.restore : S.UI_ICONS.archive}</button>
      </span>
    `;
  }

  // A sidebar row's light: working, waiting, unread, open in a tab, or closed (no light). Session rows and the
  // "Mentioned in conversation" hits both read it here, so a hit shows the same light as its session's row.
  function ideRowDotClass(r, qCnt = getSessionPendingQuestionCount(r), isOpenTab = isSessionOpenTab(r)) {
    return S.isSessionActivelyRunning(r.id)
      ? 'working'
      : r.status === 'waiting' || qCnt > 0
        ? 'waiting'
        : r.limitWait && !r.archived
          ? 'limit'
          : r.unread
            ? 'unread'
            : isOpenTab
              ? 'open'
              : 'closed';
  }

  function patchIdeTreeRowNode(rowEl, r, curSelected, subMeta = null) {
    const provKey = r.provider === 'claude' ? 'claude' : 'antigravity';
    const isSelected = r.id === curSelected;
    const isOpenTab = isSessionOpenTab(r);
    const isPinnedRow = S.isRowPinned(r);
    const qCnt = getSessionPendingQuestionCount(r);
    const dotCls = ideRowDotClass(r, qCnt, isOpenTab);
    const age = shortSidebarAge(getRowLastWorkedMs(r));
    const bgInfo = getSessionRunningBgInfo(r);
    const bgSig = bgInfoSig(bgInfo);
    const isArc = Boolean(r.archived);
    const isSubRow = Boolean(subMeta?.isSubRow);
    const neon = Boolean(
      !isArc && provKey === 'antigravity' && (r.neonWarning || /neon/i.test(String(r.model || '')))
    );
    const desk = S.isClaudeDesktopRow(r);
    const relMark = getSessionReleaseMark(r);
    const limMark = isArc ? null : getSessionLimitMark(r);
    const qCur = (S.$('ide-sidebar-search')?.value || '').trim().toLowerCase();
    const hitGroup =
      qCur.length >= 3 &&
      String(S.transcriptSearchState?.query || '').trim().toLowerCase() === qCur
        ? S.transcriptSearchState?.hitBySessionId?.get?.(r.id)
        : null;
    const inChatCount = Number(hitGroup?.matchCount || 0);
    // A row with a pill after its title keeps the width of its hover buttons at rest (css .has-end-pill), so the
    // pill stays where the pointer found it when the row turns to its hover look (2026-12-08).
    const hasEndPill = Boolean(
      qCnt > 0 || bgInfo || relMark || limMark || neon || desk || inChatCount > 0 || subMeta?.orphanParentTitle
    );
    const desiredClass = `ide-tree-row${isSelected ? ' active' : ''}${isPinnedRow ? ' is-pinned' : ''}${isOpenTab ? ' is-open-tab' : ''}${r.unread ? ' is-unread' : ''}${isArc ? ' is-archived' : ''}${isSubRow ? ' is-sub-row' : ''}${hasEndPill ? ' has-end-pill' : ''}`;
    if (rowEl.className !== desiredClass) rowEl.className = desiredClass;
    if (rowEl.getAttribute('role') !== 'button') rowEl.setAttribute('role', 'button');
    if (rowEl.getAttribute('tabindex') !== '0') rowEl.setAttribute('tabindex', '0');
    if (rowEl.dataset.ideOpenSession !== r.id) rowEl.dataset.ideOpenSession = r.id;
    if (rowEl.dataset.sessionProv !== provKey) rowEl.dataset.sessionProv = provKey;
    const wantDrag = Boolean(!isArc && r.id && !String(r.id).startsWith('draft-'));
    if (wantDrag) {
      if (rowEl.getAttribute('draggable') !== 'true') rowEl.setAttribute('draggable', 'true');
    } else if (rowEl.hasAttribute('draggable')) {
      rowEl.removeAttribute('draggable');
    }

    const hasDraft = hasSessionDraft(r.id);
    if (activeIdeRename && activeIdeRename.kind === 'session' && activeIdeRename.id === r.id) {
      syncRowDraftMark(rowEl, hasDraft);
      return;
    }

    const relSig = relMark ? `${relMark.cls}:${relMark.text}:${relMark.tip}:${relMark.speed || ''}` : '';
    const limSig = limMark ? `${limMark.text}:${limMark.tip}` : '';
    const subSig = subMeta
      ? `${isSubRow ? 1 : 0}:${subMeta.subCount || 0}:${subMeta.subCollapsed ? 1 : 0}:${subMeta.subWorking || 0}:${subMeta.subInput || 0}:${subMeta.subUnread || 0}:${subMeta.orphanParentTitle || ''}`
      : '';
    // The draft mark is not part of the signature: it is added or removed in place below, so a mark that appears
    // when a press on one of this row's buttons blurs the composer (and saves its draft) never rebuilds the row
    // under that press.
    const sig = `${provKey}|${dotCls}|${isPinnedRow ? 1 : 0}|${r.title || ''}|${desk ? 1 : 0}|${neon ? 1 : 0}|${qCnt}|${bgSig}|${age}|${isOpenTab ? 1 : 0}|${isArc ? 1 : 0}|${r.unread ? 1 : 0}|${relSig}|${limSig}|${inChatCount}|${subSig}`;
    if (rowEl.dataset.rowRenderSig !== sig) {
      rowEl.dataset.rowRenderSig = sig;
      rowEl.innerHTML = buildIdeTreeRowInnerHtml(
        r,
        provKey,
        dotCls,
        isPinnedRow,
        qCnt,
        bgInfo,
        age,
        isOpenTab,
        relMark,
        inChatCount,
        hasDraft,
        subMeta,
        hasEndPill
      );
    }
    syncRowDraftMark(rowEl, hasDraft);
  }

  function reconcileIdeRowsContainer(itemsEl, rows, curSelected, metaById = null) {
    const existingById = new Map();
    for (const child of Array.from(itemsEl.children)) {
      const sid = child.dataset?.ideOpenSession;
      if (child.classList?.contains('ide-tree-row') && sid) {
        existingById.set(sid, child);
      } else {
        child.remove();
      }
    }
    const wantIds = new Set(rows.map((r) => r.id));
    for (const [sid, el] of existingById.entries()) {
      if (!wantIds.has(sid)) {
        el.remove();
        existingById.delete(sid);
      }
    }
    rows.forEach((r, idx) => {
      let rowEl = existingById.get(r.id);
      if (!rowEl) {
        rowEl = document.createElement('div');
      }
      patchIdeTreeRowNode(rowEl, r, curSelected, metaById?.get?.(r.id) || null);
      const curAtIdx = itemsEl.children[idx];
      if (curAtIdx !== rowEl) {
        itemsEl.insertBefore(rowEl, curAtIdx || null);
      }
    });
  }

  function reconcileIdeTreeDOM(treeEl, groupSpecs, flatRows, curSelected, flatMetaById = null) {
    if (!groupSpecs) {
      const sliceRows = Array.isArray(flatRows) ? flatRows : [];
      for (const ch of Array.from(treeEl.children)) {
        if (!ch.classList?.contains('ide-tree-group-items') || ch.dataset?.flatRoot !== '1') {
          ch.remove();
        }
      }
      if (sliceRows.length === 0) {
        treeEl.querySelector(':scope > .ide-tree-group-items[data-flat-root="1"]')?.remove();
        return;
      }
      let flatContainer = treeEl.firstElementChild;
      if (!flatContainer || !flatContainer.classList.contains('ide-tree-group-items')) {
        flatContainer = document.createElement('div');
        flatContainer.className = 'ide-tree-group-items';
        flatContainer.dataset.flatRoot = '1';
        treeEl.appendChild(flatContainer);
      }
      reconcileIdeRowsContainer(flatContainer, sliceRows, curSelected, flatMetaById);
      return;
    }

    const existingGroups = new Map();
    for (const ch of Array.from(treeEl.children)) {
      const gid = ch.dataset?.ideGroup;
      if (ch.classList?.contains('ide-tree-group') && gid) {
        existingGroups.set(gid, ch);
      } else {
        ch.remove();
      }
    }
    const wantKeys = new Set(groupSpecs.map((s) => s.key));
    for (const [gid, el] of existingGroups.entries()) {
      if (!wantKeys.has(gid)) {
        el.remove();
        existingGroups.delete(gid);
      }
    }

    groupSpecs.forEach((spec, gIdx) => {
      let grpEl = existingGroups.get(spec.key);
      if (!grpEl) {
        grpEl = document.createElement('div');
        grpEl.className = `ide-tree-group${spec.collapsed ? ' collapsed' : ''}`;
        grpEl.dataset.ideGroup = spec.key;
        grpEl.innerHTML = `
          <div class="ide-tree-group-hdr">
            <button type="button" class="ide-tree-group-btn" data-group-act="toggle" data-group-id="${S.esc(spec.key)}" aria-expanded="${!spec.collapsed}">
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
        `;
      }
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

      const hdrBtn = grpEl.querySelector(':scope > .ide-tree-group-hdr > .ide-tree-group-btn');
      if (hdrBtn) {
        hdrBtn.setAttribute('aria-expanded', spec.collapsed ? 'false' : 'true');
        hdrBtn.dataset.groupId = spec.key;
        const chevEl = hdrBtn.querySelector('.ide-chevron-sm');
        const wantChev = spec.collapsed ? S.CHEVRON_RIGHT_SVG : S.CHEVRON_DOWN_SVG;
        if (chevEl && chevEl.dataset.chevDir !== (spec.collapsed ? 'r' : 'd')) {
          chevEl.dataset.chevDir = spec.collapsed ? 'r' : 'd';
          chevEl.innerHTML = wantChev;
        }
        const nameEl = hdrBtn.querySelector('.ide-tree-group-name');
        if (nameEl && !(activeIdeRename && activeIdeRename.kind === 'group' && activeIdeRename.id === spec.key)) {
          if (nameEl.textContent !== spec.name) nameEl.textContent = spec.name;
        }
        const workSlot = hdrBtn.querySelector('.ide-group-work-slot');
        if (workSlot) {
          const workCnt = countCollapsedGroupWorking(spec.items, spec.collapsed, spec.key);
          const wantWorkSig = workCnt > 0 ? String(workCnt) : '';
          if (!wantWorkSig) {
            if (workSlot.dataset.workSig) {
              workSlot.dataset.workSig = '';
              workSlot.innerHTML = '';
            }
          } else if (workSlot.dataset.workSig !== wantWorkSig) {
            const workTip = workCnt === 1 ? '1 session running' : `${workCnt} sessions running`;
            const badgeEl = workSlot.querySelector('.ide-group-work-badge');
            if (!badgeEl) {
              workSlot.innerHTML = `<span class="ide-group-work-badge tabular" role="img" aria-label="${workTip}" data-micro-tip="${workTip}"><span class="ide-group-work-dot" aria-hidden="true"></span><span class="ide-group-work-cnt">${workCnt}</span></span>`;
            } else {
              badgeEl.setAttribute('aria-label', workTip);
              badgeEl.dataset.microTip = workTip;
              const cntEl = badgeEl.querySelector('.ide-group-work-cnt');
              if (cntEl) cntEl.textContent = String(workCnt);
            }
            workSlot.dataset.workSig = wantWorkSig;
          }
        }
        const pinSlot = hdrBtn.querySelector('.ide-group-pin-slot');
        let unreadSlot = hdrBtn.querySelector('.ide-group-unread-slot');
        if (!unreadSlot) {
          unreadSlot = document.createElement('span');
          unreadSlot.className = 'ide-group-unread-slot';
          hdrBtn.insertBefore(unreadSlot, pinSlot || null);
        }
        let inputSlot = hdrBtn.querySelector('.ide-group-input-slot');
        if (!inputSlot) {
          inputSlot = document.createElement('span');
          inputSlot.className = 'ide-group-input-slot';
          hdrBtn.insertBefore(inputSlot, unreadSlot || pinSlot || null);
        }
        const inputCnt = countCollapsedGroupNeedsInput(spec.items, spec.collapsed, spec.key);
        const wantInputSig = inputCnt > 0 ? String(inputCnt) : '';
        if (!wantInputSig) {
          if (inputSlot.dataset.inputSig) {
            inputSlot.dataset.inputSig = '';
            inputSlot.innerHTML = '';
          }
        } else if (inputSlot.dataset.inputSig !== wantInputSig) {
          const inputTip = inputCnt === 1 ? '1 session needs input' : `${inputCnt} sessions need input`;
          const badgeEl = inputSlot.querySelector('.ide-group-input-badge');
          if (!badgeEl) {
            inputSlot.innerHTML = `<span class="ide-group-input-badge tabular" role="img" aria-label="${inputTip}" data-micro-tip="${inputTip}">${S.UI_ICONS.question}<span class="ide-group-input-cnt">${inputCnt}</span></span>`;
          } else {
            badgeEl.setAttribute('aria-label', inputTip);
            badgeEl.dataset.microTip = inputTip;
            const cntEl = badgeEl.querySelector('.ide-group-input-cnt');
            if (cntEl) cntEl.textContent = String(inputCnt);
          }
          inputSlot.dataset.inputSig = wantInputSig;
        }
        const unreadCnt = countCollapsedGroupUnread(spec.items, spec.collapsed, spec.key);
        const wantUnreadSig = unreadCnt > 0 ? String(unreadCnt) : '';
        if (!wantUnreadSig) {
          if (unreadSlot.dataset.unreadSig) {
            unreadSlot.dataset.unreadSig = '';
            unreadSlot.innerHTML = '';
          }
        } else if (unreadSlot.dataset.unreadSig !== wantUnreadSig) {
          const unreadTip = unreadCnt === 1 ? '1 unread session' : `${unreadCnt} unread sessions`;
          const badgeEl = unreadSlot.querySelector('.ide-group-unread-badge');
          if (!badgeEl) {
            unreadSlot.innerHTML = `<span class="ide-group-unread-badge tabular" role="img" aria-label="${unreadTip}" data-micro-tip="${unreadTip}"><span class="ide-group-unread-dot" aria-hidden="true"></span><span class="ide-group-unread-cnt">${unreadCnt}</span></span>`;
          } else {
            badgeEl.setAttribute('aria-label', unreadTip);
            badgeEl.dataset.microTip = unreadTip;
            const cntEl = badgeEl.querySelector('.ide-group-unread-cnt');
            if (cntEl) cntEl.textContent = String(unreadCnt);
          }
          unreadSlot.dataset.unreadSig = wantUnreadSig;
        }
        // Patched in place like the unread slot: the header button is never rebuilt, so a press on it is not lost.
        let draftSlot = hdrBtn.querySelector('.ide-group-draft-slot');
        if (!draftSlot) {
          draftSlot = document.createElement('span');
          draftSlot.className = 'ide-group-draft-slot';
          hdrBtn.insertBefore(draftSlot, pinSlot || null);
        }
        const draftCnt = countCollapsedGroupDrafts(spec.items, spec.collapsed, spec.key);
        const wantDraftSig = draftCnt > 0 ? String(draftCnt) : '';
        if (!wantDraftSig) {
          if (draftSlot.dataset.draftSig) {
            draftSlot.dataset.draftSig = '';
            draftSlot.innerHTML = '';
          }
        } else if (draftSlot.dataset.draftSig !== wantDraftSig) {
          const draftTip = collapsedGroupDraftTip(draftCnt);
          const badgeEl = draftSlot.querySelector('.ide-group-draft-badge');
          if (!badgeEl) {
            draftSlot.innerHTML = renderCollapsedGroupDraftBadgeHtml(spec.items, spec.collapsed, 'ide-group-draft-badge', spec.key);
          } else {
            badgeEl.setAttribute('aria-label', draftTip);
            badgeEl.dataset.microTip = draftTip;
            const cntEl = badgeEl.querySelector('.group-draft-cnt');
            if (cntEl) cntEl.textContent = String(draftCnt);
          }
          draftSlot.dataset.draftSig = wantDraftSig;
        }
        const wantPinHtml = renderCollapsedGroupPinBadgeHtml(
          spec.items,
          Boolean(spec.collapsed && spec.key !== 'archived'),
          'ide-group-pin-badge'
        );
        if (pinSlot && pinSlot.dataset.pinSig !== wantPinHtml) {
          pinSlot.dataset.pinSig = wantPinHtml;
          pinSlot.innerHTML = wantPinHtml;
        }
      }
      const pillEl = grpEl.querySelector(':scope > .ide-tree-group-hdr > .ide-group-pill');
      const countTxt = String(spec.items.length);
      if (pillEl && pillEl.textContent !== countTxt) pillEl.textContent = countTxt;

      const actsEl = grpEl.querySelector(':scope > .ide-tree-group-hdr > .ide-tree-group-acts');
      if (actsEl) {
        const wantActsHtml = spec.actionsHtml || '';
        const pinnedCls = `ide-tree-group-acts${spec.alwaysShowActions ? ' is-pinned-visible' : ''}`;
        if (actsEl.className !== pinnedCls) actsEl.className = pinnedCls;
        if (actsEl.dataset.actsSig !== wantActsHtml) {
          actsEl.dataset.actsSig = wantActsHtml;
          actsEl.innerHTML = wantActsHtml;
        }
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
      const curAtIdx = treeEl.children[gIdx];
      if (curAtIdx !== grpEl) {
        treeEl.insertBefore(grpEl, curAtIdx || null);
      }
    });
  }

  let lastReleaseLineHtml = '';
  // ISABI release line (v105, user 2026-11-29): every change in line and its place, from the host's poll of the
  // Cloudflare release room (theo-hub unsaved-work.js). appState.releaseQueue = { lock, releasing[], waiting[{pos}],
  // waitingTotal, nextBatchSize, stale[], leftOut[], changedAt, offline } or null. Position 1 is the change the next
  // batch takes first; a holder named after its session ("agy-1a2b3c4d (...)", "claude-1a2b3c4d-...") opens it.
  function renderIdeReleaseLine() {
    const secEl = S.$('ide-sec-release');
    const bodyEl = S.$('ide-sidebar-release');
    const countEl = S.$('ide-release-count');
    if (!secEl || !bodyEl) return;
    const q = S.appState?.releaseQueue;
    const list = (k) => (Array.isArray(q?.[k]) ? q[k] : []);
    const releasing = list('releasing');
    const waiting = list('waiting');
    const stale = list('stale');
    const leftOut = list('leftOut');
    if (!q || (!q.lock && !releasing.length && !waiting.length && !stale.length && !leftOut.length)) {
      secEl.hidden = true;
      if (bodyEl.firstChild) bodyEl.innerHTML = '';
      lastReleaseLineHtml = '';
      return;
    }
    secEl.hidden = false;
    const waitingTotal = Math.max(waiting.length, Number(q.waitingTotal) || 0);
    if (countEl) {
      countEl.textContent = releasing.length ? `${releasing.length} releasing · ${waitingTotal} waiting` : `${waitingTotal} waiting`;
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
            (r.provider === 'claude' ? 'claude' : 'antigravity') === hint.provider
        ) || null
      );
    };
    const rowHtml = (e, cls, badge, right, extraTip, glyph = '') => {
      const linked = findRow(e.session);
      const prov = e.session ? (e.session.provider === 'claude' ? 'claude' : 'antigravity') : '';
      const wb = cls === 'is-left' ? formatReleaseWakeBadge(e.wakeState) : null;
      const waitInfo = cls === 'is-left' && !wb ? formatReleaseLeftOutWait(e) : null;
      const toneCls = wb?.tone === 'amber' ? ' is-amber' : '';
      const tip = [e.summary, e.branch, e.holder, wb?.tip || waitInfo?.tip, extraTip].filter(Boolean).join(' · ');
      const openAttrs = linked
        ? ` role="button" tabindex="0" data-ide-open-session="${S.esc(linked.id)}" data-session-prov="${prov}"`
        : '';
      const retryDev = e.wakeDeviceId || linked?.deviceId || q.bestReleaseQueueDeviceId || '';
      const wakeCtrl = wb
        ? `<span class="ide-rl-wake-pill is-${wb.tone}" data-micro-tip="${S.esc(wb.tip)}">${S.esc(wb.label)}</span>` +
          `<button type="button" class="ide-link-pill ide-rl-retry-btn" data-rl-retry="${S.esc(e.id)}" data-rl-device="${S.esc(retryDev)}" data-micro-tip="Reset auto-wake guard and retry headless wake now">Retry</button>`
        : waitInfo
          ? `<span class="ide-rl-wake-pill is-wait" data-micro-tip="${S.esc(waitInfo.tip)}">${S.esc(waitInfo.label)}</span>`
          : '';
      return `
        <div class="ide-bg-row ide-rl-row ${cls}${toneCls}"${openAttrs} data-micro-tip="${S.esc(tip)}">
          ${renderReleaseBadgeHtml(badge, wb ? wb.icon : glyph)}
          ${prov ? `<span class="prov-glyph">${S.PROVIDER_ICONS[prov]}</span>` : ''}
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
        const hold = formatReleaseWaitHold(e);
        if (hold) {
          parts.push(
            rowHtml(
              e,
              'is-left is-amber',
              hold.label,
              hold.label,
              [hold.tip, `${pos} of ${waitingTotal} in line, place kept`, e.drivenBy ? `kept in line by ${e.drivenBy}` : '']
                .filter(Boolean)
                .join(' · '),
              'relPaused'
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
            [soloTip, cliTip, e.drivenBy ? `kept in line by ${e.drivenBy}` : ''].filter(Boolean).join(' · ')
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
    const html = parts.join('');
    if (lastReleaseLineHtml !== html || !bodyEl.firstChild) {
      bodyEl.innerHTML = html;
      lastReleaseLineHtml = html;
    }
  }

  function renderIdeSidebar() {
    return S.runViewBoundary('sidebar', 'Explorer Sidebar', { elId: 'ide-sidebar-tree', mode: 'replace' }, () => {
    const accountsEl = S.$('ide-sidebar-accounts');
    const acctsCountEl = S.$('ide-accounts-count');
    const approvalsEl = S.$('ide-sidebar-approvals');
    const secQuestionsEl = S.$('ide-sec-questions');
    const questionsCountEl = S.$('ide-questions-count');
    const sidebarQuestionsEl = S.$('ide-sidebar-questions');
    const secBgTasksEl = S.$('ide-sec-bgtasks');
    const bgHeadingEl = S.$('ide-bgtasks-heading');
    const bgCountEl = S.$('ide-bgtasks-count');
    const bgUnpinBtn = S.$('ide-bgtasks-unpin');
    const bgStopAllBtn = S.$('ide-bgtasks-stop-all');
    const sidebarBgEl = S.$('ide-sidebar-bgtasks');
    const countEl = S.$('ide-sidebar-count');
    const treeEl = S.$('ide-sidebar-tree');
    if (!treeEl) return;

    // 1. Account & Usage compact VS Code Hub cards + Pending Login + Exception Host Health Cards
    renderIdePendingLoginBanner();
    renderIdeHostHealthCards();
    const hide3pSide = S.isThirdPartyQuotaHidden();
    const has3pSide = S.hasAnyAntigravityThirdPartyBars();
    const side3pPill = S.$('ide-toggle-3p-pill');
    const sideQuietBtn = S.$('ide-quiet-host-btn');
    if (sideQuietBtn) {
      const fleet = S.getUnifiedFleetDevices ? S.getUnifiedFleetDevices() : [];
      const devFilter =
        S.prefs?.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
          ? S.prefs.selectedDeviceFilter
          : '';
      const targetHost =
        (devFilter ? fleet.find((d) => d && d.id === devFilter) : null) ||
        fleet.find((d) => d && d.local && d.hostPower) ||
        fleet.find((d) => d && d.online && d.hostPower) ||
        fleet.find((d) => d && d.hostPower) ||
        null;
      if (targetHost?.id && targetHost?.hostPower) {
        const qOn = Boolean(S.getEffectiveQuietHostInfo?.(targetHost)?.quietHost);
        const onBatt = Boolean(targetHost.hostPower?.onBattery);
        const qLabel = S.quietPillLabel ? S.quietPillLabel(targetHost, 'sidebar') : 'Quiet';
        sideQuietBtn.hidden = false;
        sideQuietBtn.dataset.quietToggle = targetHost.id;
        sideQuietBtn.setAttribute('aria-pressed', qOn ? 'true' : 'false');
        sideQuietBtn.classList.toggle('active', qOn);
        sideQuietBtn.classList.toggle('is-battery', onBatt);
        sideQuietBtn.setAttribute('aria-label', S.quietPillAria ? S.quietPillAria(targetHost) : 'Toggle Quiet Host');
        sideQuietBtn.dataset.microTip = S.quietSidebarTip ? S.quietSidebarTip(targetHost) : '';
        const qTxtEl = sideQuietBtn.querySelector?.('.quiet-pill-text');
        if (qTxtEl) qTxtEl.textContent = qLabel;
        else sideQuietBtn.textContent = qLabel;
      } else {
        sideQuietBtn.hidden = true;
        sideQuietBtn.dataset.quietToggle = '';
        delete sideQuietBtn.dataset.microTip;
      }
    }
    if (accountsEl) {
      const { ordered, sameProvCounts } = S.getOrderedPulseQuotaCards();
      const signedInCards = ordered.filter(({ acct }) => S.isSignedInQuotaCard(acct));
      const anyAgyExpanded = ordered.some(({ acct, provKey }) => {
        if (provKey !== 'antigravity' || !S.isSignedInQuotaCard(acct)) return false;
        const aId = acct?.id || 'antigravity:default';
        const isAct = acct?.active !== false;
        const m = (sameProvCounts.antigravity || 1) > 1;
        const cKey = m ? aId : 'antigravity';
        return !S.isQuotaCardCollapsed(cKey, aId, m, isAct);
      });
      if (side3pPill) {
        side3pPill.hidden = !((has3pSide || hide3pSide) && !anyAgyExpanded);
        side3pPill.setAttribute('data-toggle-3p-quota', hide3pSide ? 'show' : 'hide');
        side3pPill.textContent = hide3pSide ? '+ 3P' : 'Hide 3P';
        side3pPill.setAttribute('aria-pressed', hide3pSide ? 'true' : 'false');
      }
      if (acctsCountEl) {
        acctsCountEl.hidden = signedInCards.length === 0;
        acctsCountEl.textContent = String(signedInCards.length);
      }
      const editingAccountInput = Boolean(
        activeInlineAcctEdit &&
          document.activeElement &&
          accountsEl.contains(document.activeElement) &&
          document.activeElement.matches('.ide-acct-inline-edit')
      );
      if (!editingAccountInput) {
        const nowMs = Date.now();
        const canReorderSide =
          ordered.length > 1 && ordered.every(({ acct }) => S.isSignedInQuotaCard(acct));
        accountsEl.innerHTML = ordered
          .map(({ acct, provKey }, cardIdx) => {
            const acctId = acct?.id || `${provKey}:default`;
            const label = provKey === 'claude' ? 'Claude Code' : 'Antigravity';
            if (!S.isSignedInQuotaCard(acct)) {
              return `
                <div class="ide-acct-card is-offline" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${provKey}">
                  <div class="ide-acct-head">
                    <span class="ide-acct-left">
                      <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                      <span class="ide-acct-name">${S.esc(label)}</span>
                    </span>
                    <button type="button" class="ide-acct-use-btn" data-account-add-remote="${provKey}">+ Sign in</button>
                  </div>
                </div>
              `;
            }
            const isActive = acct?.active !== false;
            const multi = (sameProvCounts[provKey] || 1) > 1;
            const collapseKey = multi ? acctId : provKey;
            const isCollapsed = S.isQuotaCardCollapsed(collapseKey, acctId, multi, isActive);
            const email = String(acct?.account?.email || acct?.email || '').trim();
            const shortEmail = email.includes('@') ? email.split('@')[0] : email;
            const plan = String(
              acct?.account?.plan || acct?.plan || (provKey === 'claude' ? 'Max' : 'Pro')
            )
              .replace(/^Google AI\s+/i, '')
              .trim();
            // Never fall back to acct?.label (provider name) so "Antigravity [Antigravity]" never occurs
            const nick = String(acct?.nickname || acct?.account?.nickname || '').trim();
            const badgeTxt =
              nick || (multi ? shortEmail || (isActive ? 'Primary' : 'Secondary') : '');
            const limits = acct?.usage?.limits?.length
              ? acct.usage.limits
              : acct?.usage?.allLimits || [];
            const renderSideRow = (l, isThirdParty) => {
              const passed = Boolean(l.expired || (l.reset && l.reset <= nowMs));
              const known = l.known !== false;
              const rawPct = l.pct !== undefined ? l.pct : l.usedPercent;
              const pct =
                passed || !known ? 0 : Math.min(100, Math.max(0, Math.round(Number(rawPct || 0))));
              const pctTxt = known ? `${pct}%` : '—';
              const barCls =
                pct >= 90
                  ? 'crit'
                  : pct >= 78
                    ? 'warn'
                    : isThirdParty
                      ? 'third-party'
                      : provKey === 'claude'
                        ? 'claude'
                        : 'agy';
              const rst = S.formatQuotaResetLine(l, nowMs);
              return `
                <div class="ide-qrow tabular">
                  <div class="ide-qlabels">
                    <span class="ide-qlbl">${S.esc(String(l.label || '').replace(/\s*Ledger$/i, ''))}</span>
                    <span class="ide-qmeta">${rst ? `<span class="ide-qrst">${S.esc(rst)}</span>` : ''}<strong>${pctTxt}</strong></span>
                  </div>
                  <div class="ide-qtrack"><div class="ide-qfill ${barCls}" style="width:${pct}%"></div></div>
                </div>
              `;
            };
            let barsHtml = '';
            if (!limits.length) {
              barsHtml = `<div class="ide-acct-empty-usage">${S.esc(acct?.usageMessage || (isActive ? 'Window idle' : 'Signed in · Standby'))}</div>`;
            } else if (provKey === 'antigravity') {
              const gemBars = limits.filter((l) => !S.isThirdPartyQuotaBar(l));
              const tpBars = limits.filter((l) => S.isThirdPartyQuotaBar(l));
              if (hide3pSide) {
                if (!gemBars.length && tpBars.length) {
                  barsHtml = `<div class="q-pool-hidden-note"><span>Claude &amp; GPT hidden</span><button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="show" aria-label="Show Claude and GPT quota bars">Show</button></div>`;
                } else if (tpBars.length) {
                  barsHtml = `<div class="ide-qpool-group"><div class="ide-qpool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span><button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="show" aria-label="Show Claude and GPT quota bars">+ Claude &amp; GPT</button></div>${gemBars.map((l) => renderSideRow(l, false)).join('')}</div>`;
                } else {
                  barsHtml = gemBars.length
                    ? gemBars.map((l) => renderSideRow(l, false)).join('')
                    : `<div class="ide-acct-empty-usage">${S.esc(acct?.usageMessage || 'Window idle')}</div>`;
                }
              } else if (tpBars.length) {
                const gemHtml = gemBars.length
                  ? `<div class="ide-qpool-group"><div class="ide-qpool-head"><span class="q-pool-dot agy"></span><span class="q-pool-title">Gemini models</span></div>${gemBars.map((l) => renderSideRow(l, false)).join('')}</div>`
                  : '';
                const tpHtml = `<div class="ide-qpool-3p"><div class="ide-qpool-head"><span class="q-pool-dot third-party"></span><span class="q-pool-title">Claude &amp; GPT pool</span><button type="button" class="q-pool-toggle-btn" data-toggle-3p-quota="hide" aria-label="Hide Claude and GPT quota bars">Hide</button></div>${tpBars.map((l) => renderSideRow(l, true)).join('')}</div>`;
                barsHtml = gemHtml + tpHtml;
              } else {
                barsHtml = gemBars.map((l) => renderSideRow(l, false)).join('');
              }
            } else {
              barsHtml = limits.map((l) => renderSideRow(l, false)).join('');
            }
            const canMoveUp = canReorderSide && cardIdx > 0;
            const canMoveDown = canReorderSide && cardIdx < ordered.length - 1;
            const moveBtnsHtml =
              canReorderSide && (canMoveUp || canMoveDown)
                ? `<span class="ide-acct-move-group${canMoveUp && canMoveDown ? ' dual' : ''}">${
                    canMoveUp
                      ? `<button type="button" class="ide-acct-icon-btn ide-acct-move-btn" data-account-move="up" data-account-id="${S.esc(acctId)}" data-account-prov="${provKey}" data-micro-tip="Move up" aria-label="Move account up">${S.UI_ICONS.arrowUp}</button>`
                      : ''
                  }${
                    canMoveDown
                      ? `<button type="button" class="ide-acct-icon-btn ide-acct-move-btn" data-account-move="down" data-account-id="${S.esc(acctId)}" data-account-prov="${provKey}" data-micro-tip="Move down" aria-label="Move account down">${S.UI_ICONS.arrowDown}</button>`
                      : ''
                  }</span>`
                : '';
            const isEditingLabel = Boolean(
              activeInlineAcctEdit &&
                activeInlineAcctEdit.accountId === acctId &&
                activeInlineAcctEdit.surface === 'sidebar'
            );
            const editRowHtml = isEditingLabel
              ? `<form class="ide-acct-edit-row" data-acct-label-form="${S.esc(acctId)}" data-acct-prov="${provKey}"><input type="text" class="ide-acct-inline-edit" value="${S.esc(activeInlineAcctEdit.value ?? nick)}" placeholder="Label (e.g. Work, Personal)" maxlength="32" autocomplete="off"><button type="submit" class="ide-link-pill">Save</button><button type="button" class="ide-link-pill" data-acct-label-cancel="1">Cancel</button></form>`
              : '';
            const headerPlanHtml =
              isActive && !multi
                ? `<span class="ide-plan-tag" data-micro-tip="${S.esc(email ? `${email} · ${plan}` : plan)}">${S.esc(plan)}</span>`
                : '';
            const roleActive = Boolean(multi && isActive && badgeTxt);
            const cardTipBase = email ? `${label}${nick ? ` (${nick})` : ''} · ${email}` : label;
            const cardTip = roleActive ? `Active · ${cardTipBase} drives new ${label} sessions` : cardTipBase;
            const knownPcts = limits
              .filter((l) => l && l.known !== false)
              .map((l) => {
                const passed = Boolean(l.expired || (l.reset && l.reset <= nowMs));
                const rawP = l.pct !== undefined ? l.pct : l.usedPercent;
                return passed ? 0 : Math.min(100, Math.max(0, Math.round(Number(rawP || 0))));
              });
            const peakPct = knownPcts.length ? Math.max(...knownPcts) : null;
            const miniPctCls = peakPct !== null ? (peakPct >= 90 ? 'crit' : peakPct >= 78 ? 'warn' : '') : '';
            const collapsedPctHtml =
              isCollapsed && peakPct !== null
                ? `<span class="ide-acct-mini-pct${miniPctCls ? ` ${miniPctCls}` : ''} tabular">${peakPct}%</span>`
                : '';
            const subRowHtml = multi
              ? `<div class="ide-acct-sub">${email ? `<span class="ide-acct-email">${S.esc(email)}</span>` : '<span></span>'}<span class="ide-plan-tag">${S.esc(plan)}</span></div>`
              : email
                ? `<div class="ide-acct-sub"><span class="ide-acct-email">${S.esc(email)}</span></div>`
                : '';
            return `
              <div class="ide-acct-card${isActive ? ' is-active' : ''}${multi ? ' is-multi' : ''}${isCollapsed ? ' collapsed' : ''}" data-quota-card-id="${S.esc(acctId)}" data-account-prov="${provKey}"${canReorderSide ? ' draggable="true"' : ''}>
                <div class="ide-acct-head">
                  <button type="button" class="ide-acct-toggle" data-quota-collapse="${S.esc(collapseKey)}" data-micro-tip="${S.esc(cardTip)}" aria-expanded="${!isCollapsed}">
                    <span class="ide-chevron-sm">${isCollapsed ? S.CHEVRON_RIGHT_SVG : S.CHEVRON_DOWN_SVG}</span>
                    <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                    <span class="ide-acct-name">${S.esc(label)}</span>
                    ${badgeTxt ? `<span class="ide-acct-role${roleActive ? ' primary is-active' : ''}">${roleActive ? '<span class="ide-acct-active-dot"></span>' : ''}<span class="ide-acct-role-text">${S.esc(badgeTxt)}</span></span>` : ''}
                  </button>
                  <div class="ide-acct-actions">
                    ${
                      !isActive
                        ? `${collapsedPctHtml}<button type="button" class="ide-acct-use-btn" data-account-switch="${S.esc(acctId)}" data-account-prov="${provKey}">${S.UI_ICONS.swap}<span>Use</span></button>`
                        : multi && !roleActive
                          ? `${collapsedPctHtml}${headerPlanHtml}<span class="ide-acct-live-pill"><span class="ide-acct-active-dot"></span><span>Active</span></span>`
                          : `${collapsedPctHtml}${headerPlanHtml}`
                    }
                    ${moveBtnsHtml}
                    <button type="button" class="ide-acct-icon-btn" data-account-label="${S.esc(acctId)}" data-account-prov="${provKey}" data-account-nick="${S.esc(nick)}" data-account-surface="sidebar" data-micro-tip="Edit account label" aria-label="Edit account label">${S.UI_ICONS.pencil}</button>
                    <button type="button" class="ide-acct-icon-btn" data-acct-ctx-menu="${S.esc(acctId)}" data-acct-prov="${provKey}" data-micro-tip="Account actions" aria-label="Account actions">${S.UI_ICONS.more}</button>
                  </div>
                </div>
                ${
                  isCollapsed
                    ? editRowHtml
                    : `${editRowHtml}${subRowHtml}${barsHtml ? `<div class="ide-qstack">${barsHtml}</div>` : ''}`
                }
              </div>
            `;
          })
          .join('');
      }
    } else if (side3pPill) {
      side3pPill.hidden = !(has3pSide || hide3pSide);
      side3pPill.setAttribute('data-toggle-3p-quota', hide3pSide ? 'show' : 'hide');
      side3pPill.textContent = hide3pSide ? '+ 3P' : 'Hide 3P';
      side3pPill.setAttribute('aria-pressed', hide3pSide ? 'true' : 'false');
    }

    // 2. Live Approvals Banner in Sidebar
    const devFilter =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? S.prefs.selectedDeviceFilter
        : '';
    if (approvalsEl) {
      const approvals = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).filter((a) => {
        if (!a) return false;
        if (!devFilter) return true;
        if (a.deviceId) return a.deviceId === devFilter;
        const linkedRow = (S.appState?.rows || []).find((r) => r && r.id === a.sessionId);
        return !linkedRow?.deviceId || linkedRow.deviceId === devFilter;
      });
      if (approvals.length === 0) {
        approvalsEl.hidden = true;
        approvalsEl.innerHTML = '';
      } else {
        approvalsEl.hidden = false;
        approvalsEl.innerHTML = `
          <div class="ide-appr-head tabular">
            <span>${approvals.length} Waiting for Input</span>
          </div>
          ${approvals
            .slice(0, 3)
            .map((a) => {
              const aProv = a.provider === 'claude' ? 'claude' : 'antigravity';
              const isQ = a.kind === 'question' || a.kind === 'waiting_session' || /question/i.test(String(a.toolName || ''));
              return `
                <div class="ide-appr-item">
                  <button type="button" class="ide-appr-open" data-ide-open-session="${S.esc(a.sessionId || '')}" data-session-prov="${aProv}">
                    <span class="ide-dot waiting"></span>
                    <span class="ide-appr-title">${S.formatTurnMarkdown(a.title || a.toolName || 'Pending Action', { inline: true })}</span>
                  </button>
                  ${
                    !isQ && a.approvalId
                      ? `<button type="button" class="ide-appr-ok" data-approve-act="approve" data-app-id="${S.esc(a.approvalId)}" data-sess-id="${S.esc(a.sessionId || '')}" data-prov="${aProv}" data-sel="${S.esc(a.selector || '')}" data-lbl="${S.esc(a.toolName || 'Accept')}">Approve</button>`
                      : `<button type="button" class="ide-appr-ok" data-ide-open-session="${S.esc(a.sessionId || '')}" data-session-prov="${aProv}">Reply</button>`
                  }
                </div>
              `;
            })
            .join('')}
        `;
      }
    }

    // 3. Session Manager Tree + Interactive QUESTIONS & SIDE AGENTS Sections
    const hideDesktop = S.isClaudeDesktopHidden();
    const rawHostRows = (S.appState?.rows || []).filter(
      (r) => r && r.id && (!devFilter || !r.deviceId || r.deviceId === devFilter)
    );
    const hasDesktopRows = rawHostRows.some(S.isClaudeDesktopRow);
    const hideDesktopChip = S.$('ide-hide-desktop-chip');
    if (hideDesktopChip) {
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
    const visibleHostRows = hideDesktop ? rawHostRows.filter((r) => !S.isClaudeDesktopRow(r)) : rawHostRows;
    const allRows = visibleHostRows.filter((r) => !r.archived);
    const archivedRows = visibleHostRows.filter((r) => r.archived);
    if (countEl) countEl.textContent = String(allRows.length);

    let provScope = ['all', 'antigravity', 'claude'].includes(S.prefs.sidebarProvider)
      ? S.prefs.sidebarProvider
      : 'all';
    const filterSourceRows = S.prefs.sidebarFilter === 'archived' ? archivedRows : allRows;
    const provCountAll = filterSourceRows.length;
    const provCountAgy = filterSourceRows.filter((r) => (r.provider === 'claude' ? 'claude' : 'antigravity') === 'antigravity').length;
    const provCountClaude = filterSourceRows.filter((r) => r.provider === 'claude').length;
    if (provScope === 'antigravity' && provCountAgy === 0) provScope = 'all';
    if (provScope === 'claude' && provCountClaude === 0) provScope = 'all';
    const provBarEl = S.$('ide-provider-bar');
    if (provBarEl) provBarEl.hidden = provCountAgy === 0 || provCountClaude === 0;
    if (S.$('ide-prov-count-all')) S.$('ide-prov-count-all').textContent = String(provCountAll);
    if (S.$('ide-prov-count-agy')) S.$('ide-prov-count-agy').textContent = String(provCountAgy);
    if (S.$('ide-prov-count-claude')) S.$('ide-prov-count-claude').textContent = String(provCountClaude);
    document.querySelectorAll('#ide-provider-bar .ide-provider-tab[data-side-prov]').forEach((btn) => {
      const on = btn.dataset.sideProv === provScope;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    // 3A. Sidebar Interactive QUESTIONS Section (VS Code Hub Parity)
    if (secQuestionsEl && sidebarQuestionsEl) {
      const qMetas = [];
      const seenQSess = new Set();
      for (const r of allRows) {
        const meta = getSessionPendingQuestionsMeta(r);
        if (meta && !seenQSess.has(meta.sessionId)) {
          seenQSess.add(meta.sessionId);
          qMetas.push(meta);
        }
      }
      const totalQItems = qMetas.reduce((acc, m) => acc + m.questions.length, 0);
      if (questionsCountEl) questionsCountEl.textContent = String(totalQItems);
      if (qMetas.length === 0) {
        secQuestionsEl.hidden = true;
        sidebarQuestionsEl.innerHTML = '';
      } else {
        secQuestionsEl.hidden = false;
        const activeInSidebarQ =
          document.activeElement &&
          sidebarQuestionsEl.contains(document.activeElement) &&
          document.activeElement.matches('[data-q-writein-input]');
        const focusedCardKey = activeInSidebarQ ? document.activeElement.dataset.cardKey || '' : '';
        const focusedStillActive = Boolean(
          focusedCardKey && qMetas.some((m) => m.cardKey === focusedCardKey)
        );
        if (!focusedStillActive) {
          sidebarQuestionsEl.innerHTML = qMetas
            .slice(0, 5)
            .map((meta) => {
              S.renderedQuestionsByCardKey.set(meta.cardKey, {
                cardKey: meta.cardKey,
                sessionId: meta.sessionId,
                provider: meta.provider,
                approvalId: meta.approvalId,
                turnId: meta.turnId,
                stepIndex: S.extractQuestionsStepIndex(meta.questions, meta.stepIndex),
                selector: meta.selector,
                questions: meta.questions,
                plainQuestionFallback: false
              });
              const draft = S.getQuestionDraft(meta.cardKey);
              const selectedCount = S.countDraftSelections(draft, meta.questions.length);
              const hasTotpCode = S.draftHasColdGateTotpCode?.(draft, meta.questions) || false;
              const anyToolPerm = meta.questions.some((q) => q.isToolPermission);
              // A Claude Code dialog: its own choices only (no typed answer, no Skip); none at all on the phone
              // when it is answered on the PC.
              const anyDialog = S.isDialogQuestionList(meta.questions);
              const anyAnswerOnPc = S.isAnswerOnPcQuestionList(meta.questions);
              const qBlocks = meta.questions
                .map((qItem, qIdx) => {
                  const selSet = draft.selectedByQ[qIdx] || new Set();
                  const isTotpQ = Boolean(S.isColdGateTotpQuestion?.(qItem));
                  const rawWriteVal = String(draft.writeInByQ[qIdx] || '');
                  const writeVal = isTotpQ && S.formatTotpDisplayValue ? S.formatTotpDisplayValue(rawWriteVal) : rawWriteVal;
                  const opts = Array.isArray(qItem.options) ? qItem.options : [];
                  return `
                    <div data-q-block="${qIdx}" style="display:flex;flex-direction:column;gap:4px">
                      <div class="sb-q-text">${meta.questions.length > 1 ? `<span class="tabular" style="color:var(--amber);font-weight:700">Q${qIdx + 1}.</span> ` : ''}${S.formatTurnMarkdown(qItem.question || 'Question')}</div>
                      ${
                        isTotpQ
                          ? `<div class="vs-q-totp-row" dir="ltr">
                              <input type="text" inputmode="numeric" autocomplete="one-time-code" dir="ltr" class="sb-q-other is-totp-code tabular" data-q-writein-input="1" data-q-totp-input="1" data-card-key="${S.esc(meta.cardKey)}" data-q-idx="${qIdx}" placeholder="000 000" value="${S.esc(writeVal)}" aria-label="6-digit Authenticator code">
                              <button type="button" class="sb-q-btn vs-q-paste-btn" data-q-paste-totp="1" data-card-key="${S.esc(meta.cardKey)}" data-q-idx="${qIdx}">Paste</button>
                            </div>`
                          : ''
                      }
                      ${
                        opts.length > 0
                          ? `<div class="sb-q-opts">${opts
                              .map((opt, oIdx) => {
                                const isSel = selSet.has(String(oIdx));
                                return `<button type="button" class="sb-q-opt${isSel ? ' selected is-selected' : ''}" data-q-opt-toggle="1" data-card-key="${S.esc(meta.cardKey)}" data-q-idx="${qIdx}" data-opt-idx="${oIdx}" aria-pressed="${isSel ? 'true' : 'false'}"><span class="sb-q-num">${oIdx + 1}</span><span>${S.formatTurnMarkdown(opt.cleanText || opt.text, { inline: true })}</span>${opt.isRecommended && !qItem.isToolPermission ? `<span class="sb-q-rec">★ Rec</span>` : ''}</button>`;
                              })
                              .join('')}</div>`
                          : ''
                      }
                      ${qItem.isDialog && qItem.description ? `<div class="vs-q-opt-desc">${S.formatTurnMarkdown(qItem.description)}</div>` : ''}
                      ${qItem.isDialog || isTotpQ ? '' : `<input type="text" class="sb-q-other" data-q-writein-input="1" data-card-key="${S.esc(meta.cardKey)}" data-q-idx="${qIdx}" placeholder="${S.esc(opts.length > 0 ? 'Other (custom answer)…' : 'Type your answer…')}" value="${S.esc(writeVal)}" autocomplete="off">`}
                    </div>
                  `;
                })
                .join('');
              return `
                <div class="sb-q-card" data-q-card="${S.esc(meta.cardKey)}">
                  <div class="sb-q-head" role="button" tabindex="0" data-ide-open-session="${S.esc(meta.sessionId)}" data-session-prov="${meta.provider}">
                    <span class="sb-q-sess">
                      <span class="prov-glyph">${S.PROVIDER_ICONS[meta.provider]}</span>
                      <span>${S.esc(meta.sessionTitle)}</span>
                    </span>
                    <span class="ide-side-count amber tabular">${meta.questions.length}Q</span>
                  </div>
                  ${qBlocks}
                  ${
                    anyAnswerOnPc
                      ? ''
                      : `<div class="sb-q-actions">
                    ${anyDialog ? '' : `<button type="button" class="sb-q-btn" data-q-skip="1" data-card-key="${S.esc(meta.cardKey)}">${anyToolPerm ? 'Deny' : 'Skip'}</button>`}
                    <button type="button" class="sb-q-btn primary" data-q-submit="1" data-card-key="${S.esc(meta.cardKey)}">${S.questionSubmitLabel(meta.questions, selectedCount, false, hasTotpCode)}</button>
                  </div>`
                  }
                </div>
              `;
            })
            .join('');
        }
      }
    }

    // 3B. Sidebar SIDE AGENTS & TASKS Section (VS Code Hub Parity + Pinning)
    const curSelected = isNewSessionMode() ? '' : String(S.prefs.selectedThreadId || '');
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
          const rProv = r.provider === 'claude' ? 'claude' : 'antigravity';
          if (provScope !== 'all' && rProv !== provScope) continue;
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
        bgHeadingEl.textContent = pinnedRow
          ? `PINNED · ${String(pinnedRow.title || 'Session').slice(0, 14)}`
          : 'BACKGROUND TASKS';
      }
      if (bgUnpinBtn) bgUnpinBtn.hidden = !pinnedRow;
      if (bgStopAllBtn) bgStopAllBtn.hidden = runningBgCount === 0;
      if (bgCountEl) {
        bgCountEl.textContent = runningBgCount > 0 ? `${runningBgCount} live` : String(bgEntries.length);
        bgCountEl.classList.toggle('is-live', runningBgCount > 0);
      }

      if (!pinnedRow && bgEntries.length === 0) {
        secBgTasksEl.hidden = true;
        sidebarBgEl.innerHTML = '';
      } else {
        secBgTasksEl.hidden = false;
        if (bgEntries.length === 0) {
          sidebarBgEl.innerHTML = `<div class="ide-tree-empty" style="padding:6px 4px">No side agents or tasks in pinned session.</div>`;
        } else {
          sidebarBgEl.innerHTML = bgEntries
            .slice(0, 10)
            .map(({ row, task }) => {
              const provKey = row.provider === 'claude' ? 'claude' : 'antigravity';
              const isRun = task.state === 'running';
              const bgIcon =
                task.kind === 'subagent'
                  ? S.UI_ICONS.subagent
                  : task.kind === 'timer' || task.kind === 'cron'
                    ? S.UI_ICONS.timer
                    : S.UI_ICONS.terminal;
              const titleTxt = task.subagentRole || task.summary || task.command || task.id || 'Side Agent';
              const subTxt = `${S.getBgKindLabel(task.kind)} · ${row.title || 'Session'}`;
              const ageStr = task.startedAt ? shortSidebarAge(task.startedAt) : isRun ? 'live' : 'done';
              const silence = typeof S.silentAgeHtml === 'function' ? S.getBgTaskSilence?.(task) || null : null;
              const ageHtml = silence
                ? `<span class="ide-bg-age is-silent">silent ${S.silentAgeHtml(silence)}</span>`
                : `<span class="ide-bg-age">${S.esc(ageStr)}</span>`;
              return `
                <div class="ide-bg-row${isRun ? ' is-running' : ''}${silence ? ' is-silent' : ''}" role="button" tabindex="0" data-insp-open-agent="${S.esc(task.id)}" data-sess-id="${S.esc(row.id)}" data-session-prov="${provKey}">
                  <span class="ide-bg-ico${isRun ? ' is-running' : ''}">${bgIcon}</span>
                  <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
                  <span class="ide-bg-copy">
                    <span class="ide-bg-title">${S.esc(titleTxt)}</span>
                    <span class="ide-bg-sub">${S.esc(subTxt)}</span>
                  </span>
                  <span class="ide-bg-right tabular">
                    ${ageHtml}
                    ${
                      isRun
                        ? `<button type="button" class="ide-bg-stop" data-bg-act="stop-task" data-sess-id="${S.esc(row.id)}" data-task-id="${S.esc(task.fullId || task.id)}" data-prov="${provKey}" aria-label="Stop ${S.esc(titleTxt)}">${S.UI_ICONS.stop}</button>`
                        : ''
                    }
                  </span>
                </div>
              `;
            })
            .join('');
        }
      }
    }

    // 3C. ISABI release line (fleet-wide: the same line whichever PC is shown)
    renderIdeReleaseLine();

    const provActiveRows = allRows.filter((r) => {
      const rProv = r.provider === 'claude' ? 'claude' : 'antigravity';
      return provScope === 'all' || rProv === provScope;
    });
    const isRowWorking = (r) =>
      !S.isRowHostOffline?.(r) && (r.status === 'working' || S.isSessionActivelyRunning(r.id));
    const isRowNeedsInput = (r) => r.status === 'waiting' || getSessionPendingQuestionCount(r) > 0;
    // Drafts filter (v149): the filter ends by itself once no chat in the whole list holds a draft (the last one was
    // sent), counted across providers, hosts and hidden Desktop chats so a narrower view never switches it off for
    // good. An empty list means rows have not arrived yet, and a pointer in the tree means a press may be under way
    // (its blur can save the draft that empties the list), so the filter is kept until both have passed.
    const draftsFreeze = Boolean(idePointerInsideTree || ideMenuPinFreeze || activeIdeRename);
    const draftRowCount = provActiveRows.filter((r) => hasSessionDraft(r.id)).length;
    const everyLiveRow = (S.appState?.rows || []).filter((r) => r && r.id && !r.archived);
    const draftsAnywhere = everyLiveRow.some((r) => hasSessionDraft(r.id));
    if (S.prefs.sidebarFilter === 'drafts' && everyLiveRow.length > 0 && !draftsAnywhere) {
      if (draftsFreeze) {
        ideDeferredTreeOrderChanged = true;
      } else {
        S.prefs.sidebarFilter = 'all';
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
    }
    const draftsFilterOn = S.prefs.sidebarFilter === 'drafts';
    syncIdeDraftsChip(draftRowCount, provActiveRows.filter((r) => isLeftBehindDraft(r.id)).length);
    const isSidebarRowActive = (r) => {
      if (!r || r.archived || r.draft) return false;
      const rawRel = getRawSessionReleaseMark(r);
      const inUnfinishedReleaseLine = Boolean(
        rawRel && rawRel.cls !== 'is-live' && rawRel.cls !== 'is-stale'
      );
      return Boolean(
        isRowActivelyWorkedOn(r) ||
          isRowNeedsInputInGroup(r) ||
          (r.category && r.category !== 'completed') ||
          Boolean(r.releaseHold) ||
          inUnfinishedReleaseLine
      );
    };
    const activeToggleBtn = S.$('ide-active-toggle-btn');
    const activeCountEl = S.$('ide-active-count');
    const activeToggleCnt = provActiveRows.filter(isSidebarRowActive).length;
    if (activeCountEl) activeCountEl.textContent = String(activeToggleCnt);
    if (activeToggleBtn) {
      const actOn = Boolean(S.prefs.sideActiveOnly);
      activeToggleBtn.classList.toggle('is-on', actOn);
      activeToggleBtn.setAttribute('aria-pressed', String(actOn));
    }
    const filterChipCounts = {
      working: provActiveRows.filter(isRowWorking).length,
      needs_input: provActiveRows.filter(isRowNeedsInput).length,
      unread: provActiveRows.filter((r) => Boolean(r.unread)).length
    };
    const FILTER_CHIP_LABELS = {
      all: 'All',
      working: 'Running',
      needs_input: 'Input',
      unread: 'Unread',
      open: 'Open',
      archived: 'Archived'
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

    const smartFoldActive = Boolean(S.isSmartFoldEnabled?.()) && !q && S.prefs.sidebarFilter !== 'archived';
    const freezeSmartFold = Boolean(smartFoldActive && (idePointerInsideTree || ideMenuPinFreeze || activeIdeRename));
    if (!smartFoldActive) lastRenderedSmartFoldOpenIds.clear();
    const nextSmartFoldOpenIds = new Set();
    const nextDraftsFilterIds = new Set();

    const activeOnlySide = Boolean(S.prefs.sideActiveOnly) && !q && S.prefs.sidebarFilter !== 'archived';
    const rawFiltered = filterSourceRows.filter((r) => {
      const rowProv = r.provider === 'claude' ? 'claude' : 'antigravity';
      if (provScope !== 'all' && rowProv !== provScope) return false;
      if (S.prefs.sidebarFilter === 'working' && !isRowWorking(r)) return false;
      if (S.prefs.sidebarFilter === 'needs_input' && !isRowNeedsInput(r)) return false;
      if (S.prefs.sidebarFilter === 'unread' && !r.unread) return false;
      if (S.prefs.sidebarFilter === 'open' && !isSessionOpenTab(r)) return false;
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
      if (activeOnlySide && !isSidebarRowActive(r)) return false;
      if (smartFoldActive) {
        if (!isRowOpenInSmartFold(r, { allowHoverFreeze: true })) return false;
        if (r.id) nextSmartFoldOpenIds.add(r.id);
      }
      if (q) {
        const grpName = r.group ? groups.find((g) => g.id === r.group)?.name || '' : '';
        const hay = `${r.title || ''} ${r.folder || ''} ${r.branch || ''} ${r.model || ''} ${r.provider || ''} ${grpName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (smartFoldActive && !freezeSmartFold) {
      lastRenderedSmartFoldOpenIds.clear();
      for (const id of nextSmartFoldOpenIds) lastRenderedSmartFoldOpenIds.add(id);
    }
    if (!draftsFilterOn) {
      lastRenderedDraftsFilterIds.clear();
    } else if (!draftsFreeze || q) {
      lastRenderedDraftsFilterIds.clear();
      for (const id of nextDraftsFilterIds) lastRenderedDraftsFilterIds.add(id);
    }

    // When searching (q !== ''), rank by exact match + operational frequency descending (Hard Rule #11).
    // When not searching (!q), order chronologically by most recently worked on (active running first, then lastWorkedMs desc).
    const nowRankMs = Date.now();
    const rowBaseWeight = (r) =>
      (r.status === 'working' ? 500 : r.status === 'waiting' ? 400 : 0) +
      Math.max(0, 299 - Math.min(299, Math.floor(Math.max(0, nowRankMs - getRowLastWorkedMs(r)) / 3600000)));
    const sortRowsChrono = (list) =>
      q
        ? S.rankSearchMatchesWithPinnedFirst(list, q, rowBaseWeight)
        : [...list].sort(compareChronoRowsPinnedStable);
    const filtered = sortRowsChrono(rawFiltered);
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
      !hasVisibleSmartFoldEmptyGroup &&
      !contentHits.length &&
      !searchIsLoading &&
      !(S.prefs.sidebarFilter === 'all' && !q && !smartFoldActive && archivedRows.length > 0)
    ) {
      const emptyTxt =
        S.prefs.sidebarFilter === 'archived'
          ? 'No archived sessions.'
          : allRows.length === 0
            ? 'No sessions synced yet.'
            : showContentSearch
              ? tsState.includeOutput
                ? 'No matches in titles or conversations.'
                : 'No matches in titles or messages.'
              : smartFoldActive && S.prefs.sidebarFilter === 'all'
                ? 'No open session tabs · Turn off Smart Fold to view all chats.'
                : S.prefs.sidebarFilter === 'drafts'
                  ? draftsAnywhere
                    ? 'No unsent drafts here · Other providers, hosts or hidden Desktop chats hold some.'
                    : 'No unsent drafts.'
                  : 'No matching sessions.';
      const footerOnlyHtml = showContentSearch
        ? `<div class="ide-search-band" data-ide-search-band="1">${buildSearchBandHtml({
            query: q,
            contentHits: [],
            showHeader: true,
            variant: 'ide'
          })}</div>`
        : '';
      treeEl.innerHTML = `<div class="ide-tree-empty">${emptyTxt}</div>${footerOnlyHtml}`;
      S.reconcileIdeMicroTip();
      return;
    }

    if (!q && S.prefs.sidebarFilter !== 'archived' && groups.length > 0) {
      const smartFoldScope = S.prefs.sidebarFilter !== 'archived';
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
            : S.isSessionGroupCollapsed(g.id, gItems.length === 0 ? true : Boolean(g.collapsed));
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
          forceExpand: S.prefs.sidebarFilter !== 'all' || draftsFilterOn || smartFoldActive,
          freezeOrder: Boolean(idePointerInsideTree || ideMenuPinFreeze || activeIdeRename)
        });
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
      const ungrouped = applyFrozenIdeOrder(
        'ungrouped',
        filtered.filter((r) => !r.group || !groupIds.has(r.group)),
        false
      );
      if (ungrouped.length > 0) {
        const manualUgCollapsed =
          S.prefs.sidebarFilter !== 'all' ? false : S.isSessionGroupCollapsed('ungrouped', false);
        const ugCollapsed = resolveSmartFoldCollapsed('ungrouped', manualUgCollapsed, ungrouped, {
          smartFoldScope,
          excluded: draftsFilterOn,
          allowHoverFreeze: true,
          qActive: false
        });
        // Matches the archive-closed handler in js/app.js, drafted chats and active families left out.
        const archivableIds = filterArchivableUngroupedRows(ungrouped);
        const archivableCount = archivableIds.length;
        const orgUg = organizeSectionRowsOneLevel(ungrouped, {
          forceExpand: S.prefs.sidebarFilter !== 'all' || draftsFilterOn || smartFoldActive,
          freezeOrder: Boolean(idePointerInsideTree || ideMenuPinFreeze || activeIdeRename)
        });
        groupSpecs.push({
          key: 'ungrouped',
          name: 'Ungrouped',
          collapsed: ugCollapsed,
          items: ungrouped,
          displayItems: orgUg.rows,
          metaById: orgUg.metaById,
          alwaysShowActions: false,
          actionsHtml:
            archivableCount > 0
              ? `<button type="button" class="ide-group-act-btn" data-group-act="archive-closed" data-archive-ids="${S.esc(archivableIds.join(','))}" data-micro-tip="Archive ${archivableCount} closed idle sessions" aria-label="Archive closed sessions">${S.UI_ICONS.archive}</button>`
              : ''
        });
      }
      if (S.prefs.sidebarFilter === 'all' && !smartFoldActive && archivedRows.length > 0) {
        const arcSorted = applyFrozenIdeOrder('archived', sortRowsChrono(archivedRows), false);
        const arcCollapsed = S.isSessionGroupCollapsed('archived', true);
        groupSpecs.push({
          key: 'archived',
          name: 'Archived sessions',
          collapsed: arcCollapsed,
          items: arcSorted,
          alwaysShowActions: false,
          actionsHtml: `<button type="button" class="ide-group-act-btn" data-group-act="unarchive-all" data-micro-tip="Restore all archived sessions" aria-label="Unarchive all sessions">${S.UI_ICONS.restore}</button>`
        });
      }
      reconcileIdeTreeDOM(treeEl, groupSpecs, null, curSelected);
      S.reconcileIdeMicroTip();
      return;
    }

    const flatList = applyFrozenIdeOrder('__flat__', filtered.slice(0, 120), Boolean(q));
    const orgFlat = organizeSectionRowsOneLevel(flatList, {
      forceExpand: Boolean(q) || S.prefs.sidebarFilter !== 'all' || draftsFilterOn,
      freezeOrder: Boolean((idePointerInsideTree || ideMenuPinFreeze || activeIdeRename) && !q)
    });
    reconcileIdeTreeDOM(treeEl, null, orgFlat.rows, curSelected, orgFlat.metaById);
    if (showContentSearch) {
      let searchBandEl = treeEl.querySelector(':scope > .ide-search-band[data-ide-search-band]');
      if (!searchBandEl) {
        searchBandEl = document.createElement('div');
        searchBandEl.className = 'ide-search-band';
        searchBandEl.dataset.ideSearchBand = '1';
        treeEl.appendChild(searchBandEl);
      }
      searchBandEl.innerHTML = buildSearchBandHtml({
        query: q,
        contentHits,
        showHeader: true,
        variant: 'ide'
      });
    }
    S.reconcileIdeMicroTip();
    });
  }

  function isNewSessionMode() {
    return Boolean(
      S.prefs.selectedThreadId === '__new__' ||
        S.prefs.composerMode === 'new-antigravity' ||
        S.prefs.composerMode === 'new-claude'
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
      pendingNewSessionBind &&
      pendingNewSessionBind.draftThreadId === curTid &&
      pendingNewSessionBind.groupId
    ) {
      return validateGroup(pendingNewSessionBind.groupId);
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
    // A new draft replaces the box: a phase handoff still on its way belongs to the draft it was started for (v156).
    S.notePhaseHandoffDraftReplaced?.();
    if (!opts.preserveOpusRoute) {
      S.activeOpusRouteWorkload = '';
      S.newDraftModelOverride = null;
    }
    S.clearPinnedNav();
    S.recentResumeUntil = 0;
    if ('caches' in window) {
      caches
        .open(S.NAV_HANDOFF_CACHE)
        .then((c) => c.delete(S.LAST_PUSH_NAV_CACHE_URL))
        .catch(() => {});
    }
    const prov = provider === 'claude' ? 'claude' : 'antigravity';
    const hasGroups = Array.isArray(S.appState?.groups);
    const validGroupIds = hasGroups
      ? new Set(S.appState.groups.map((g) => g?.id).filter(Boolean))
      : null;
    const validateExplicitGroup = (gid) => {
      const clean = String(gid || '').trim();
      if (!clean || clean === 'ungrouped') return '';
      return validGroupIds ? (validGroupIds.has(clean) ? clean : '') : clean;
    };
    const nextParentId = opts.parentId ? getEffectiveParentIdOrSelf(opts.parentId) : '';
    const parentRow = nextParentId
      ? (S.appState?.rows || []).find((r) => r && r.id === nextParentId) || null
      : null;
    const nextGroupId =
      opts.groupId !== undefined
        ? validateExplicitGroup(opts.groupId)
        : nextParentId && parentRow?.group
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
    S.prefs.composerMode = prov === 'claude' ? 'new-claude' : 'new-antigravity';
    S.prefs.selectedThreadId = '__new__';
    S.prefs.newSessionGroupId = nextGroupId;
    S.prefs.newSessionParentId = nextParentId;
    if (nextGroupId) {
      if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
        S.prefs.collapsedSessionGroups = {};
      }
      S.prefs.collapsedSessionGroups[nextGroupId] = false;
    }
    if (nextParentId) {
      if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
        S.prefs.collapsedParentSessions = {};
      }
      S.prefs.collapsedParentSessions[nextParentId] = false;
    }
    if (opts.repoPrefix !== undefined) {
      S.prefs.composerRepoPrefix = opts.repoPrefix;
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.switchTab('chat');
    S.updateComposerModePills();
    S.renderChatView(true);
    if (opts.prefillPrompt) {
      const inpEl = S.$('composer-input');
      if (inpEl && opts.replacePrefill !== false) inpEl.value = '';
      const prefilled = S.insertComposerPrefill?.(opts.prefillPrompt);
      prefilled?.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (nextGroupId || nextParentId) renderIdeSidebar();
    setTimeout(() => S.$('composer-input')?.focus(), 30);
  }

  function exitNewSessionModeToReply(explicitThreadId = '', opts = {}) {
    S.activeOpusRouteWorkload = '';
    S.newDraftModelOverride = null;
    syncClosedEditorTabIds();
    const allowResurrectClosed = opts.allowResurrectClosed !== false;
    const rows = (S.appState?.rows || []).filter((r) => r && r.id && !r.draft && !r.archived);
    const isUsableReplyTarget = (id, respectClosed = true) => {
      const clean = String(id || '').trim();
      if (!clean || clean === '__new__') return false;
      if (respectClosed && closedEditorTabIds.has(clean)) return false;
      if (rows.some((x) => x.id === clean)) return true;
      return Boolean(
        S.threadsCache[clean] &&
          !(S.appState?.rows || []).some((x) => x && x.id === clean && x.archived)
      );
    };
    const openTabsRev = Array.isArray(S.prefs.openEditorTabs) ? [...S.prefs.openEditorTabs].reverse() : [];
    const candidateId =
      (explicitThreadId && isUsableReplyTarget(explicitThreadId, false) ? explicitThreadId : '') ||
      (isUsableReplyTarget(S.prefs.lastReplyThreadId, true) ? S.prefs.lastReplyThreadId : '') ||
      openTabsRev.find((id) => isUsableReplyTarget(id, true)) ||
      (
        rows.find((r) => !closedEditorTabIds.has(r.id) && r.active) ||
        rows.find((r) => !closedEditorTabIds.has(r.id) && r.open) ||
        rows.find((r) => !closedEditorTabIds.has(r.id))
      )?.id ||
      (allowResurrectClosed ? rows[0]?.id || '' : '');

    if (!candidateId) {
      S.prefs.composerMode = S.hasSignedInProviderRemote('antigravity') ? 'new-antigravity' : 'new-claude';
      S.prefs.selectedThreadId = '__new__';
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.updateComposerModePills();
      S.renderChatView(true);
      return;
    }

    ensureEditorTabOpen(candidateId);
    S.prefs.composerMode = 'reply';
    S.prefs.selectedThreadId = candidateId;
    S.prefs.lastReplyThreadId = candidateId;
    S.prefs.newSessionGroupId = '';
    S.prefs.newSessionParentId = '';
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.updateComposerModePills();
    S.renderChatView(true);
    S.fetchThreadDetail(candidateId);
  }

  function bindDraftThreadToRealSession(draftId, realId, provider = 'antigravity') {
    const cleanReal = String(realId || '').trim();
    if (!cleanReal) return false;
    const draftThread = draftId ? S.threadsCache[draftId] : null;
    if (draftThread && Array.isArray(draftThread.messages)) {
      if (!S.threadsCache[cleanReal]) {
        S.threadsCache[cleanReal] = {
          id: cleanReal,
          provider,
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
        if (idx >= 0) {
          S.prefs.openEditorTabs[idx] = cleanReal;
          S.prefs.openEditorTabs = Array.from(new Set(S.prefs.openEditorTabs));
        }
      }
    }
    ensureEditorTabOpen(cleanReal);
    if (
      !S.prefs.selectedThreadId ||
      S.prefs.selectedThreadId === draftId ||
      S.prefs.selectedThreadId === '__new__' ||
      S.prefs.selectedThreadId === '__home__'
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
      if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
        S.prefs.collapsedParentSessions = {};
      }
      S.prefs.collapsedParentSessions[boundParentId] = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    if (pendingNewSessionBind && (!draftId || pendingNewSessionBind.draftThreadId === draftId)) {
      pendingNewSessionBind = null;
    }
    S.persistCache();
    S.renderAll();
    S.fetchThreadDetail(cleanReal, provider).catch(() => {});
    return true;
  }

  function reconcilePendingNewSessionBind(stateObj, queueObj = null) {
    if (!pendingNewSessionBind) return;
    if (Date.now() - pendingNewSessionBind.createdAt > 90000) {
      pendingNewSessionBind = null;
      return;
    }
    const wantProv = pendingNewSessionBind.provider || 'antigravity';
    const rows = Array.isArray(stateObj?.rows) ? stateObj.rows : [];

    // 1. Authoritative bind from Cloud Relay command execution result
    if (queueObj && queueObj.results && typeof queueObj.results === 'object') {
      const cmdId = pendingNewSessionBind.cmdId || '';
      const resEntry = cmdId ? queueObj.results[cmdId] : null;
      const resolvedId = S.cleanTargetThreadId(
        resEntry?.id ||
          resEntry?.result?.id ||
          resEntry?.result?.sessionId ||
          resEntry?.result?.opened?.id ||
          ''
      );
      if (resolvedId) {
        const matchedRow = rows.find((r) => r && r.id === resolvedId);
        if (matchedRow && pendingNewSessionBind.groupId) {
          matchedRow.group = pendingNewSessionBind.groupId;
          noteRowOverride(matchedRow.id, { group: pendingNewSessionBind.groupId });
        }
        if (matchedRow && pendingNewSessionBind.parentId && pendingNewSessionBind.parentId !== matchedRow.id) {
          const pUpd = Date.now();
          matchedRow.parentId = pendingNewSessionBind.parentId;
          matchedRow.parentUpdatedAt = pUpd;
          noteRowOverride(matchedRow.id, { parentId: pendingNewSessionBind.parentId, parentUpdatedAt: pUpd });
        }
        bindDraftThreadToRealSession(
          pendingNewSessionBind.draftThreadId,
          resolvedId,
          wantProv
        );
        return;
      }
    }

    // 2. Fallback: match a genuinely brand-new row whose timestamp is recent (never bind to older sessions missing from a stale cache)
    const known = pendingNewSessionBind.knownIds || new Set();
    const wantDev = pendingNewSessionBind.targetDeviceId || '';
    const minRowAt = (pendingNewSessionBind.createdAt || Date.now()) - 15000;
    const freshRow = rows.find(
      (r) =>
        r &&
        r.id &&
        !r.draft &&
        (r.provider === 'claude' ? 'claude' : 'antigravity') === wantProv &&
        (!wantDev || !r.deviceId || r.deviceId === wantDev) &&
        !known.has(r.id) &&
        Number(r.at || 0) >= minRowAt
    );
    if (freshRow) {
      if (pendingNewSessionBind.groupId) {
        freshRow.group = pendingNewSessionBind.groupId;
        noteRowOverride(freshRow.id, { group: pendingNewSessionBind.groupId });
      }
      if (pendingNewSessionBind.parentId && pendingNewSessionBind.parentId !== freshRow.id) {
        const pUpd = Date.now();
        freshRow.parentId = pendingNewSessionBind.parentId;
        freshRow.parentUpdatedAt = pUpd;
        noteRowOverride(freshRow.id, { parentId: pendingNewSessionBind.parentId, parentUpdatedAt: pUpd });
      }
      bindDraftThreadToRealSession(
        pendingNewSessionBind.draftThreadId,
        freshRow.id,
        wantProv
      );
    }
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
    if (curRowObj?.archived) {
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
      const openCandidates = rows.filter((r) => !closedEditorTabIds.has(r.id) && (r.active || r.open));
      const openOrRecent =
        existingTabRow ||
        openCandidates.find((r) => r.active) ||
        openCandidates.find((r) => r.open) ||
        (smartFoldOn ? null : rows.find((r) => r.active) || rows.find((r) => r.open) || rows[0]);
      if (openOrRecent) {
        S.prefs.selectedThreadId = openOrRecent.id;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      } else if (smartFoldOn && rows.length > 0) {
        S.prefs.composerMode = S.hasSignedInProviderRemote('antigravity')
          ? 'new-antigravity'
          : 'new-claude';
        S.prefs.selectedThreadId = '__new__';
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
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
    S.showToast(val ? 'Pinned chat' : 'Unpinned chat');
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
        if (String(r.title || '').trim() !== rec.title) {
          r.title = rec.title;
          settled = false;
        }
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
        .filter((id) => id && id !== 'ungrouped' && id !== 'archived');
    } else if (groupActEl?.closest?.('#view-sessions')) {
      visibleGroupIds = Array.from(
        document.querySelectorAll('#view-sessions .session-group-block[data-session-group]')
      )
        .map((el) => el.dataset.sessionGroup)
        .filter((id) => id && id !== 'ungrouped' && id !== 'archived');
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
      grpBtn.dataset.groupId === 'ungrouped' ||
      grpBtn.dataset.groupId === 'archived'
    ) {
      return false;
    }
    e.preventDefault();
    const gid = grpBtn.dataset.groupId;
    const visibleGroupIds = Array.from(sideTree.querySelectorAll('.ide-tree-group[data-ide-group]'))
      .map((el) => el.dataset.ideGroup)
      .filter((id) => id && id !== 'ungrouped' && id !== 'archived');
    await reorderSessionGroup(gid, {
      direction: e.key === 'ArrowUp' ? 'up' : 'down',
      visibleGroupIds,
      restoreFocus: true
    });
    return true;
  }

  function attachGroupReorderDnd(treeEl) {
    if (!treeEl || treeEl.dataset.groupDndAttached) return;
    treeEl.dataset.groupDndAttached = '1';
    let draggedGroupId = '';
    let draggedSessionId = '';
    const clearDragState = () => {
      treeEl
        .querySelectorAll('.ide-tree-group-hdr.is-dragging, .ide-tree-group-hdr.drag-over-before, .ide-tree-group-hdr.drag-over-after, .ide-tree-group-hdr.drag-over-parent, .ide-tree-row.is-dragging, .ide-tree-row.drag-over-parent')
        .forEach((el) => el.classList.remove('is-dragging', 'drag-over-before', 'drag-over-after', 'drag-over-parent'));
    };
    treeEl.addEventListener('dragstart', (e) => {
      if (S.isPinLocked() || activeIdeRename) return;
      const hdr = e.target.closest?.('.ide-tree-group-hdr[draggable="true"]');
      if (hdr) {
        if (e.target.closest?.('.ide-group-act-btn, input, textarea, [contenteditable="true"]')) {
          e.preventDefault();
          return;
        }
        const grp = hdr.closest?.('.ide-tree-group[data-ide-group]');
        const gid = grp?.dataset?.ideGroup || '';
        if (!gid || gid === 'ungrouped' || gid === 'archived') return;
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
        if (targetRow && targetSid && targetSid !== draggedSessionId && targetRowObj && !targetRowObj.archived && !targetSid.startsWith('draft-')) {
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
      if (!hdr || !targetId || targetId === 'ungrouped' || targetId === 'archived' || targetId === draggedGroupId) return;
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
        if (targetRow && targetSid && targetSid !== srcSid) {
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
      if (!hdr || !targetId || targetId === 'ungrouped' || targetId === 'archived' || targetId === srcId) return;
      e.preventDefault();
      const rect = hdr.getBoundingClientRect();
      const position = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      await reorderSessionGroup(srcId, { targetGroup: targetId, position });
    });
    treeEl.addEventListener('dragend', () => {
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
      (S.isSessionActivelyRunning(b?.id) ? 1 : 0) - (S.isSessionActivelyRunning(a?.id) ? 1 : 0) ||
      getRowLastWorkedMs(b) - getRowLastWorkedMs(a) ||
      String(a?.id || a?.key || '').localeCompare(String(b?.id || b?.key || ''))
    );
  }

  function rankSearchMatchesWithPinnedFirst(rawFiltered, q, weightFn) {
    const rankPart = (list) => {
      if (!list.length) return [];
      const exact = list.filter((r) => String(r.title || '').toLowerCase() === q);
      const rest = list.filter((r) => String(r.title || '').toLowerCase() !== q);
      return exact.concat(S.rankByFreq(rest, 'threads', (r) => r.id, weightFn));
    };
    return rankPart(rawFiltered.filter((r) => S.isRowPinned(r))).concat(
      rankPart(rawFiltered.filter((r) => !S.isRowPinned(r)))
    );
  }

  Object.assign(S, {
    alignLinkedChildrenGroup,
    applyPendingLocalOverrides,
    archivePlanWithChildren,
    attachGroupReorderDnd,
    closeLinkParentModal,
    compareChronoRowsPinnedStable,
    rankSearchMatchesWithPinnedFirst,
    computeNextGroupOrder,
    applyStoppedSessionOverrides,
    beginIdeInlineRename,
    bindDraftThreadToRealSession,
    buildSearchBandHtml,
    closeAccountDetailsModal,
    closeAddAccountTray,
    clearSmartFoldOverrides,
    closeEditorTab,
    closeIdeContextMenu,
    closeOtherEditorTabs,
    closeReadEditorTabs,
    ensureEditorTabOpen,
    ensureSelectedThread,
    enterNewSessionMode,
    exitNewSessionModeToReply,
    filterArchivableUngroupedRows,
    finishIdeInlineRename,
    flushDeferredIdeTreeOrder,
    formatReleaseLeftOutWait,
    formatReleaseWakeBadge,
    formatReleaseWaitHold,
    renderReleaseHoldCaptionsHtml,
    formatSearchOfflineNote,
    formatSearchSnippetHtml,
    getEffectiveParentId,
    getEffectiveParentIdOrSelf,
    getFilteredTranscriptHits,
    getLinkedChildrenForParent,
    getOpenEditorTabSpecs: () => (Array.isArray(S._lastEditorTabSpecs) ? S._lastEditorTabSpecs : []),
    getRowLastWorkedMs,
    getRawSessionReleaseMark,
    getSessionReleaseMark,
    getSessionLimitMark,
    renderLimitPillHtml,
    resumeLimitWaitNow,
    handleSubSessionClick,
    handleSubSessionSessAct,
    isParentSubSessionsCollapsed,
    isRowOpenInSmartFold,
    isSessionCreatedGroup,
    isLeftBehindDraft,
    toggleSidebarDraftsFilter,
    renderReleasePillHtml,
    renderReleaseBadgeHtml,
    countCollapsedGroupNeedsInput,
    countCollapsedGroupUnread,
    countCollapsedGroupWorking,
    handleGroupMoveAct,
    handleSidebarGroupMoveKeydown,
    isNewSessionMode,
    isRowActivelyWorkedOn,
    isRowNeedsInputInGroup,
    isRowUnreadInGroup,
    isSessionOpenTab,
    isSmartFoldEnabled,
    noteGroupOrderOverride,
    recordCreatedGroupOrder,
    recordDeletedGroupOrder,
    noteGroupOverride,
    noteRowOverride,
    openAccountContextMenu,
    openAccountDetailsModal,
    openAddAccountTray,
    openEditorTabContextMenu,
    openGroupContextMenu,
    openLinkParentModal,
    openNewLinkedSession,
    openSessionContextMenu,
    organizeSectionRowsOneLevel,
    pendingRowOverrides,
    reconcilePendingNewSessionBind,
    removeEditorTabIds,
    renderAddAccountTrayHtml,
    renderCollapsedGroupDraftBadgeHtml,
    renderCollapsedGroupInputBadgeHtml,
    renderCollapsedGroupPinBadgeHtml,
    renderCollapsedGroupUnreadBadgeHtml,
    renderCollapsedGroupWorkingBadgeHtml,
    renderIdeHostHealthCards,
    renderIdePendingLoginBanner,
    renderIdeSidebar,
    renderLinkParentModalList,
    reorderSessionGroup,
    resolveCurrentActiveSessionGroupId,
    resolveLiveAccountHostForAdd,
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
    getLinkParentModalSessionId: () => linkParentModalSessionId
  });
  Object.defineProperties(S, {
    activeIdeRename: { get: () => activeIdeRename, set: (v) => { activeIdeRename = v; }, enumerable: true, configurable: true },
    activeInlineAcctEdit: { get: () => activeInlineAcctEdit, set: (v) => { activeInlineAcctEdit = v; }, enumerable: true, configurable: true },
    addAccountTrayState: { get: () => addAccountTrayState, set: (v) => { addAccountTrayState = v; }, enumerable: true, configurable: true },
    ideMenuPinFreeze: { get: () => ideMenuPinFreeze, set: (v) => { ideMenuPinFreeze = v; }, enumerable: true, configurable: true },
    idePointerInsideTree: { get: () => idePointerInsideTree, set: (v) => { idePointerInsideTree = v; }, enumerable: true, configurable: true },
    pendingNewSessionBind: { get: () => pendingNewSessionBind, set: (v) => { pendingNewSessionBind = v; }, enumerable: true, configurable: true },
    pendingSmartFold: { get: () => pendingSmartFold, set: (v) => { pendingSmartFold = v; }, enumerable: true, configurable: true }
  });

  });
})();
