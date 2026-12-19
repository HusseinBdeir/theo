(() => {
  'use strict';

  window.__theoRegisterModule('chat', (S) => {
  const splitPaneStates = {
    left: {
      side: 'left',
      lastRenderedThreadId: '',
      lastRenderedMsgCount: 0,
      hasUnseenOffscreenStream: false,
      scrollRafId: 0,
      copyTurns: new Map(),
      copyPrompts: new Map(),
      editTurns: new Map(),
      groupingStarts: new Map()
    },
    right: {
      side: 'right',
      lastRenderedThreadId: '',
      lastRenderedMsgCount: 0,
      hasUnseenOffscreenStream: false,
      scrollRafId: 0,
      copyTurns: new Map(),
      copyPrompts: new Map(),
      editTurns: new Map(),
      groupingStarts: new Map()
    }
  };
  let lastRenderedThreadId = '';
  let lastRenderedMsgCount = 0;
  const stepKindFilterByTurnKey = new Map();
  const copyableTurnTextByKey = new Map();
  const copyableUserPromptByKey = new Map();
  const editableUserTurnByKey = new Map();
  // Grouping buttons, rebuilt by every chat render: button key -> { sourceId, provider, session }.
  const groupingStartByKey = new Map();
  const directSinglePaneActionMaps = {
    copyTurns: copyableTurnTextByKey,
    copyPrompts: copyableUserPromptByKey,
    editTurns: editableUserTurnByKey,
    groupingStarts: groupingStartByKey
  };
  let splitHostListenersBound = false;
  let lastSyncedSplitActive = null;
  // Last press inside a split pane's stream (Phase 7 Unit 2, folded Idea #1): focus it gives is not a pane switch.
  const SPLIT_STREAM_PRESS_FOCUS_HOLD_MS = 400;
  const splitStreamPress = { at: 0, side: '' };
  const inFlightEditThreadIds = new Set();
  let activeUserTurnEdit = null;
  const wrappedCodeBlockKeys = new Set();
  const mermaidSourceViewKeys = new Set();
  let mermaidRenderSeq = 0;
  let activeMermaidLightboxCleanup = null;
  let activeMermaidTriggerEl = null;
  const openStepsCardKeys = new Set();
  const closedStepsCardKeys = new Set();
  const resolvedPlanArtifactKeys = new Set();
  const copyButtonResetTimers = new WeakMap();
  const CHAT_JUMP_BOTTOM_THRESHOLD_PX = 120;
  let hasUnseenOffscreenStream = false;
  let chatScrollRafId = 0;
  let voiceRecInstance = null;
  let voiceDrainingRec = null;
  let voiceRecSeq = 0;
  let voiceBoundThreadId = '';
  let voiceBasePrefix = '';
  let voiceBaseSuffix = '';
  let voiceLastWritten = '';
  let voiceProgrammaticInput = false;
  const localQueuedFollowUpsBySession = new Map();
  let voiceMediaRecorder = null;
  let voiceMediaStream = null;
  let voiceMediaChunks = [];
  let voiceMediaMime = 'audio/webm';
  let voiceMediaTimerId = 0;
  let voiceMediaSeq = 0;
  let voiceTranscribing = false;
  const COPY_TURN_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="7.5" height="8" rx="1.4"/><path d="M3.5 10.5H3A1.2 1.2 0 0 1 1.8 9.3V3.2A1.2 1.2 0 0 1 3 2h5.8A1.2 1.2 0 0 1 10 3.2v.6"/></svg>';
  const CHECK_TURN_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
  const REUSE_TURN_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.8 2.7l2.5 2.5-7.3 7.3-2.9.6.6-2.9z"/><path d="M9.4 4.1l2.5 2.5"/></svg>';
  const EDIT_TURN_SVG = '<svg class="ui-ico" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 4L2.5 7l3 3"/><path d="M3 7h6.5a3.5 3.5 0 1 1 0 7H7.5"/></svg>';
  const WRAP_CODE_SVG = '<svg class="ui-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M2.5 8h8.5a2.2 2.2 0 1 1 0 4.4H8.2"/><path d="M9.8 10.8L8 12.4l1.8 1.6"/><path d="M2.5 12.4h3.2"/></svg>';
  const EXPAND_MERMAID_SVG = '<svg class="ui-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5L9.5 6.5M2.5 13.5l4-4"/></svg>';
  const CHAT_FIND_PREV_SVG = '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>';
  const CHAT_FIND_NEXT_SVG = '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
  const CHAT_FIND_CLOSE_SVG = '<svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  const STEP_DONE_SVG = '<svg class="ui-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.5l3.1 3.1L12.8 4.8"/></svg>';
  const STEP_FAIL_SVG = '<svg class="ui-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
  const STEP_SKIP_SVG = '<svg class="ui-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4 8h8"/></svg>';
  const STEP_PENDING_SVG = '<svg class="ui-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="8" cy="8" r="4.5"/></svg>';
  const PLAN_PROCEED_SVG = '<svg class="ui-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';
  const PLAN_REVISE_SVG = '<svg class="ui-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13l.6-2.6 7-7a1.2 1.2 0 0 1 1.7 0l.3.3a1.2 1.2 0 0 1 0 1.7l-7 7z"/></svg>';

  function parseTurnTimestampMs(rawTs) {
    if (rawTs == null || rawTs === '') return 0;
    let ms = NaN;
    if (typeof rawTs === 'number') {
      ms = rawTs > 1e11 ? rawTs : rawTs * 1000;
    } else {
      const trimmed = String(rawTs).trim();
      if (!trimmed) return 0;
      if (/^\d{10,15}$/.test(trimmed)) {
        const n = Number(trimmed);
        ms = n > 1e11 ? n : n * 1000;
      } else {
        ms = Date.parse(trimmed);
      }
    }
    return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
  }

  function formatTurnTimestamp(rawTs) {
    const ms = parseTurnTimestampMs(rawTs);
    return ms > 0 ? S.timeAgo(ms) : '';
  }

  function getSplitPaneState(side = 'left') {
    return side === 'right' ? splitPaneStates.right : splitPaneStates.left;
  }

  function clearPaneActionMaps(paneState) {
    paneState.copyTurns.clear();
    paneState.copyPrompts.clear();
    paneState.editTurns.clear();
    paneState.groupingStarts.clear();
  }

  function syncUnionTurnMaps() {
    const activeOrder = isSplitViewLayoutActive()
      ? [splitPaneStates.left, splitPaneStates.right]
      : [splitPaneStates.left];
    copyableTurnTextByKey.clear();
    copyableUserPromptByKey.clear();
    editableUserTurnByKey.clear();
    groupingStartByKey.clear();
    for (const ps of activeOrder) {
      for (const [k, v] of ps.copyTurns) copyableTurnTextByKey.set(k, v);
      for (const [k, v] of ps.copyPrompts) copyableUserPromptByKey.set(k, v);
      for (const [k, v] of ps.editTurns) editableUserTurnByKey.set(k, v);
      for (const [k, v] of ps.groupingStarts) groupingStartByKey.set(k, v);
    }
  }

  function paneSideForTarget(target) {
    const el = target && typeof target.closest === 'function' ? target.closest('[data-split-pane]') : null;
    if (el && el.dataset.splitPane === 'right') return 'right';
    return 'left';
  }

  function isSplitViewportWideEnough() {
    return typeof window === 'undefined' || window.innerWidth >= 769;
  }

  function isSplitViewLayoutActive() {
    return Boolean(S.prefs?.splitViewOpen && !S.isInboxActive?.() && isSplitViewportWideEnough());
  }

  function getFocusedSplitPaneSide() {
    if (!S.prefs?.splitViewOpen) return 'left';
    return S.prefs.splitFocusedPane === 'right' ? 'right' : 'left';
  }

  function currentActiveThreadToken() {
    return S.isNewSessionMode?.() ? '__new__' : String(S.prefs?.selectedThreadId || '__home__').trim() || '__home__';
  }

  function getSplitPaneThreadId(side = 'left') {
    if (!S.prefs?.splitViewOpen) {
      return side === 'left' ? currentActiveThreadToken() : '';
    }
    return side === 'right'
      ? String(S.prefs.splitRightThreadId || '').trim()
      : String(S.prefs.splitLeftThreadId || '').trim();
  }

  function isThreadVisibleInChat(tid) {
    const clean = String(tid || '').trim();
    if (!clean) return false;
    if (S.prefs?.selectedThreadId === clean) return true;
    if (!isSplitViewLayoutActive()) return false;
    return S.prefs.splitLeftThreadId === clean || S.prefs.splitRightThreadId === clean;
  }

  function getChatStreamContainersForThread(tid) {
    const clean = String(tid || '').trim();
    const out = [];
    if (!clean) return out;
    const leftEl = S.$('chat-stream');
    if (isSplitViewLayoutActive()) {
      if (leftEl && getSplitPaneThreadId('left') === clean) {
        out.push({ pane: 'left', streamEl: leftEl });
      }
      const rightEl = S.$('chat-split-stream');
      if (rightEl && getSplitPaneThreadId('right') === clean) {
        out.push({ pane: 'right', streamEl: rightEl });
      }
    } else if (leftEl && S.prefs?.selectedThreadId === clean && !S.isNewSessionMode?.()) {
      out.push({ pane: 'left', streamEl: leftEl });
    }
    return out;
  }

  function getFocusedChatStreamEl() {
    if (isSplitViewLayoutActive() && getFocusedSplitPaneSide() === 'right') {
      return S.$('chat-split-stream') || S.$('chat-stream');
    }
    return S.$('chat-stream');
  }

  function refreshVisibleTurnTimestamps() {
    if (S.prefs.activeTab !== 'chat') return;
    const streams = [S.$('chat-stream'), isSplitViewLayoutActive() ? S.$('chat-split-stream') : null].filter(Boolean);
    for (const streamEl of streams) {
      streamEl.querySelectorAll('.turn-foot-time[data-turn-ts]').forEach((el) => {
        const ms = Number(el.getAttribute('data-turn-ts') || 0);
        if (ms > 0) {
          const nextLbl = S.timeAgo(ms);
          if (el.textContent !== nextLbl) el.textContent = nextLbl;
        }
      });
    }
  }

  function getChatStreamDistFromBottom(streamEl) {
    if (!streamEl) return 0;
    return Math.max(0, streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight);
  }

  function syncChatJumpToBottomUi(pane = 'left') {
    const side = pane === 'right' ? 'right' : 'left';
    const isRight = side === 'right';
    const btn = S.$(isRight ? 'btn-split-jump-bottom' : 'btn-chat-jump-bottom');
    const dot = S.$(isRight ? 'split-jump-live-dot' : 'chat-jump-live-dot');
    const lbl = S.$(isRight ? 'split-jump-label' : 'chat-jump-label');
    const streamEl = S.$(isRight ? 'chat-split-stream' : 'chat-stream');
    const ps = getSplitPaneState(side);
    if (!btn || !streamEl) return;
    const paneTid = getSplitPaneThreadId(side);
    const hiddenByMode = isRight
      ? !isSplitViewLayoutActive() || paneTid === '__new__' || S.prefs.activeTab !== 'chat'
      : (isSplitViewLayoutActive() ? paneTid === '__new__' : S.isNewSessionMode()) || S.prefs.activeTab !== 'chat';
    if (hiddenByMode) {
      ps.hasUnseenOffscreenStream = false;
      if (!isRight) hasUnseenOffscreenStream = false;
      btn.hidden = true;
      btn.classList.remove('has-unseen-stream', 'is-live-pill');
      if (dot) dot.hidden = true;
      if (lbl) lbl.hidden = true;
      S.reconcileIdeMicroTip?.();
      return;
    }
    const dist = getChatStreamDistFromBottom(streamEl);
    if (dist <= CHAT_JUMP_BOTTOM_THRESHOLD_PX) {
      ps.hasUnseenOffscreenStream = false;
      if (!isRight) hasUnseenOffscreenStream = false;
      btn.hidden = true;
      btn.classList.remove('has-unseen-stream', 'is-live-pill');
      if (dot) dot.hidden = true;
      if (lbl) lbl.hidden = true;
      S.reconcileIdeMicroTip?.();
      return;
    }
    const unseen = Boolean(ps.hasUnseenOffscreenStream);
    btn.hidden = false;
    btn.classList.toggle('has-unseen-stream', unseen);
    btn.classList.toggle('is-live-pill', unseen);
    if (dot) dot.hidden = !unseen;
    if (lbl) lbl.hidden = !unseen;
    btn.setAttribute(
      'data-micro-tip',
      unseen ? 'New streaming output below' : 'Jump to bottom'
    );
    btn.setAttribute(
      'aria-label',
      unseen ? 'Jump to latest (new streaming output)' : 'Jump to bottom'
    );
  }

  function markOffscreenStreamActivity(activeBool, pane = 'left') {
    const side = pane === 'right' ? 'right' : 'left';
    const ps = getSplitPaneState(side);
    ps.hasUnseenOffscreenStream = Boolean(activeBool);
    if (side === 'left') hasUnseenOffscreenStream = Boolean(activeBool);
    syncChatJumpToBottomUi(side);
  }

  function onChatStreamScroll(pane = 'left') {
    const side = pane === 'right' ? 'right' : 'left';
    const ps = getSplitPaneState(side);
    if (ps.scrollRafId) return;
    ps.scrollRafId = requestAnimationFrame(() => {
      ps.scrollRafId = 0;
      if (side === 'left') chatScrollRafId = 0;
      syncChatJumpToBottomUi(side);
    });
    if (side === 'left') chatScrollRafId = ps.scrollRafId;
  }

  function jumpChatStreamToBottom(pane = 'left') {
    const side = pane === 'right' ? 'right' : 'left';
    const ps = getSplitPaneState(side);
    const streamEl = S.$(side === 'right' ? 'chat-split-stream' : 'chat-stream');
    if (!streamEl) return;
    ps.hasUnseenOffscreenStream = false;
    if (side === 'left') hasUnseenOffscreenStream = false;
    streamEl.scrollTop = streamEl.scrollHeight;
    syncChatJumpToBottomUi(side);
  }

  function unwrapSingleCodeCopyText(raw) {
    if (typeof raw !== 'string' || !raw) return '';
    const trimmed = raw.trim();
    if (!trimmed) return raw;
    const fenceMatch = trimmed.match(/^```[^\r\n`]*\r?\n([\s\S]*?)\r?\n?```$/);
    if (fenceMatch && !/^[ \t]*```/m.test(fenceMatch[1])) {
      return fenceMatch[1];
    }
    const dblMatch = trimmed.match(/^``((?:(?!``)[^\r\n])+)``$/);
    if (dblMatch) {
      const inner = dblMatch[1];
      return inner.length >= 2 && inner.startsWith(' ') && inner.endsWith(' ')
        ? inner.slice(1, -1)
        : inner;
    }
    const singleMatch = trimmed.match(/^`([^`\r\n]+)`$/);
    if (singleMatch) {
      return singleMatch[1];
    }
    return raw;
  }

  async function writeClipboardText(text) {
    const val = String(text ?? '');
    if (!val) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(val);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = val;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  // ---------- Interactive Question & Recommendation Cards (VS Code Parity) ----------
  const questionDrafts = new Map();
  const renderedQuestionsByCardKey = new Map();
  const pendingAnsweredSessions = new Map();
  // Per answered-override record: the last frame it was applied to and what it took off that frame. Kept only while
  // that answer waits for the PC's reply (answersAwaitingPc), then dropped: the record lives on in the ledger, and an
  // old frame held for it would keep a whole app state in memory.
  const lastOverrideFrameByRec = new WeakMap();
  const answersAwaitingPc = new Set();
  let answeredQuestionsLedger = S.loadJson(S.STORAGE_KEYS.ANSWERED_QUESTIONS, {});

  function buildQuestionPromptSignature(questions = []) {
    if (!Array.isArray(questions) || questions.length === 0) return '';
    return questions
      .map((q) => String(q?.question || q?.prompt || '').trim().toLowerCase())
      .filter(Boolean)
      .join('||')
      .slice(0, 320);
  }

  // A request's own id, or '' when the id names only the session. The PC lists a session that waits on a question it
  // holds no request for under stand-in ids (`question-<session>-<step>`, `waiting-<session>…`), and an Antigravity
  // question under the session id itself (theo-hub remote.js and data.js): those stand for the session, not a request,
  // and the PC never applies them to a request of the session.
  function requestIdOf(approvalId, sessionId) {
    const id = String(approvalId || '').trim();
    const sid = String(sessionId || '').trim();
    if (!id || id === sid) return '';
    if (sid && (id.startsWith(`question-${sid}-`) || id === `waiting-${sid}` || id.startsWith(`waiting-${sid}-`))) return '';
    return id;
  }

  // The id an approval is answered under (approvalId), and whether it names a request of its own.
  function approvalRequestId(a) {
    return requestIdOf(a?.approvalId || a?.id, a?.sessionId);
  }

  // Two drawn cards (chat, question panel, Inbox, Pulse) hold the same request when they name the same request id or
  // ask the same questions. A pick or a typed answer is mirrored only between those, never into another request of the
  // same session (two permission prompts from parallel agents, say). A card with no request of its own carries the
  // session id (or a stand-in id) in approvalId, so that id never counts as a match.
  function isSameQuestionRequest(a, b) {
    if (!a || !b || !a.sessionId || a.sessionId !== b.sessionId) return false;
    const aId = requestIdOf(a.approvalId, a.sessionId);
    const bId = requestIdOf(b.approvalId, b.sessionId);
    if (aId && bId) return aId === bId;
    // A card for a request of its own never shares picks or answers with a card that names none, even one asking the
    // same words (red-team R2: a copy of a Bash prompt would pre-pick every Bash request in the session).
    if (aId || bId) return false;
    const aSig = buildQuestionPromptSignature(a.questions);
    return Boolean(aSig) && aSig === buildQuestionPromptSignature(b.questions);
  }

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

  // The questions a request's card draws. A request of its own draws only what it asks, never a question borrowed from
  // the transcript: that would send the transcript question's answer under this request's id. A session-level entry
  // (the PC's stand-in for a question it holds no request for) may still show the transcript's question.
  function questionsForRequest(a, sessionMessages = []) {
    return resolveQuestionsForApproval(a, approvalRequestId(a) ? [] : sessionMessages);
  }

  // The request the PC names for a turn's questions (theo-hub remote.js getThreadDetail `questionsRequestId`): the held
  // request whose question it dressed the last reply in, or whose tool use the reply's own question is. '' when it names
  // none (a PC on an older build, or one that cannot tell): the turn is then matched by its words and command.
  function turnNamedRequestId(turn) {
    return turn && turn.role === 'assistant' ? String(turn.questionsRequestId || '').trim() : '';
  }

  // A turn's questions are a held request's copy, not the reply's own: the PC names that request, or (a PC that names
  // none) a request of the session asks exactly them, command included.
  function isTurnRequestCopy(turn, sessionApprovals) {
    if (!turn || !Array.isArray(turn.questions) || turn.questions.length === 0) return false;
    if (turnNamedRequestId(turn)) return true;
    const sig = requestQuestionsSignature(normalizeFrontendQuestions(turn.questions));
    return Boolean(
      sig &&
        (Array.isArray(sessionApprovals) ? sessionApprovals : []).some(
          (a) => approvalRequestId(a) && requestQuestionsSignature(questionsForRequest(a)) === sig
        )
    );
  }

  // The last turn's question card shows one request at most. A turn that asks its own questions (the transcript's
  // AskUserQuestion, an Antigravity ask) shows the request that asks exactly those questions, or none; a turn without
  // questions of its own draws the session's first request that has some. A reply's question is never bound to a request
  // that asks something else: its answer would go under that request's id (backlog 2026-12-10: a reply's answer could
  // approve a tool request the owner never saw).
  function pickTurnQuestionRequest(messages, sessionApprovals) {
    const reqs = (Array.isArray(sessionApprovals) ? sessionApprovals : []).filter(isQuestionLikeApproval);
    if (!reqs.length) return null;
    const list = Array.isArray(messages) ? messages : [];
    let turn = null;
    for (let i = list.length - 1; i >= 0; i--) {
      if (!isNonSubstantiveUserTurn(list[i])) {
        turn = list[i];
        break;
      }
    }
    const own =
      turn && turn.role === 'assistant' && Array.isArray(turn.questions) && turn.questions.length > 0 ? turn.questions : null;
    // Answered already (the transcript says so): the turn's card no longer takes a request, and the first request
    // with questions of its own is the one waiting.
    if (!own || own.some((q) => Boolean(q?.answered))) {
      return reqs.find((a) => !approvalRequestId(a) || questionsForRequest(a).length > 0) || null;
    }
    // The PC names the request these questions are (theo-hub remote.js getThreadDetail): that request, by its id, or
    // none while this device does not list it (answered here, or not on the list yet). Never a match by words: two
    // prompts can ask the same words and run the same command.
    const named = turnNamedRequestId(turn);
    if (named) return reqs.find((a) => approvalRequestId(a) === named) || null;
    // A PC on an older build dresses the last reply in a waiting request's question with no id: two prompts that ask the
    // same words tell apart only by what they would run, so the match reads the command too, and a match that is not
    // unique binds nothing (red-team R1: the panel showed one command and sent another's id).
    const sig = requestQuestionsSignature(normalizeFrontendQuestions(own));
    const hits = sig ? reqs.filter((a) => requestQuestionsSignature(questionsForRequest(a)) === sig) : [];
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return null;
    // A session-level entry (an Antigravity question, the PC's stand-in for a question it holds no request for)
    // stands for the session's own waiting question, and the PC never applies its id to a request.
    return reqs.find((a) => !approvalRequestId(a)) || null;
  }

  // A request's questions as matched for binding: each question's words, and for a tool's permission what it would run.
  function requestQuestionsSignature(questions = []) {
    if (!Array.isArray(questions) || questions.length === 0) return '';
    return questions
      .map((q) => {
        const words = String(q?.question || q?.prompt || '').replace(/\s+/g, ' ').trim().toLowerCase();
        const code = q?.isToolPermission ? String(q?.codePreview || '').replace(/\s+/g, ' ').trim() : '';
        return code ? `${words}\u0001${code}` : words;
      })
      .filter(Boolean)
      .join('\u0002');
  }

  // A Claude request of the session's own that waits on the PC, for a card that names none: such a card is never sent
  // while one waits. A PC on an older build applies an answer that names only the session to that session's oldest
  // request, so a "Yes" to a reply's question could run a command nobody saw. Stand-in entries and "waiting for a reply"
  // rows are the session itself, not requests. An Antigravity answer by session only ever reaches the engine's own
  // question step (theo-hub store.js answerAntigravityQuestion), so its engine approvals hold nothing back.
  const WAITING_REQUEST_FIRST_TEXT = 'This session is waiting on another request. Answer that one first; this question stays here.';

  function waitingRequestBlockingCard(sessionId, approvalId, fromRequest) {
    const sid = String(sessionId || '').trim();
    if (!sid || fromRequest || requestIdOf(approvalId, sid)) return null;
    return (
      (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).find(
        (a) =>
          a &&
          a.sessionId === sid &&
          a.kind !== 'waiting_session' &&
          approvalRequestId(a) &&
          // A Codex request holds its session's other cards back the same way.
          (/*parity:answer_names_its_request*/ a.provider === 'claude' || /*parity:answer_names_its_request*/ a.provider === 'codex')
      ) || null
    );
  }

  // The id an answer goes out under. A Claude card that names no request goes under a stand-in that no PC build applies
  // to a request (`question-<session>-reply`), never the bare session id: a PC on an older build gives an answer under
  // the session id to the session's oldest request, and one may arrive after this device's last frame.
  function answerWireApprovalId(provider, sessionId, approvalId) {
    const sid = String(sessionId || '').trim();
    const id = String(approvalId || '').trim() || sid;
    // A Codex card that names no request goes out the same way: Codex answers only a request it holds, by its id.
    if ((/*parity:answer_names_its_request*/ provider === 'claude' || /*parity:answer_names_its_request*/ provider === 'codex') && sid && id === sid) {
      return `question-${sid}-reply`;
    }
    return id;
  }

  // Where an answered record is kept while its answer is out: one per request of its own, one for the session itself.
  function answerRecKey(sessionId, approvalId) {
    const reqId = requestIdOf(approvalId, sessionId);
    return reqId ? `${sessionId}\u0001${reqId}` : String(sessionId || '');
  }

  function extractQuestionsStepIndex(questions = [], fallbackStep = null) {
    if (Array.isArray(questions)) {
      for (const q of questions) {
        if (q && q.stepIndex !== undefined && q.stepIndex !== null && Number.isFinite(Number(q.stepIndex))) {
          return Number(q.stepIndex);
        }
      }
    }
    if (fallbackStep !== undefined && fallbackStep !== null && Number.isFinite(Number(fallbackStep))) {
      return Number(fallbackStep);
    }
    return null;
  }

  // A Claude Code dialog relayed by the PC (theo-hub `buildClaudeDialogQuestion`, e.g. "Fable is used up"):
  // it takes only the choices on its card, so it has no typed answer and no Skip; an `answerOnPc` dialog has
  // no buttons at all and is answered on the PC.
  function isDialogQuestionList(questions = []) {
    return Array.isArray(questions) && questions.some((q) => q && q.isDialog);
  }

  function isAnswerOnPcQuestionList(questions = []) {
    return Array.isArray(questions) && questions.some((q) => q && q.answerOnPc);
  }

  function isColdGateTotpQuestion(q) {
    if (!q || typeof q !== 'object') return false;
    if (q.isDialog || q.isToolPermission) return false;
    const hdr = String(q.header || '').trim();
    const qText = String(q.question || q.questionText || '').trim();
    if (/^(?:auth\s*code|totp|2fa|authenticator|verify\s*code)$/i.test(hdr)) return true;
    return /\b6[- ]?digit\b.*\b(?:authenticator|totp|verification|auth|code)\b|\bauthenticator\s+(?:totp\s+)?code\b|\bcold[- ]gate\b/i.test(
      qText
    );
  }

  function normalizePreviewPathForMatch(rawPath) {
    let s = String(rawPath || '').trim();
    if (!s) return '';
    try {
      if (/^file:\/\//i.test(s)) {
        s = decodeURIComponent(s.replace(/^file:\/\/(?:localhost)?/i, ''));
      }
    } catch {}
    s = s.split('#')[0].split('?')[0].replace(/\\/g, '/');
    if (/^\/[a-z]:\//i.test(s)) s = s.slice(1);
    return /^[a-z]:\//i.test(s) ? s.toLowerCase() : s;
  }

  function textAlreadyEmbedsPreviewPath(text, previewPath) {
    const targetNorm = normalizePreviewPathForMatch(previewPath);
    if (!targetNorm || !text) return false;
    const rawStr = String(text);
    const normText = rawStr.replace(/\\/g, '/');
    if (normText.includes(targetNorm) || normText.toLowerCase().includes(targetNorm.toLowerCase())) {
      return true;
    }
    const mdImgRe = /!\[[^\]]*\]\(([^)]+)\)/g;
    let m;
    while ((m = mdImgRe.exec(rawStr)) !== null) {
      if (normalizePreviewPathForMatch(m[1]) === targetNorm) return true;
    }
    return false;
  }

  function formatTotpDisplayValue(raw) {
    const val = String(raw ?? '');
    if (!val.trim()) return '';
    const codeMatch = val.match(/\b(\d{3})[\s-]?(\d{3})\b/);
    const digits = codeMatch ? `${codeMatch[1]}${codeMatch[2]}` : val.replace(/\D+/g, '').slice(0, 6);
    if (!digits) return '';
    if (digits.length > 3) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
    return digits;
  }

  function extractCleanTotpDigits(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed || !/^[\d\s-]+$/.test(trimmed)) return '';
    return trimmed.replace(/\D+/g, '');
  }

  function draftHasColdGateTotpCode(draft, questions = []) {
    if (!draft || !Array.isArray(questions)) return false;
    return questions.some((q, idx) => {
      if (!isColdGateTotpQuestion(q)) return false;
      const sel = draft.selectedByQ?.[idx];
      if (sel && sel.size > 0) return false;
      return /^\d{6}$/.test(extractCleanTotpDigits(draft.writeInByQ?.[idx] || ''));
    });
  }

  function questionSubmitLabel(questions = [], count = 0, short = false, hasTotpCode = false) {
    const list = Array.isArray(questions) ? questions : [];
    if (isDialogQuestionList(list)) return '✓ Confirm';
    if (hasTotpCode) return short ? '✓ Verify Code' : '✓ Verify 6-Digit Code';
    const anyToolPerm = list.some((q) => q && q.isToolPermission);
    const n = count > 0 ? ` (${count})` : '';
    if (short) return `✓ ${anyToolPerm ? 'Allow' : 'Submit'}${n}`;
    return `✓ ${anyToolPerm ? (count > 0 ? `Confirm (${count})` : 'Yes (Allow)') : `Submit Answer${n}`}`;
  }

  // The question panel above the message box says what its button does in plain words, without glyphs or counts.
  function dockSubmitLabel(questions = [], count = 0, hasTotpCode = false) {
    const list = Array.isArray(questions) ? questions : [];
    if (isDialogQuestionList(list)) return 'Confirm';
    if (hasTotpCode) return 'Verify code';
    if (list.some((q) => q && q.isToolPermission)) return count > 0 ? 'Confirm' : 'Allow';
    return list.length > 1 ? 'Submit answers' : 'Submit';
  }

  function questionDraftHasAnswer(draft, qIdx) {
    return Boolean(draft?.selectedByQ?.[qIdx]?.size) || Boolean(String(draft?.writeInByQ?.[qIdx] || '').trim());
  }

  function recordQuestionAnswered({
    sessionId = '',
    approvalId = '',
    turnId = '',
    stepIndex = null,
    questions = [],
    summary = '',
    skipped = false
  } = {}) {
    const cleanSess = String(sessionId || '').trim();
    if (!cleanSess) return;
    const cleanApp = String(approvalId || '').trim();
    const cleanTurn = String(turnId || '').trim();
    const resolvedStep = extractQuestionsStepIndex(questions, stepIndex);
    const sig = buildQuestionPromptSignature(questions);
    const isDialog = isDialogQuestionList(questions);
    const hasDistinctApp = Boolean(cleanApp && cleanApp !== cleanSess);
    const reqId = requestIdOf(cleanApp, cleanSess);
    const now = Date.now();
    const entry = {
      summary: String(summary || '').trim(),
      skipped: Boolean(skipped),
      stepIndex: resolvedStep,
      ...(isDialog ? { isDialog: true } : {}),
      at: now
    };

    if (isDialog && hasDistinctApp) {
      // A Claude Code dialog carries no stepIndex and can repeat the exact same prompt within 24 h:
      // key it strictly by request id (approvalId) rather than text signature, turn, or step.
      answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`] = entry;
    } else {
      // A request of its own is marked by its id (and its words, for the transcript's copy of the same question once the
      // request is gone). The turn and step are the session's: an answer to one request never marks them, so the
      // reply's own question and any other request stay open.
      if (cleanTurn && !reqId) {
        answeredQuestionsLedger[`turn:${cleanSess}:${cleanTurn}`] = entry;
      }
      if (hasDistinctApp) {
        answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`] = entry;
      }
      if (!reqId && resolvedStep !== null && resolvedStep >= 0) {
        answeredQuestionsLedger[`step:${cleanSess}:${resolvedStep}`] = entry;
      }
      if (sig) {
        answeredQuestionsLedger[`sig:${cleanSess}:${sig}`] = entry;
      }
    }
    const sessOverrideEntry = {
      sessionId: cleanSess,
      approvalId: cleanApp,
      stepIndex: resolvedStep ?? 0,
      sig,
      summary: entry.summary,
      skipped: entry.skipped,
      ...(isDialog ? { isDialog: true } : {}),
      at: now
    };
    const recKey = answerRecKey(cleanSess, cleanApp);
    answeredQuestionsLedger[`sess:${recKey}`] = sessOverrideEntry;

    const keys = Object.keys(answeredQuestionsLedger);
    if (keys.length > 260) {
      keys
        .sort((a, b) => Number(answeredQuestionsLedger[a]?.at || 0) - Number(answeredQuestionsLedger[b]?.at || 0))
        .slice(0, keys.length - 220)
        .forEach((k) => delete answeredQuestionsLedger[k]);
    }
    S.saveJson(S.STORAGE_KEYS.ANSWERED_QUESTIONS, answeredQuestionsLedger);

    pendingAnsweredSessions.set(recKey, sessOverrideEntry);

    // Also mark the other drawn cards of the same request (chat, panel, Inbox, Pulse) so they stay in sync; another
    // request of the session, even one asking the same words, stays open.
    const answeredCard = { sessionId: cleanSess, approvalId: cleanApp, questions };
    for (const [k, meta] of renderedQuestionsByCardKey.entries()) {
      if (meta && meta.sessionId === cleanSess) {
        const metaIsDialog = isDialogQuestionList(meta.questions);
        if (isDialog || metaIsDialog) {
          if (hasDistinctApp && meta.approvalId === cleanApp) {
            const d = getQuestionDraft(k);
            d.submitted = true;
            d.submittedSkipped = Boolean(skipped);
            d.submittedSummary = entry.summary;
          }
          continue;
        }
        // An answer for the session itself (a reply's question, a typed message) never marks a request's own card,
        // even one asking the same words: that request still waits on the PC (red-team R1).
        if (!reqId && requestIdOf(meta.approvalId, meta.sessionId)) continue;
        if (isSameQuestionRequest(answeredCard, meta)) {
          const d = getQuestionDraft(k);
          d.submitted = true;
          d.submittedSkipped = Boolean(skipped);
          d.submittedSummary = entry.summary;
        }
      }
    }
  }

  // Takes back what `recordQuestionAnswered` wrote, when the PC refused the answer: the card opens again.
  function forgetQuestionAnswered({ sessionId = '', approvalId = '', turnId = '', stepIndex = null, questions = [] } = {}) {
    const cleanSess = String(sessionId || '').trim();
    if (!cleanSess) return;
    const cleanApp = String(approvalId || '').trim();
    const cleanTurn = String(turnId || '').trim();
    const resolvedStep = extractQuestionsStepIndex(questions, stepIndex);
    const sig = buildQuestionPromptSignature(questions);
    const isDialog = isDialogQuestionList(questions);
    const hasDistinctApp = Boolean(cleanApp && cleanApp !== cleanSess);
    const reqId = requestIdOf(cleanApp, cleanSess);
    const recKey = answerRecKey(cleanSess, cleanApp);
    if (isDialog && hasDistinctApp) {
      delete answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`];
      const sessEntry = answeredQuestionsLedger[`sess:${recKey}`];
      if (sessEntry && sessEntry.approvalId === cleanApp) {
        delete answeredQuestionsLedger[`sess:${recKey}`];
      }
      const pending = pendingAnsweredSessions.get(recKey);
      if (pending && pending.approvalId === cleanApp) {
        pendingAnsweredSessions.delete(recKey);
      }
    } else {
      // The words key is shared by every answer that asked the same words: a refused request's answer takes it back only
      // if it wrote the one there (another request, answered before, keeps its mark).
      const ownAt = reqId ? Number(answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`]?.at || 0) : 0;
      const sigKey = `sig:${cleanSess}:${sig}`;
      const sigIsOwn = !reqId || Number(answeredQuestionsLedger[sigKey]?.at || 0) === ownAt;
      if (cleanTurn && !reqId) delete answeredQuestionsLedger[`turn:${cleanSess}:${cleanTurn}`];
      if (hasDistinctApp) delete answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`];
      if (!reqId && resolvedStep !== null && resolvedStep >= 0) delete answeredQuestionsLedger[`step:${cleanSess}:${resolvedStep}`];
      if (sig && sigIsOwn) delete answeredQuestionsLedger[sigKey];
      const sessEntry = answeredQuestionsLedger[`sess:${recKey}`];
      if (sessEntry && (!cleanApp || sessEntry.approvalId === cleanApp || (sig && sessEntry.sig === sig))) {
        delete answeredQuestionsLedger[`sess:${recKey}`];
      }
      const pending = pendingAnsweredSessions.get(recKey);
      if (pending && (!cleanApp || pending.approvalId === cleanApp || (sig && pending.sig === sig))) {
        pendingAnsweredSessions.delete(recKey);
      }
    }
    S.saveJson(S.STORAGE_KEYS.ANSWERED_QUESTIONS, answeredQuestionsLedger);
    const refusedCard = { sessionId: cleanSess, approvalId: cleanApp, questions };
    for (const [k, meta] of renderedQuestionsByCardKey.entries()) {
      if (!meta || meta.sessionId !== cleanSess) continue;
      if (isDialog || isDialogQuestionList(meta.questions)) {
        if (hasDistinctApp && meta.approvalId === cleanApp) {
          const d = getQuestionDraft(k);
          d.submitted = false;
          d.submittedSkipped = false;
          d.submittedSummary = '';
        }
        continue;
      }
      if (!reqId && requestIdOf(meta.approvalId, meta.sessionId)) continue;
      if (isSameQuestionRequest(refusedCard, meta)) {
        const d = getQuestionDraft(k);
        d.submitted = false;
        d.submittedSkipped = false;
        d.submittedSummary = '';
      }
    }
  }

  // The PC's word on an answer that reached it straight over a live link (theo-hub remote.js `answerQuestion`):
  // `resolved: false` or a refusal means nothing on the PC took it, so the answer never reached the session
  // (2026-12-10: the run that asked had stopped in a service restart and VS Code was closed; the phone showed
  // "Answered" anyway). Both the PC's own reply and the inner result it carries are read. An answer that went to
  // a queue, a repeat of a command another PC holds, or any reply that did not come straight from a PC says
  // nothing either way: the card stays answered. A Skip (or a tool permission's Deny) is never sent on as a
  // message, so one for a question nothing waits for always reads `resolved: false`: it goes back only when the PC
  // refuses it outright, else a dead card could never be dismissed.
  function pcDidNotTakeAnswer(answerRes, { liveOnly = false, skipped = false } = {}) {
    const info = S.readDirectPcReply ? S.readDirectPcReply(answerRes) : null;
    if (!info?.answered) return false;
    const pcReply = answerRes?.out && typeof answerRes.out === 'object' ? answerRes.out : {};
    const inner = info.reply && typeof info.reply === 'object' ? info.reply : {};
    const refused = Boolean(answerRes.ok === false || pcReply.ok === false || pcReply.blocked || pcReply.refused);
    if (skipped) return refused;
    return Boolean(
      refused ||
        pcReply.resolved === false ||
        inner.ok === false ||
        inner.resolved === false ||
        inner.accepted === false ||
        inner.skipped === 'live_only' ||
        (liveOnly && inner.result === null)
    );
  }

  // Puts the question back on this device's list after the PC turned the answer down, without overwriting a
  // newer PC frame. Every frame passes applyAnsweredQuestionOverrides while the answer is out, so:
  //   - the frame on screen is one the override touched: put back what it took off that frame (the PC's latest
  //     word; a frame where the PC no longer had the question puts nothing back);
  //   - no frame came since the tap: undo the tap's own edits;
  //   - anything else came after the override ended and is the PC's own word: nothing to put back.
  // (A frame rebuilt onto the tap's own state object, when no host snapshot is kept, counts as no frame.)
  // The tap's "worked just now" stamp goes too. Says whether the question was put back.
  function restoreQuestionAfterRefusal(sessId, undo) {
    const st = S.appState;
    if (!st || !undo) return false;
    undoAnswerWorkedStamp(sessId, undo);
    const keyOf = (a) => String(a?.approvalId || a?.id || '');
    let putBack = false;
    const addBack = (list) => {
      const cur = Array.isArray(st.approvals) ? st.approvals : [];
      const have = new Set(cur.map(keyOf).filter(Boolean));
      const back = (list || []).filter((a) => a && keyOf(a) && !have.has(keyOf(a)));
      if (back.length > 0) {
        st.approvals = [...cur, ...back];
        putBack = true;
      }
    };
    const putRowBack = (rowNow, fields) => {
      if (!rowNow || !fields) return;
      Object.assign(rowNow, fields);
      if (fields.pendingQuestion) putBack = true;
      if (Array.isArray(st.rows)) st.rows.sort(S.compareRowsPinnedFirst);
    };
    const rowNow = (Array.isArray(st.rows) ? st.rows : []).find((r) => r && r.id === sessId) || null;
    const frame = undo.frame || null;
    if (frame && frame.stateObj === st && st !== undo.stateObj) {
      addBack(frame.approvals);
      putRowBack(rowNow, frame.row);
      return putBack;
    }
    if (st !== undo.stateObj) return false;
    if (Array.isArray(undo.approvals)) {
      if (st.approvals === undo.approvalsAfter) {
        st.approvals = undo.approvals;
        putBack = undo.approvals.length !== (undo.approvalsAfter || []).length;
      } else {
        addBack(undo.approvals.filter((a) => !(undo.approvalsAfter || []).includes(a)));
      }
    }
    putRowBack(rowNow, undo.row);
    return putBack;
  }

  // Takes back the "worked just now" stamp an answer put on its row (submitInteractiveQuestionCard), if it is still
  // the answer's own: the reopened session sorts where it was.
  function undoAnswerWorkedStamp(sessId, undo) {
    const stamp = Number(undo?.workedStamp || 0);
    if (!sessId || !stamp || !S.pendingRowOverrides) return;
    const cur = S.pendingRowOverrides.get(sessId);
    if (!cur || Number(cur.lastWorkedAt || 0) !== stamp) return;
    const next = { ...cur };
    if (undo.prevLastWorkedAt) next.lastWorkedAt = undo.prevLastWorkedAt;
    else delete next.lastWorkedAt;
    if (Object.keys(next).some((k) => k !== 'at')) S.pendingRowOverrides.set(sessId, next);
    else S.pendingRowOverrides.delete(sessId);
  }

  function lookupAnsweredQuestionState({
    sessionId = '',
    approvalId = '',
    turnId = '',
    questions = [],
    isLastTurn = true
  } = {}) {
    const qs = Array.isArray(questions) ? questions : [];
    if (qs.length > 0 && qs.some((q) => Boolean(q?.answered))) {
      const allSkipped = qs.every((q) => Boolean(q?.skipped));
      const srvSummary = qs.map((q) => String(q?.answerSummary || '').trim()).find(Boolean) || '';
      return {
        answered: true,
        skipped: allSkipped,
        summary: srvSummary
      };
    }

    if (!isLastTurn) {
      return {
        answered: true,
        skipped: false,
        summary: ''
      };
    }

    const cleanSess = String(sessionId || '').trim();
    if (!cleanSess) return null;
    const cleanTurn = String(turnId || '').trim();
    const cleanApp = String(approvalId || '').trim();
    const isDialog = isDialogQuestionList(qs);
    const hasDistinctApp = Boolean(cleanApp && cleanApp !== cleanSess);
    if (isDialog) {
      if (hasDistinctApp && answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`]) {
        return { answered: true, ...answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`] };
      }
      return null;
    }
    // A card for a request of its own is answered only by that request's answer: never by its turn, step or words,
    // which another request of the session (two prompts that ask the same words, say) or the reply itself shares.
    if (requestIdOf(cleanApp, cleanSess)) {
      const own = answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`];
      return own ? { answered: true, ...own } : null;
    }

    const qStep = extractQuestionsStepIndex(qs, null);
    const sig = buildQuestionPromptSignature(qs);

    if (cleanTurn && answeredQuestionsLedger[`turn:${cleanSess}:${cleanTurn}`]) {
      return { answered: true, ...answeredQuestionsLedger[`turn:${cleanSess}:${cleanTurn}`] };
    }
    if (hasDistinctApp && answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`]) {
      return { answered: true, ...answeredQuestionsLedger[`approval:${cleanSess}:${cleanApp}`] };
    }
    if (qStep !== null && qStep >= 0 && answeredQuestionsLedger[`step:${cleanSess}:${qStep}`]) {
      return { answered: true, ...answeredQuestionsLedger[`step:${cleanSess}:${qStep}`] };
    }
    if (sig && answeredQuestionsLedger[`sig:${cleanSess}:${sig}`]) {
      const sigEntry = answeredQuestionsLedger[`sig:${cleanSess}:${sig}`];
      const stepAllowsMatch =
        qStep === null ||
        sigEntry.stepIndex === null ||
        sigEntry.stepIndex === undefined ||
        Number(sigEntry.stepIndex) >= qStep;
      if (stepAllowsMatch && Date.now() - Number(sigEntry.at || 0) < 24 * 3600 * 1000) {
        return { answered: true, ...sigEntry };
      }
    }
    return null;
  }

  function applyAnsweredQuestionOverrides(stateObj) {
    if (!stateObj || typeof stateObj !== 'object') return;
    const now = Date.now();
    if (pendingAnsweredSessions.size === 0) return;
    const rows = Array.isArray(stateObj.rows) ? stateObj.rows : [];

    for (const [recKey, rec] of Array.from(pendingAnsweredSessions.entries())) {
      if (!rec || now - Number(rec.at || 0) > 240000) {
        pendingAnsweredSessions.delete(recKey);
        continue;
      }
      const sessId = String(rec.sessionId || String(recKey).split('\u0001')[0] || '');
      // An answer to a request of its own takes off that request only; an answer for the session itself (a reply's
      // question, an Antigravity question) never takes off a request of its own. Other requests stay on the list.
      const recReq = requestIdOf(rec.approvalId, sessId);
      let strippedAny = false;
      // What this frame said about the session before the override took it off, so an answer the PC turns
      // down can put back exactly the PC's latest word (submitInteractiveQuestionCard), never an older copy.
      // Kept beside the record, never on it: the record is also the ledger's saved `sess:` entry.
      const frameRec = { stateObj, approvals: [], row: null };
      if (answersAwaitingPc.has(rec)) lastOverrideFrameByRec.set(rec, frameRec);
      if (Array.isArray(stateObj.approvals) && stateObj.approvals.length > 0) {
        const beforeLen = stateObj.approvals.length;
        const beforeApprovals = stateObj.approvals;
        stateObj.approvals = stateObj.approvals.filter((a) => {
          if (!a || a.sessionId !== sessId) return true;
          const aIsDialog = Boolean(a.isDialog || isDialogQuestionList(a.questions));
          if (aIsDialog) {
            return !(rec.approvalId && (a.approvalId === rec.approvalId || a.id === rec.approvalId));
          }
          if (rec.isDialog || recReq) {
            if (rec.approvalId && (a.approvalId === rec.approvalId || a.id === rec.approvalId)) {
              return false;
            }
            if (a.kind === 'waiting_session' && now - Number(rec.at || 0) < 15000) {
              return false;
            }
            return true;
          }
          if (approvalRequestId(a)) {
            return true;
          }
          if (rec.approvalId && (a.approvalId === rec.approvalId || a.id === rec.approvalId)) {
            return false;
          }
          const aStep = Number(a.stepIndex || 0);
          const recStep = Number(rec.stepIndex || 0);
          if (recStep > 0 && aStep > recStep) {
            return true;
          }
          const aSig = buildQuestionPromptSignature(a.questions || []);
          if (rec.sig && aSig && aSig !== rec.sig && aStep > recStep) {
            return true;
          }
          return false;
        });
        if (stateObj.approvals.length !== beforeLen) {
          strippedAny = true;
          frameRec.approvals = beforeApprovals.filter((a) => !stateObj.approvals.includes(a));
        }
      }

      const row = rows.find((r) => r && r.id === sessId);
      if (row && row.pendingQuestion) {
        const pqApp = String(row.pendingQuestion.approvalId || '').trim();
        const pqIsDialog = Boolean(
          row.pendingQuestion.isDialog || isDialogQuestionList(row.pendingQuestion.questions)
        );
        const sameDialogOrUnscoped =
          !(rec.isDialog || pqIsDialog) || !pqApp || !rec.approvalId || pqApp === rec.approvalId;
        // The row's waiting question is this answer's when it names the same request, or names none and asks the same
        // words; one that names another request keeps waiting.
        const pqReq = requestIdOf(pqApp, sessId);
        const pqSig = buildQuestionPromptSignature(normalizeFrontendQuestions(row.pendingQuestion.questions));
        const sameRequest = recReq
          ? pqReq
            ? pqReq === recReq
            : !pqSig || !rec.sig || pqSig === rec.sig
          : !pqReq;
        const pqStep = Number(row.pendingQuestion.stepIndex || 0);
        const recStep = Number(rec.stepIndex || 0);
        if (sameRequest && sameDialogOrUnscoped && (!recStep || !pqStep || pqStep <= recStep)) {
          // `at` / `lastWorkedAt` too: the tap's "worked just now" override lands on this row after this pass.
          frameRec.row = {
            pendingQuestion: row.pendingQuestion,
            status: row.status,
            statusLabel: row.statusLabel,
            dot: row.dot,
            ...(row.at !== undefined ? { at: row.at } : {}),
            ...(row.lastWorkedAt !== undefined ? { lastWorkedAt: row.lastWorkedAt } : {})
          };
          row.pendingQuestion = null;
          // Another request of the session still on the list keeps the row waiting.
          const stillWaiting = (Array.isArray(stateObj.approvals) ? stateObj.approvals : []).some(
            (a) => a && a.sessionId === sessId && a.kind !== 'waiting_session'
          );
          if (!stillWaiting && row.status === 'waiting' && now - Number(rec.at || 0) < 90000) {
            row.status = 'working';
            row.statusLabel = 'Running';
            row.dot = 'running';
          }
          strippedAny = true;
        }
      }

      if (!strippedAny && now - Number(rec.at || 0) > 12000) {
        pendingAnsweredSessions.delete(recKey);
      }
    }
  }

  function getQuestionDraft(cardKey) {
    let draft = questionDrafts.get(cardKey);
    if (!draft) {
      draft = {
        selectedByQ: {},
        writeInByQ: {},
        submitted: false,
        submittedSummary: ''
      };
      questionDrafts.set(cardKey, draft);
    }
    return draft;
  }

  function parseOptionRecommendation(rawText) {
    const fullText = String(rawText || '').trim();
    if (!fullText) {
      return { isRecommended: false, cleanText: '', fullText: '' };
    }
    const prefixRe = /^(?:\*\*\(\s*Recommended\s*\)\*\*|\(\s*\*\*Recommended\*\*\s*\)|\(\s*Recommended\s*\))\s*/i;
    const suffixRe = /\s*(?:\*\*\(\s*Recommended\s*\)\*\*|\(\s*\*\*Recommended\*\*\s*\)|\(\s*Recommended\s*\))\s*$/i;
    if (prefixRe.test(fullText)) {
      return {
        isRecommended: true,
        cleanText: fullText.replace(prefixRe, '').trim() || fullText,
        fullText
      };
    }
    if (suffixRe.test(fullText)) {
      return {
        isRecommended: true,
        cleanText: fullText.replace(suffixRe, '').trim() || fullText,
        fullText
      };
    }
    return { isRecommended: false, cleanText: fullText, fullText };
  }

  function inferMultiSelectFromQuestion(questionText, optionsCount = 0) {
    const q = String(questionText || '').toLowerCase();
    if (
      /which .* changes|which .* options|which .* items|select all|choose any|which of the following|apply right now/i.test(
        q
      ) &&
      optionsCount >= 2
    ) {
      return true;
    }
    return false;
  }

  function normalizeFrontendQuestions(
    rawQuestions,
    fallbackPrompt = '',
    fallbackOptions = [],
    fallbackMulti = undefined
  ) {
    const out = [];
    if (Array.isArray(rawQuestions) && rawQuestions.length > 0) {
      for (let i = 0; i < rawQuestions.length; i++) {
        const q = rawQuestions[i];
        if (!q || typeof q !== 'object') continue;
        const prompt = String(q.question || q.prompt || q.text || fallbackPrompt || '').trim();
        const rawOpts = Array.isArray(q.options) ? q.options : [];
        const options = rawOpts
          .map((opt, idx) => {
            const rawLabel =
              typeof opt === 'string'
                ? opt
                : String(opt?.text || opt?.label || opt?.title || opt?.value || '').trim();
            if (!rawLabel) return null;
            const parsed = parseOptionRecommendation(rawLabel);
            return {
              id: String(opt?.id || idx + 1),
              text: parsed.fullText,
              cleanText: parsed.cleanText,
              isRecommended: Boolean(opt?.isRecommended || parsed.isRecommended),
              description: typeof opt === 'object' && opt?.description ? String(opt.description).trim() : ''
            };
          })
          .filter(Boolean);
        if (!prompt && options.length === 0) continue;
        const explicitMulti =
          typeof q.isMultiSelect === 'boolean'
            ? q.isMultiSelect
            : typeof q.multiSelect === 'boolean'
              ? q.multiSelect
              : typeof fallbackMulti === 'boolean'
                ? fallbackMulti
                : inferMultiSelectFromQuestion(prompt, options.length);
        out.push({
          question: prompt || 'Select an option',
          header: String(q.header || '').trim(),
          codePreview: String(q.codePreview || '').trim(),
          description: String(q.description || '').trim(),
          ...(q.previewImagePath ? { previewImagePath: String(q.previewImagePath).trim() } : {}),
          isToolPermission: Boolean(q.isToolPermission),
          ...(q.isDialog
            ? {
                isDialog: true,
                dialogKind: String(q.dialogKind || '').trim(),
                ...(q.answerOnPc ? { answerOnPc: true } : {})
              }
            : {}),
          // A request answered with one of its choices only (a Codex command, file change or access request): no
          // box for typed words.
          ...(q.choicesOnly ? { choicesOnly: true } : {}),
          writeInPlaceholder: String(q.writeInPlaceholder || '').trim(),
          isMultiSelect: Boolean(explicitMulti),
          stepIndex:
            q.stepIndex !== undefined && q.stepIndex !== null && Number.isFinite(Number(q.stepIndex))
              ? Number(q.stepIndex)
              : null,
          toolUseId: String(q.toolUseId || '').trim(),
          answered: Boolean(q.answered),
          skipped: Boolean(q.skipped),
          answerSummary: String(q.answerSummary || '').trim(),
          options
        });
      }
    }
    if (out.length === 0 && Array.isArray(fallbackOptions) && fallbackOptions.length > 0) {
      const prompt = String(fallbackPrompt || 'Select an option').trim();
      const options = fallbackOptions
        .map((opt, idx) => {
          const rawLabel = typeof opt === 'string' ? opt : String(opt?.text || opt?.label || '').trim();
          if (!rawLabel) return null;
          const parsed = parseOptionRecommendation(rawLabel);
          return {
            id: String(idx + 1),
            text: parsed.fullText,
            cleanText: parsed.cleanText,
            isRecommended: parsed.isRecommended,
            description: ''
          };
        })
        .filter(Boolean);
      if (options.length > 0) {
        out.push({
          question: prompt,
          header: '',
          isMultiSelect:
            typeof fallbackMulti === 'boolean'
              ? fallbackMulti
              : inferMultiSelectFromQuestion(prompt, options.length),
          options
        });
      }
    }
    return out;
  }

  function extractStructuredQuestionsFromText(rawText) {
    const src = String(rawText || '');
    if (!src.trim()) {
      return { questions: [], cleanedText: '' };
    }

    // 1. Parse explicit **Q1: ...**\n- opt1\n- opt2 blocks (appended by remote.js transcript parser)
    const qBlockRegex = /(?:^|\n\n)\*\*Q(\d+):\s*([^\n*]+)\*\*\n((?:\s*-\s+[^\n]+(?:\n|$))+)/g;
    const extracted = [];
    let match;
    while ((match = qBlockRegex.exec(src)) !== null) {
      const qPrompt = String(match[2] || '').trim();
      const bulletsRaw = String(match[3] || '');
      const opts = bulletsRaw
        .split('\n')
        .map((line) => line.replace(/^\s*-\s+/, '').trim())
        .filter(Boolean);
      if (qPrompt && opts.length > 0) {
        extracted.push({
          question: qPrompt,
          isMultiSelect: inferMultiSelectFromQuestion(qPrompt, opts.length),
          options: opts
        });
      }
    }

    if (extracted.length > 0) {
      const cleanedText = src.replace(qBlockRegex, '').trim();
      return {
        questions: normalizeFrontendQuestions(extracted),
        cleanedText
      };
    }

    // 2. Also detect plain-markdown recommendation lists (e.g. bullets starting with (Recommended) or following a question)
    const lines = src.split('\n');
    const bulletItems = [];
    let firstBulletLine = -1;
    let lastBulletLine = -1;
    let hasRecommendedMarker = false;

    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim();
      const mBullet = ln.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
      if (mBullet) {
        const itemText = mBullet[1].trim().replace(/^\*\*(.+)\*\*$/, '$1');
        if (firstBulletLine === -1) firstBulletLine = i;
        lastBulletLine = i;
        if (/\(\s*Recommended\s*\)/i.test(itemText)) {
          hasRecommendedMarker = true;
        }
        bulletItems.push(itemText);
      } else if (firstBulletLine !== -1 && ln !== '') {
        // Non-bullet line after bullets started: only keep scanning if we haven't collected a recommendation block yet
        if (!hasRecommendedMarker) {
          bulletItems.length = 0;
          firstBulletLine = -1;
          lastBulletLine = -1;
        } else {
          break;
        }
      }
    }

    if (bulletItems.length >= 2 && hasRecommendedMarker) {
      let promptLine = 'Which recommendation would you like to apply?';
      for (let j = firstBulletLine - 1; j >= 0; j--) {
        const prev = lines[j].trim().replace(/^\*\*|\*\*$/g, '');
        if (prev) {
          promptLine = prev;
          break;
        }
      }
      const beforeLines = lines.slice(0, firstBulletLine);
      if (
        beforeLines.length > 0 &&
        beforeLines[beforeLines.length - 1].trim().replace(/^\*\*|\*\*$/g, '') === promptLine
      ) {
        beforeLines.pop();
      }
      const afterLines = lines.slice(lastBulletLine + 1);
      const cleanedText = [...beforeLines, ...afterLines].join('\n').trim();
      return {
        questions: normalizeFrontendQuestions([
          {
            question: promptLine,
            isMultiSelect: inferMultiSelectFromQuestion(promptLine, bulletItems.length),
            options: bulletItems
          }
        ]),
        cleanedText
      };
    }

    return { questions: [], cleanedText: src };
  }

  function resolveQuestionsForTurn(m, matchingApproval = null) {
    const parsedFromText = extractStructuredQuestionsFromText(m?.text || '');
    // An empty list on the turn is no question: the approval's own questions (with their kind, such as a
    // Claude Code dialog) win over a copy rebuilt from its text.
    const turnQs = Array.isArray(m?.questions) ? (m.questions.length > 0 ? m.questions : null) : m?.questions;
    const explicitQuestions = normalizeFrontendQuestions(
      turnQs || matchingApproval?.questions,
      matchingApproval?.detail || '',
      matchingApproval?.options || [],
      matchingApproval?.isMultiSelect
    );
    const questions =
      explicitQuestions.length > 0 ? explicitQuestions : parsedFromText.questions;

    if (matchingApproval && typeof matchingApproval.isMultiSelect === 'boolean' && questions.length === 1) {
      questions[0].isMultiSelect = matchingApproval.isMultiSelect;
    }

    return {
      questions,
      cleanedText: parsedFromText.cleanedText
    };
  }

  function resolveQuestionsForApproval(a, sessionMessages = []) {
    const direct = normalizeFrontendQuestions(
      a?.questions,
      a?.detail || a?.title || 'Question',
      a?.options || [],
      a?.isMultiSelect
    );
    if (direct.length > 0) return direct;

    for (let i = sessionMessages.length - 1; i >= 0; i--) {
      const msg = sessionMessages[i];
      if (!msg || msg.role !== 'assistant') continue;
      const resolved = resolveQuestionsForTurn(msg, a);
      if (resolved.questions.length > 0) {
        return resolved.questions;
      }
    }

    if (a?.detail) {
      return [
        {
          question: String(a.detail).trim(),
          header: '',
          isMultiSelect: Boolean(a?.isMultiSelect),
          options: []
        }
      ];
    }
    return [];
  }

  function countDraftSelections(draft, questionsCount) {
    if (!draft) return 0;
    let total = 0;
    for (let i = 0; i < questionsCount; i++) {
      const set = draft.selectedByQ[i];
      if (set && set.size > 0) total += set.size;
      const w = String(draft.writeInByQ[i] || '').trim();
      if (w) total += 1;
    }
    return total;
  }

  function renderInteractiveQuestionCardHtml(opts = {}) {
    const cardKey = String(opts.cardKey || `qcard-${opts.sessionId || 'sess'}`);
    const sessionId = String(opts.sessionId || '').trim();
    // A card is drawn for any provider whose requests THEO answers (Codex's since Codex Phase 5).
    const provider = S.providerOfFeature(opts.provider, 'headless_approvals');
    const approvalId = String(opts.approvalId || sessionId || '').trim();
    const turnId = String(opts.turnId || '').trim();
    const stepIndex = opts.stepIndex ?? null;
    const selector = String(opts.selector || '').trim();
    const sessionTitle = String(opts.sessionTitle || '').trim();
    const showInspectBtn = Boolean(opts.showInspectBtn);
    const plainQuestionFallback = Boolean(opts.plainQuestionFallback);
    const isLastTurn = opts.isLastTurn !== false;
    const hasFollowingTurn = Boolean(opts.hasFollowingTurn || !isLastTurn);
    const questions = Array.isArray(opts.questions) ? opts.questions : [];
    // Drawn from a request the PC listed (its own card), rather than from the transcript alone.
    const fromRequest = Boolean(opts.fromRequest);

    renderedQuestionsByCardKey.set(cardKey, {
      cardKey,
      sessionId,
      provider,
      approvalId,
      turnId,
      stepIndex: extractQuestionsStepIndex(questions, stepIndex),
      selector,
      questions,
      plainQuestionFallback,
      fromRequest
    });

    const draft = getQuestionDraft(cardKey);
    const selectedCount = countDraftSelections(draft, questions.length);
    const hasTotpCode = draftHasColdGateTotpCode(draft, questions);
    // A tool permission's prompt and options are drawn verbatim (questionTextHtml).
    const anyToolPerm = questions.some((q) => q.isToolPermission);
    const anyDialog = isDialogQuestionList(questions);
    const anyAnswerOnPc = isAnswerOnPcQuestionList(questions);
    const previewImagePath = String(
      opts.previewImagePath || questions.find((q) => q?.previewImagePath)?.previewImagePath || ''
    ).trim();

    const answeredState =
      opts.answeredState ||
      lookupAnsweredQuestionState({
        sessionId,
        approvalId,
        turnId,
        questions,
        isLastTurn
      });
    const isAlreadyAnswered = Boolean(draft.submitted || answeredState?.answered);

    if (isAlreadyAnswered) {
      const isSkipped = Boolean(draft.submittedSkipped || answeredState?.skipped);
      const summaryText = String(draft.submittedSummary || answeredState?.summary || '').trim();
      const firstPrompt = String(questions[0]?.question || (anyToolPerm ? 'Tool Permission' : 'Question')).trim();
      const promptsListHtml = questions
        .map((q, idx) => {
          const qTitle = String(q?.question || '').trim();
          if (!qTitle) return '';
          return `
            <div class="vs-q-answered-item">
              ${questions.length > 1 ? `<span class="vs-q-answered-num tabular">Q${idx + 1}</span>` : ''}
              <span class="vs-q-answered-qtext">${questionTextHtml(q?.isToolPermission, qTitle, true)}</span>
            </div>
          `;
        })
        .filter(Boolean)
        .join('');
      const showSummaryLine = Boolean(summaryText && (!hasFollowingTurn || isSkipped || anyToolPerm));
      const ansDetailKey = `${cardKey}:ans`;
      const savedMap = S.getThreadOpenDetailsMap(sessionId, false);
      const isAnsOpen = Boolean(savedMap && savedMap.get(ansDetailKey) === true);

      return `
        <details class="vs-answered-q vs-question-card is-answered" data-q-card="${S.esc(cardKey)}" data-chat-detail-key="${S.esc(ansDetailKey)}" data-rendered-open="${isAnsOpen ? '1' : '0'}"${isAnsOpen ? ' open' : ''}>
          <summary>
            <span class="vs-answered-badge">${isSkipped ? 'Skipped' : anyToolPerm ? '✓ Resolved' : '✓ Answered'}</span>
            <span style="font-weight:500;color:var(--text-heading);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1">${questionTextHtml(anyToolPerm, questions.length > 1 ? `${questions.length} Questions · ${firstPrompt}` : firstPrompt, true)}</span>
            ${summaryText ? `<span style="color:var(--text-muted);font-size:var(--fs-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:38%">${questionTextHtml(anyToolPerm, summaryText, true)}</span>` : ''}
            <span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
          </summary>
          <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--border-hairline)">
            ${sessionTitle ? `<div class="approval-title">${S.esc(sessionTitle)}</div>` : ''}
            ${promptsListHtml ? `<div class="vs-q-answered-prompts">${promptsListHtml}</div>` : ''}
            ${showSummaryLine || summaryText ? `<div class="vs-q-answered-summary">${questionTextHtml(anyToolPerm, summaryText, true)}</div>` : ''}
          </div>
        </details>
      `;
    }

    // The question panel above the message box holds this question, so the chat keeps one quiet line for it.
    if (opts.docked) {
      const waitingText = anyAnswerOnPc
        ? 'Waiting on the PC'
        : anyToolPerm
          ? 'Waiting for your permission'
          : anyDialog
            ? 'Waiting for your choice'
            : questions.length > 1
              ? `Waiting for your answers · ${questions.length} questions`
              : 'Waiting for your answer';
      // A question only the PC can answer has nothing to answer below, so its line carries no hint.
      return `
        <button type="button" class="vs-q-docked-line" data-q-docked="${S.esc(cardKey)}" data-q-focus-dock="1">
          <span class="vs-q-docked-dot" aria-hidden="true"></span>
          <span class="vs-q-docked-text">${waitingText}</span>
          ${anyAnswerOnPc ? '' : '<span class="vs-q-docked-hint">Answer below</span>'}
        </button>
      `;
    }

    const blocksHtml = questions
      .map((q, qIdx) => {
        const selSet = draft.selectedByQ[qIdx] || new Set();
        const isTotpQ = isColdGateTotpQuestion(q);
        const rawWriteIn = String(draft.writeInByQ[qIdx] || '');
        const writeInVal = isTotpQ ? formatTotpDisplayValue(rawWriteIn) : rawWriteIn;
        const optionsList = Array.isArray(q.options) ? q.options : [];
        const modeHint = isTotpQ
          ? '6-digit code'
          : q.isMultiSelect
            ? 'Choose all that apply'
            : 'Choose one';
        const writeInPh =
          q.writeInPlaceholder ||
          (isTotpQ
            ? '000 000'
            : optionsList.length > 0
              ? 'Something else…'
              : 'Type your answer…');

        const totpEntryHtml = isTotpQ
          ? `<div class="vs-q-totp-row" dir="ltr">
              <input
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                dir="ltr"
                class="vs-q-writein-input is-totp-code tabular"
                data-q-writein-input="1"
                data-q-totp-input="1"
                data-card-key="${S.esc(cardKey)}"
                data-q-idx="${qIdx}"
                placeholder="000 000"
                value="${S.esc(writeInVal)}"
                aria-label="6-digit Authenticator code"
              >
              <button type="button" class="sb-q-btn vs-q-paste-btn" data-q-paste-totp="1" data-card-key="${S.esc(cardKey)}" data-q-idx="${qIdx}">Paste</button>
            </div>`
          : '';

        const optionsHtml = optionsList
          .map((opt, oIdx) => {
            const isSelected = selSet.has(String(oIdx));
            return `
              <button
                type="button"
                class="vs-q-opt ${isSelected ? 'is-selected' : ''} ${opt.isRecommended ? 'is-recommended' : ''}"
                data-q-opt-toggle="1"
                data-card-key="${S.esc(cardKey)}"
                data-q-idx="${qIdx}"
                data-opt-idx="${oIdx}"
                aria-pressed="${isSelected ? 'true' : 'false'}"
              >
                <span class="vs-q-check ${q.isMultiSelect ? 'is-checkbox' : 'is-radio'}" aria-hidden="true">${isSelected ? '✓' : ''}</span>
                <span class="vs-q-opt-body">
                  <span class="vs-q-opt-title-row">
                    <span class="vs-q-opt-text">${questionTextHtml(q.isToolPermission, opt.cleanText || opt.text, true)}</span>
                    ${opt.isRecommended && !q.isToolPermission ? `<span class="vs-q-rec-badge">Recommended</span>` : ''}
                  </span>
                  ${opt.description ? `<span class="vs-q-opt-desc">${questionTextHtml(q.isToolPermission, opt.description, true)}</span>` : ''}
                </span>
                <span class="vs-q-num tabular" aria-hidden="true">${oIdx + 1}</span>
              </button>
            `;
          })
          .join('');

        return `
          <div class="vs-q-block" data-q-block="${qIdx}">
            <div class="vs-q-prompt-row">
              <div class="vs-q-prompt">${questionTextHtml(q.isToolPermission, q.question || 'Question')}</div>
              ${optionsList.length > 0 ? `<span class="vs-q-mode-pill">${S.esc(modeHint)}</span>` : ''}
            </div>
            ${q.codePreview ? `<pre class="code-step-snippet mono" style="margin:6px 0 4px;padding:8px 10px;border-radius:var(--r-md);white-space:pre-wrap;word-break:break-all">${S.esc(q.codePreview)}</pre>` : ''}
            ${q.description ? `<div class="vs-q-opt-desc" style="margin-bottom:6px">${questionTextHtml(q.isToolPermission, q.description)}</div>` : ''}
            ${totpEntryHtml}
            ${optionsList.length > 0 ? `<div class="vs-q-options-list">${optionsHtml}</div>` : ''}
            ${
              q.isDialog || q.choicesOnly || isTotpQ
                ? ''
                : `<div class="vs-q-writein-wrap">
              <input
                type="text"
                class="vs-q-writein-input"
                data-q-writein-input="1"
                data-card-key="${S.esc(cardKey)}"
                data-q-idx="${qIdx}"
                placeholder="${S.esc(writeInPh)}"
                value="${S.esc(writeInVal)}"
                autocomplete="off"
              >
            </div>`
            }
          </div>
        `;
      })
      .join('');

    // Each question says itself whether it takes one choice or several; the card's corner only counts questions.
    const badgeRight = anyDialog
      ? questions[0]?.header || 'Claude Code'
      : anyToolPerm
        ? questions[0]?.header || 'Permission'
        : questions.length > 1
          ? `${questions.length} questions`
          : '';
    const kindLabel = anyAnswerOnPc
      ? 'Waiting on the PC'
      : anyDialog
        ? 'Needs your choice'
        : anyToolPerm
          ? 'Tool Permission'
          : 'Question';
    // A card that names no request of its own while the session holds one: the question shows (picks are kept), but it
    // is sent only once that request is answered (waitingRequestBlockingCard).
    const blockedByRequest = Boolean(waitingRequestBlockingCard(sessionId, approvalId, fromRequest));

    return `
      <div class="vs-question-card${anyDialog ? ' is-dialog' : ''}${blockedByRequest ? ' is-blocked' : ''}" data-q-card="${S.esc(cardKey)}">
        <div class="vs-q-card-top">
          <span class="approval-prov">
            <span class="prov-glyph">${S.PROVIDER_ICONS[provider]}</span>
            <span>${/*parity:provider_ui_label*/ provider === 'claude' ? 'Claude Code' : provider === 'codex' ? 'Codex' : 'Antigravity'} · ${kindLabel}</span>
          </span>
          ${badgeRight ? `<span class="approval-tool-badge tabular">${S.esc(badgeRight)}</span>` : ''}
        </div>
        ${sessionTitle ? `<div class="approval-title">${S.esc(sessionTitle)}</div>` : ''}
        ${previewImagePath && !opts.suppressDuplicateTurnPreview ? `<div class="vs-q-gate-preview">${renderInlineImageCardHtml('Authenticator Gate', previewImagePath, true, sessionId)}</div>` : ''}
        ${blocksHtml}
        <div class="vs-q-actions">
          ${
            blockedByRequest
              ? `<div class="vs-q-opt-desc" data-q-blocked="1">${S.esc(WAITING_REQUEST_FIRST_TEXT)}</div>`
              : anyAnswerOnPc
              ? ''
              : `<button
            type="button"
            class="btn-approve btn-q-submit"
            data-q-submit="1"
            data-card-key="${S.esc(cardKey)}"
          >${questionSubmitLabel(questions, selectedCount, false, hasTotpCode)}</button>`
          }
          ${
            anyDialog || blockedByRequest
              ? ''
              : `<button
            type="button"
            class="btn-inspect btn-q-skip"
            data-q-skip="1"
            data-card-key="${S.esc(cardKey)}"
          >${anyToolPerm ? '✕ Deny' : 'Skip'}</button>`
          }
          ${showInspectBtn && sessionId ? `<button type="button" class="btn-inspect" data-open-chat="${S.esc(sessionId)}">Inspect</button>` : ''}
        </div>
      </div>
    `;
  }

  function syncQuestionCardDomAndSiblings(cardKey, qIdx, { skipInputEl = null, syncWriteInValue = null, clearSelectedOpts = false, syncOptSelectionSet = null, clearTotpInputs = false } = {}) {
    const meta = renderedQuestionsByCardKey.get(cardKey);
    if (meta?.sessionId) {
      for (const [sibKey, sibMeta] of renderedQuestionsByCardKey.entries()) {
        if (sibKey !== cardKey && isSameQuestionRequest(meta, sibMeta)) {
          const sibDraft = getQuestionDraft(sibKey);
          if (syncWriteInValue !== null) {
            sibDraft.writeInByQ[qIdx] = syncWriteInValue;
          }
          if (syncOptSelectionSet) {
            sibDraft.selectedByQ[qIdx] = new Set(syncOptSelectionSet);
          }
          if (clearSelectedOpts && sibDraft.selectedByQ[qIdx]?.size) {
            sibDraft.selectedByQ[qIdx].clear();
          }
          if (clearTotpInputs) {
            sibDraft.writeInByQ[qIdx] = '';
          }
        }
      }
    }
    document.querySelectorAll('[data-q-card]').forEach((cardEl) => {
      const cKey = cardEl.dataset.qCard || '';
      const cMeta = renderedQuestionsByCardKey.get(cKey);
      if (cKey !== cardKey && !isSameQuestionRequest(meta, cMeta)) return;
      if (syncWriteInValue !== null) {
        cardEl.querySelectorAll(`[data-q-writein-input][data-q-idx="${qIdx}"]`).forEach((inp) => {
          if (inp !== skipInputEl && (skipInputEl === null || document.activeElement !== inp) && inp.value !== syncWriteInValue) {
            inp.value = syncWriteInValue;
          }
        });
      }
      const blockEl = cardEl.querySelector(`[data-q-block="${qIdx}"]`) || cardEl;
      if (syncOptSelectionSet) {
        blockEl.querySelectorAll(`[data-q-opt-toggle][data-q-idx="${qIdx}"]`).forEach((btn) => {
          const idx = String(btn.dataset.optIdx || '');
          const active = syncOptSelectionSet.has(idx);
          btn.classList.toggle('is-selected', active);
          btn.classList.toggle('selected', active);
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
          const chk = btn.querySelector('.vs-q-check');
          if (chk) chk.textContent = active ? '✓' : '';
        });
      } else if (clearSelectedOpts) {
        blockEl.querySelectorAll(`[data-q-opt-toggle][data-q-idx="${qIdx}"]`).forEach((btn) => {
          btn.classList.remove('is-selected', 'selected');
          btn.setAttribute('aria-pressed', 'false');
          const chk = btn.querySelector('.vs-q-check');
          if (chk) chk.textContent = '';
        });
      }
      if (clearTotpInputs) {
        cardEl.querySelectorAll(`[data-q-totp-input][data-q-idx="${qIdx}"]`).forEach((inp) => {
          inp.value = '';
        });
      }
      const cDraft = getQuestionDraft(cKey);
      const qCount = cMeta?.questions?.length || meta?.questions?.length || 1;
      const totalCount = countDraftSelections(cDraft, qCount);
      const isDockCard = cardEl.classList.contains('q-dock-card');
      const subBtn = cardEl.querySelector('[data-q-submit]');
      if (subBtn) {
        const cQs = cMeta?.questions || meta?.questions || [];
        const hasTotpCode = draftHasColdGateTotpCode(cDraft, cQs);
        subBtn.textContent = isDockCard
          ? dockSubmitLabel(cQs, totalCount, hasTotpCode)
          : questionSubmitLabel(cQs, totalCount, cardEl.classList.contains('sb-q-card'), hasTotpCode);
      }
      if (isDockCard) {
        // The panel's question tabs tick as each question gets an answer, without a redraw under the finger.
        const hasAns = questionDraftHasAnswer(cDraft, qIdx);
        cardEl.querySelectorAll(`.q-dock-tab[data-q-dock-step="${qIdx}"]`).forEach((tab) => {
          tab.classList.toggle('is-done', hasAns);
        });
        cardEl.querySelectorAll(`.q-dock-other-row[data-q-idx="${qIdx}"]`).forEach((row) => {
          row.classList.toggle('has-text', Boolean(String(cDraft.writeInByQ?.[qIdx] || '').trim()));
        });
      }
    });
  }

  function handleQuestionWriteInInput(qInput) {
    if (!qInput) return;
    const cardKey = qInput.dataset.cardKey || '';
    const qIdx = Number(qInput.dataset.qIdx || 0);
    const draft = getQuestionDraft(cardKey);
    const isTotpInput = qInput.dataset.qTotpInput === '1';
    const formattedVal = isTotpInput ? formatTotpDisplayValue(qInput.value) : qInput.value;
    if (isTotpInput && qInput.value !== formattedVal) {
      qInput.value = formattedVal;
    }
    draft.writeInByQ[qIdx] = formattedVal;
    const clearOpts = Boolean(isTotpInput && formattedVal.trim());
    if (clearOpts && draft.selectedByQ[qIdx]?.size) {
      draft.selectedByQ[qIdx].clear();
    }
    syncQuestionCardDomAndSiblings(cardKey, qIdx, {
      skipInputEl: qInput,
      syncWriteInValue: formattedVal,
      clearSelectedOpts: clearOpts
    });
  }

  async function handleQuestionTotpPaste(qPasteBtn) {
    if (!qPasteBtn) return;
    S.haptic?.(10);
    const cardKey = qPasteBtn.dataset.cardKey || '';
    const qIdx = Number(qPasteBtn.dataset.qIdx || 0);
    let clipText = '';
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        clipText = await navigator.clipboard.readText();
      }
    } catch {
      clipText = '';
    }
    if (S.isPinLocked?.()) return;
    const mCode = String(clipText || '').match(/\b(\d{3})[\s-]?(\d{3})\b/);
    if (!mCode) {
      S.showToast?.('Clipboard has no 6-digit code');
      return;
    }
    const formattedCode = `${mCode[1]} ${mCode[2]}`;
    const draft = getQuestionDraft(cardKey);
    draft.writeInByQ[qIdx] = formattedCode;
    if (draft.selectedByQ[qIdx]?.size) draft.selectedByQ[qIdx].clear();
    syncQuestionCardDomAndSiblings(cardKey, qIdx, {
      syncWriteInValue: formattedCode,
      clearSelectedOpts: true
    });
  }

  function handleQuestionOptToggle(qOptBtn) {
    if (!qOptBtn) return;
    S.haptic?.(10);
    const cardKey = qOptBtn.dataset.cardKey || '';
    const qIdx = Number(qOptBtn.dataset.qIdx || 0);
    const optIdx = String(qOptBtn.dataset.optIdx || '0');
    const draft = getQuestionDraft(cardKey);
    const meta = renderedQuestionsByCardKey.get(cardKey);
    const qObj = meta?.questions?.[qIdx];
    const isMulti = Boolean(qObj?.isMultiSelect);
    const isTotpQ = Boolean(isColdGateTotpQuestion(qObj));

    if (!draft.selectedByQ[qIdx]) {
      draft.selectedByQ[qIdx] = new Set();
    }
    const selSet = draft.selectedByQ[qIdx];
    if (isMulti) {
      if (selSet.has(optIdx)) selSet.delete(optIdx);
      else selSet.add(optIdx);
    } else if (selSet.has(optIdx) && selSet.size === 1) {
      selSet.clear();
    } else {
      selSet.clear();
      selSet.add(optIdx);
    }
    const clearTotp = Boolean(isTotpQ && selSet.size > 0);
    if (clearTotp) {
      draft.writeInByQ[qIdx] = '';
    }
    syncQuestionCardDomAndSiblings(cardKey, qIdx, {
      syncOptSelectionSet: selSet,
      clearTotpInputs: clearTotp
    });
  }

  // Background Tasks & Subagents Telemetry + Control (Antigravity + Claude Code)
  const bgTaskLogsCache = new Map();
  const openBgTaskDetails = new Set();
  const locallyCancelledBgTasks = new Map();

  function coalesceThreadMessages(rawMessages) {
    if (!Array.isArray(rawMessages) || rawMessages.length === 0) return [];
    const hasSubstantiveTools = (tcs) =>
      Array.isArray(tcs) &&
      tcs.some(
        (tc) =>
          !/^(?:update_focus|update_steps|task_boundary|send_message_to_user|notify_user)$/i.test(
            String(tc?.name || '').trim()
          )
      );
    const merged = [];
    for (const m of rawMessages) {
      if (!m) continue;
      if (m.role === 'checkpoint') {
        merged.push({ ...m, mergedIds: m.id ? [String(m.id)] : [], toolCalls: [], questions: [], artifacts: [], thoughtBlocks: [] });
        continue;
      }
      const prev = merged[merged.length - 1];
      const prevHasAnsweredQuestion =
        Array.isArray(prev?.questions) && prev.questions.some((q) => q && q.answered);
      if (prev && prev.role === 'assistant' && m.role === 'assistant' && !prevHasAnsweredQuestion) {
        if (m.id) {
          if (!Array.isArray(prev.mergedIds)) prev.mergedIds = prev.id ? [String(prev.id)] : [];
          if (!prev.mergedIds.includes(String(m.id))) prev.mergedIds.push(String(m.id));
        }
        const prevBlocks =
          Array.isArray(prev.thoughtBlocks) && prev.thoughtBlocks.length
            ? [...prev.thoughtBlocks]
            : prev.thinking
              ? [{ text: prev.thinking, durationSec: Number(prev.thinkingDurationSec || 0) }]
              : [];
        const nextBlocks =
          Array.isArray(m.thoughtBlocks) && m.thoughtBlocks.length
            ? m.thoughtBlocks.map((b) => ({ ...b }))
            : m.thinking
              ? [{ text: m.thinking, durationSec: Number(m.thinkingDurationSec || 0) }]
              : [];
        if (nextBlocks.length) {
          prev.thoughtBlocks = [...prevBlocks, ...nextBlocks].slice(-18);
        }
        if (m.text) {
          // A live run can already include the commentary persisted above its tool steps.
          // A transcript refresh can also be ahead of the last frame in that same reply.
          const overlay = m.isStreaming || String(m.id || '').startsWith('stream-');
          if (!prev.text || (overlay && m.text.startsWith(prev.text))) prev.text = m.text;
          else if (!overlay || !prev.text.startsWith(m.text)) prev.text += `\n\n${m.text}`;
        }
        if (m.thinking) {
          prev.thinking = prev.thinking ? `${prev.thinking}\n\n${m.thinking}` : m.thinking;
        }
        if (m.latestThinking) {
          prev.latestThinking = m.latestThinking;
        }
        prev.thinkingDurationSec =
          Number(prev.thinkingDurationSec || 0) + Number(m.thinkingDurationSec || 0);
        prev.turnDurationSec =
          Number(prev.turnDurationSec || 0) + Number(m.turnDurationSec || 0);
        if (Array.isArray(m.toolCalls) && m.toolCalls.length) {
          prev.toolCalls = [...(prev.toolCalls || []), ...m.toolCalls].slice(-32);
          if (hasSubstantiveTools(m.toolCalls)) {
            prev._postToolText = '';
            delete prev.finalReplyText;
          } else if (m.text) {
            prev._postToolText = prev._postToolText ? `${prev._postToolText}\n\n${m.text}` : m.text;
          }
        } else if (m.text) {
          prev._postToolText = prev._postToolText ? `${prev._postToolText}\n\n${m.text}` : m.text;
        }
        if (Array.isArray(m.questions) && m.questions.length) {
          const prevAsked = Array.isArray(prev.questions) && prev.questions.length > 0;
          prev.questions = [...(prev.questions || []), ...m.questions];
          // The request the PC names for a message's questions (questionsRequestId) names the merged turn's only while
          // every message in it that asks something names that same request.
          const named = prevAsked
            ? prev.questionsRequestId && prev.questionsRequestId === m.questionsRequestId
              ? m.questionsRequestId
              : ''
            : m.questionsRequestId || '';
          if (named) prev.questionsRequestId = named;
          else delete prev.questionsRequestId;
        }
        if (Array.isArray(m.artifacts) && m.artifacts.length) {
          const nextArts = [...(prev.artifacts || [])];
          for (const art of m.artifacts) {
            if (!art) continue;
            const idx = nextArts.findIndex((a) => a && a.file === art.file);
            if (idx >= 0) nextArts[idx] = art;
            else nextArts.push(art);
          }
          prev.artifacts = nextArts.slice(-6);
        }
        if (Array.isArray(m.stepsChecklist) && m.stepsChecklist.length) {
          prev.stepsChecklist = m.stepsChecklist;
        }
        if (m.focusText) {
          prev.focusText = m.focusText;
        }
        if (m.isStreaming) {
          prev.isStreaming = true;
        }
        if (m.activeTool) {
          prev.activeTool = m.activeTool;
        }
        if (m.deviceName) {
          prev.deviceName = m.deviceName;
        }
        if (m.createdAt) prev.createdAt = m.createdAt;
      } else {
        merged.push({
          ...m,
          mergedIds: m.id ? [String(m.id)] : [],
          thoughtBlocks: Array.isArray(m.thoughtBlocks)
            ? m.thoughtBlocks.map((b) => ({ ...b }))
            : m.thinking
              ? [{ text: m.thinking, durationSec: Number(m.thinkingDurationSec || 0) }]
              : [],
          toolCalls: Array.isArray(m.toolCalls) ? [...m.toolCalls] : [],
          questions: Array.isArray(m.questions) ? [...m.questions] : [],
          artifacts: Array.isArray(m.artifacts) ? [...m.artifacts] : [],
          stepsChecklist: Array.isArray(m.stepsChecklist) ? m.stepsChecklist.map((s) => ({ ...s })) : [],
          focusText: m.focusText || '',
          ...(m.role === 'assistant'
            ? { _postToolText: hasSubstantiveTools(m.toolCalls) ? '' : (m.text || '') }
            : {})
        });
      }
    }
    for (const entry of merged) {
      if (entry && entry.role === 'assistant') {
        const postTxt = String(entry._postToolText || '').trim();
        if (postTxt && postTxt !== String(entry.text || '').trim()) {
          entry.finalReplyText = entry._postToolText;
        }
        delete entry._postToolText;
      }
    }
    return merged;
  }

  function extractThoughtStepTitle(rawText) {
    const firstLine = String(rawText || '')
      .replace(/```[\s\S]*?```/g, '')
      .split(/\r?\n/)
      // Leading block marks only; inline marks stay for the excerpt path to render (user_id keeps its underscore).
      .map((l) => l.replace(/^[#>*\-\d.)\s]+/, '').trim())
      .find((l) => l.length >= 4);
    if (!firstLine) return '';
    // The caller clips it through formatMarkdownExcerpt (56 characters), which keeps code spans and pairs whole.
    // Whitespace is collapsed first, so the clause split never retries across a long run of spaces (linear).
    const flat = firstLine.replace(/\s+/g, ' ');
    return flat.split(/(?<=[.!?])\s+|\s+—\s+|\s+-\s+/)[0] || firstLine;
  }

  // Plain one-line label for surfaces that print text (the Inspector outline and split watch), as before Phase 4.
  function cleanCheckpointPreview(rawText) {
    const s = checkpointPreviewSource(rawText)
      .replace(/[*`#_>]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return !s || s.length < 3 ? 'Context compacted' : s.slice(0, 76);
  }

  // The checkpoint summary without its boilerplate, still markdown: the chat divider draws it through
  // formatMarkdownExcerpt.
  function checkpointPreviewSource(rawText) {
    let s = String(rawText || '').trim();
    if (!s) return 'Context compacted';
    s = s
      .replace(/^#+\s*Resuming from a compaction\b[^\r\n]*/im, '')
      .replace(/You are continuing work on the task described above,?\s*but your[^\r\n.]*\.?/gi, '')
      .replace(/The following is a summary of the conversation history[^\r\n.]*\.?/gi, '')
      .replace(/This summary was generated at[^\r\n.]*\.?/gi, '')
      .replace(/^#+\s*(?:User Requests|Previous Session Summary|Task Overview|Progress|Active Context|Next Steps)\s*:?/gim, '')
      .replace(/<\/?summary>/gi, '')
      .trim();
    // The caller draws it through formatMarkdownExcerpt (76 characters): block marks dropped, inline marks rendered.
    if (!s || s.length < 3) return 'Context compacted';
    return s.slice(0, 2000);
  }

  function stripClaudeInternalTags(raw) {
    return String(raw || '')
      .replace(/<agent-message\b[^>]*>[\s\S]*?<\/agent-message>/gi, '')
      .replace(/<browser_instruction>[\s\S]*?<\/browser_instruction>/gi, '')
      .replace(/<local-command-caveat>[\s\S]*?<\/local-command-caveat>/gi, '')
      .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '')
      .replace(/<command-name>[\s\S]*?<\/command-name>/gi, '')
      .replace(/<command-message>[\s\S]*?<\/command-message>/gi, '')
      .replace(/<command-args>[\s\S]*?<\/command-args>/gi, '')
      .replace(/<local-command-stdout>[\s\S]*?<\/local-command-stdout>/gi, '')
      .replace(/<ide_opened_file>[\s\S]*?<\/ide_opened_file>/gi, '')
      .replace(/<ide_selection>[\s\S]*?<\/ide_selection>/gi, '')
      .replace(/\[Request interrupted[^\]]*\]/gi, '')
      .trim();
  }

  function extractTaskNotificationsFromText(rawText, preExtracted = []) {
    const notifications = [];
    const seen = new Set();
    const pushUnique = (item) => {
      if (!item) return;
      const taskIds = Array.isArray(item.taskIds)
        ? item.taskIds.map((x) => String(x || '').trim()).filter((x) => x && !x.startsWith('__orphan_summary__'))
        : [];
      const status = String(item.status || 'info').toLowerCase() || 'info';
      const summary = String(item.summary || '').trim();
      const note = String(item.note || '').trim();
      if (!summary && !note && taskIds.length === 0) return;
      const key = `${status}|${summary}|${taskIds.join(',')}`;
      if (seen.has(key)) return;
      seen.add(key);
      notifications.push({ taskIds, status, summary, note });
    };

    if (Array.isArray(preExtracted)) {
      for (const item of preExtracted) pushUnique(item);
    }

    const src = String(rawText || '');
    const blockRe = /<task-notification>([\s\S]*?)<\/task-notification>/gi;
    let m;
    while ((m = blockRe.exec(src)) !== null) {
      const body = m[1] || '';
      const taskIds = [];
      const tidRe = /<task-id>([\s\S]*?)<\/task-id>/gi;
      let tm;
      while ((tm = tidRe.exec(body)) !== null) {
        const cleanTid = String(tm[1] || '').trim();
        if (cleanTid && !cleanTid.startsWith('__orphan_summary__')) {
          taskIds.push(cleanTid);
        }
      }
      const getTag = (tag) => {
        const mTag = body.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return mTag ? String(mTag[1] || '').trim() : '';
      };
      pushUnique({
        taskIds,
        status: getTag('status').toLowerCase() || 'info',
        summary: getTag('summary'),
        note: getTag('note') || getTag('result')
      });
    }

    const stripped = stripClaudeInternalTags(
      src.replace(/<task-notification>[\s\S]*?<\/task-notification>/gi, '')
    );
    return { notifications, humanText: stripped };
  }

  // The Hub sends these as real turns. Keep their ordinals for editing later prompts,
  // but keep them out of chat and reply suggestions.
  function hasRecoveryIntro(text) {
    const prefix = /^continue\s+[-–—]\s+Note:\s+/i.exec(text);
    if (!prefix) return false;
    const note = text.slice(prefix[0].length);
    return (
      /^the previous request (?:stopped on a usage limit|failed with a network error)\b/i.test(note) ||
      /^the previous response stream was interrupted\b/i.test(note) ||
      /^the (?:Claude Code process|Codex engine) stopped\b/i.test(note) ||
      /^the (?:subagent|background task) .+ was interrupted when its Claude Code process restarted\b/i.test(note) ||
      /^a background task notification arrived after a Claude Code restart\b/i.test(note) ||
      /^a scheduled wakeup was missed while the Claude Code process was restarting\b/i.test(note)
    );
  }

  // A suggested follow-up can contain just one sentence from a recovery note.
  const recoverySentences = new Set([
    'The limit has reset.',
    'THEO switched to a standby account that has room for this model.',
    'The owner asked to resume now; if the limit still holds, this request may stop on it again.',
    'Carry on from where you stopped; re-run or re-check anything that may have been cut off.',
    'Carry on from where you stopped; re-run or re-check any command that may have been cut off.',
    'Re-check anything that may have been cut off, then carry on.',
    'Check whether it finished or changed anything, re-run it if it is still needed, then carry on.',
    'Re-run it if it is still needed, then carry on.',
    'Read it, re-run anything it says was cut off if it is still needed, then carry on.'
  ].map(normalizePromptSentence));

  function isRecoveryPrompt(text) {
    const body = text.replace(/^<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>$/i, '$1');
    return hasRecoveryIntro(body) && /(?:cut off|carry on|each step finishes quickly)\.$/i.test(body);
  }

  function isRecoverySuggestion(text) {
    return hasRecoveryIntro(text) || recoverySentences.has(normalizePromptSentence(text));
  }

  function isNonSubstantiveUserTurn(m) {
    if (!m) return true;
    if (m.role === 'checkpoint' || m.kind === 'task-notification') return true;
    if (m.role !== 'user') return false;
    const { humanText } = extractTaskNotificationsFromText(m.text || '', m.taskNotifications);
    const hasSpecialUserMarkup = Boolean(
      /^\/compact\b/i.test(humanText) ||
        /\[LIVE WORKSTATION CONTEXT/i.test(m.text || '') ||
        /\[Attached Files saved on workstation\]/i.test(m.text || '')
    );
    return !humanText && !hasSpecialUserMarkup;
  }

  function renderTaskNotificationsHtml(notifications, turnIdKey, createdAt = '', savedOpenMap = null) {
    if (!Array.isArray(notifications) || notifications.length === 0) return '';
    const relTime = formatTurnTimestamp(createdAt);
    return notifications
      .map((tn, idx) => {
        const statusKey = tn.status === 'completed' || tn.status === 'done'
          ? 'completed'
          : tn.status === 'failed' || tn.status === 'error'
            ? 'failed'
            : tn.status === 'stopped' || tn.status === 'cancelled'
              ? 'stopped'
              : 'info';
        const statusLbl = statusKey === 'completed'
          ? 'Completed'
          : statusKey === 'failed'
            ? 'Failed'
            : statusKey === 'stopped'
              ? 'Stopped'
              : 'Notice';
        const shownIds = tn.taskIds.slice(0, 2);
        const extraIdCount = Math.max(0, tn.taskIds.length - shownIds.length);
        const idsHtml = shownIds.length
          ? `${shownIds.map((id) => `<span class="vs-tn-id mono">${S.esc(id)}</span>`).join('')}${extraIdCount > 0 ? `<span class="vs-tn-id tabular">+${extraIdCount}</span>` : ''}`
          : '';
        const summaryTxt = tn.summary || (shownIds.length ? `Background task ${shownIds.join(', ')} ${statusLbl.toLowerCase()}` : 'Background task update');
        const headHtml = `
          <span class="vs-tn-ico" aria-hidden="true">${S.UI_ICONS.terminal}</span>
          <span class="vs-tn-badge is-${statusKey}">${S.esc(statusLbl)}</span>
          <span class="vs-tn-summary">${S.esc(summaryTxt)}</span>
          ${idsHtml}
          ${idx === 0 && relTime ? `<span class="vs-tn-time tabular">${S.esc(relTime)}</span>` : ''}
        `;
        if (!tn.note) {
          return `<div class="vs-task-notif-card is-static"><div class="vs-task-notif-summary">${headHtml}</div></div>`;
        }
        const tnKey = `${turnIdKey}:tn:${idx}`;
        const isOpen = Boolean(savedOpenMap && savedOpenMap.get(tnKey) === true);
        return `
          <details class="vs-task-notif-card" data-chat-detail-key="${S.esc(tnKey)}" data-rendered-open="${isOpen ? '1' : '0'}"${isOpen ? ' open' : ''}>
            <summary class="vs-task-notif-summary">${headHtml}<span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span></summary>
            <div class="vs-task-notif-body">${S.esc(tn.note)}</div>
          </details>
        `;
      })
      .join('');
  }

  function cleanUserPromptPreview(rawText) {
    const { notifications, humanText } = extractTaskNotificationsFromText(rawText);
    let text = humanText;
    if (!text && notifications.length > 0) {
      return (notifications[0].summary || 'Background task update').replace(/\s+/g, ' ').trim();
    }
    if (!text) return '';
    if (/^\/compact\b/i.test(text) && text.length <= 24) return '/compact';
    const REF_CTX_TAIL_RE = /(?:^|\r?\n)\[Referenced Session Context\]:\s*[\s\S]*?(?=\r?\n+\[Attached Files saved on workstation\]:|$)/i;
    const ctxMatch = text.match(/^\[LIVE WORKSTATION CONTEXT(?:\s*[—-]\s*([^\]]+))?\]\s*\r?\n([\s\S]*?)(?:\r?\n\s*\r?\n|$)/i);
    if (ctxMatch) {
      text = text.slice(ctxMatch[0].length).trim();
    }
    const refCtxMatch = text.match(REF_CTX_TAIL_RE);
    if (refCtxMatch) {
      text = (text.slice(0, refCtxMatch.index) + text.slice(refCtxMatch.index + refCtxMatch[0].length)).trim();
    }
    const attachMatch = text.match(/\r?\n*\[Attached Files saved on workstation\]:\s*([\s\S]*?)\s*$/i);
    if (attachMatch) {
      text = text.slice(0, attachMatch.index).trim();
    }
    return text.replace(/\s+/g, ' ').trim() || 'Workstation context prompt';
  }

  const USER_ATTACH_IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;

  // A screenshot sent with a prompt: a thumbnail that opens full screen, hydrated like an
  // inline reply image (hydrateChatInlineImages, md-img-lightbox). Until the PC hands the
  // image over it is the plain name chip, so a failed or slow load never moves the layout.
  function renderUserAttachImageHtml(af, sessionId = '') {
    const target = String(af?.path || '').trim();
    const name = String(af?.name || '').trim() || extractInlineImageBaseName(target);
    const thumbId = S.computePreviewLookupKeyClient ? S.computePreviewLookupKeyClient(target) : '';
    const cachedUrl = thumbId && S.getCachedInlineImageUrl ? S.getCachedInlineImageUrl(thumbId) : '';
    const cleanSid = String(sessionId || '').trim();
    const sidAttr = cleanSid ? ` data-inline-img-session="${S.esc(cleanSid)}"` : '';
    const cachedAttrs = cachedUrl ? ` data-img-hydrated="1" data-resolved-img-url="${S.esc(cachedUrl)}"` : '';
    const imgHtml = cachedUrl
      ? `<img class="md-inline-img" src="${S.esc(cachedUrl)}" alt="${S.esc(name)}" decoding="async">`
      : `<img class="md-inline-img" alt="${S.esc(name)}" decoding="async" hidden>`;
    const chipHtml = `<span class="user-attach-chip"><span class="mono">${S.esc(name)}</span></span>`;
    return `<span class="md-inline-img-card is-inline user-attach-img" data-inline-img-src="${S.esc(target)}" data-inline-img-cap="${S.esc(name)}"${sidAttr}${cachedAttrs}><button type="button" class="md-inline-img-btn" data-zoom-inline-img="1" aria-label="${S.esc(`View ${name} full screen`)}"${cachedUrl ? '' : ' hidden'}>${imgHtml}</button><span class="md-inline-img-fallback"${cachedUrl ? ' hidden' : ''}>${chipHtml}</span></span>`;
  }

  function buildUserTurnParts(rawText, turnIdKey, createdAt = '', savedOpenMap = null, sessionId = '') {
    let text = String(rawText || '').trim();
    const tsMs = parseTurnTimestampMs(createdAt);
    const relTime = tsMs > 0 ? S.timeAgo(tsMs) : '';
    if (/^\/compact\b/i.test(text) && text.length <= 24) {
      return {
        isCompactCmd: true,
        cleanPromptText: '',
        rawAttachBlock: '',
        attachedFiles: [],
        attachHtml: '',
        ctxHtml: '',
        tsMs,
        relTime,
        innerHtml: '<div class="user-compact-cmd-wrap"><span class="user-compact-cmd-pill mono">/compact</span></div>'
      };
    }

    let ctxHeader = '';
    let ctxBody = '';
    const ctxMatch = text.match(/^\[LIVE WORKSTATION CONTEXT(?:\s*[—-]\s*([^\]]+))?\]\s*\r?\n([\s\S]*?)(?:\r?\n\s*\r?\n|$)/i);
    if (ctxMatch) {
      ctxHeader = String(ctxMatch[1] || 'Live').trim();
      ctxBody = String(ctxMatch[2] || '').trim();
      text = text.slice(ctxMatch[0].length).trim();
    }

    let refCtxBody = '';
    const refCtxRe = /(?:^|\r?\n)\[Referenced Session Context\]:\s*([\s\S]*?)(?=\r?\n+\[Attached Files saved on workstation\]:|$)/i;
    const refCtxMatch = text.match(refCtxRe);
    if (refCtxMatch) {
      refCtxBody = String(refCtxMatch[1] || '').trim();
      text = (text.slice(0, refCtxMatch.index) + text.slice(refCtxMatch.index + refCtxMatch[0].length)).trim();
    }

    const attachedFiles = [];
    let rawAttachBlock = '';
    const attachMatch = text.match(/\r?\n*\[Attached Files saved on workstation\]:\s*([\s\S]*?)\s*$/i);
    if (attachMatch) {
      rawAttachBlock = attachMatch[0].trim();
      const rawList = String(attachMatch[1] || '').split(/\r?\n/);
      let inFence = false;
      for (const line of rawList) {
        if (/^\s*```/.test(line)) {
          inFence = !inFence;
          continue;
        }
        if (inFence) continue;
        const mFile = line.match(/^\s*-\s*([^:]+):\s*['"`]?([^'"`]+?)['"`]?\s*$/);
        if (mFile) {
          attachedFiles.push({
            name: mFile[1].trim(),
            path: mFile[2].trim()
          });
        }
      }
      text = text.slice(0, attachMatch.index).trim();
    }

    const ctxKey = `${turnIdKey}:userctx`;
    const isCtxOpen = Boolean(savedOpenMap && savedOpenMap.get(ctxKey) === true);
    const ctxHtml = ctxBody
      ? `<details class="user-ctx-chip" data-chat-detail-key="${S.esc(ctxKey)}" data-rendered-open="${isCtxOpen ? '1' : '0'}"${isCtxOpen ? ' open' : ''}>
          <summary class="user-ctx-summary">
            <span>Workstation Context${ctxHeader ? ` · ${S.esc(ctxHeader)}` : ''}</span>
            <span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
          </summary>
          <div class="user-ctx-body mono">${S.esc(ctxBody)}</div>
        </details>`
      : '';

    const refCtxKey = `${turnIdKey}:refctx`;
    const isRefCtxOpen = Boolean(savedOpenMap && savedOpenMap.get(refCtxKey) === true);
    const refCtxHtml = refCtxBody
      ? `<details class="user-ctx-chip" data-chat-detail-key="${S.esc(refCtxKey)}" data-rendered-open="${isRefCtxOpen ? '1' : '0'}"${isRefCtxOpen ? ' open' : ''}>
          <summary class="user-ctx-summary">
            <span>Referenced Session Context</span>
            <span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
          </summary>
          <div class="user-ctx-body mono">${S.esc(refCtxBody)}</div>
        </details>`
      : '';

    const attachHtml = attachedFiles.length
      ? `<div class="user-attach-strip">${attachedFiles
          .map((af) =>
            USER_ATTACH_IMAGE_RE.test(String(af.path || ''))
              ? renderUserAttachImageHtml(af, sessionId)
              : `<span class="user-attach-chip"><span class="mono">${S.esc(af.name)}</span></span>`
          )
          .join('')}</div>`
      : '';

    const innerHtml = `
      ${text ? `<div class="turn-text md-rich">${formatUserTurnMarkdown(text)}</div>` : ''}
      ${attachHtml}
      ${ctxHtml}
      ${refCtxHtml}
    `;
    return {
      isCompactCmd: false,
      cleanPromptText: text,
      rawAttachBlock,
      attachedFiles,
      attachHtml,
      ctxHtml,
      refCtxHtml,
      tsMs,
      relTime,
      innerHtml
    };
  }

  function renderUserTurnContentHtml(rawText, turnIdKey, createdAt = '', savedOpenMap = null) {
    return buildUserTurnParts(rawText, turnIdKey, createdAt, savedOpenMap).innerHtml;
  }

  function deriveClientLiveActivity(m, stepToolCalls, threadDetail, isThreadActivelyWorking) {
    if (!isThreadActivelyWorking) return null;
    const tools = Array.isArray(stepToolCalls) ? stepToolCalls : [];
    // Codex transcript cards have no running state. The Hub can echo the last exec as liveActivity
    // until the session row catches up, even after the answer is on screen.
    const tail = tools[tools.length - 1];
    const running = tools.findLast((tool) => tool?.state === 'running');
    const historyOnly = !running && (tail?.state === 'done' ||
      (!tail?.state && /^exec$/i.test(tail?.name || tail?.summary || tail?.label || '')));
    if (historyOnly && !m?.activeTool && !m?.isStreaming && String(m?.text || '').trim()) return null;
    const lastTool = running || (historyOnly ? null : tail);
    const srv = historyOnly ? null : threadDetail?.liveActivity;
    const rawThinking = String(m?.latestThinking || m?.thinking || '').trim();
    // Drawn through formatMarkdownExcerpt (120 characters) where it is shown.
    const lastThoughtLine = (rawThinking.replace(/```[\s\S]*?```/g, '').split(/\r?\n/).filter(Boolean).pop() || '')
      .trim()
      .slice(0, 600);

    let verb = srv?.active && srv?.verb ? String(srv.verb) : 'Thinking…';
    let target = srv?.active && srv?.target ? String(srv.target) : '';
    let file = srv?.active && srv?.file ? String(srv.file) : '';
    let relPath = srv?.active && srv?.relPath ? String(srv.relPath) : '';
    let lineRange = srv?.active && srv?.lineRange ? String(srv.lineRange) : '';
    let kind = srv?.active && srv?.kind ? String(srv.kind) : 'thinking';

    if (lastTool) {
      const k = String(lastTool.kind || 'tool').toLowerCase();
      kind = k;
      file = String(lastTool.file || file || '').trim();
      relPath = String(lastTool.relPath || file || relPath || '').trim();
      lineRange = String(lastTool.lineRange || lineRange || '').trim();
      if (k === 'read' || /view|read/i.test(String(lastTool.name || ''))) {
        verb = 'Reading';
        target = file || lastTool.summary || 'file';
      } else if (k === 'edit' || /edit|replace/i.test(String(lastTool.name || ''))) {
        verb = 'Editing';
        target = file || lastTool.summary || 'file';
      } else if (k === 'write' || /write|create/i.test(String(lastTool.name || ''))) {
        verb = 'Creating';
        target = file || lastTool.summary || 'file';
      } else if (k === 'command' || k === 'cmd' || /command|bash/i.test(String(lastTool.name || ''))) {
        verb = 'Running';
        target = lastTool.summary || lastTool.command || 'command';
      } else if (k === 'search' || /grep|find|search/i.test(String(lastTool.name || ''))) {
        verb = 'Searching';
        target = lastTool.summary || 'workspace';
      } else if (k === 'browser' || /^mcp__(?:chrome-devtools|claude-in-chrome|playwright|puppeteer)__/i.test(String(lastTool.name || ''))) {
        const bFmt = formatBrowserToolFallbackClient(lastTool.name, lastTool.summary || '');
        verb = lastTool.label && /^Browser · /i.test(lastTool.label) ? lastTool.label : bFmt.label;
        target = lastTool.summary || bFmt.summary || 'browser';
        kind = 'browser';
      } else {
        verb = 'Working on';
        target = file || lastTool.summary || lastTool.label || 'step';
      }
    } else if (m?.activeTool) {
      const rawAct = String(m.activeTool).trim();
      const bAct = formatBrowserToolFallbackClient(rawAct, '');
      if (bAct.isBrowser || /^Browser\s*·\s*/i.test(rawAct)) {
        verb = bAct.isBrowser ? bAct.label : rawAct;
        target = '';
        kind = 'browser';
      } else {
        verb = 'Running';
        target = rawAct;
        kind = 'command';
      }
    }

    const cleanTarget = String(target || '')
      .replace(/^(?:Read|Viewed|Analyzed|Updated|Wrote|Pattern)\s+/i, '')
      .trim()
      .slice(0, 96);
    const startIso = m?.startedAt || srv?.startedAt || m?.createdAt || '';
    const run = threadDetail?.id && S.appState?.activeDirectRuns?.find(r => r.threadId === threadDetail.id);
    const parsedStart = Number(run?.startedAt) || (typeof startIso === 'number' ? startIso : Date.parse(startIso));
    const startMs =
      Number.isFinite(parsedStart) && parsedStart > 0 && parsedStart <= Date.now()
        ? parsedStart
        : Date.now() - Math.max(1, Number(m?.turnDurationSec || m?.thinkingDurationSec || 2)) * 1000;
    const elapsedSec = Math.max(1, Math.round((Date.now() - startMs) / 1000));
    const elapsedLabel =
      elapsedSec >= 60
        ? `${Math.floor(elapsedSec / 60)}m ${String(elapsedSec % 60).padStart(2, '0')}s`
        : `${elapsedSec}s`;

    return {
      verb,
      target: cleanTarget,
      file,
      relPath,
      lineRange,
      kind,
      thoughtPreview: srv?.thoughtPreview || lastThoughtLine,
      stepCount: Math.max(Number(m?.totalTurnTools || 0), tools.length, Number(srv?.stepCount || 0)),
      startMs,
      elapsedLabel
    };
  }

  // The live status line: the last line of a working turn, under its reply and its steps. Spinner, what it is doing
  // now, then time and counts on the right ("1m 57s · 34 steps · 5 commands"). Clicking it opens the full step log
  // above it (or the thought, before any step). countsHtml comes from buildWorkCountsParts, so the line and the
  // finished turn's "Worked for" line count the same way.
  function renderLiveActivityBarHtml(liveAct, turnIdKey, isExpanded = false, countsHtml = '') {
    if (!liveAct) return '';
    const targetBadgeHtml = liveAct.file
      ? `<span class="vs-live-target-chip mono" data-preview-file="${S.esc(liveAct.relPath || liveAct.file)}">${S.esc(liveAct.file)}${liveAct.lineRange ? `<span class="vs-live-range">#${S.esc(liveAct.lineRange)}</span>` : ''}</span>`
      : liveAct.target
        ? `<span class="vs-live-target-text mono">${S.esc(liveAct.target)}</span>`
        : '';
    const subPreview =
      !liveAct.file && !liveAct.target && liveAct.thoughtPreview
        ? `<span class="vs-live-thought-sub">${formatMarkdownExcerpt(liveAct.thoughtPreview, { max: 120 })}</span>`
        : '';

    return `
      <div class="vs-live-activity-row" data-dp-key="turn-live-act" data-live-activity-row="1">
        <button type="button" class="vs-live-activity-bar${isExpanded ? ' is-expanded' : ''}" aria-expanded="${isExpanded ? 'true' : 'false'}" data-toggle-live-trace="${S.esc(turnIdKey)}">
          <span class="vs-live-spinner" aria-hidden="true"></span>
          <span class="vs-live-verb vs-shimmer-text">${S.esc(liveAct.verb)}</span>
          ${targetBadgeHtml}
          ${subPreview}
          <span class="vs-live-meta tabular">
            <span class="vs-live-elapsed" data-micro-tip="Elapsed turn time" data-live-elapsed-start="${Number(liveAct.startMs || Date.now())}">${S.esc(liveAct.elapsedLabel)}</span>
            ${
              countsHtml
                ? `<span class="vs-live-sep" aria-hidden="true">·</span><span class="vs-live-counts">${countsHtml}</span>`
                : liveAct.stepCount > 0
                  ? `<span class="vs-live-sep" aria-hidden="true">·</span><span class="vs-live-counts"><span>${liveAct.stepCount} ${liveAct.stepCount === 1 ? 'step' : 'steps'}</span></span>`
                  : ''
            }
          </span>
          <span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
        </button>
      </div>
    `;
  }

  // foldIntoLiveLine: the turn's live status line already says "Thinking…" with this thought's last line (no step
  // yet), so the closed card steps aside (CSS .is-in-live-line) and that line opens it.
  function renderCompactedThoughtHtml({ m, turnIdKey, isLastTurn, isActivelyWorking, cleanedText, hasTurnQuestions, savedOpenMap, isStreamingTurn = false, foldIntoLiveLine = false }) {
    const rawBlocks =
      Array.isArray(m?.thoughtBlocks) && m.thoughtBlocks.length
        ? m.thoughtBlocks.filter((b) => b && String(b.text || '').trim())
        : m?.thinking
          ? [{ text: String(m.thinking), durationSec: Number(m.thinkingDurationSec || 0) }]
          : !cleanedText && !hasTurnQuestions && m?.latestThinking
            ? [{ text: String(m.latestThinking), durationSec: 0 }]
            : [];
    if (!rawBlocks.length) return '';

    const thinkKey = `${turnIdKey}:think`;
    const isThinkOpen = Boolean(savedOpenMap && savedOpenMap.get(thinkKey) === true);
    const isLiveThinking = Boolean(isLastTurn && isActivelyWorking && !cleanedText && !hasTurnQuestions);
    const totalSec = Math.max(
      0,
      Math.round(
        Number(
          m?.thinkingDurationSec ||
            rawBlocks.reduce((acc, b) => acc + Number(b.durationSec || 0), 0) ||
            0
        )
      )
    );
    const labelTxt = isLiveThinking
      ? 'Thinking…'
      : totalSec > 0
        ? `Thought for ${totalSec}s`
        : rawBlocks.length > 1
          ? `Thought (${rawBlocks.length} steps)`
          : 'Thought process';

    const lastBlockTxt = String(rawBlocks[rawBlocks.length - 1]?.text || '').trim();
    // The summary line is the thought's last line through the excerpt path (marks rendered, names like user_id kept).
    const previewLastLine = lastBlockTxt.split(/\n+/).filter(Boolean).pop() || '';
    const previewHtml = previewLastLine ? formatMarkdownExcerpt(previewLastLine, { max: 96 }) : '';

    const stepsBodyHtml =
      rawBlocks.length > 1
        ? rawBlocks
            .map((b, idx) => {
              const stepTitle = extractThoughtStepTitle(b.text);
              return `
                <div class="vs-thought-step">
                  <div class="vs-thought-step-head">
                    <span class="vs-thought-step-dot" aria-hidden="true"></span>
                    <span class="vs-thought-step-meta tabular">Step ${idx + 1}${stepTitle ? ` · ${formatMarkdownExcerpt(stepTitle, { max: 56 })}` : ''}${b.durationSec ? ` · ${Math.round(Number(b.durationSec))}s` : ''}</span>
                  </div>
                  <div class="vs-thought-step-text md-rich"${idx === rawBlocks.length - 1 && isStreamingTurn ? ' data-stream-think-body="1"' : ''}>${formatTurnMarkdown(String(b.text || '').trim())}</div>
                </div>
              `;
            })
            .join('')
        : `<div class="vs-thought-step-text md-rich"${isStreamingTurn ? ' data-stream-think-body="1"' : ''}>${formatTurnMarkdown(lastBlockTxt)}</div>`;

    return `
      <details class="vs-thought-card thinking-details${isStreamingTurn ? ' is-streaming' : ''}${isLiveThinking && foldIntoLiveLine ? ' is-in-live-line' : ''}" data-dp-key="turn-think" data-chat-detail-key="${S.esc(thinkKey)}" data-rendered-open="${isThinkOpen ? '1' : '0'}"${isStreamingTurn ? ' data-stream-think-wrap="1"' : ''}${isThinkOpen ? ' open' : ''}>
        <summary class="vs-thought-summary">
          <svg class="vs-thought-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 4.8v3.4l2.2 1.3"/></svg>
          <span class="vs-thought-lbl tabular">${S.esc(labelTxt)}</span>
          ${rawBlocks.length > 1 ? `<span class="vs-thought-step-pill tabular">${rawBlocks.length} steps</span>` : ''}
          ${previewHtml ? `<span class="vs-thought-preview"${isStreamingTurn ? ' data-stream-think-preview="1"' : ''}>${previewHtml}</span>` : ''}
          <span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
        </summary>
        <div class="vs-thought-body">${stepsBodyHtml}</div>
      </details>
    `;
  }

  function renderInlineSubagentsHtml(toolCalls, sessionBgTasks, sessionId, provKey) {
    const subCalls = (Array.isArray(toolCalls) ? toolCalls : []).filter(
      (tc) => tc && tc.kind === 'subagent'
    );
    if (!subCalls.length) return '';
    const allTasks = sessionBgTasks?.allTasks || [];
    const cards = subCalls
      .map((sc, idx) => {
        const rawName = String(sc.name || '').toLowerCase();
        const isDefine = rawName === 'define_subagent';
        const isSendMsg = rawName === 'send_message';
        const convId = String(sc.subagentConversationId || '').trim();
        const matchedTask = allTasks.find(
          (t) =>
            (convId && (t.id === convId || t.subagentConversationId === convId)) ||
            (sc.id && t.id === sc.id) ||
            (sc.subagentRole && t.subagentRole === sc.subagentRole)
        );
        const isRunning = matchedTask?.state === 'running';
        const roleTitle =
          sc.subagentRole ||
          matchedTask?.subagentRole ||
          sc.summary ||
          sc.label ||
          (isDefine ? 'Defined Subagent' : 'Side Agent');
        const agentType = sc.subagentType || matchedTask?.subagentType || '';
        const promptPreview = String(sc.subagentPrompt || sc.command || matchedTask?.command || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 190);
        const inspectTargetId = String(matchedTask?.id || convId || sc.id || `subagent-${idx}`);
        const hasLinkedThread = Boolean(
          convId && (S.appState?.rows || []).some((r) => r && r.id === convId)
        );
        const badgeLbl = isDefine
          ? 'Defined'
          : isSendMsg
            ? 'Message'
            : isRunning
              ? '● Running'
              : 'Side Agent';
        return `
          <div class="vs-subagent-card${isRunning ? ' is-running' : ''}">
            <div class="vs-subagent-top">
              <span class="vs-subagent-left">
                <span class="vs-subagent-badge">${S.esc(badgeLbl)}</span>
                <span class="vs-subagent-role">${S.esc(roleTitle)}</span>
                ${agentType ? `<span class="vs-subagent-type">${S.esc(agentType)}</span>` : ''}
              </span>
              <span class="vs-subagent-actions">
                <button type="button" class="insp-mini-btn" data-insp-open-agent="${S.esc(inspectTargetId)}" data-sess-id="${S.esc(sessionId)}" data-session-prov="${provKey}">Inspect Trace</button>
                ${hasLinkedThread ? `<button type="button" class="insp-mini-btn" data-open-conv="${S.esc(convId)}">Open Thread</button>` : ''}
                ${isRunning && matchedTask?.id ? `<button type="button" class="ide-bg-stop" style="display:inline-flex" data-bg-act="stop-task" data-sess-id="${S.esc(sessionId)}" data-task-id="${S.esc(matchedTask.fullId || matchedTask.id)}" data-prov="${provKey}">■ Stop</button>` : ''}
              </span>
            </div>
            ${promptPreview ? `<div class="vs-subagent-prompt">${S.esc(promptPreview)}</div>` : ''}
          </div>
        `;
      })
      .join('');
    return `<div class="vs-subagents-stack" data-dp-key="turn-subagents">${cards}</div>`;
  }

  // The question panel above the message box is the one place a waiting question is answered in the chat (owner
  // 2026-12-10: the same question drawn as a chat card and again as a panel looked "ugly and cheap"). The session it
  // shows a question for draws that question in its stream as one waiting line (renderInteractiveQuestionCardHtml
  // `docked`); any other pane, the Inbox and Pulse keep the full card. Only the question the panel shows docks: a chat
  // card asking other questions (a reply's question while the panel shows a later request), or a second pending
  // request with its own id, keeps its full card in the chat.
  let questionDockShownSid = '';
  let questionDockShownAppId = '';
  let questionDockShownSig = '';

  function isQuestionDockedFor(paneTid, questions, approvalId) {
    if (!paneTid || !questionDockShownSid || paneTid !== questionDockShownSid) return false;
    const sig = buildQuestionPromptSignature(questions);
    if (questionDockShownSig && sig && sig !== questionDockShownSig) return false;
    const reqId = String(approvalId || '');
    if (reqId && questionDockShownAppId && reqId !== questionDockShownAppId) return false;
    return true;
  }

  function renderChatQuestionDock(activeRow, messages, matchingQuestionApproval, provKey, isNewDraft) {
    questionDockShownSid = '';
    questionDockShownAppId = '';
    questionDockShownSig = '';
    const shown = renderChatQuestionDockPanel(activeRow, messages, matchingQuestionApproval, provKey, isNewDraft);
    questionDockShownSid = shown ? String(activeRow?.id || '') : '';
    questionDockShownAppId = shown ? String(shown.appId || '') : '';
    questionDockShownSig = shown ? String(shown.sig || '') : '';
    bindQuestionDockKeyboard();
    // A lifted card that was just redrawn (another question, or the panel closed) is fitted again or put back
    if (qDockKbFollowing) scheduleQuestionDockKeyboardSync();
    return Boolean(shown);
  }

  // Phone keyboard over the question panel (owner 2026-12-11, "Build #2"). A phone's keyboard covers the bottom of the
  // screen without making the page shorter (iOS, and Android Chrome by default): only window.visualViewport shrinks.
  // The panel sits above the message box, so it went under the keyboard with its Next / Submit out of reach. While
  // anything in the panel has focus and the keyboard is up, the card (.is-kb-lifted, css/theo.css) sits just above
  // the keyboard and shrinks to the height the keyboard leaves. The panel keeps its height in the column, so the chat
  // behind it does not move; the card never goes lower than its own place, so it comes down with the keyboard and
  // lands where it was. A desktop never lifts: no keyboard covers it, and a pinch zoom is not a keyboard.
  const Q_DOCK_KB_MIN_COVER = 100; // px the keyboard must cover (an iPad's shortcut bar over a hardware keyboard does not)
  const Q_DOCK_KB_GAP = 6; // px kept between the card and the keyboard, and the card and the top of what shows
  const Q_DOCK_KB_MIN_H = 120;
  const Q_DOCK_KB_PROPS = ['--q-kb-hold-h', '--q-kb-left', '--q-kb-right', '--q-kb-bottom', '--q-kb-max-h'];
  let qDockKbBound = false;
  let qDockKbViewport = null; // the visualViewport followed while the panel has focus (read fresh on every focus)
  let qDockKbFollowing = false;
  let qDockKbFitted = { card: null, height: -1 }; // the card and visible height the typing box was last fitted to
  let qDockKbHeldFor = ''; // the window size the panel's held height was measured at (a turned phone measures again)
  let qDockKbRaf = 0;

  function bindQuestionDockKeyboard() {
    if (qDockKbBound || typeof document === 'undefined') return;
    const dock = S.$('chat-question-dock');
    if (!dock) return;
    qDockKbBound = true;
    dock.addEventListener('focusin', () => {
      followQuestionDockViewport(true);
      scheduleQuestionDockKeyboardSync();
    });
    // Focus moving between the panel's own boxes and buttons settles before the next frame reads it
    dock.addEventListener('focusout', () => scheduleQuestionDockKeyboardSync());
  }

  function followQuestionDockViewport(on) {
    const vv = on && typeof window !== 'undefined' ? window.visualViewport || null : null;
    if (on === qDockKbFollowing && vv === qDockKbViewport) return;
    if (qDockKbViewport) {
      qDockKbViewport.removeEventListener('resize', onQuestionDockViewportChange);
      qDockKbViewport.removeEventListener('scroll', onQuestionDockViewportChange);
    }
    if (qDockKbFollowing) window.removeEventListener('resize', onQuestionDockViewportChange);
    qDockKbViewport = vv;
    qDockKbFollowing = Boolean(on);
    if (vv) {
      vv.addEventListener('resize', onQuestionDockViewportChange);
      vv.addEventListener('scroll', onQuestionDockViewportChange);
    }
    if (qDockKbFollowing) window.addEventListener('resize', onQuestionDockViewportChange);
  }

  function onQuestionDockViewportChange() {
    scheduleQuestionDockKeyboardSync();
  }

  function scheduleQuestionDockKeyboardSync() {
    if (qDockKbRaf) return;
    qDockKbRaf = requestAnimationFrame(() => {
      qDockKbRaf = 0;
      syncQuestionDockKeyboard();
    });
  }

  // The part of the layout the keyboard leaves showing, in the page's own coordinates (getBoundingClientRect's and
  // position: fixed's): from the visual viewport's top to its bottom. Null while no keyboard covers the screen.
  function questionDockKeyboardBand() {
    const vv = qDockKbViewport;
    if (!vv) return null;
    const scale = Number(vv.scale) || 1;
    if (Math.abs(scale - 1) > 0.05) return null;
    const layoutH = Number(window.innerHeight) || 0;
    const height = Number(vv.height) || 0;
    if (!(layoutH > 0) || !(height > 0) || layoutH - height <= Q_DOCK_KB_MIN_COVER) return null;
    const top = Math.max(0, Number(vv.offsetTop) || 0);
    return { top, bottom: top + height, height };
  }

  function dropQuestionDockLift(dock) {
    if (!dock) return;
    dock.classList.remove('is-kb-lifted');
    Q_DOCK_KB_PROPS.forEach((p) => dock.style.removeProperty(p));
    qDockKbFitted = { card: null, height: -1 };
    qDockKbHeldFor = '';
  }

  function syncQuestionDockKeyboard() {
    const dock = S.$('chat-question-dock');
    if (!dock) return;
    const card = dock.querySelector(':scope > .q-dock-card');
    const ae = document.activeElement;
    const focusIn = Boolean(!dock.hidden && card && ae && ae !== document.body && dock.contains(ae));
    if (!focusIn) {
      dropQuestionDockLift(dock);
      followQuestionDockViewport(false);
      return;
    }
    const band = questionDockKeyboardBand();
    if (!band) {
      dropQuestionDockLift(dock);
      return;
    }
    const layoutKey = `${window.innerWidth}x${window.innerHeight}`;
    if (dock.classList.contains('is-kb-lifted') && qDockKbHeldFor !== layoutKey) {
      // Turned with the keyboard up: the height held for the other orientation would squeeze or stretch the chat
      dock.classList.remove('is-kb-lifted');
      dock.style.removeProperty('--q-kb-hold-h');
    }
    if (!dock.classList.contains('is-kb-lifted')) {
      // Held before the card leaves the column: the chat keeps its height and scroll while the keyboard is up
      dock.style.setProperty('--q-kb-hold-h', `${dock.offsetHeight}px`);
      dock.classList.add('is-kb-lifted');
      qDockKbHeldFor = layoutKey;
    }
    const dr = dock.getBoundingClientRect();
    const cs = getComputedStyle(dock);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const padB = parseFloat(cs.paddingBottom) || 0;
    const layoutW = document.documentElement.clientWidth || window.innerWidth || 0;
    // Just above the keyboard, but never below the card's own place in the column
    const want = Math.min(dr.bottom - padB, band.bottom - Q_DOCK_KB_GAP);
    const maxH = Math.max(Q_DOCK_KB_MIN_H, Math.floor(want - band.top - Q_DOCK_KB_GAP));
    dock.style.setProperty('--q-kb-left', `${Math.round(dr.left + padL)}px`);
    dock.style.setProperty('--q-kb-right', `${Math.max(0, Math.round(layoutW - dr.right + padR))}px`);
    dock.style.setProperty('--q-kb-max-h', `${maxH}px`);
    // From the layout viewport's bottom, as position: fixed reads it. Never corrected from the card's own box: while
    // the chat view plays its fadeIn (a translateY on .view-pane) that box is placed by the pane, and a correction
    // taken then would stay wrong after the pane stops moving.
    dock.style.setProperty('--q-kb-bottom', `${Math.round((Number(window.innerHeight) || 0) - want)}px`);
    const fitH = Math.round(band.height);
    if (card !== qDockKbFitted.card || fitH !== qDockKbFitted.height) {
      qDockKbFitted = { card, height: fitH };
      keepQuestionDockTypingBoxInView(card, ae);
    }
  }

  // The box being typed in stays inside the shrunken card, above its pinned Skip / Next row. Only when the visible
  // height changes (or the card is redrawn), so the owner can still scroll the card up to read the question.
  function keepQuestionDockTypingBoxInView(card, ae) {
    if (!card || !ae || !card.contains(ae) || !ae.matches?.('input, textarea')) return;
    const row = ae.closest('.q-dock-other-row, .vs-q-totp-row') || ae;
    const cr = card.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const foot = card.querySelector('.q-dock-foot');
    const ccs = getComputedStyle(card);
    const limitTop = cr.top + (parseFloat(ccs.paddingTop) || 0);
    const limitBottom = foot ? Math.min(cr.bottom, foot.getBoundingClientRect().top) : cr.bottom - (parseFloat(ccs.paddingBottom) || 0);
    if (rr.bottom > limitBottom) {
      card.scrollTop += Math.ceil(rr.bottom - limitBottom) + 4;
    } else if (rr.top < limitTop) {
      card.scrollTop -= Math.ceil(limitTop - rr.top) + 4;
    }
  }

  // Phone keyboard under the message box (owner 2026-12-11: "look at the difference between the keyboard and text box
  // setup for the PWAs and the one of whatsapp"; picked one row while typing). The keyboard shrinks only
  // window.visualViewport, so iOS slid the whole app up to show the box: the top bar went off the screen and a slice
  // of the bottom tabs sat between the box and the keyboard. While the box has focus and a keyboard covers the screen
  // (phone and tablet shell, 1024 px or less), html.composer-kb-open fits the app to what still shows (--kb-vv-h from
  // its top --kb-vv-top), hides the bottom tabs and puts the box on one row: + / text / send, the way WhatsApp does
  // (css/theo.css). The chevron (#btn-composer-kb-more) brings back mode, model and context without closing the
  // keyboard (html.composer-kb-extras, cleared when the keyboard goes). The chat keeps what sat just above the box.
  const COMPOSER_KB_MAX_W = 1024; // the shell with the bottom tabs; a wider window has no on-screen keyboard over it
  const COMPOSER_KB_PROPS = ['--kb-vv-h', '--kb-vv-top'];
  let composerKbViewport = null; // the visualViewport followed while the box has focus (read fresh on every focus)
  let composerKbFollowing = false;
  let composerKbRaf = 0;
  let composerKbFitH = -1; // the visible height the app was last fitted to (-1: not fitted)

  function followComposerKeyboardViewport(on) {
    const vv = on && typeof window !== 'undefined' ? window.visualViewport || null : null;
    if (on === composerKbFollowing && vv === composerKbViewport) return;
    if (composerKbViewport) {
      composerKbViewport.removeEventListener('resize', scheduleComposerKeyboardSync);
      composerKbViewport.removeEventListener('scroll', scheduleComposerKeyboardSync);
    }
    if (composerKbFollowing) window.removeEventListener('resize', scheduleComposerKeyboardSync);
    composerKbViewport = vv;
    composerKbFollowing = Boolean(on);
    if (vv) {
      vv.addEventListener('resize', scheduleComposerKeyboardSync);
      vv.addEventListener('scroll', scheduleComposerKeyboardSync);
    }
    if (composerKbFollowing) window.addEventListener('resize', scheduleComposerKeyboardSync);
  }

  function scheduleComposerKeyboardSync() {
    if (composerKbRaf) return;
    composerKbRaf = requestAnimationFrame(() => {
      composerKbRaf = 0;
      syncComposerKeyboard();
    });
  }

  // A layout change under the chat (the app fitted or let go, the box one row or two) keeps what sat just above the
  // box where it was: the distance from the stream's end is the same after as before.
  function keepChatStreamEndWhile(change) {
    const streamEl = S.$('chat-stream');
    const dist = streamEl && streamEl.clientHeight > 0 ? getChatStreamDistFromBottom(streamEl) : null;
    change();
    if (streamEl && dist !== null && streamEl.clientHeight > 0) {
      streamEl.scrollTop = Math.max(0, streamEl.scrollHeight - streamEl.clientHeight - dist);
    }
  }

  function dropComposerKeyboard() {
    const root = document.documentElement;
    if (!root.classList.contains('composer-kb-open') && composerKbFitH < 0) return;
    keepChatStreamEndWhile(() => {
      root.classList.remove('composer-kb-open', 'composer-kb-extras');
      COMPOSER_KB_PROPS.forEach((p) => root.style.removeProperty(p));
    });
    composerKbFitH = -1;
    syncComposerKeyboardMoreBtn();
  }

  function syncComposerKeyboard() {
    if (typeof document === 'undefined') return;
    const box = S.$('composer-box');
    const ae = document.activeElement;
    const focusIn = Boolean(box && ae && ae !== document.body && box.contains(ae));
    if (!focusIn) {
      followComposerKeyboardViewport(false);
      dropComposerKeyboard();
      return;
    }
    if (!composerKbFollowing) followComposerKeyboardViewport(true);
    // The same band the question panel reads: no keyboard, a pinch zoom or a hardware keyboard's shortcut bar is none
    const vv = composerKbViewport;
    const scale = Number(vv?.scale) || 1;
    const layoutH = Number(window.innerHeight) || 0;
    const height = Number(vv?.height) || 0;
    const covered = Boolean(vv) && Math.abs(scale - 1) <= 0.05 && layoutH > 0 && height > 0 && layoutH - height > Q_DOCK_KB_MIN_COVER;
    if (!covered || (Number(window.innerWidth) || 0) > COMPOSER_KB_MAX_W) {
      dropComposerKeyboard();
      return;
    }
    const root = document.documentElement;
    const fitH = Math.round(height);
    const top = Math.max(0, Math.round(Number(vv.offsetTop) || 0));
    root.style.setProperty('--kb-vv-top', `${top}px`);
    if (fitH !== composerKbFitH || !root.classList.contains('composer-kb-open')) {
      keepChatStreamEndWhile(() => {
        root.style.setProperty('--kb-vv-h', `${fitH}px`);
        root.classList.add('composer-kb-open');
      });
      composerKbFitH = fitH;
      syncComposerKeyboardMoreBtn();
    }
  }

  function syncComposerKeyboardMoreBtn() {
    const btn = S.$('btn-composer-kb-more');
    if (!btn) return;
    const open = document.documentElement.classList.contains('composer-kb-extras');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Hide mode, model and context' : 'Show mode, model and context');
    btn.setAttribute('data-micro-tip', open ? 'Hide mode and model' : 'Mode, model and context');
  }

  function toggleComposerKeyboardExtras() {
    const root = document.documentElement;
    if (!root.classList.contains('composer-kb-open')) return;
    // A phone has its tools row above the field whether or not the keyboard is up: there is no second row to bring back
    if (S.isPhoneHome?.()) return;
    keepChatStreamEndWhile(() => root.classList.toggle('composer-kb-extras'));
    syncComposerKeyboardMoreBtn();
  }

  // Phone keyboard under Search sessions (owner 2026-12-19, iPhone screenshots: the field clipped by the keyboard and
  // its arrows / checkmark bar; docs/mobile-sessions-polish.md). The field is the last row of the phone's Sessions
  // screen, so the keyboard covered it, or iOS slid the app up to show it and the heading left the screen. While the
  // field has focus, shows, and a keyboard covers the screen, html.sessions-kb-open is set with what still shows
  // (--sessions-vv-h from its top --sessions-vv-top) and css/theo.css fits the app to that; all three are cleared the
  // moment any of it stops being true. Focus and the keyboard only: search mode, Cancel and the query belong to
  // js/views.js. One field owns the fit at a time: the message box (composer-kb-open) and the question panel
  // (is-kb-lifted) read their own focus the same way, so focus moving from this field to the message box (New, tapped
  // while searching) hands the fit over in one frame. Nothing is listened to while the field is not focused, so open
  // and close cycles leave nothing behind; the phone's own zoom and scroll are never touched.
  const SESSIONS_KB_PROPS = ['--sessions-vv-h', '--sessions-vv-top'];
  // iOS reports the slide and the shrink up to about half a second after focus, and can move what shows with no event
  // at all: a few measured re-reads after focus (and after the app comes back to the front), never a timer that stays
  const SESSIONS_KB_SETTLE_MS = [120, 400, 900];
  let sessionsKbBound = false;
  let sessionsKbViewport = null; // the visualViewport followed while the field has focus (read fresh on every focus)
  let sessionsKbFollowing = false;
  let sessionsKbRaf = 0;
  let sessionsKbTimers = [];

  function bindSessionsKeyboard() {
    if (sessionsKbBound || typeof document === 'undefined') return;
    sessionsKbBound = true;
    // On the document, by id: the one pair of listeners that stays, whatever the Sessions layout does with the row
    document.addEventListener('focusin', (e) => {
      if (e.target?.id !== 'sess-search-input') return;
      followSessionsKeyboardViewport(true);
      settleSessionsKeyboard();
      scheduleSessionsKeyboardSync();
    });
    document.addEventListener('focusout', (e) => {
      if (e.target?.id === 'sess-search-input') scheduleSessionsKeyboardSync();
    });
  }

  function onSessionsKeyboardReturn() {
    if (typeof document !== 'undefined' && document.hidden) return;
    settleSessionsKeyboard();
    scheduleSessionsKeyboardSync();
  }

  function followSessionsKeyboardViewport(on) {
    const vv = on && typeof window !== 'undefined' ? window.visualViewport || null : null;
    if (on === sessionsKbFollowing && vv === sessionsKbViewport) return;
    if (sessionsKbViewport) {
      sessionsKbViewport.removeEventListener('resize', scheduleSessionsKeyboardSync);
      sessionsKbViewport.removeEventListener('scroll', scheduleSessionsKeyboardSync);
    }
    if (sessionsKbFollowing) {
      window.removeEventListener('resize', scheduleSessionsKeyboardSync);
      window.removeEventListener('orientationchange', onSessionsKeyboardReturn);
      window.removeEventListener('pageshow', onSessionsKeyboardReturn);
      document.removeEventListener('visibilitychange', onSessionsKeyboardReturn);
    }
    sessionsKbViewport = vv;
    sessionsKbFollowing = Boolean(on);
    if (vv) {
      vv.addEventListener('resize', scheduleSessionsKeyboardSync);
      vv.addEventListener('scroll', scheduleSessionsKeyboardSync);
    }
    if (sessionsKbFollowing) {
      // A turn of the phone and the app coming back to the front are read like a keyboard moving: one measured update
      window.addEventListener('resize', scheduleSessionsKeyboardSync);
      window.addEventListener('orientationchange', onSessionsKeyboardReturn);
      window.addEventListener('pageshow', onSessionsKeyboardReturn);
      document.addEventListener('visibilitychange', onSessionsKeyboardReturn);
    } else {
      sessionsKbTimers.forEach((t) => clearTimeout(t));
      sessionsKbTimers = [];
    }
  }

  function settleSessionsKeyboard() {
    sessionsKbTimers.forEach((t) => clearTimeout(t));
    sessionsKbTimers = SESSIONS_KB_SETTLE_MS.map((ms) => setTimeout(scheduleSessionsKeyboardSync, ms));
  }

  function scheduleSessionsKeyboardSync() {
    if (sessionsKbRaf) return;
    sessionsKbRaf = requestAnimationFrame(() => {
      sessionsKbRaf = 0;
      syncSessionsKeyboard();
    });
  }

  function dropSessionsKeyboard() {
    const root = document.documentElement;
    root.classList.remove('sessions-kb-open');
    SESSIONS_KB_PROPS.forEach((p) => root.style.removeProperty(p));
  }

  function syncSessionsKeyboard() {
    if (typeof document === 'undefined') return;
    const input = S.$('sess-search-input');
    const focused = Boolean(input && document.activeElement === input);
    const showing = Boolean(focused && input.getClientRects().length > 0);
    if (focused && !showing && S.isPhoneHome?.()) {
      // The Sessions screen left with the caret still in its field (a result opened, Select mode): a field that does
      // not show must not hold the phone's keyboard over the next screen
      input.blur();
    }
    if (!showing || !S.isPhoneHome?.()) {
      if (!showing) followSessionsKeyboardViewport(false);
      dropSessionsKeyboard();
      return;
    }
    if (!sessionsKbFollowing) followSessionsKeyboardViewport(true);
    // The same band the message box and the question panel read: no keyboard, a pinch zoom or a hardware keyboard's
    // shortcut bar is none
    const vv = sessionsKbViewport;
    const scale = Number(vv?.scale) || 1;
    const layoutH = Number(window.innerHeight) || 0;
    const height = Number(vv?.height) || 0;
    const covered = Boolean(vv) && Math.abs(scale - 1) <= 0.05 && layoutH > 0 && height > 0 && layoutH - height > Q_DOCK_KB_MIN_COVER;
    if (!covered) {
      dropSessionsKeyboard();
      return;
    }
    const root = document.documentElement;
    const fitH = `${Math.round(height)}px`;
    const top = `${Math.max(0, Math.round(Number(vv.offsetTop) || 0))}px`;
    // Written only when a number moved: a re-read that finds the same band changes nothing
    if (root.style.getPropertyValue('--sessions-vv-top') !== top) root.style.setProperty('--sessions-vv-top', top);
    if (root.style.getPropertyValue('--sessions-vv-h') !== fitH) root.style.setProperty('--sessions-vv-h', fitH);
    root.classList.add('sessions-kb-open');
  }

  // A change of screen is read at once (js/app.js switchTab): nothing to do unless the field is being followed
  function resyncSessionsKeyboard() {
    if (sessionsKbFollowing || document.documentElement.classList.contains('sessions-kb-open')) scheduleSessionsKeyboardSync();
  }

  // Inline chat session title rename (header). Bound once from js/app.js, at the point its listeners used to be added.
  function bindChatTitleRename() {
    const chatTitleEl = S.$('chat-session-title');
    chatTitleEl?.addEventListener('dblclick', (e) => {
      if (S.isPinLocked() || S.isNewSessionMode()) return;
      if (S.activeIdeRename && S.activeIdeRename.kind === 'chat-session') return;
      const tid = S.cleanTargetThreadId(S.prefs.selectedThreadId);
      if (!tid) return;
      e.preventDefault();
      e.stopPropagation();
      S.beginIdeInlineRename('chat-session', tid);
    });
    chatTitleEl?.addEventListener('keydown', (e) => {
      if (!S.activeIdeRename || S.activeIdeRename.kind !== 'chat-session') return;
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        S.finishIdeInlineRename(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        S.finishIdeInlineRename(false);
      }
    });
    chatTitleEl?.addEventListener('focusout', (e) => {
      // Touch release focuses the phone switcher just before the click handler restores title focus.
      if (e.relatedTarget?.id === 'phone-thread' && e.relatedTarget.contains(chatTitleEl)) return;
      if (S.activeIdeRename && S.activeIdeRename.kind === 'chat-session') {
        S.finishIdeInlineRename(true);
      }
    });
  }

  // Phone message box (html.phone-home; mobile typing wave 1, docs/mobile-typing.md). New and Reply share one layout,
  // keyboard up or down: a tools row (#phone-tools: Auto or the chosen model, the destination of a new draft, @, /,
  // More) above one row with +, the rounded field and the voice or Send button (css/theo.css). Nothing of THEO's sits
  // under that row. Every tool presses the control that already does the work, so there is one set of handlers:
  // #phone-auto presses #composer-model-btn (the settings sheet), #phone-route opens the same sheet, where the Host
  // and Repo selects themselves are moved while the screen is a phone (an expanded-route preference saved on a wider
  // screen opens no second pair here, and is left as it was), @ and / press the + menu's own buttons.
  let phoneRouteSlot = null; // where the Host and Repo selects sit on a wider screen
  let phoneSheetFrom = ''; // which tool opened the settings sheet: 'auto' or 'route'

  function isPhoneSettingsSheetOpen() {
    const modPop = S.$('model-picker-popover');
    return Boolean(modPop && !modPop.hidden && !modPop.classList.contains('accounts-only'));
  }

  let phoneCaret = null;
  function syncPhoneToolsExpanded() {
    const open = isPhoneSettingsSheetOpen();
    const dialog = S.$('model-picker-popover');
    if (dialog && !open && dialog.hasAttribute('aria-modal')) {
      dialog.setAttribute('role', 'menu');
      dialog.removeAttribute('aria-modal');
      if (!phoneCaret && S.isPhoneHome() && S.prefs.activeTab === 'chat' &&
          (document.activeElement === document.body || dialog.contains(document.activeElement))) {
        S.$(phoneSheetFrom === 'route' ? 'phone-route' : 'phone-auto')?.focus({ preventScroll:true });
      }
    }
    if (!open && phoneCaret && S.$('model-picker-popover')?.hidden) {
      const { input, start, end, draft } = phoneCaret;
      phoneCaret = null;
      if (S.isPhoneHome() && !S.isPinLocked() && draft === currentComposerDraftKey() &&
          S.prefs.activeTab === 'chat' && (document.activeElement === document.body ||
          S.$('model-picker-popover').contains(document.activeElement))) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(start, end);
      }
    }
    S.$('phone-auto')?.setAttribute('aria-expanded', String(open && phoneSheetFrom !== 'route'));
    S.$('phone-route')?.setAttribute('aria-expanded', String(open && phoneSheetFrom === 'route'));
  }

  function syncPhoneComposerLayout() {
    if (typeof document === 'undefined') return;
    const phone = Boolean(S.isPhoneHome?.());
    // One answer to "is this a new draft with a destination to choose": the destination button itself
    const phoneRoute = S.$('phone-route');
    const isNewDraft = Boolean(phoneRoute && !phoneRoute.hidden);
    const routingRow = S.$('composer-routing-row');
    const setup = S.$('phone-setup');
    if (routingRow && setup) {
      if (phone && routingRow.parentElement !== setup) {
        if (!phoneRouteSlot) phoneRouteSlot = document.createComment('composer-routing-row');
        routingRow.before(phoneRouteSlot);
        setup.append(routingRow);
      } else if (!phone && routingRow.parentElement === setup && phoneRouteSlot?.parentNode) {
        phoneRouteSlot.after(routingRow);
      }
      if (phone && isNewDraft && isPhoneSettingsSheetOpen()) showPhoneChoice();
      const wantRoute = phone && isNewDraft ? '1' : '0';
      if (setup.dataset.route !== wantRoute) setup.dataset.route = wantRoute;
    }
    const auto = S.$('phone-auto');
    if (auto) {
      const manual = isNewDraft && isPhoneDraftManual();
      const label = isNewDraft && S.prefs.phoneAutoDraft && !manual ? 'Auto' : String(S.$('composer-model-label')?.textContent || '').trim() || 'Auto';
      auto.classList.toggle('is-auto', isNewDraft && S.prefs.phoneAutoDraft && !manual);
      auto.classList.toggle('is-pinned', Boolean(manual && S.newDraftModelOverride?.accountId));
      const lbl = S.$('phone-auto-label');
      if (lbl && lbl.textContent !== label) lbl.textContent = label;
      const name = 'Model and settings: ' + label;
      if (auto.getAttribute('aria-label') !== name) auto.setAttribute('aria-label', name);
    }
    const acct = S.$('composer-account-btn');
    const moreAcct = S.$('phone-more-account');
    if (moreAcct) {
      const acctText = acct && !acct.hidden ? String(acct.textContent || '').replace(/\s+/g, ' ').trim() : '';
      moreAcct.hidden = !acctText;
      const want = !acctText ? '' : /^account\b/i.test(acctText) ? acctText : 'Account · ' + acctText;
      if (moreAcct.textContent !== want) moreAcct.textContent = want;
    }
    syncPhoneToolsExpanded();
    if (!phone) closePhoneToolsMenu();
  }

  function closePhoneToolsMenu(restoreFocus = false) {
    const menu = S.$('phone-tools-menu');
    if (!menu || menu.hidden) return;
    const heldFocus = menu.contains(document.activeElement);
    menu.hidden = true;
    const more = S.$('phone-tools-more');
    more?.setAttribute('aria-expanded', 'false');
    // Focus goes back to the button only when the menu itself held it. A press on a tool never takes focus from the
    // text, so the selection is kept and a keyboard the owner dismissed is not brought back.
    if (restoreFocus && heldFocus) {
      try {
        more?.focus({ preventScroll: true });
      } catch {}
    }
  }

  function togglePhoneToolsMenu() {
    const menu = S.$('phone-tools-menu');
    if (!menu || S.isPinLocked?.()) return;
    if (!menu.hidden) {
      closePhoneToolsMenu(true);
      return;
    }
    S.closeFloatingUiMenus?.();
    closeSlashPopover();
    menu.hidden = false;
    S.$('phone-tools-more')?.setAttribute('aria-expanded', 'true');
  }

  // The settings sheet needs the room the keyboard holds, so the keyboard goes first; closing the sheet leaves it down.
  function releaseComposerKeyboardForSheet() {
    const inp = S.$('composer-input');
    if (inp && document.activeElement === inp) inp.blur();
    followComposerKeyboardViewport(false);
    dropComposerKeyboard();
  }

  S.dismissOutsideComposerPicker = (e) => {
    const $ = S.$;
    const modPop = $('model-picker-popover');
    if (
      modPop &&
      !modPop.hidden &&
      !e.target?.closest?.('#model-picker-popover') &&
      !e.target?.closest?.('#composer-model-btn, #composer-account-btn')
    ) {
      modPop.hidden = true;
      S.modelPickerAdjustEffortOpen = false;
      S.resetModelPickerPreview?.();
      $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
      $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
    }
  };

  S.handleComposerPickerClick = (e) => {
    const { $, prefs, appState, haptic, saveJson, STORAGE_KEYS, showToast, recordFreqUsage } = S;
    const modPop = $('model-picker-popover');
    const modTriggerBtn = e.target.closest('#composer-model-btn, #composer-account-btn');
    if (modTriggerBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (modPop) {
        const nextOpen = modPop.hidden || modTriggerBtn !== S.lastModelAnchorEl;
        const ctxPop = $('ctx-popover');
        if (ctxPop) ctxPop.hidden = true;
        const bgPop = $('bg-tasks-popover');
        if (bgPop) bgPop.hidden = true;
        if (!nextOpen) S.modelPickerAdjustEffortOpen = false;
        else if (modPop.hidden) S.modelPickerAdjustEffortOpen = false;
        S.resetModelPickerPreview?.();
        if (nextOpen) {
          S.lastModelAnchorEl = modTriggerBtn;
          const accounts = modTriggerBtn.id === 'composer-account-btn';
          modPop.classList.toggle('accounts-only', accounts);
          modPop.setAttribute('aria-label', accounts ? 'Session account' : 'Model and Thinking Level Selector');
          $('btn-close-model-picker')?.setAttribute('aria-label', accounts ? 'Close accounts' : 'Close Model Selector');
          if (!accounts) S.preparePickerRanking();
        }
        S.renderChatView(false);
        modPop.hidden = !nextOpen;
        if (nextOpen) {
          modPop.querySelector('.vs-model-scroll').scrollTop = 0;
          S.positionModelPickerPopover(modTriggerBtn);
        }
        for (const btn of [$('composer-model-btn'), $('composer-account-btn')]) {
          btn?.setAttribute('aria-expanded', String(nextOpen && btn === modTriggerBtn));
        }
      }
      return true;
    }
    if (e.target.closest('#btn-close-model-picker')) {
      if (modPop) modPop.hidden = true;
      S.modelPickerAdjustEffortOpen = false;
      S.resetModelPickerPreview?.();
      $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
      $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      return true;
    }
    if (S.handleModelRecGlobalClick?.(e, modPop)) return true;
    if (e.target.closest('[data-toggle-model-effort-bar]')) {
      e.preventDefault();
      e.stopPropagation();
      S.modelPickerAdjustEffortOpen = true;
      S.renderChatView(false);
      S.positionModelPickerPopover($('composer-model-btn'));
      return true;
    }
    const neonSwitchBtn = e.target.closest('[data-switch-neon-carbon]');
    if (neonSwitchBtn) {
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      haptic(8);
      const tid = String(neonSwitchBtn.dataset.switchNeonCarbon || prefs.selectedThreadId || '').trim();
      const cat = S.getEffectiveModelCatalog('antigravity');
      const rowObj = (appState?.rows || []).find((r) => r && r.id === tid);
      const curIsOrch = /orchestrator/i.test(String(rowObj?.model || ''));
      const targetCarbon =
        (curIsOrch ? cat.find((m) => m.id === 'orchestrator-carbon') : cat.find((m) => m.id === 'gemini-4-carbon')) ||
        cat.find((m) => m.id === 'orchestrator-carbon') ||
        cat.find((m) => m.id.includes('carbon')) ||
        cat.find((m) => m.id.includes('argon')) ||
        cat[0];
      if (tid && targetCarbon) {
        const cfg = S.setSessionModelConfig({
          threadId: tid,
          provider: 'antigravity',
          modelId: targetCarbon.id,
          effort: targetCarbon.supportsEffort === false ? '' : 'high'
        });
        showToast(`Switched session from Neon to ${cfg.displayLabel}`);
      }
      return true;
    }
    const selComboBtn = e.target.closest('[data-select-model-combo]');
    if (selComboBtn) {
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      haptic(8);
      const rawCombo = String(selComboBtn.dataset.selectModelCombo || '');
      const [mId, effId = ''] = rawCombo.split(':');
      const prov = selComboBtn.dataset.modelProv || '';
      if (mId) {
        const cfg = S.setSessionModelConfig({ modelId: mId, effort: effId, provider: prov, persistProviderDefault: !(S.isPhoneHome() && S.isNewSessionMode()) });
        S.modelPickerAdjustEffortOpen = false;
        S.resetModelPickerPreview?.();
        if (modPop) modPop.hidden = true;
        $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
        showToast(`Model set to ${cfg.displayLabel}`);
      }
      return true;
    }
    const selModelBtn = e.target.closest('[data-select-ai-model]');
    if (selModelBtn) {
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      haptic(8);
      const mId = selModelBtn.dataset.selectAiModel || '';
      const prov = selModelBtn.dataset.modelProv || '';
      const comboAttr = String(selModelBtn.dataset.selectModelCombo || '');
      const comboEff = comboAttr.includes(':') ? comboAttr.split(':')[1] : '';
      if (mId) {
        const cfg = S.setSessionModelConfig({
          modelId: mId,
          effort: comboEff || undefined,
          persistProviderDefault: !(S.isPhoneHome() && S.isNewSessionMode()),
          provider: prov
        });
        showToast(`Model set to ${cfg.displayLabel}`);
      }
      return true;
    }
    const selEffortBtn = e.target.closest('[data-select-ai-effort]');
    if (selEffortBtn) {
      e.preventDefault(); e.stopPropagation(); haptic(8);
      const effId = selEffortBtn.dataset.selectAiEffort || '';
      if (effId) {
        const cfg = S.setSessionModelConfig({ effort: effId, provider: selEffortBtn.dataset.modelProv || '', persistProviderDefault: !(S.isPhoneHome() && S.isNewSessionMode()) });
        if (cfg.didPersistDefault !== false) { prefs.effortSelectionExplicit = { ...(prefs.effortSelectionExplicit || {}), [cfg.provider]: true }; saveJson(STORAGE_KEYS.PREFS, prefs); }
        showToast(`Thinking level set to ${cfg.effortLabel} (${cfg.displayLabel})`);
      }
      return true;
    }
    const opusRouteBtn = e.target.closest('[data-opus-route]');
    if (opusRouteBtn) {
      e.preventDefault(); e.stopPropagation(); haptic(8);
      S.applyOpusWorkloadRoute(opusRouteBtn.dataset.opusRoute || 'cross-check');
      return true;
    }
    const lpScopeBtn = e.target.closest('[data-launchpad-scope]');
    if (lpScopeBtn) {
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      haptic(8);
      const scopeVal = String(lpScopeBtn.dataset.launchpadScope || '').trim();
      prefs.composerRepoPrefix = scopeVal;
      if (S.isNewSessionMode?.()) S.syncSavedNewDraftRepoPrefix?.();
      if (scopeVal) {
        recordFreqUsage('repos', scopeVal);
        const matchedWs = (appState?.workspaces || []).find(
          (w) => w && (w.name === scopeVal || w.id === scopeVal)
        );
        if (matchedWs?.id) prefs.selectedRepoId = matchedWs.id;
      }
      saveJson(STORAGE_KEYS.PREFS, prefs);
      S.renderChatView(false);
      return true;
    }

    if (e.target.closest('#btn-toggle-composer-route')) {
      prefs.composerRouteExpanded = !prefs.composerRouteExpanded;
      saveJson(STORAGE_KEYS.PREFS, prefs);
      S.closeComposerPlusMenu?.();
      S.updateComposerActionButton();
      return true;
    }
    return false;
  };

  function openPhoneSettingsSheet(from) {
    if (S.isPinLocked?.() || S.isShellNavigationBlocked?.()) return;
    const modPop = S.$('model-picker-popover');
    const trigger = S.$('composer-model-btn');
    if (!modPop || !trigger) return;
    const wasOpen = isPhoneSettingsSheetOpen();
    closePhoneToolsMenu();
    closeComposerPlusMenu();
    closeSlashPopover();
    if (wasOpen && phoneSheetFrom === from) {
      trigger.click(); // the same tool again closes it
      syncPhoneToolsExpanded();
      return;
    }
    const input = S.$('composer-input');
    if (input && document.activeElement === input && (document.documentElement.classList.contains('composer-kb-open') ||
        !window.matchMedia('(pointer: coarse)').matches)) {
      phoneCaret = { input, start: input.selectionStart, end: input.selectionEnd, draft: currentComposerDraftKey() };
    }
    releaseComposerKeyboardForSheet();
    phoneSheetFrom = from;
    if (!wasOpen) trigger.click();
    if (modPop.hidden) return;
    modPop.setAttribute('role', 'dialog');
    modPop.setAttribute('aria-modal', 'true');
    showPhoneChoice();
    const host = S.$('composer-device-select');
    const focus = from === 'route' && host?.offsetWidth && !host.disabled ? host : S.$('btn-close-model-picker');
    focus?.focus({ preventScroll:true });
    const scroller = modPop.querySelector('.vs-model-scroll');
    if (scroller) scroller.scrollTop = 0; // the Host and Repo selects lead the sheet
    syncPhoneToolsExpanded();
  }

  function bindPhoneTools() {
    const tools = S.$('phone-tools');
    if (!tools || tools.dataset.bound === '1') return;
    tools.dataset.bound = '1';
    S.$('phone-reset-auto').addEventListener('click', () => {
      if (!S.isNewSessionMode() || S.isPinLocked?.()) return;
      S.newDraftModelOverride = null;
      S.prefs.phoneAutoDraft = true;
      S.syncSavedNewDraftModelOverride?.();
      S.resetModelPickerPreview?.();
      S.renderChatView(false);
      showPhoneChoice();
    });
    S.$('phone-retry').addEventListener('click', () => {
      if (S.isPinLocked?.()) return;
      S.syncData({ force: true, toast: true }).then(() => {
        if (isPhoneSettingsSheetOpen()) showPhoneChoice();
      }).catch(() => {});
    });
    const keepFocus = (ev) => {
      if (document.activeElement === S.$('composer-input')) ev.preventDefault();
    };
    tools.addEventListener('pointerdown', keepFocus);
    tools.addEventListener('mousedown', keepFocus);
    tools.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('button');
      if (!btn || !tools.contains(btn)) return;
      // The press is answered here: the page's own "pressed outside" handling would shut the sheet it just opened
      ev.preventDefault();
      ev.stopPropagation();
      if (btn.id === 'phone-auto' || btn.id === 'phone-route') {
        openPhoneSettingsSheet(btn.id === 'phone-route' ? 'route' : 'auto');
        return;
      }
      if (btn.id === 'phone-tools-more') {
        togglePhoneToolsMenu();
        return;
      }
      const inMenu = Boolean(btn.closest('#phone-tools-menu'));
      if (btn.id === 'phone-more-access') {
        closePhoneToolsMenu(true); // its own onclick (syncComposerGitAndModeControls) has already run
        return;
      }
      const target = btn.dataset.phoneTool ? S.$(btn.dataset.phoneTool) : null;
      if (!target || target.disabled || S.isPinLocked?.()) return;
      if (inMenu) closePhoneToolsMenu(btn.dataset.phoneToolSheet === '1');
      else S.closeFloatingUiMenus?.();
      if (btn.dataset.phoneToolSheet === '1') releaseComposerKeyboardForSheet();
      target.click();
    });
    tools.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      const menu = S.$('phone-tools-menu');
      if (!menu || menu.hidden) return;
      ev.preventDefault();
      ev.stopPropagation();
      closePhoneToolsMenu(true);
    });
    document.addEventListener('click', (ev) => {
      if (!tools.contains(ev.target)) closePhoneToolsMenu();
    });
    const modPop = S.$('model-picker-popover');
    if (modPop && typeof MutationObserver === 'function') {
      modPop.addEventListener('keydown', e => {
        if (e.key !== 'Tab' || !modPop.hasAttribute('aria-modal')) return;
        const controls = [...modPop.querySelectorAll('button:enabled, select:enabled, input:enabled, a[href], [tabindex]')]
          .filter(el => el.tabIndex >= 0 && el.offsetWidth && !el.disabled);
        const first = controls[0], last = controls.at(-1);
        if (first && e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      });
      new MutationObserver(syncPhoneToolsExpanded).observe(modPop, { attributes: true, attributeFilter: ['hidden', 'class'] });
    }
    // The phone field is a pill on one line (42 px) and squares its corners once the text wraps (css/theo.css).
    // Read from the field's own height, so typing, dictation, a restored draft and a cleared box all agree.
    const inp = S.$('composer-input');
    const fieldRow = inp?.closest('.composer-input-row');
    if (inp && fieldRow && typeof ResizeObserver === 'function') {
      new ResizeObserver(() => fieldRow.classList.toggle('is-multiline', inp.offsetHeight > 50)).observe(inp);
    }
  }

  function bindComposerKeyboard() {
    bindSessionsKeyboard();
    const box = S.$('composer-box');
    if (!box || box.dataset.kbBound === '1') return;
    box.dataset.kbBound = '1';
    box.addEventListener('focusin', () => {
      followComposerKeyboardViewport(true);
      scheduleComposerKeyboardSync();
    });
    // Focus moving between the box's own controls settles before the next frame reads it
    box.addEventListener('focusout', () => scheduleComposerKeyboardSync());
    // Back, a turn of the phone and the app coming back to the front are read the same way as a keyboard moving: one
    // measured update, never a guess from focus (a box that kept focus while the keyboard went lets the app go).
    const resync = () => {
      if (composerKbFollowing || composerKbFitH >= 0) scheduleComposerKeyboardSync();
    };
    window.addEventListener('orientationchange', resync);
    window.addEventListener('pageshow', resync);
    window.addEventListener('popstate', resync);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) resync();
    });
    bindPhoneTools();
    const orchestrate = S.$('btn-composer-orchestrate');
    if (orchestrate) {
      const keepEntryInPlace = (ev) => {
        // A tap may move focus before click. Keep the keyboard layout until navigation begins.
        if (document.documentElement.classList.contains('composer-kb-open') &&
          document.activeElement === S.$('composer-input')) ev.preventDefault();
      };
      orchestrate.addEventListener('pointerdown', keepEntryInPlace);
      orchestrate.addEventListener('mousedown', keepEntryInPlace);
    }
    const more = S.$('btn-composer-kb-more');
    if (more) {
      // A press on the chevron never takes focus from the text, so the keyboard stays up
      const keepFocus = (ev) => ev.preventDefault();
      more.addEventListener('pointerdown', keepFocus);
      more.addEventListener('mousedown', keepFocus);
      more.addEventListener('click', (ev) => {
        ev.preventDefault();
        toggleComposerKeyboardExtras();
      });
      syncComposerKeyboardMoreBtn();
    }
  }

  function prepareComposerForOrchestration() {
    flushComposerDraftSave();
    closeSlashPopover();
    S.$('composer-input')?.blur();
    followComposerKeyboardViewport(false);
    dropComposerKeyboard();
    for (const id of ['ctx-popover', 'bg-tasks-popover']) {
      const popover = S.$(id);
      if (popover) popover.hidden = true;
    }
  }

  function renderChatQuestionDockPanel(activeRow, messages, matchingQuestionApproval, provKey, isNewDraft) {
    const dockEl = S.$('chat-question-dock');
    if (!dockEl) return false;
    if (isNewDraft || !activeRow?.id || activeRow.id === '__new__') {
      dockEl.hidden = true;
      dockEl.innerHTML = '';
      return false;
    }

    const sid = activeRow.id;
    const lastTurn = messages.length > 0 ? messages[messages.length - 1] : null;
    const lastTurnId = lastTurn && lastTurn.role === 'assistant' ? String(lastTurn.id || `turn-${messages.length - 1}`) : '';
    let qList = [];
    // The request whose own questions the panel shows (pickTurnQuestionRequest), if any. An id is only ever sent with
    // that request's questions: a reply's question shown here names no request.
    let effectiveApproval = matchingQuestionApproval || null;
    let fromRowPending = false;

    if (lastTurn && lastTurn.role === 'assistant') {
      const srvAns = Array.isArray(lastTurn.questions) && lastTurn.questions.some((q) => Boolean(q?.answered));
      if (!srvAns) {
        // A request of its own shows its own questions (and command), never the reply's copy of them. A copy of a request
        // the PC names but this device does not list is no question of the reply's: the panel never shows it as one.
        qList =
          effectiveApproval && approvalRequestId(effectiveApproval)
            ? questionsForRequest(effectiveApproval)
            : !effectiveApproval && turnNamedRequestId(lastTurn)
              ? []
              : resolveQuestionsForTurn(lastTurn, effectiveApproval).questions;
      }
    }
    // A turn question bound to no request while the session holds one (or no turn question at all): the panel shows
    // that request, which can be answered now; the turn's question keeps its own card in the chat until then.
    if (!effectiveApproval) {
      const waiting = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).find(
        (a) => a && a.sessionId === sid && isQuestionLikeApproval(a) && approvalRequestId(a) && questionsForRequest(a).length > 0
      );
      if (waiting) {
        effectiveApproval = waiting;
        qList = [];
      }
    }
    if (!qList.length && effectiveApproval) {
      qList = questionsForRequest(effectiveApproval, messages);
    }
    if (!qList.length && activeRow?.pendingQuestion?.questions?.length) {
      qList = normalizeFrontendQuestions(activeRow.pendingQuestion.questions);
      fromRowPending = true;
    }

    if (!qList.length) {
      dockEl.hidden = true;
      dockEl.innerHTML = '';
      return false;
    }

    // The row's waiting question lends its id only to its own questions: drawn from it, or the turn's same words.
    const rowPq = activeRow?.pendingQuestion || null;
    const rowPqApp = String(rowPq?.approvalId || '').trim();
    const rowPqIsShown =
      Boolean(rowPqApp) &&
      (fromRowPending ||
        buildQuestionPromptSignature(normalizeFrontendQuestions(rowPq?.questions)) === buildQuestionPromptSignature(qList));
    const resolvedDockAppId = effectiveApproval?.approvalId || (rowPqIsShown ? rowPqApp : '');
    const dockFromRequest = Boolean(effectiveApproval) || Boolean(requestIdOf(resolvedDockAppId, sid));
    const answered = lookupAnsweredQuestionState({
      sessionId: sid,
      approvalId: resolvedDockAppId,
      turnId: lastTurnId,
      questions: qList,
      isLastTurn: true
    });
    const cardKey = `q-dock-${sid}-${resolvedDockAppId || lastTurnId || 'active'}`;
    const draft = getQuestionDraft(cardKey);
    if (answered?.answered || draft.submitted) {
      dockEl.hidden = true;
      dockEl.innerHTML = '';
      return false;
    }

    renderedQuestionsByCardKey.set(cardKey, {
      cardKey,
      sessionId: sid,
      provider: provKey,
      // The row's own request id before the session id: a Claude Code dialog is answered by that id only.
      approvalId: resolvedDockAppId || sid,
      turnId: lastTurnId,
      stepIndex: extractQuestionsStepIndex(qList, effectiveApproval?.stepIndex ?? null),
      selector: effectiveApproval?.selector || '',
      questions: qList,
      plainQuestionFallback: !effectiveApproval && (!Array.isArray(lastTurn?.questions) || lastTurn.questions.length === 0),
      fromRequest: dockFromRequest
    });

    let stepIdx = Number(S.activeDockStepByCardKey.get(cardKey) || 0);
    if (!Number.isFinite(stepIdx) || stepIdx < 0 || stepIdx >= qList.length) {
      stepIdx = 0;
    }

    // A redraw never takes the box the owner is typing in, unless the panel is moving to another question (Next or
    // Enter from that box): the drawn step must still be the one asked for.
    if (
      document.activeElement &&
      dockEl.contains(document.activeElement) &&
      document.activeElement.matches('[data-q-writein-input]') &&
      document.activeElement.dataset.cardKey === cardKey &&
      Number(dockEl.querySelector('.q-dock-card')?.dataset.qActiveStep ?? -1) === stepIdx
    ) {
      dockEl.hidden = false;
      return { appId: resolvedDockAppId, sig: buildQuestionPromptSignature(qList) };
    }
    const curQ = qList[stepIdx];
    const isCurTotpQ = isColdGateTotpQuestion(curQ);
    const selSet = draft.selectedByQ[stepIdx] || new Set();
    const rawWriteVal = String(draft.writeInByQ[stepIdx] || '');
    const writeVal = isCurTotpQ ? formatTotpDisplayValue(rawWriteVal) : rawWriteVal;
    const opts = Array.isArray(curQ?.options) ? curQ.options : [];
    const anyToolPerm = qList.some((q) => q.isToolPermission);
    const anyDialog = isDialogQuestionList(qList);
    const anyAnswerOnPc = isAnswerOnPcQuestionList(qList);
    const totalSelected = countDraftSelections(draft, qList.length);
    const hasTotpCode = draftHasColdGateTotpCode(draft, qList);
    const dockPreviewPath = String(
      effectiveApproval?.previewImagePath || qList.find((q) => q?.previewImagePath)?.previewImagePath || ''
    ).trim();

    const esc = S.esc;
    const keyAttr = `data-card-key="${esc(cardKey)}"`;
    const provName = /*parity:provider_ui_label*/ provKey === 'claude' ? 'Claude Code' : provKey === 'codex' ? 'Codex' : 'Antigravity';
    const isMultiStep = qList.length > 1;
    const isLastStep = stepIdx >= qList.length - 1;
    const kickerText = anyAnswerOnPc
      ? `${provName} is waiting on the PC`
      : anyDialog
        ? `${provName} needs your choice`
        : anyToolPerm
          ? `${provName} needs permission`
          : isMultiStep
            ? `${provName} · Question ${stepIdx + 1} of ${qList.length}`
            : `${provName} is asking`;
    // A single question keeps its short topic (Claude's AskUserQuestion header) as a quiet label on the right.
    const topicText = !isMultiStep ? String(curQ?.header || '').trim() : '';
    const modeHint =
      opts.length === 0 || isCurTotpQ || anyDialog || curQ?.isToolPermission
        ? ''
        : curQ?.isMultiSelect
          ? 'Choose all that apply'
          : 'Choose one';

    const tabsHtml = isMultiStep
      ? `<div class="q-dock-tabs" role="tablist" aria-label="Questions">${qList
          .map((q, idx) => {
            const label = String(q?.header || '').trim() || `Question ${idx + 1}`;
            const isActive = idx === stepIdx;
            return `<button type="button" role="tab" aria-selected="${isActive ? 'true' : 'false'}" class="q-dock-tab${isActive ? ' is-active' : ''}${questionDraftHasAnswer(draft, idx) ? ' is-done' : ''}" data-q-dock-step="${idx}" ${keyAttr}>${esc(label)}</button>`;
          })
          .join('')}</div>`
      : '';

    const markKind = curQ?.isMultiSelect ? 'is-check' : 'is-radio';
    const optsHtml = opts
      .map((opt, oIdx) => {
        const isSel = selSet.has(String(oIdx));
        const isRec = Boolean(opt.isRecommended && !curQ.isToolPermission);
        return `
          <button type="button" class="q-dock-opt${isSel ? ' selected is-selected' : ''}${isRec ? ' is-recommended' : ''}" data-q-opt-toggle="1" ${keyAttr} data-q-idx="${stepIdx}" data-opt-idx="${oIdx}" aria-pressed="${isSel ? 'true' : 'false'}">
            <span class="q-dock-mark ${markKind}" aria-hidden="true"></span>
            <span class="q-dock-opt-body">
              <span class="q-dock-opt-title">${questionTextHtml(curQ?.isToolPermission, opt.cleanText || opt.text, true)}${isRec ? ' <span class="q-dock-rec">Recommended</span>' : ''}</span>
              ${opt.description ? `<span class="q-dock-opt-desc">${questionTextHtml(curQ?.isToolPermission, opt.description, true)}</span>` : ''}
            </span>
            <span class="q-dock-kbd tabular" aria-hidden="true">${oIdx + 1}</span>
          </button>
        `;
      })
      .join('');

    // Typing an answer of your own is the list's last row, so it reads as one more choice, not a second form.
    const writeInHtml =
      anyDialog || isCurTotpQ || anyAnswerOnPc || curQ?.choicesOnly
        ? ''
        : `<label class="q-dock-other-row${writeVal.trim() ? ' has-text' : ''}" data-q-idx="${stepIdx}">
            <span class="q-dock-mark is-pen" aria-hidden="true"></span>
            <input type="text" class="q-dock-other" data-q-writein-input="1" ${keyAttr} data-q-idx="${stepIdx}" placeholder="${esc(opts.length > 0 ? 'Something else…' : 'Type your answer…')}" value="${esc(writeVal)}" autocomplete="off" aria-label="${esc(opts.length > 0 ? 'Something else' : 'Your answer')}">
          </label>`;

    const primaryHtml =
      isMultiStep && !isLastStep
        ? `<button type="button" class="q-dock-btn primary" data-q-dock-step="${stepIdx + 1}" ${keyAttr}>Next<span class="q-dock-btn-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span></button>`
        : `<button type="button" class="q-dock-btn primary" data-q-submit="1" ${keyAttr}>${dockSubmitLabel(qList, totalSelected, hasTotpCode)}</button>`;

    dockEl.hidden = false;
    dockEl.innerHTML = `
      <div class="q-dock-card${isMultiStep ? ' is-multi' : ''}" data-q-card="${esc(cardKey)}" data-q-active-step="${stepIdx}" role="group" aria-label="${esc(kickerText)}">
        <div class="q-dock-top">
          <span class="q-dock-kicker">
            <span class="prov-glyph">${S.PROVIDER_ICONS[provKey]}</span>
            <span class="q-dock-kicker-txt">${esc(kickerText)}</span>
          </span>
          ${topicText ? `<span class="q-dock-topic">${esc(topicText)}</span>` : ''}
        </div>
        ${tabsHtml}
        <div class="q-dock-body" data-q-block="${stepIdx}">
          ${dockPreviewPath ? `<div class="vs-q-gate-preview q-dock-gate-preview">${renderInlineImageCardHtml('Authenticator Gate', dockPreviewPath, true, sid)}</div>` : ''}
          <div class="q-dock-prompt">${questionTextHtml(curQ?.isToolPermission, curQ?.question || 'Select an option')}</div>
          ${modeHint ? `<div class="q-dock-hint">${modeHint}</div>` : ''}
          ${anyDialog && curQ?.description ? `<div class="q-dock-opt-desc">${formatTurnMarkdown(curQ.description)}</div>` : ''}
          ${
            // A tool's request shows what it would run, verbatim, as its full card does: "Allow this bash command?" alone
            // asked the owner to approve a command they could not see.
            curQ?.codePreview
              ? `<pre class="code-step-snippet mono q-dock-code" style="margin:6px 0 4px;padding:8px 10px;border-radius:var(--r-md);white-space:pre-wrap;word-break:break-all">${esc(curQ.codePreview)}</pre>`
              : ''
          }
          ${!anyDialog && curQ?.isToolPermission && curQ?.description ? `<div class="q-dock-opt-desc">${questionTextHtml(true, curQ.description)}</div>` : ''}
          ${
            isCurTotpQ
              ? `<div class="vs-q-totp-row" dir="ltr">
                  <input type="text" inputmode="numeric" autocomplete="one-time-code" dir="ltr" class="q-dock-other is-totp-code tabular" data-q-writein-input="1" data-q-totp-input="1" ${keyAttr} data-q-idx="${stepIdx}" placeholder="000 000" value="${esc(writeVal)}" aria-label="6-digit Authenticator code">
                  <button type="button" class="sb-q-btn vs-q-paste-btn" data-q-paste-totp="1" ${keyAttr} data-q-idx="${stepIdx}">Paste</button>
                </div>`
              : ''
          }
          ${opts.length > 0 || writeInHtml ? `<div class="q-dock-options">${optsHtml}${writeInHtml}</div>` : ''}
          ${
            anyAnswerOnPc
              ? ''
              : `<div class="q-dock-foot">
            ${anyDialog ? '' : `<button type="button" class="q-dock-btn ghost" data-q-skip="1" ${keyAttr}>${anyToolPerm ? 'Deny' : isMultiStep ? 'Skip all' : 'Skip'}</button>`}
            <span class="q-dock-foot-gap"></span>
            ${primaryHtml}
          </div>`
          }
        </div>
      </div>
    `;
    hydrateChatInlineImages(dockEl);
    return { appId: resolvedDockAppId, sig: buildQuestionPromptSignature(qList) };
  }

  function formatBrowserToolFallbackClient(rawName, rawSummary = '') {
    const cleanName = String(rawName || '').trim().replace(/^default_api:/i, '');
    const m = cleanName.match(/^mcp__(?:chrome-devtools|claude-in-chrome|playwright|puppeteer)__([a-z0-9_]+)$/i);
    if (!m) {
      return { isBrowser: false, label: cleanName || 'Tool', summary: String(rawSummary || '').trim() };
    }
    const act = String(m[1] || '').toLowerCase();
    const map = {
      navigate_page: 'Navigate',
      navigate: 'Navigate',
      new_page: 'New Tab',
      select_page: 'Switch Tab',
      close_page: 'Close Tab',
      list_pages: 'Tabs',
      tabs_context_mcp: 'Tabs',
      get_tab_id: 'Tabs',
      resize_page: 'Resize',
      click: 'Click',
      click_at: 'Click',
      hover: 'Hover',
      fill: 'Fill',
      fill_form: 'Fill Form',
      type_text: 'Type',
      type: 'Type',
      press_key: 'Key',
      drag: 'Drag',
      upload_file: 'Upload',
      take_screenshot: 'Screenshot',
      screenshot: 'Screenshot',
      take_snapshot: 'Snapshot',
      read_page: 'Snapshot',
      wait_for: 'Wait',
      evaluate_script: 'Evaluate',
      javascript_tool: 'Evaluate',
      handle_dialog: 'Dialog',
      get_css_styles: 'Styles',
      list_console_messages: 'Console',
      get_console_message: 'Console',
      set_logpoints: 'Console',
      list_network_requests: 'Network',
      get_network_request: 'Network',
      emulate: 'Emulate',
      lighthouse_audit: 'Lighthouse',
      configure_webauthn: 'WebAuthn'
    };
    const actionTitle =
      map[act] ||
      act
        .split('_')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ') ||
      'Action';
    return {
      isBrowser: true,
      label: `Browser · ${actionTitle}`,
      summary: String(rawSummary || actionTitle).trim()
    };
  }

  function humanizeToolLabel(rawName, rawLabel = '', kind = 'tool') {
    const cleanName = String(rawName || '').trim().replace(/^default_api:/i, '');
    const cleanLabel = String(rawLabel || '').trim();
    if (kind === 'edit') return 'Edited';
    if (kind === 'write') return 'Created';
    if (kind === 'read') return 'Read';
    if (kind === 'command' || kind === 'cmd') return 'Ran';
    if (kind === 'search') return 'Searched';
    if (kind === 'browser') {
      if (cleanLabel && /^Browser\s*·\s*/i.test(cleanLabel)) return cleanLabel;
      return formatBrowserToolFallbackClient(rawName, '').label;
    }
    const low = cleanName.toLowerCase();
    if (/^(?:list_dir|listdir|ls)$/i.test(low)) return 'Listed';
    if (/^(?:web_fetch|read_url_content|fetch_url|fetch)$/i.test(low)) return 'Fetched';
    if (/^(?:verify|run_tests|test)$/i.test(low)) return 'Verified';
    if (/^(?:invoke_subagent|send_message|delegate)$/i.test(low)) return 'Delegated';
    const src = cleanLabel && !/^mcp__|_/i.test(cleanLabel) ? cleanLabel : cleanName.replace(/^mcp__[^_]+__/i, '');
    return (
      src
        .split(/[_\-\s]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ') || 'Tool'
    );
  }

  function normalizeLineRangeAscii(rawRange = '') {
    const s = String(rawRange || '').trim().replace(/[—–→]/g, '-');
    if (!s) return '';
    const m = s.match(/^L?(\d+)\s*-\s*L?(\d+)$/i);
    if (m) return `L${m[1]}-${m[2]}`;
    const single = s.match(/^L?(\d+)$/i);
    if (single) return `L${single[1]}`;
    return s;
  }

  function parseCommandMeta(tc, rawCmd, rawOut) {
    let exitCode = null;
    const rawExplicit = tc?.exitCode ?? tc?.code ?? tc?.statusCode;
    if (rawExplicit !== undefined && rawExplicit !== null && rawExplicit !== '' && Number.isFinite(Number(rawExplicit))) {
      exitCode = Math.trunc(Number(rawExplicit));
    } else {
      const probe = `${String(rawOut || '')}\n${String(tc?.summary || '')}`;
      const m = probe.match(/(?:Command\s+exited\s+with\s+code|exit\s+code[:\s]+)\s*(-?\d+)/i);
      if (m) exitCode = parseInt(m[1], 10);
    }
    let durationMs = null;
    const rawMs = tc?.durationMs ?? tc?.elapsedMs;
    const rawSec = tc?.durationSec;
    if (rawMs !== undefined && rawMs !== null && rawMs !== '' && Number.isFinite(Number(rawMs))) {
      durationMs = Math.max(0, Number(rawMs));
    } else if (rawSec !== undefined && rawSec !== null && rawSec !== '' && Number.isFinite(Number(rawSec))) {
      durationMs = Math.max(0, Number(rawSec) * 1000);
    }
    const durationLabel =
      durationMs !== null
        ? durationMs >= 1000
          ? `${(durationMs / 1000).toFixed(1)} s`
          : `${Math.round(durationMs)} ms`
        : '';
    return { exitCode, durationLabel };
  }

  function fastHashStr(val) {
    const s = typeof val === 'string' ? val : String(val ?? '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${s.length}:${h >>> 0}`;
  }

  const ANSI_CSI_OSC_RE = /\x1b\[([\x30-\x3f]*)[\x20-\x2f]*([\x40-\x7e])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[\x20-\x2f]*[\x30-\x7e]/g;
  const ANSI_FG_BY_CODE = {
    30: 'ansi-fg-muted',
    31: 'ansi-fg-red',
    32: 'ansi-fg-green',
    33: 'ansi-fg-yellow',
    34: 'ansi-fg-blue',
    35: 'ansi-fg-magenta',
    36: 'ansi-fg-cyan',
    37: 'ansi-fg-bright',
    90: 'ansi-fg-muted',
    91: 'ansi-fg-red',
    92: 'ansi-fg-green',
    93: 'ansi-fg-yellow',
    94: 'ansi-fg-blue',
    95: 'ansi-fg-magenta',
    96: 'ansi-fg-cyan',
    97: 'ansi-fg-bright'
  };

  function ansiClassString(st) {
    const cls = [];
    if (st.bold) cls.push('ansi-bold');
    if (st.dim) cls.push('ansi-dim');
    if (st.italic) cls.push('ansi-italic');
    if (st.underline) cls.push('ansi-underline');
    if (st.fg) cls.push(st.fg);
    return cls.join(' ');
  }

  function applyAnsiSgrParams(st, paramStr) {
    const parts = String(paramStr || '0').split(';');
    for (let i = 0; i < parts.length; i++) {
      const n = parts[i] === '' ? 0 : parseInt(parts[i], 10);
      if (!Number.isFinite(n) || n === 0) {
        st.bold = false;
        st.dim = false;
        st.italic = false;
        st.underline = false;
        st.fg = '';
      } else if (n === 1) st.bold = true;
      else if (n === 2) st.dim = true;
      else if (n === 3) st.italic = true;
      else if (n === 4) st.underline = true;
      else if (n === 22) {
        st.bold = false;
        st.dim = false;
      } else if (n === 23) st.italic = false;
      else if (n === 24) st.underline = false;
      else if (n === 39) st.fg = '';
      else if (n === 38 || n === 48) {
        // Consume 256/truecolor params silently without emitting inline style hex colors.
        const mode = parseInt(parts[i + 1] || '0', 10);
        i += mode === 5 ? 2 : mode === 2 ? 4 : 1;
      } else if (ANSI_FG_BY_CODE[n]) {
        st.fg = ANSI_FG_BY_CODE[n];
      }
    }
  }

  function renderCommandOutputHtml(rawOutput, opts = {}) {
    let text = String(rawOutput ?? '');
    if (!text) return '';
    if (text.length > 120000) {
      text = `${text.slice(0, 20000)}\n... [truncated middle] ...\n${text.slice(-95000)}`;
    }
    const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    while (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') rawLines.pop();
    const st = { bold: false, dim: false, italic: false, underline: false, fg: '' };
    const htmlLines = [];
    for (let li = 0; li < rawLines.length; li++) {
      const line = rawLines[li];
      ANSI_CSI_OSC_RE.lastIndex = 0;
      let pos = 0;
      let out = '';
      let m;
      while ((m = ANSI_CSI_OSC_RE.exec(line)) !== null) {
        if (m.index > pos) {
          const chunk = line.slice(pos, m.index).replace(/\x1b/g, '');
          const cls = ansiClassString(st);
          out += cls ? `<span class="${cls}">${S.esc(chunk)}</span>` : S.esc(chunk);
        }
        if (m[2] === 'm') {
          applyAnsiSgrParams(st, m[1]);
        }
        pos = m.index + m[0].length;
      }
      if (pos < line.length) {
        const tail = line.slice(pos).replace(/\x1b/g, '');
        const cls = ansiClassString(st);
        out += cls ? `<span class="${cls}">${S.esc(tail)}</span>` : S.esc(tail);
      }
      htmlLines.push(`<span class="cmd-term-line">${out}</span>\n`);
    }
    const tailLimit = Math.max(1, Number(opts.tailLines || 20));
    if (htmlLines.length > tailLimit) {
      const cut = htmlLines.length - tailLimit;
      const earlierHtml = htmlLines.slice(0, cut).join('');
      const tailHtml = htmlLines.slice(cut).join('');
      return `<div class="cmd-term-block"><details class="cmd-term-more"><summary class="cmd-term-more-sum tabular">Show ${cut} earlier ${cut === 1 ? 'line' : 'lines'}</summary><pre class="cmd-term-pre cmd-term-earlier mono">${earlierHtml}</pre></details><pre class="cmd-term-pre cmd-term-tail mono">${tailHtml}</pre></div>`;
    }
    return `<div class="cmd-term-block"><pre class="cmd-term-pre cmd-term-tail mono">${htmlLines.join('')}</pre></div>`;
  }

  function renderUnifiedDiffHtml(patchText, filePath = '') {
    const raw = String(patchText ?? '');
    if (!raw.trim()) return '';
    const famForPath = (fp) => {
      const cf = String(fp || '').split('#')[0].split('?')[0].trim();
      const ext = cf.includes('.') ? cf.split('.').pop().toLowerCase() : '';
      return ext && S.highlight?.familyOf ? S.highlight.familyOf(ext) : '';
    };
    const allLines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    if (allLines.length > 1 && allLines[allLines.length - 1] === '') allLines.pop();
    const truncated = allLines.length > 600;
    const lines = truncated ? allLines.slice(0, 600) : allLines;
    const cleanFile = String(filePath || '').split('#')[0].split('?')[0].trim();
    const isMultiFileDiff = !cleanFile;
    let curFam = famForPath(cleanFile);
    let lastBannerPath = '';
    const entries = [];
    let oldLine = 1;
    let newLine = 1;
    let sawHunk = false;
    for (const line of lines) {
      if (line.startsWith('diff --git ')) {
        const gm = line.match(/^diff --git\s+a\/(.+?)\s+b\/(.+)$/);
        const nextFp = gm ? gm[2].trim() : '';
        if (nextFp) {
          curFam = famForPath(nextFp);
          if (isMultiFileDiff && nextFp !== lastBannerPath) {
            lastBannerPath = nextFp;
            entries.push({ kind: 'file', text: nextFp, fam: curFam });
          }
        }
        sawHunk = false;
        continue;
      }
      if (/^(?:index [0-9a-f]+\.\.[0-9a-f]+|\-\-\-\s)/.test(line)) {
        continue;
      }
      if (line.startsWith('+++ ')) {
        const nextFp = line.slice(4).trim().replace(/^b\//, '');
        if (nextFp && nextFp !== '/dev/null') {
          curFam = famForPath(nextFp);
          if (isMultiFileDiff && nextFp !== lastBannerPath) {
            lastBannerPath = nextFp;
            entries.push({ kind: 'file', text: nextFp, fam: curFam });
          }
        }
        continue;
      }
      const hm = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
      if (hm) {
        oldLine = parseInt(hm[1], 10);
        newLine = parseInt(hm[2], 10);
        sawHunk = true;
        entries.push({ kind: 'hdr', text: line, fam: curFam });
        continue;
      }
      if (line.startsWith('+') && !line.startsWith('+++')) {
        entries.push({ kind: 'add', oldNo: '', newNo: newLine++, sign: '+', code: line.slice(1), fam: curFam });
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        entries.push({ kind: 'del', oldNo: oldLine++, newNo: '', sign: '-', code: line.slice(1), fam: curFam });
      } else {
        const code = line.startsWith(' ') ? line.slice(1) : line;
        if (!sawHunk && code === '' && entries.length === 0) continue;
        entries.push({ kind: 'ctx', oldNo: oldLine++, newNo: newLine++, sign: ' ', code, fam: curFam });
      }
    }
    if (!entries.length) return '';
    const renderEntryRow = (item) => {
      if (item.kind === 'file') {
        return `<div class="udiff-row is-hdr is-file"><span class="udiff-ln tabular"></span><span class="udiff-ln tabular"></span><span class="udiff-sign">•</span><span class="udiff-code">${S.esc(item.text)}</span></div>`;
      }
      if (item.kind === 'hdr') {
        return `<div class="udiff-row is-hdr"><span class="udiff-ln tabular"></span><span class="udiff-ln tabular"></span><span class="udiff-sign">@@</span><span class="udiff-code">${S.esc(item.text)}</span></div>`;
      }
      const rowCls = item.kind === 'add' ? ' is-add' : item.kind === 'del' ? ' is-del' : ' is-ctx';
      const hl = item.fam && S.highlight?.toHtml ? S.highlight.toHtml(item.fam, item.code) : '';
      const codeHtml = hl || S.esc(item.code);
      return `<div class="udiff-row${rowCls}"><span class="udiff-ln tabular">${item.oldNo}</span><span class="udiff-ln tabular">${item.newNo}</span><span class="udiff-sign">${S.esc(item.sign)}</span><span class="udiff-code">${codeHtml || ' '}</span></div>`;
    };
    const outParts = [];
    let i = 0;
    while (i < entries.length) {
      if (entries[i].kind === 'ctx') {
        let j = i;
        while (j < entries.length && entries[j].kind === 'ctx') j++;
        const runLen = j - i;
        if (runLen > 6) {
          outParts.push(renderEntryRow(entries[i]), renderEntryRow(entries[i + 1]));
          const mid = entries.slice(i + 2, j - 2);
          outParts.push(
            `<details class="udiff-fold"><summary class="udiff-fold-sum tabular">Show ${mid.length} unchanged lines</summary><div class="udiff-fold-body">${mid.map(renderEntryRow).join('')}</div></details>`
          );
          outParts.push(renderEntryRow(entries[j - 2]), renderEntryRow(entries[j - 1]));
        } else {
          for (let k = i; k < j; k++) outParts.push(renderEntryRow(entries[k]));
        }
        i = j;
      } else {
        outParts.push(renderEntryRow(entries[i]));
        i++;
      }
    }
    const truncNote = truncated
      ? `<div class="udiff-row is-hdr"><span class="udiff-ln"></span><span class="udiff-ln"></span><span class="udiff-sign">...</span><span class="udiff-code">Diff truncated at 600 lines</span></div>`
      : '';
    return `<div class="udiff-view mono" role="region" aria-label="Unified diff">${outParts.join('')}${truncNote}</div>`;
  }

  function tryFormatStructuredJsonHtml(raw, depth = 0) {
    let val = raw;
    if (typeof val === 'string') {
      const tr = val.trim();
      if (!tr || tr.length > 80000 || (tr[0] !== '{' && tr[0] !== '[')) return '';
      try {
        val = JSON.parse(tr);
      } catch {
        return '';
      }
    }
    if (!val || typeof val !== 'object') return '';
    const formatVal = (v, curDepth = depth) => {
      if (v === null) return '<span class="code-step-kv-scalar is-muted">null</span>';
      if (typeof v === 'boolean' || typeof v === 'number') {
        return `<span class="code-step-kv-scalar tabular">${S.esc(String(v))}</span>`;
      }
      if (typeof v === 'string') {
        if (/\x1b[\[\]]/.test(v)) return renderCommandOutputHtml(v);
        if (v.includes('\n') || v.length > 160) {
          return `<pre class="code-step-kv-pre mono"><code>${S.esc(v.slice(0, 4000))}</code></pre>`;
        }
        return `<span class="code-step-kv-scalar">${S.esc(v)}</span>`;
      }
      if (Array.isArray(v)) {
        if (v.length === 0) return '<span class="code-step-kv-scalar is-muted">Empty list</span>';
        const allScalars = v.every((x) => x === null || ['string', 'number', 'boolean'].includes(typeof x));
        if (allScalars && v.length <= 12) {
          return `<span class="code-step-kv-chips">${v.map((x) => `<span class="code-step-kv-chip mono">${S.esc(String(x))}</span>`).join('')}</span>`;
        }
        if (curDepth < 2) {
          return `<dl class="code-step-kv-list is-nested">${v
            .slice(0, 24)
            .map(
              (item, idx) =>
                `<div class="code-step-kv-row"><dt class="code-step-kv-key mono">#${idx + 1}</dt><dd class="code-step-kv-dd">${formatVal(item, curDepth + 1)}</dd></div>`
            )
            .join('')}</dl>`;
        }
        return `<span class="code-step-kv-scalar">${S.esc(`${v.length} items`)}</span>`;
      }
      if (typeof v === 'object') {
        if (curDepth < 2) {
          const nested = tryFormatStructuredJsonHtml(v, curDepth + 1);
          if (nested) return nested;
        }
        const keys = Object.keys(v).slice(0, 6);
        return `<span class="code-step-kv-scalar">${S.esc(keys.join(', ') || 'Object')}</span>`;
      }
      return `<span class="code-step-kv-scalar">${S.esc(String(v))}</span>`;
    };
    if (Array.isArray(val)) {
      if (!val.length) return '';
      return `<dl class="code-step-kv-list${depth > 0 ? ' is-nested' : ''}">${val
        .slice(0, 24)
        .map(
          (item, idx) =>
            `<div class="code-step-kv-row"><dt class="code-step-kv-key mono">#${idx + 1}</dt><dd class="code-step-kv-dd">${formatVal(item, depth)}</dd></div>`
        )
        .join('')}</dl>`;
    }
    const entries = Object.entries(val).filter(([k]) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype');
    if (!entries.length) return '';
    return `<dl class="code-step-kv-list${depth > 0 ? ' is-nested' : ''}">${entries
      .slice(0, 32)
      .map(
        ([k, v]) =>
          `<div class="code-step-kv-row"><dt class="code-step-kv-key mono">${S.esc(k)}</dt><dd class="code-step-kv-dd">${formatVal(v, depth)}</dd></div>`
      )
      .join('')}</dl>`;
  }

  function resolveToolKind(tc) {
    const rawName = String(tc?.name || '').trim();
    const low = rawName.toLowerCase();
    const browserFallback = formatBrowserToolFallbackClient(rawName, tc?.summary || '');
    let kind = tc?.kind || 'tool';
    if (browserFallback.isBrowser && (kind === 'tool' || !tc?.kind || /^mcp__/i.test(String(tc?.label || '')))) {
      kind = 'browser';
    } else if (!tc?.kind) {
      if (low.includes('replace') || low.includes('edit') || low === 'multiedit') {
        kind = 'edit';
      } else if (low.includes('write') || low.includes('create')) {
        kind = 'write';
      } else if (low.includes('view') || low.includes('read')) {
        kind = 'read';
      } else if (low.includes('command') || low === 'bash') {
        kind = 'command';
      } else if (low.includes('grep') || low.includes('find') || low.includes('glob') || low.includes('search')) {
        kind = 'search';
      }
    }
    if (kind === 'cmd') kind = 'command';
    return kind;
  }

  function buildToolCallCardSpec(tc, detailKey = '', savedOpenMap = null, activeKindFilter = 'all') {
    const rawName = String(tc?.name || 'tool').trim();
    const browserFallback = formatBrowserToolFallbackClient(rawName, tc?.summary || '');
    const kind = resolveToolKind(tc);
    let label = tc?.label || rawName;
    if (kind === 'browser') {
      label = tc?.label && /^Browser\s*·\s*/i.test(tc.label) ? tc.label : browserFallback.label;
    }
    label = humanizeToolLabel(rawName, label, kind);
    const filterCat =
      kind === 'edit' || kind === 'write'
        ? 'edit'
        : kind === 'read'
          ? 'read'
          : kind === 'command'
            ? 'cmd'
            : kind === 'search'
              ? 'search'
              : kind === 'browser'
                ? 'browser'
                : 'other';
    const isFilteredOut =
      Boolean(activeKindFilter && activeKindFilter !== 'all' && activeKindFilter !== filterCat);

    const fileBaseRaw = String(tc?.file || '').trim();
    const fileStemRaw = fileBaseRaw.split('#')[0].trim();
    const fileStemBase = fileStemRaw ? fileStemRaw.split(/[\\/]/).pop() || fileStemRaw : '';
    const relPath = String(tc?.relPath || fileStemRaw || '').trim();
    const lineRangeRaw = String(tc?.lineRange || (fileBaseRaw.includes('#') ? fileBaseRaw.split('#')[1] : '') || '').trim();
    const lineRange = normalizeLineRangeAscii(lineRangeRaw);
    const added = Number(tc?.addedLines ?? tc?.added ?? 0);
    const removed = Number(tc?.removedLines ?? tc?.removed ?? 0);
    const summaryText = String(tc?.summary || '').trim();
    const commandText = String(tc?.command || '').trim();
    const rawOutput = tc?.output !== undefined ? String(tc.output) : tc?.stdout !== undefined ? String(tc.stdout) : tc?.stderr !== undefined ? String(tc.stderr) : '';
    const snippet = String(tc?.snippet || tc?.diff || '').trim();
    const hasMaskedSecret = summaryText.includes('••••••');
    const structuredArgsRaw = hasMaskedSecret ? null : tc?.args ?? tc?.input ?? tc?.params ?? tc?.arguments ?? null;

    const chipTarget = relPath
      ? lineRange && !relPath.includes('#')
        ? `${relPath}#${lineRange}`
        : relPath
      : fileBaseRaw;
    const fileChip = fileStemBase ? renderFileChipHtml(fileStemBase, chipTarget) : '';
    const diffBadge =
      added > 0 || removed > 0
        ? `<span class="code-diff-stat tabular">${added > 0 ? `<span class="diff-add">+${added}</span>` : ''}${removed > 0 ? `<span class="diff-del">-${removed}</span>` : ''}</span>`
        : '';

    const redundantReadSummary =
      fileStemBase &&
      (summaryText === fileBaseRaw ||
        summaryText === fileStemRaw ||
        summaryText === fileStemBase ||
        new RegExp(`^(?:read|view|viewed|analyzed)\\s+${fileStemBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(summaryText));

    let objectHtml = '';
    if (fileChip) {
      objectHtml = fileChip;
    } else if (kind === 'command' && (commandText || summaryText)) {
      const cmdPreview = (commandText || summaryText).split(/\r?\n/)[0].trim().slice(0, 72);
      objectHtml = `<code class="code-step-cmd-chip mono">${S.esc(cmdPreview)}</code>`;
    } else if (!redundantReadSummary && summaryText && !/^\s*[\[{]/.test(summaryText)) {
      objectHtml = `<span class="code-step-obj-text">${S.esc(summaryText.slice(0, 88))}</span>`;
    }

    const cmdMeta = kind === 'command' ? parseCommandMeta(tc, commandText, rawOutput) : null;
    const metaParts = [];
    if (lineRange && !diffBadge) {
      metaParts.push(`<span class="code-step-meta tabular">${S.esc(lineRange)}</span>`);
    }
    if (diffBadge) {
      metaParts.push(diffBadge);
    }
    if (cmdMeta) {
      if (cmdMeta.exitCode !== null) {
        metaParts.push(
          `<span class="code-step-meta tabular${cmdMeta.exitCode !== 0 ? ' is-err' : ''}">exit ${cmdMeta.exitCode}${cmdMeta.durationLabel ? ` · ${S.esc(cmdMeta.durationLabel)}` : ''}</span>`
        );
      } else if (cmdMeta.durationLabel) {
        metaParts.push(`<span class="code-step-meta tabular">${S.esc(cmdMeta.durationLabel)}</span>`);
      }
    } else if (!lineRange && !diffBadge && tc?.matchCount !== undefined && Number.isFinite(Number(tc.matchCount))) {
      const mc = Math.trunc(Number(tc.matchCount));
      metaParts.push(`<span class="code-step-meta tabular">${mc} ${mc === 1 ? 'match' : 'matches'}</span>`);
    }
    const resultSlotHtml = metaParts.join('');

    const structuredKvHtml =
      (structuredArgsRaw ? tryFormatStructuredJsonHtml(structuredArgsRaw) : '') ||
      (!snippet && !rawOutput && summaryText && /^\s*[\[{]/.test(summaryText) ? tryFormatStructuredJsonHtml(summaryText) : '');
    const cmdOutputHtml = rawOutput
      ? renderCommandOutputHtml(rawOutput)
      : kind === 'command' && snippet && !/^(?:@@|diff --git|[+-])/m.test(snippet)
        ? renderCommandOutputHtml(snippet)
        : '';
    const isDiffSnippet = Boolean(
      snippet &&
        !cmdOutputHtml &&
        (kind === 'edit' || kind === 'write' || /^(?:@@|diff --git|\+\+\+|\-\-\-)/m.test(snippet))
    );
    const diffBodyHtml = isDiffSnippet ? renderUnifiedDiffHtml(snippet, relPath || fileStemRaw) : '';
    const plainSnippetHtml =
      snippet && !cmdOutputHtml && !diffBodyHtml
        ? tryFormatStructuredJsonHtml(snippet) || `<pre class="code-step-snippet mono">${S.esc(snippet)}</pre>`
        : '';

    const hasInspectableBody = Boolean(
      diffBodyHtml || cmdOutputHtml || plainSnippetHtml || structuredKvHtml || commandText || relPath || summaryText
    );
    const isStepOpen = Boolean(detailKey && savedOpenMap && savedOpenMap.get(detailKey) === true);
    const stepKeyAttr = detailKey ? ` data-dp-key="step:${S.esc(detailKey)}"` : '';
    const detailKeyAttrs = `${stepKeyAttr}${
      detailKey
        ? ` data-chat-detail-key="${S.esc(detailKey)}" data-rendered-open="${isStepOpen ? '1' : '0'}"${isStepOpen ? ' open' : ''}`
        : ''
    } data-step-kind="${S.esc(filterCat)}"${isFilteredOut ? ' hidden' : ''}`;

    const headInner = `
      <div class="code-step-head">
        <span class="code-step-badge kind-${S.esc(kind)}">${S.esc(label)}</span>
        ${objectHtml}
        ${resultSlotHtml}
        ${hasInspectableBody ? `<span class="code-step-chevron" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>` : ''}
      </div>
    `;

    let html = '';
    if (hasInspectableBody) {
      const detailLine = commandText || (relPath ? `${relPath}${lineRange ? `#${lineRange}` : ''}` : '') || (!structuredKvHtml ? summaryText : label);
      const summaryNoteHtml =
        summaryText &&
        summaryText !== detailLine &&
        !structuredKvHtml &&
        !redundantReadSummary
          ? `<div class="code-step-detail-note">${S.esc(summaryText)}</div>`
          : '';
      html = `
        <details class="code-step-card${diffBodyHtml ? ' has-snippet' : ''} is-interactive"${detailKeyAttrs}>
          <summary>${headInner}</summary>
          <div class="code-step-detail-box">
            ${
              detailLine || relPath
                ? `<div class="code-step-detail-bar"><span class="mono">${S.esc(detailLine)}</span>${
                    relPath
                      ? `<span class="code-step-detail-acts"><button type="button" class="ide-step-mention-btn" data-preview-file="${S.esc(chipTarget)}">Inspect</button><button type="button" class="ide-step-mention-btn" data-step-mention-file="${S.esc(relPath)}">@ Mention</button></span>`
                      : ''
                  }</div>`
                : ''
            }
            ${diffBodyHtml ? `<div class="code-step-udiff-wrap">${diffBodyHtml}</div>` : ''}
            ${cmdOutputHtml}
            ${structuredKvHtml}
            ${plainSnippetHtml}
            ${summaryNoteHtml}
          </div>
        </details>
      `;
    } else {
      html = `<div class="code-step-card"${detailKeyAttrs}>${headInner}</div>`;
    }

    const sigArgsStr =
      typeof structuredArgsRaw === 'string'
        ? structuredArgsRaw
        : structuredArgsRaw
          ? JSON.stringify(structuredArgsRaw)
          : '';
    return {
      key: detailKey ? `step:${detailKey}` : '',
      sig: `${kind}:${label}:${chipTarget}:${lineRange}:${added}:${removed}:${cmdMeta?.exitCode ?? ''}:${cmdMeta?.durationLabel || ''}:${tc?.matchCount ?? ''}:${fastHashStr(commandText)}:${fastHashStr(rawOutput)}:${fastHashStr(snippet)}:${fastHashStr(summaryText)}:${fastHashStr(sigArgsStr)}:${isStepOpen ? 1 : 0}:${isFilteredOut ? 1 : 0}`,
      isOpen: isStepOpen,
      html
    };
  }

  function renderToolCallCardHtml(tc, detailKey = '', savedOpenMap = null, activeKindFilter = 'all') {
    return buildToolCallCardSpec(tc, detailKey, savedOpenMap, activeKindFilter).html;
  }

  // Resolve the same destination for the tool label, attachment transport and send.
  // A list filter is never a delivery instruction. Do not switch away from an offline pin.
  function phoneDraftDestination(devices = S.getUnifiedFleetDevices()) {
    const parentId = S.prefs.newSessionParentId;
    const parent = parentId && S.appState?.rows?.find(r => r.id === parentId);
    const configured = String(S.prefs.composerTargetDevice || 'auto').trim();
    const explicit = configured === 'auto' ? '' : configured;
    const hosts = devices.filter(d => d?.id && d.id !== 'all' && d.id !== 'auto');
    const available = hosts.filter(d => d.online !== false);
    // Keep the destination shown for this draft even if the fleet changes before Send.
    const retained = S.prefs.phoneAutoDraft && !parentId && S.prefs.phoneDraftDeviceId;
    const deviceId = parent?.deviceId || explicit || retained || (available.length === 1 ? available[0].id : '');
    const host = hosts.find(d => d.id === deviceId);
    const workspace = String(S.prefs.composerRepoPrefix || '').trim();
    const folders = (S.appState?.workspaces || []).filter(w => w &&
      (w.deviceId ? w.deviceId === deviceId : deviceId === S.appState?.device?.id || hosts.length === 1));
    const missingFolder = workspace && !folders.some(w =>
      [w.name, w.id].some(label => label && String(label).toLowerCase() === workspace.toLowerCase()));
    const problem = parentId && !parent ? 'Reconnect to the linked session before sending.'
      : !deviceId ? 'Choose a computer for this message.'
      : !host || host.online === false ? 'This computer is unavailable. Reconnect or change the destination.'
      : missingFolder ? 'This workspace is unavailable on the selected computer. Choose a workspace.'
      : '';
    return { deviceId, workspace, host, folders, problem, linked: Boolean(parent?.deviceId) };
  }

  function isPhoneDraftManual() {
    return Boolean((S.newDraftModelOverride && !S.newDraftModelOverride.autoPrestaged) ||
      S.prefs.newSessionParentId || S.activeOpusRouteWorkload);
  }

  function showPhoneChoice() {
    const note = S.$('phone-choice');
    if (!note || !S.isPhoneHome() || !S.isNewSessionMode()) return;
    const destination = phoneDraftDestination();
    const choice = !destination.problem && phoneDraftChoice(destination, S.$('composer-input').value.trim());
    const provisional = choice?.code === 'stale' && choice.fallback && !choice.fallback.pinned && destination.host?.online === true;
    const message = provisional ? choice.fallback.modelCfg.displayLabel + ' · This computer will check availability on Send.'
      : destination.problem || choice.problem;
    const account = S.newDraftModelOverride?.accountId && !S.newDraftModelOverride?.autoPrestaged;
    const label = account ? 'Pinned' : isPhoneDraftManual() || !S.prefs.phoneAutoDraft ? 'Selected' : 'Auto';
    note.textContent = message || [label, choice.modelCfg.displayLabel, choice.reason].filter(Boolean).join(' · ');
    S.$('phone-reset-auto').hidden = !S.newDraftModelOverride || S.newDraftModelOverride.fromPhasePlanModel;
    S.$('phone-retry').hidden = !message;
  }

  function phoneDraftChoice(destination, promptText) {
    const provider = S.newSessionProviderOfMode(S.prefs.composerMode);
    const manual = isPhoneDraftManual();
    // Preserve an existing standalone provider preference with its own access level.
    const saved = provider && !S.LIVE_PROVIDERS.includes(provider) && S.prefs.lastNewSessionProvider === provider;
    return S.resolvePhoneDraftChoice({
      deviceId: destination.deviceId,
      provider: manual || saved || !S.prefs.phoneAutoDraft ? provider : '',
      promptText, attachments: composerAttachments, manual, preserveModel: manual || !S.prefs.phoneAutoDraft
    });
  }

  let refreshingPhoneChoice = false;
  function blockPhoneSend(message, refresh) {
    S.showToast(message + ' Your draft is kept.');
    if (refresh) refreshPhoneAvailability();
  }

  function refreshPhoneAvailability() {
    if (refreshingPhoneChoice) return;
    // Only refresh the available choices. Never submit, apply a recommendation or
    // change the destination when the response arrives in a different draft.
    refreshingPhoneChoice = true;
    S.syncData({ force: true }).catch(() => {}).finally(() => { refreshingPhoneChoice = false; });
  }

  function syncComposerRoutingSelectors(activeRow, isNewDraft) {
    const devSel = S.$('composer-device-select');
    const repoSel = S.$('composer-repo-select');
    const fleetDevices = S.getUnifiedFleetDevices();
    const destination = isNewDraft && S.isPhoneHome() ? phoneDraftDestination(fleetDevices) : null;

    if (destination?.deviceId && !destination.problem && !destination.linked && S.prefs.phoneAutoDraft &&
        !S.prefs.phoneDraftDeviceId && (!S.prefs.composerTargetDevice || S.prefs.composerTargetDevice === 'auto')) {
      S.prefs.phoneDraftDeviceId = destination.deviceId;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    if (devSel && document.activeElement !== devSel) {
      const wantDev = (destination?.linked && destination.deviceId) || (!isNewDraft && activeRow?.deviceId
        ? activeRow.deviceId
        : S.prefs.composerTargetDevice || 'auto');
      const opts = [
        `<option value="auto" ${wantDev === 'auto' ? 'selected' : ''}>Auto (${S.esc(S.localWsDevice?.name || 'Active Host')})</option>`
      ];
      for (const d of fleetDevices) {
        const sel = wantDev === d.id ? 'selected' : '';
        opts.push(
          `<option value="${S.esc(d.id)}" ${sel}>${d.online ? '● ' : '◐ '}${S.esc(d.name || d.id)}</option>`
        );
      }
      devSel.innerHTML = opts.join('');
      devSel.disabled = Boolean((!isNewDraft && activeRow?.deviceId) || destination?.linked);
      if (destination) {
        devSel.options[0].textContent = destination.host && wantDev === 'auto'
          ? 'Auto (' + (destination.host.name || destination.deviceId) + ')' : 'Choose computer';
        if (wantDev !== 'auto' && !destination.host) devSel.add(new Option('Unavailable computer', wantDev, true, true));
      }
    }

    if (repoSel && document.activeElement !== repoSel) {
      const rawWorkspaces = destination ? destination.folders : Array.isArray(S.appState?.workspaces) ? S.appState.workspaces : [];
      const rankedWorkspaces = S.rankByFreq(
        rawWorkspaces,
        'repos',
        (w) => w.name || w.id,
        (w) => Number(w.dirtyCount || 0) * 10
      );
      const curRepo = String(S.prefs.composerRepoPrefix || '').trim();
      const repoOpts = [
        `<option value="" ${!curRepo ? 'selected' : ''}>Default Workspace</option>`
      ];
      for (const w of rankedWorkspaces) {
        const val = w.name || w.id;
        const sel = curRepo.toLowerCase() === String(val).toLowerCase() ? 'selected' : '';
        repoOpts.push(
          `<option value="${S.esc(val)}" ${sel}>${S.esc(w.name)}${w.branch ? ` (${S.esc(w.branch)})` : ''}</option>`
        );
      }
      repoSel.innerHTML = repoOpts.join('');
      if (destination && curRepo && !repoSel.value) repoSel.add(new Option(curRepo + ' (unavailable)', curRepo, true, true));
    }

    // Keep the destination in one place, including the actual host selected by Auto.
    const phoneRoute = S.$('phone-route');
    if (phoneRoute) {
      phoneRoute.hidden = !isNewDraft;
      if (isNewDraft) {
        const host = destination?.host?.name || String(devSel?.selectedOptions[0]?.textContent || 'Choose host').trim();
        const workspace = String(repoSel?.selectedOptions[0]?.textContent || 'Choose workspace').trim();
        const shortLabel = destination?.problem ? 'Choose destination'
          : [destination?.host?.name || destination?.deviceId, destination?.workspace || 'Default'].filter(Boolean).join(' · ');
        const lbl = S.$('phone-route-label') || phoneRoute;
        if (lbl.textContent !== shortLabel) lbl.textContent = shortLabel;
        phoneRoute.dataset.routeFull = host + ' \u00b7 ' + workspace;
        phoneRoute.setAttribute('aria-label', 'Destination: ' + host + ', ' + workspace);
      }
    }
    const routeLblEl = S.$('composer-route-pill-label');
    const routeToggleBtn = S.$('btn-toggle-composer-route');
    if (routeLblEl) {
      const curRepo = String(S.prefs.composerRepoPrefix || '').trim();
      const targetDev = String(S.prefs.composerTargetDevice || 'auto').trim();
      const devEntry = targetDev !== 'auto' ? fleetDevices.find((d) => d && d.id === targetDev) : null;
      const devName = devEntry?.name || (targetDev !== 'auto' ? targetDev : '');
      const sessFolder = String(activeRow?.folder || '').trim();
      const hasCustomDevice = Boolean(targetDev && targetDev !== 'auto');
      const hasCustomRepo = isNewDraft
        ? Boolean(curRepo)
        : Boolean(curRepo && (!sessFolder || curRepo.toLowerCase() !== sessFolder.toLowerCase()));
      const isCustomRoute = hasCustomDevice || hasCustomRepo;
      let nextRouteLbl = 'Route';
      if (isNewDraft) {
        if (curRepo && devName) nextRouteLbl = `${devName} · ${curRepo}`;
        else if (curRepo) nextRouteLbl = curRepo;
        else if (devName) nextRouteLbl = devName;
      } else {
        if (sessFolder && !/^workspace$/i.test(sessFolder)) {
          nextRouteLbl = sessFolder;
        } else if (curRepo) {
          nextRouteLbl = curRepo;
        }
      }
      if (routeLblEl.textContent !== nextRouteLbl) routeLblEl.textContent = nextRouteLbl;
      if (routeToggleBtn) {
        routeToggleBtn.dataset.routeGeneric = nextRouteLbl === 'Route' ? '1' : '0';
        routeToggleBtn.dataset.routeCustom = isCustomRoute ? '1' : '0';
        const routeExpanded = Boolean(S.prefs.composerRouteExpanded);
        routeToggleBtn.hidden = !(routeExpanded || isCustomRoute);
        routeToggleBtn.classList.toggle('active', routeExpanded || isCustomRoute);
      }
    }
  }

  function syncComposerGitAndModeControls(activeRow, threadDetail, provKey, isNewDraft) {
    const modeBtn = S.$('composer-claude-mode-btn');
    if (modeBtn) {
      if (/*parity:composer_mode_pill*/ /*codex:own*/ provKey === 'claude') {
        const activeMode =
          typeof S.getEffectiveClaudePermissionMode === 'function'
            ? S.getEffectiveClaudePermissionMode()
            : S.claudeModeState?.defaultMode || 'bypassPermissions';
        const shortLabel =
          activeMode === 'bypassPermissions'
            ? 'Bypass'
            : activeMode === 'auto'
              ? 'Auto'
              : activeMode === 'plan'
                ? 'Plan'
                : 'Default';
        const modeCls =
          activeMode === 'bypassPermissions'
            ? 'is-bypass'
            : activeMode === 'auto'
              ? 'is-auto'
              : activeMode === 'plan'
                ? 'is-plan'
                : '';
        modeBtn.hidden = false;
        modeBtn.className = `composer-claude-mode-pill${modeCls ? ` ${modeCls}` : ''}`;
        modeBtn.dataset.curClaudeMode = activeMode;
        const wantHtml = `<span class="claude-mode-pill-dot" aria-hidden="true"></span><span>${S.esc(shortLabel)}</span>`;
        if (modeBtn.dataset.modeHtmlSig !== `${activeMode}:${shortLabel}`) {
          modeBtn.dataset.modeHtmlSig = `${activeMode}:${shortLabel}`;
          modeBtn.innerHTML = wantHtml;
        }
      } else {
        modeBtn.hidden = true;
      }
    }

    const agyModeBtn = S.$('composer-agy-mode-btn');
    if (agyModeBtn) {
      if (/*parity:composer_mode_pill*/ /*codex:own*/ provKey === 'antigravity') {
        const curAgyMode =
          String(S.prefs.agyComposerMode || 'orchestrator').trim().toLowerCase() === 'plan'
            ? 'plan'
            : 'orchestrator';
        const longLbl = curAgyMode === 'plan' ? 'Plan' : 'Orchestrator';
        const shortLbl = curAgyMode === 'plan' ? 'Plan' : 'Orch';
        agyModeBtn.hidden = false;
        agyModeBtn.className = `composer-agy-mode-pill ${curAgyMode === 'plan' ? 'is-plan' : 'is-orchestrator'}`;
        agyModeBtn.dataset.curAgyMode = curAgyMode;
        agyModeBtn.dataset.microTip =
          curAgyMode === 'plan'
            ? 'Antigravity Plan mode (click to switch to Orchestrator)'
            : 'Antigravity Orchestrator mode (click to switch to Plan)';
        agyModeBtn.setAttribute(
          'aria-label',
          curAgyMode === 'plan'
            ? 'Antigravity mode Plan, click to switch to Orchestrator'
            : 'Antigravity mode Orchestrator, click to switch to Plan'
        );
        const modeSig = `${curAgyMode}:${longLbl}`;
        if (agyModeBtn.dataset.modeHtmlSig !== modeSig) {
          agyModeBtn.dataset.modeHtmlSig = modeSig;
          agyModeBtn.innerHTML = `<span class="claude-mode-pill-dot" aria-hidden="true"></span><span class="agy-mode-long">${S.esc(longLbl)}</span><span class="agy-mode-short">${S.esc(shortLbl)}</span>`;
        }
      } else {
        agyModeBtn.hidden = true;
      }
    }

    // Codex: how much this session asks (composerCodexAccessContext). Shown only where a choice can be made.
    const codexAccessBtn = S.$('composer-codex-access-btn');
    if (codexAccessBtn) {
      const accessCtx = /*parity:composer_mode_pill*/ provKey === 'codex' ? composerCodexAccessContext() : null;
      const lvl = accessCtx && accessCtx.kind ? codexAccessLevelOf(accessCtx.level) : null;
      if (lvl) {
        codexAccessBtn.hidden = false;
        codexAccessBtn.className = `composer-agy-mode-pill composer-codex-access-pill ${lvl.cls}`;
        codexAccessBtn.dataset.curCodexAccess = lvl.id;
        const tip = accessCtx.note || `${lvl.label}: ${lvl.desc} Click to change.`;
        codexAccessBtn.dataset.microTip = tip;
        codexAccessBtn.setAttribute('aria-label', `How much Codex asks: ${lvl.label}. Click to change.`);
        const sig = `${lvl.id}:${accessCtx.note ? 'held' : ''}`;
        if (codexAccessBtn.dataset.modeHtmlSig !== sig) {
          codexAccessBtn.dataset.modeHtmlSig = sig;
          codexAccessBtn.innerHTML = `<span class="claude-mode-pill-dot" aria-hidden="true"></span><span class="agy-mode-long">${S.esc(lvl.label)}</span><span class="agy-mode-short">${S.esc(lvl.short)}</span>`;
        }
      } else {
        codexAccessBtn.hidden = true;
      }
    }

    if (S.isPhoneHome()) {
      const access = S.$('phone-setup-access');
      const control = [modeBtn, agyModeBtn, codexAccessBtn].find(b => b && !b.hidden);
      access.hidden = !control;
      if (control) {
        const current = (control.querySelector('.agy-mode-long') || control).textContent.trim();
        const next = control === modeBtn ? ({Bypass:'Auto', Auto:'Plan', Plan:'Bypass'})[current] || 'Bypass'
          : control === agyModeBtn ? (current === 'Plan' ? 'Orchestrator' : 'Plan') : '';
        const scope = control === modeBtn ? 'Fleet permissions' : control === agyModeBtn ? 'Mode' : 'Session access';
        access.textContent = scope + ' · ' + current + (next ? '  ·  Switch to ' + next : '  ›');
        access.onclick = () => {
          if (control.hidden || control.disabled || S.isShellNavigationBlocked()) return;
          S.closeFloatingUiMenus();
          control.click();
        };
      }
      // The sheet holds the Host and Repo selects themselves on a phone (syncPhoneComposerLayout), so its old
      // "Workspace" button, which opened a second pair in the box, stays hidden.
      const route = S.$('phone-setup-route');
      if (route) route.hidden = true;
      const moreAccess = S.$('phone-more-access');
      if (moreAccess) {
        moreAccess.hidden = !control;
        if (control) {
          moreAccess.textContent = access.textContent;
          moreAccess.onclick = access.onclick;
        }
      }
    }
    syncPhoneComposerLayout();

    const gitStripEl = S.$('composer-git-strip');
    if (!gitStripEl) return;
    if (isNewDraft || !activeRow?.id || activeRow.id === '__new__') {
      gitStripEl.hidden = true;
      gitStripEl.innerHTML = '';
      gitStripEl.dataset.gitSig = '';
      return;
    }
    const wsCtx =
      typeof S.resolveSessionWorkspaceContext === 'function'
        ? S.resolveSessionWorkspaceContext(activeRow, threadDetail)
        : null;
    const ws = wsCtx?.matchedWs || null;
    const wsDet = ws?.id ? S.workspacesDetailCache?.[ws.id] : null;
    const hasExplicitCleanWs = typeof ws?.dirtyCount === 'number' && Number(ws.dirtyCount) <= 0;
    const modList = hasExplicitCleanWs
      ? []
      : Array.isArray(wsDet?.modifiedFiles) && wsDet.modifiedFiles.length
        ? wsDet.modifiedFiles
        : Array.isArray(ws?.modifiedFiles)
          ? ws.modifiedFiles
          : [];
    const dirtyCnt = hasExplicitCleanWs ? 0 : Math.max(Number(ws?.dirtyCount || 0), modList.length);
    if (!ws || ws.noGit || ws.id === 'theo-memory' || dirtyCnt <= 0) {
      gitStripEl.hidden = true;
      gitStripEl.innerHTML = '';
      gitStripEl.dataset.gitSig = '';
      return;
    }
    const ins = Number(
      wsDet?.insertions ??
        ws.insertions ??
        modList.reduce((acc, f) => acc + Number(f?.added ?? f?.insertions ?? 0), 0)
    );
    const del = Number(
      wsDet?.deletions ??
        ws.deletions ??
        modList.reduce((acc, f) => acc + Number(f?.removed ?? f?.deletions ?? 0), 0)
    );
    const diffHtml =
      ins > 0 || del > 0
        ? `<span class="composer-git-diff">${ins > 0 ? `<span class="diff-add">+${S.esc(String(ins))}</span>` : ''}${del > 0 ? `<span class="diff-del">-${S.esc(String(del))}</span>` : ''}</span>`
        : '';
    const metaLabel = ws.name ? `${ws.name}${ws.branch ? ` · ${ws.branch}` : ''}` : '';
    const gitSig = `${ws.id}:${dirtyCnt}:${ins}:${del}:${metaLabel}`;
    if (gitStripEl.dataset.gitSig !== gitSig) {
      gitStripEl.dataset.gitSig = gitSig;
      gitStripEl.innerHTML = `
        <button type="button" class="composer-git-info-btn" data-open-git-review="${S.esc(ws.id || '')}" data-micro-tip="Inspect uncommitted changes in Split Inspector">
          <svg class="ui-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="4.5" cy="4" r="1.5"/><circle cx="4.5" cy="12" r="1.5"/><circle cx="11.5" cy="7.5" r="1.5"/><path d="M4.5 5.5v5M6 4h2.5a3 3 0 0 1 3 2"/></svg>
          <strong>${dirtyCnt} ${dirtyCnt === 1 ? 'file' : 'files'} changed</strong>
          ${diffHtml}
          ${metaLabel ? `<span class="composer-git-ws">${S.esc(metaLabel)}</span>` : ''}
          <span class="composer-git-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
        </button>
        <button type="button" class="composer-git-review-btn" data-open-git-review="${S.esc(ws.id || '')}">Review</button>
      `;
    }
    gitStripEl.hidden = false;
  }

  function renderLiveFocusBannerHtml(focusText, isWorking = true) {
    const clean = String(focusText || '').trim();
    if (!isWorking || !clean) return '';
    return `<div class="turn-live-focus"><span class="turn-live-focus-dot" aria-hidden="true"></span><span class="turn-live-focus-lbl">${S.esc(clean)}</span></div>`;
  }

  function renderStepsChecklistCardHtml(steps, cardKey, isWorking = false, opts = {}) {
    if (!Array.isArray(steps) || steps.length === 0) return '';
    const key = String(cardKey || 'steps');
    let doneCnt = 0;
    let hasInProg = false;
    const rowsHtml = steps
      .map((st) => {
        if (!st) return '';
        const status = String(st.status || 'pending').toLowerCase();
        if (status === 'done') doneCnt += 1;
        if (status === 'in_progress') hasInProg = true;
        const ico =
          status === 'done'
            ? STEP_DONE_SVG
            : status === 'in_progress'
              ? '<span class="vs-step-pulse" aria-hidden="true"></span>'
              : status === 'failed'
                ? STEP_FAIL_SVG
                : status === 'skipped'
                  ? STEP_SKIP_SVG
                  : STEP_PENDING_SVG;
        return `<div class="vs-step-row is-${S.esc(status)}"><span class="vs-step-ico">${ico}</span><span class="vs-step-title">${S.esc(st.title || '')}</span></div>`;
      })
      .filter(Boolean)
      .join('');
    if (!rowsHtml) return '';
    const isOpen = Boolean(
      opts.alwaysOpen || (!closedStepsCardKeys.has(key) && (isWorking || hasInProg || openStepsCardKeys.has(key)))
    );
    const focusLine =
      opts.focusText && isWorking
        ? renderLiveFocusBannerHtml(opts.focusText, true)
        : '';
    return `<div class="vs-steps-card${isOpen ? ' is-open' : ''}" data-dp-key="turn-steps-card" data-steps-card-key="${S.esc(key)}"><button type="button" class="vs-steps-head" data-toggle-steps-card="${S.esc(key)}" aria-expanded="${isOpen ? 'true' : 'false'}"><span class="vs-steps-head-left"><span>Plan Steps</span><span class="vs-steps-count tabular">${doneCnt}/${steps.length}</span></span><span class="vs-steps-chev" aria-hidden="true">${S.CHEVRON_DOWN_SVG}</span></button><div class="vs-steps-list"${isOpen ? '' : ' hidden'}>${focusLine}${rowsHtml}</div></div>`;
  }

  // ---- How much a Codex session asks (owner 2026-12-13: "Choose how much a Codex session asks") ----
  //
  // One choice per session, on the composer pill: Full access (Codex runs every command without asking, anywhere
  // on the PC: the default, by the owner's word of 2026-12-13 and 2026-12-14, "all commands should be allowed for
  // chatgpt", as Claude Code's Bypass is), Ask each time (Codex asks before each command), Work in folder (Codex
  // runs commands without asking and its sandbox keeps their writes inside the session's folder; a write anywhere
  // else still asks), Read only (Codex runs commands without asking and its sandbox blocks their file writes). So
  // the pill only ever restricts a session. The PC that runs the session keeps the choice (its row says `codexAccess`) and reads it at the session's
  // next turn, so a message to a session that exists never names a level: only the pill's own command changes it. A
  // new session's first message names the level its draft shows (the owner's last choice on this device, in prefs).
  // The words say what a level does not do as well: on Windows Codex's sandbox limits what a command may write, not
  // what it may read or reach over the network (theo-hub test/codex-runs.test.cjs section 17 holds that fact). So
  // the two levels that stop asking are a guard against accidents, never a security wall: a command can read THEO's
  // own key and reach THEO's service and other programs on the PC. The owner chose to ship them said that plainly
  // (2026-12-14, "Release both"); CODEX_ACCESS_LIMIT is those words, shown under the levels in the pill's menu, and
  // no level's own words promise more than its sandbox does.
  const CODEX_ACCESS_LIMIT =
    'Work in folder and Read only guard against accidents. They are not a security wall: a command can still read your files, use the network and reach other programs on this PC, THEO included, which can run anything.';
  const CODEX_ACCESS_LEVELS = Object.freeze([
    { id: 'full', label: 'Full access', short: 'Full', cls: 'is-full', desc: 'Codex runs every command without asking, anywhere on this PC. New Codex sessions start here.' },
    { id: 'ask', label: 'Ask each time', short: 'Ask', cls: 'is-ask', desc: 'Codex asks before each command.' },
    {
      id: 'folder',
      label: 'Work in folder',
      short: 'Folder',
      cls: 'is-folder',
      desc: "Codex runs commands without asking. Its sandbox keeps their writes inside the session's folder; a write anywhere else still asks. They can still read other files and use the network."
    },
    {
      id: 'read',
      label: 'Read only',
      short: 'Read',
      cls: 'is-read',
      desc: 'Codex runs commands without asking. Its sandbox blocks their file writes. They can still read your files and use the network.'
    }
  ]);
  const CODEX_ACCESS_DEFAULT = 'full';
  const codexAccessLevelOf = (id) => CODEX_ACCESS_LEVELS.find((l) => l.id === id) || null;
  // What this page asked the PC for, until the PC's own row says it: { access, note, until }. A choice on its way is
  // kept longer than one the PC has answered (its next list carries the answer).
  const codexAccessLocal = new Map();
  // The pill's command on its way to the PC, by session, as a promise of whether the PC took it: a message typed
  // right after a tap waits for it, and is not sent when the level did not change.
  const codexAccessPending = new Map();

  // The pill's state for the open view: { kind: 'draft' | 'session' | '', sessionId, level, note }.
  //   'draft': a new Codex session's own draft, on a PC that takes a level;
  //   'session': a Codex session its PC can send to, whose PC says its level.
  function composerCodexAccessContext(draftProvider = '') {
    const none = { kind: '', sessionId: '', level: '', note: '' };
    const sel = String(S.prefs.selectedThreadId || '').trim();
    if (S.isNewSessionMode?.()) {
      if (/*parity:composer_mode_pill*/ (draftProvider || S.newSessionProviderOfMode(S.prefs.composerMode)) !== 'codex') return none;
      const offered = S.codexAccessLevelsOffered?.() || [];
      if (!offered.length) return none;
      const saved = String(S.prefs.codexAccessMode || '');
      // The level last picked on this device, else the default (Full access), else whatever its PC offers first.
      return { kind: 'draft', sessionId: '', level: offered.includes(saved) ? saved : offered.includes(CODEX_ACCESS_DEFAULT) ? CODEX_ACCESS_DEFAULT : offered[0], note: '' };
    }
    if (!sel || sel === '__home__' || sel === '__new__' || isReadOnlySession(sel)) return none;
    const row = (S.appState?.rows || []).find((r) => r && r.id === sel) || null;
    const rec = row || S.threadsCache?.[sel] || null;
    if (!rec || /*parity:composer_mode_pill*/ S.providerOfFeature(rec.provider, 'composer_mode_pill') !== 'codex') return none;
    const local = codexAccessLocal.get(sel);
    if (local && local.until > Date.now()) return { kind: 'session', sessionId: sel, level: local.access, note: local.note || '' };
    if (local) codexAccessLocal.delete(sel);
    const level = codexAccessLevelOf(String(rec.codexAccess || ''))?.id || '';
    if (!level) return none;
    return { kind: 'session', sessionId: sel, level, note: String(rec.codexAccessNote || '') };
  }

  // The folder a session works in, by its short name, for the pill's words ('' when this page does not know it).
  function codexAccessFolderName(ctx) {
    if (ctx.kind === 'draft') return String(S.prefs.composerRepoPrefix || '').trim();
    const row = (S.appState?.rows || []).find((r) => r && r.id === ctx.sessionId) || null;
    const folder = String(row?.folder || S.threadsCache?.[ctx.sessionId]?.folder || '').replace(/^Scope:\s*/i, '').trim();
    return /^workspace$/i.test(folder) ? '' : folder;
  }

  // The menu the pill opens (js/sidebar.js openCodexAccessMenu draws it): the three levels, the one in use marked.
  function codexAccessMenuModel() {
    const ctx = composerCodexAccessContext();
    if (!ctx.kind) return null;
    const folder = codexAccessFolderName(ctx);
    return {
      current: ctx.level,
      note: ctx.note,
      limit: CODEX_ACCESS_LIMIT,
      levels: CODEX_ACCESS_LEVELS.map((l) => ({
        id: l.id,
        label: l.label,
        desc:
          l.id === 'folder' && folder
            ? `Codex runs commands without asking. Its sandbox keeps their writes inside ${folder}; a write anywhere else still asks. They can still read other files and use the network.`
            : l.desc
      }))
    };
  }

  // The pill's choice. A draft keeps it for its first message; a session's goes to its PC, and the pill shows the
  // PC's answer (which is Ask each time, with why, when Work in folder was chosen for a folder too wide for it).
  async function setComposerCodexAccess(levelId) {
    if (S.isPinLocked?.()) return false;
    const lvl = codexAccessLevelOf(levelId);
    const ctx = composerCodexAccessContext();
    if (!lvl || !ctx.kind) return false;
    if (ctx.kind === 'draft') {
      S.prefs.codexAccessMode = lvl.id;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      renderChatView(false);
      S.showToast?.(`${lvl.label}: ${lvl.desc}`);
      return true;
    }
    const sid = ctx.sessionId;
    if (sid.startsWith('draft-')) {
      S.showToast?.('This session is still starting. Choose again in a moment.');
      return false;
    }
    if (ctx.level === lvl.id && !ctx.note) return true;
    codexAccessLocal.set(sid, { access: lvl.id, note: '', until: Date.now() + 60 * 1000 });
    renderChatView(false);
    const outcome = sendCodexAccessToPc(sid, lvl);
    codexAccessPending.set(sid, outcome);
    const took = await outcome;
    if (codexAccessPending.get(sid) === outcome) codexAccessPending.delete(sid);
    return took;
  }

  // The pill's command, sent and answered: true when the PC took the choice (the pill then shows the PC's word).
  async function sendCodexAccessToPc(sid, lvl) {
    // Over a live link or not at all (`liveOnly`): a choice of what Codex may do without asking is never left in
    // the cloud queue or this device's outbox to land later, unseen.
    const sentCmd = S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'setCodexAccess',
      subAction: 'setCodexAccess',
      id: sid,
      sessionId: sid,
      provider: 'codex',
      access: lvl.id,
      liveOnly: true
    });
    let res = null;
    try {
      res = await sentCmd;
    } catch {}
    const out = res?.out && typeof res.out === 'object' ? res.out : {};
    // A later tap on the same session has taken over the pill: this answer only reports a failure.
    const stillMine = codexAccessLocal.get(sid)?.access === lvl.id;
    const applied = codexAccessLevelOf(String(out.access || ''));
    // Only the PC's own answer changes the pill: no answer (no live link, a timeout, an older PC) puts it back to
    // what the PC's list says.
    if (!res || res.ok === false || out.ok === false || !applied) {
      if (stillMine) codexAccessLocal.delete(sid);
      renderChatView(false);
      const why =
        res?.mode === 'no_live_link'
          ? 'This PC is not reachable right now, so the choice was not changed.'
          : res?.timedOut
            ? 'The PC did not confirm the choice in time. Check the pill and choose again.'
            : res?.error || out.error || 'Could not change how much this session asks.';
      S.showToast?.(why);
      if (res?.timedOut) S.syncData?.({ toast: false })?.catch?.(() => {});
      return false;
    }
    const note = String(out.note || '').trim();
    // The PC answered: its word, held only until its next list carries the same.
    if (stillMine) codexAccessLocal.set(sid, { access: applied.id, note, until: Date.now() + 20 * 1000 });
    renderChatView(false);
    S.showToast?.(note || `${applied.label}: ${applied.desc}${out.running ? ' From the next message.' : ''}`);
    // Taken: the level picked, or Ask each time in its place (the PC's answer for a folder it will not open up).
    return applied.id === lvl.id || applied.id === 'ask';
  }

  function cycleAntigravityComposerMode() {
    if (S.isPinLocked?.()) return;
    const cur =
      String(S.prefs.agyComposerMode || 'orchestrator').trim().toLowerCase() === 'plan'
        ? 'plan'
        : 'orchestrator';
    const next = cur === 'plan' ? 'orchestrator' : 'plan';
    S.prefs.agyComposerMode = next;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    updateComposerModePills();
    S.showToast?.(`Antigravity mode: ${next === 'plan' ? 'Plan' : 'Orchestrator'}`);
  }

  async function submitQuickPromptToSession(sessionId, provKey, promptText, opts = {}) {
    const cleanTid = S.cleanTargetThreadId(sessionId);
    const text = String(promptText || '').trim();
    if (!cleanTid || !text) return false;
    const provider = S.sessionProviderOf(provKey);
    const activeRow = (S.appState?.rows || []).find((r) => r && r.id === cleanTid) || null;
    const modelCfg = S.getEffectiveSessionModelConfig(activeRow, provider, false);
    const prevRowSnap = activeRow
      ? {
          pendingQuestion: activeRow.pendingQuestion,
          status: activeRow.status,
          statusLabel: activeRow.statusLabel,
          dot: activeRow.dot,
          category: activeRow.category,
          at: activeRow.at,
          lastWorkedAt: activeRow.lastWorkedAt
        }
      : null;
    const hadThreadBefore = Boolean(S.threadsCache[cleanTid]);
    const optMsgId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const workedNowMs = Date.now();
    if (activeRow) {
      activeRow.pendingQuestion = null;
      activeRow.status = 'working';
      activeRow.statusLabel = 'Running';
      activeRow.dot = 'running';
      activeRow.at = workedNowMs;
      activeRow.lastWorkedAt = workedNowMs;
    }
    if (!S.threadsCache[cleanTid]) {
      S.threadsCache[cleanTid] = { id: cleanTid, provider, model: modelCfg.displayLabel, messages: [] };
    }
    S.threadsCache[cleanTid].messages.push({
      id: optMsgId,
      role: 'user',
      createdAt: new Date().toISOString(),
      text,
      toolCalls: [],
      optimistic: true,
      optimisticAt: workedNowMs
    });
    S.persistCache();
    S.renderAll();
    const res = await S.dispatchRemoteCommand({
      type: 'send',
      id: cleanTid,
      threadId: cleanTid,
      provider,
      model: modelCfg.cliModel,
      effort: modelCfg.effort,
      displayModel: modelCfg.displayLabel,
      prompt: text,
      ...(/*parity:composer_mode_pill*/ /*codex:none*/ provider === 'antigravity' ? { mode: opts.forceMode || S.prefs.agyComposerMode || 'orchestrator' } : {})
    });
    const sendFailed2 = Boolean(res && (res.ok === false || res.out?.ok === false || res.out?.started === false));
    if (sendFailed2) {
      if (activeRow && prevRowSnap) {
        Object.assign(activeRow, prevRowSnap);
      }
      if (!hadThreadBefore) {
        delete S.threadsCache[cleanTid];
      } else if (S.threadsCache[cleanTid] && Array.isArray(S.threadsCache[cleanTid].messages)) {
        S.threadsCache[cleanTid].messages = S.threadsCache[cleanTid].messages.filter((m) => m && m.id !== optMsgId);
      }
      opts.onRollback?.();
      S.persistCache();
      S.renderAll();
      S.showToast?.(res.error || res.out?.error || 'Failed to send prompt');
      return false;
    }
    S.showToast?.('Sent to session');
    return true;
  }

  function renderNewSessionLaunchpadHtml(provKey, modelCfg, grpObj) {
    const cleanProv = S.sessionProviderOf(provKey);
    const hint = '<span class="phone-only phone-draft-hint">What would you like to work on?</span>';
    if (!grpObj) {
      return `<div class="new-session-launchpad is-minimal is-empty" data-launchpad-prov="${cleanProv}">${hint}</div>`;
    }
    return `
      <div class="new-session-launchpad is-minimal" data-launchpad-prov="${cleanProv}">
        ${hint}
        <div class="lp-head">
          <div class="lp-title">
            <span class="lp-group-chip">
              <span class="lp-group-chip-lbl">${S.esc(grpObj.name)}</span>
              <button type="button" class="lp-group-clear-btn" data-clear-new-session-group="1" data-micro-tip="Open without a group" aria-label="Open without a group of ${S.esc(grpObj.name)}">× No group</button>
            </span>
          </div>
        </div>
      </div>
    `;
  }

  const pendingCompactByThread = new Map();
  const compactionWatermarkByThread = new Map();

  function clearPendingCompactState(tid) {
    const entry = pendingCompactByThread.get(tid);
    if (!entry) return;
    for (const tm of entry.timers || []) {
      clearTimeout(tm);
    }
    pendingCompactByThread.delete(tid);
  }

  function reconcileCompactionContextTokens(tid, activeRow, threadDetail) {
    const rawCtx = threadDetail?.contextWindow || {};
    const msgs = Array.isArray(threadDetail?.messages) ? threadDetail.messages : [];
    const nonOptMsgs = msgs.filter((m) => m && !m.optimistic);
    let cpCount = 0;
    let lastCpIdx = -1;
    for (let i = 0; i < nonOptMsgs.length; i++) {
      if (nonOptMsgs[i].role === 'checkpoint') {
        cpCount += 1;
        lastCpIdx = i;
      }
    }
    const lastNonOptIsCp = lastCpIdx >= 0 && lastCpIdx === nonOptMsgs.length - 1;
    const afterCpMsgs = lastCpIdx >= 0 ? nonOptMsgs.slice(lastCpIdx + 1) : [];
    const hasUserAfterCp = afterCpMsgs.some((m) => m.role === 'user');
    const ctxUsedNum = Number(rawCtx.usedTokens);
    const rowUsedNum = Number(activeRow?.usedTokens ?? activeRow?.contextTokens);
    const hasCtxUsed = rawCtx.usedTokens != null && rawCtx.usedTokens !== '' && Number.isFinite(ctxUsedNum);
    const hasRowUsed = (activeRow?.usedTokens != null || activeRow?.contextTokens != null) && Number.isFinite(rowUsedNum);

    let justCompacted = false;
    const pending = tid ? pendingCompactByThread.get(tid) : null;
    if (pending && tid) {
      const cpIncreased = cpCount > pending.baselineCheckpoints;
      const tokensDropped =
        (hasCtxUsed && pending.prevUsedTokens > 0 && ctxUsedNum < pending.prevUsedTokens * 0.88) ||
        (hasRowUsed && pending.prevUsedTokens > 0 && rowUsedNum < pending.prevUsedTokens * 0.88);
      if (cpIncreased || tokensDropped) {
        justCompacted = true;
        clearPendingCompactState(tid);
      } else if (Date.now() - pending.startedAt > 90000) {
        clearPendingCompactState(tid);
      }
    }

    if (hasCtxUsed && hasRowUsed && ctxUsedNum !== rowUsedNum) {
      const wm = tid ? compactionWatermarkByThread.get(tid) : null;
      const atBoundary =
        justCompacted ||
        lastNonOptIsCp ||
        (lastCpIdx >= 0 &&
          !hasUserAfterCp &&
          (!wm || wm.cpCount !== cpCount || ctxUsedNum < rowUsedNum * 0.88 || rowUsedNum < ctxUsedNum * 0.88));
      if (atBoundary) {
        const minUsed = Math.min(ctxUsedNum, rowUsedNum);
        if (tid) compactionWatermarkByThread.set(tid, { cpCount, baselineTokens: minUsed });
        if (activeRow) activeRow.usedTokens = minUsed;
        if (threadDetail?.contextWindow) threadDetail.contextWindow.usedTokens = minUsed;
        return minUsed;
      }
      // Once subsequent turns run after the checkpoint, trust the higher (newer) token count
      if (cpCount > 0) {
        return Math.max(ctxUsedNum, rowUsedNum);
      }
    }
    if (hasCtxUsed) return ctxUsedNum;
    if (hasRowUsed) return rowUsedNum;
    return 0;
  }

  async function triggerActiveSessionCompact() {
    if (S.isPinLocked()) return;
    const tid = S.cleanTargetThreadId(S.prefs.selectedThreadId);
    if (S.isNewSessionMode() || !tid) {
      S.showToast('Select an active session first to run /compact');
      return;
    }
    const existing = pendingCompactByThread.get(tid);
    if (existing && Date.now() - existing.startedAt < 4000) {
      S.showToast('Compaction already dispatched for this session');
      return;
    }

    const activeRow = (S.appState?.rows || []).find((r) => r && r.id === tid) || null;
    const td = S.threadsCache[tid] || null;
    const prov = activeRow?.provider || td?.provider || 'antigravity';
    const prevUsedTokens = reconcileCompactionContextTokens(tid, activeRow, td);
    const msgs = Array.isArray(td?.messages) ? td.messages : [];
    const baselineCheckpoints = msgs.filter((m) => m && m.role === 'checkpoint').length;

    const ctxPop = S.$('ctx-popover');
    if (ctxPop) ctxPop.hidden = true;
    const moreMenu = S.$('chat-more-menu');
    if (moreMenu) moreMenu.hidden = true;
    S.$('btn-chat-more')?.setAttribute('aria-expanded', 'false');

    const optMsgId = `local-compact-${Date.now()}`;
    if (!S.threadsCache[tid]) {
      S.threadsCache[tid] = { id: tid, provider: prov, messages: [] };
    }
    const curMsgs = Array.isArray(S.threadsCache[tid].messages) ? S.threadsCache[tid].messages : [];
    const lastMsg = curMsgs[curMsgs.length - 1];
    let pushedOpt = false;
    if (!lastMsg || !(lastMsg.role === 'user' && /^\/compact\b/i.test(String(lastMsg.text || '').trim()))) {
      curMsgs.push({
        id: optMsgId,
        role: 'user',
        createdAt: new Date().toISOString(),
        text: '/compact',
        toolCalls: [],
        optimistic: true,
        optimisticAt: Date.now()
      });
      S.threadsCache[tid].messages = curMsgs;
      pushedOpt = true;
    }

    clearPendingCompactState(tid);
    const timers = [];
    pendingCompactByThread.set(tid, {
      startedAt: Date.now(),
      prevUsedTokens,
      baselineCheckpoints,
      timers
    });
    renderChatView(true);

    const res = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'compact',
      subAction: 'compact',
      id: tid,
      provider: prov
    });
    const innerFailed = res?.ok === false || res?.out?.ok === false || res?.out?.result?.ok === false;
    if (innerFailed) {
      clearPendingCompactState(tid);
      if (pushedOpt && S.threadsCache[tid]?.messages) {
        S.threadsCache[tid].messages = S.threadsCache[tid].messages.filter((m) => m && m.id !== optMsgId);
      }
      renderChatView(false);
      S.showToast(res?.out?.error || res?.error || 'Unable to dispatch /compact to session');
      return;
    }

    if (!S.isHeadlessBrowser) {
      for (const delay of [1800, 4500, 9000, 16000]) {
        const tm = setTimeout(() => {
          if (!pendingCompactByThread.has(tid)) return;
          S.syncData().catch(() => {});
          S.fetchThreadDetail(tid, prov).catch(() => {});
        }, delay);
        timers.push(tm);
      }
    }

    S.showToast(
      res?.mode === 'quarantined'
        ? 'Sent /compact to active session'
        : res?.mode === 'cloud'
          ? 'Queued /compact via Cloud Store (refreshes on sync)'
          : res?.mode === 'queued'
            ? 'Offline: /compact queued in outbox'
            : 'Compacting context window…'
    );
  }

  let activeChatSearchJump = null;

  const WORK_COUNTS_SEP = ' <span class="work-counts-sep" aria-hidden="true">·</span> ';
  const WORK_DONE_SVG =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.2"/><path d="M5.4 8.2l1.8 1.8 3.4-3.6"/></svg>';

  function buildAssistantToolsSummaryHtml({
    m,
    toolCount,
    seenCount,
    readTools,
    cmdTools,
    browserTools,
    filesChangedCount,
    totalAdded,
    totalRemoved
  }) {
    const workedSec = Math.max(0, Math.round(Number(m?.turnDurationSec || m?.thinkingDurationSec || 0)));
    const workedLabel =
      workedSec >= 60
        ? `${Math.floor(workedSec / 60)}m${workedSec % 60 ? ` ${workedSec % 60}s` : ''}`
        : workedSec > 0
          ? `${workedSec}s`
          : '';
    const summaryHtmlParts = [];
    if (workedLabel) {
      summaryHtmlParts.push(`<span>Worked for ${S.esc(workedLabel)}</span>`);
    }
    summaryHtmlParts.push(
      ...buildWorkCountsParts({ toolCount, seenCount, readTools, cmdTools, browserTools, filesChangedCount, totalAdded, totalRemoved })
    );
    // Sits at the foot of the finished reply: a done mark, the line, and a chevron that turns down when the steps open.
    return `<span class="tools-summary-ico" aria-hidden="true">${WORK_DONE_SVG}</span><span class="tools-summary-left">${summaryHtmlParts.join(WORK_COUNTS_SEP)}</span><span class="tools-summary-chevron" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>`;
  }

  // "34 steps · 5 commands" (or files changed with +/-, browser actions, files read): one list for the live status
  // line and the finished turn's "Worked for" line.
  // seenCount: how many of the toolCount steps are at hand. When only the latest are (a PC frame keeps 12, a
  // transcript turn 32), the files, commands and reads among them would undercount, so only the total shows.
  function buildWorkCountsParts({ toolCount, seenCount, readTools, cmdTools, browserTools, filesChangedCount, totalAdded, totalRemoved }) {
    const summaryHtmlParts = [];
    summaryHtmlParts.push(`<span>${toolCount} ${toolCount === 1 ? 'step' : 'steps'}</span>`);
    if (Number.isFinite(seenCount) && seenCount < toolCount) {
      return summaryHtmlParts;
    }
    if (filesChangedCount > 0) {
      const diffHtml =
        totalAdded > 0 || totalRemoved > 0
          ? ` <span class="tabular"><span class="diff-add">+${totalAdded}</span> <span class="diff-del">-${totalRemoved}</span></span>`
          : '';
      summaryHtmlParts.push(
        `<span>${filesChangedCount} ${filesChangedCount === 1 ? 'file' : 'files'}${diffHtml}</span>`
      );
    } else if (browserTools.length > 0) {
      summaryHtmlParts.push(
        `<span>${browserTools.length} browser ${browserTools.length === 1 ? 'action' : 'actions'}</span>`
      );
    } else if (cmdTools.length > 0) {
      summaryHtmlParts.push(
        `<span>${cmdTools.length} ${cmdTools.length === 1 ? 'command' : 'commands'}</span>`
      );
    } else if (readTools.length > 0) {
      summaryHtmlParts.push(
        `<span>${readTools.length} ${readTools.length === 1 ? 'file' : 'files'} read</span>`
      );
    }
    return summaryHtmlParts;
  }

  function patchStepsListEl(stepsListEl, stepSpecs) {
    if (!stepsListEl || !S.domPatch?.patchKeyed) return;
    S.domPatch.patchKeyed(stepsListEl, Array.isArray(stepSpecs) ? stepSpecs : [], {
      key: (it) => it.key,
      create: (it) => {
        const el = S.domPatch.elementFromHtml(it.html);
        el.__stepSig = it.sig;
        return el;
      },
      update: (el, it) => {
        if (el.__stepSig === it.sig) return;
        const nextEl = S.domPatch.setOuterHtml(el, it.html);
        nextEl.__stepSig = it.sig;
        return nextEl;
      }
    });
  }

  function buildAssistantStepsStackData(turnIdKey, stepToolCalls, savedOpenMap, activeKindFilter) {
    const editTools = [];
    const readTools = [];
    const cmdTools = [];
    const searchTools = [];
    const browserTools = [];
    for (const t of stepToolCalls) {
      const k = resolveToolKind(t);
      if (k === 'edit' || k === 'write') editTools.push(t);
      else if (k === 'read') readTools.push(t);
      else if (k === 'command') cmdTools.push(t);
      else if (k === 'search') searchTools.push(t);
      else if (k === 'browser') browserTools.push(t);
    }
    const filterPills = [];
    if (stepToolCalls.length >= 2) {
      filterPills.push({ key: 'all', label: `All (${stepToolCalls.length})` });
      if (editTools.length > 0) filterPills.push({ key: 'edit', label: `Edits (${editTools.length})` });
      if (readTools.length > 0) filterPills.push({ key: 'read', label: `Reads (${readTools.length})` });
      if (cmdTools.length > 0) filterPills.push({ key: 'cmd', label: `Cmds (${cmdTools.length})` });
      if (searchTools.length > 0) filterPills.push({ key: 'search', label: `Search (${searchTools.length})` });
      if (browserTools.length > 0) filterPills.push({ key: 'browser', label: `Browser (${browserTools.length})` });
    }
    const filterBarHtml =
      filterPills.length > 2
        ? `<div class="code-steps-filters">${filterPills
            .map(
              (fp) =>
                `<button type="button" class="ide-step-filter-pill${activeKindFilter === fp.key ? ' is-active' : ''}" data-step-kind-filter="${S.esc(fp.key)}" data-step-turn-key="${S.esc(turnIdKey)}">${S.esc(fp.label)}</button>`
            )
            .join('')}</div>`
        : '<span></span>';
    const allStepsSavedOpen =
      stepToolCalls.length >= 2 &&
      Boolean(savedOpenMap) &&
      stepToolCalls.every((_, sIdx) => savedOpenMap.get(`${turnIdKey}:step:${sIdx}`) === true);
    const stepsToolbarHtml =
      stepToolCalls.length >= 2
        ? `<div class="code-steps-toolbar" data-dp-key="steps-toolbar">${filterBarHtml}<button type="button" class="ide-steps-toggle-all" data-toggle-all-steps="1">${allStepsSavedOpen ? 'Collapse all' : 'Expand all'}</button></div>`
        : '';
    const stepSpecs = stepToolCalls.map((tc, sIdx) =>
      buildToolCallCardSpec(tc, `${turnIdKey}:step:${sIdx}`, savedOpenMap, activeKindFilter)
    );
    const stackHtml = stepToolCalls.length
      ? `<div class="code-steps-stack" data-steps-stack-turn="${S.esc(turnIdKey)}">${stepsToolbarHtml}<div class="code-steps-list" data-dp-key="steps-list" data-dp-own-children="1" data-steps-list="${S.esc(turnIdKey)}"></div></div>`
      : '';
    return {
      editTools,
      readTools,
      cmdTools,
      searchTools,
      browserTools,
      stepSpecs,
      stackHtml
    };
  }

  function patchLiveTurnAgentWorkDom(turnEl, live, tid) {
    if (!turnEl || !live || !S.domPatch) return false;
    const rawTools = Array.isArray(live.toolSteps) ? live.toolSteps : [];
    const stepToolCalls = rawTools.filter((t) => t && t.kind !== 'subagent');
    const turnIdKey = String(turnEl.getAttribute('data-turn-anchor') || `stream-${tid}`);
    const savedOpenMap = S.getThreadOpenDetailsMap(tid, false);
    const activeKindFilter = stepKindFilterByTurnKey.get(turnIdKey) || 'all';
    // Live as the full render decides it (isTurnWorkLive): a frame held for the owner's answer is waiting, not working.
    // For the fresh working frame this patch is drawing, isSessionActivelyRunning comes down to that hold unless the
    // owner stopped the session, so the whole-thread merge it starts with runs only then (this runs once a frame).
    const isWorking =
      live.status === 'working' &&
      (S.stoppedSessionsById?.has?.(String(tid || '').trim())
        ? isSessionActivelyRunning(tid, { foregroundOnly: true })
        : !(Number(live.pendingPermissionCount || 0) > 0));
    // A PC frame carries the latest 12 steps and, since theo-hub's toolStepCount, how many there are in all.
    const totalStepCount = Math.max(stepToolCalls.length, Math.floor(Number(live.toolStepCount) || 0));
    const mSynth = {
      id: turnIdKey,
      toolCalls: rawTools,
      totalTurnTools: totalStepCount,
      activeTool: live.activeTool || '',
      createdAt: live.startedAt || new Date().toISOString(),
      thinking: live.fullThinking || '',
      latestThinking: live.fullThinking || '',
      isStreaming: isWorking
    };
    const toolsKey = `${turnIdKey}:tools`;
    const existingActRow = turnEl.querySelector(':scope > .vs-live-activity-row');
    let countsHtml = '';
    if (stepToolCalls.length > 0) {
      const { editTools, readTools, cmdTools, browserTools, stepSpecs, stackHtml } =
        buildAssistantStepsStackData(turnIdKey, stepToolCalls, savedOpenMap, activeKindFilter);
      const changedFilesSet = new Set(
        editTools.map((t) => t.relPath || t.file || t.summary).filter(Boolean)
      );
      const filesChangedCount = changedFilesSet.size || editTools.length;
      const totalAdded = editTools.reduce((acc, t) => acc + Number(t.addedLines ?? t.added ?? 0), 0);
      const totalRemoved = editTools.reduce((acc, t) => acc + Number(t.removedLines ?? t.removed ?? 0), 0);
      const countsInput = {
        toolCount: totalStepCount,
        seenCount: rawTools.length,
        readTools,
        cmdTools,
        browserTools,
        filesChangedCount,
        totalAdded,
        totalRemoved
      };
      const summaryLabelHtml = buildAssistantToolsSummaryHtml({ m: mSynth, ...countsInput });
      countsHtml = buildWorkCountsParts(countsInput).join(WORK_COUNTS_SEP);
      const work = resolveTurnWorkLogState(isWorking, savedOpenMap, toolsKey);
      let toolsEl = turnEl.querySelector(':scope > details.tools-details');
      const desiredToolsHtml = `<details class="${work.cls}" data-dp-key="turn-tools" data-chat-detail-key="${S.esc(toolsKey)}" data-rendered-open="${work.open ? '1' : '0'}"${work.open ? ' open' : ''}><summary>${summaryLabelHtml}</summary>${stackHtml}</details>`;
      if (!toolsEl) {
        toolsEl = S.domPatch.elementFromHtml(desiredToolsHtml);
        insertTurnWorkEl(turnEl, toolsEl, existingActRow);
      } else {
        toolsEl = S.domPatch.setOuterHtml(toolsEl, desiredToolsHtml);
      }
      const listEl = toolsEl?.querySelector('.code-steps-list');
      if (listEl) patchStepsListEl(listEl, stepSpecs);
    } else {
      turnEl.querySelector(':scope > details.tools-details')?.remove();
    }
    const liveAct = isWorking
      ? deriveClientLiveActivity(mSynth, stepToolCalls, S.threadsCache?.[tid] || null, true)
      : null;
    const isLiveExp = isLiveLineExpanded(savedOpenMap, turnIdKey, stepToolCalls.length > 0);
    turnEl.classList.toggle('is-live-working', Boolean(liveAct));
    // The thought card folds into the line only while the line says "Thinking…" (no step, no reply text yet), as the
    // full render decides it; once a step arrives here the card is back above the reply.
    turnEl
      .querySelector(':scope > details.vs-thought-card')
      ?.classList.toggle(
        'is-in-live-line',
        Boolean(liveAct && stepToolCalls.length === 0 && liveAct.kind === 'thinking' && !String(live.fullText || '').trim())
      );
    if (liveAct) {
      const actHtml = renderLiveActivityBarHtml(liveAct, turnIdKey, isLiveExp, countsHtml);
      if (existingActRow) {
        S.domPatch.setOuterHtml(existingActRow, actHtml);
      } else {
        insertTurnWorkEl(turnEl, S.domPatch.elementFromHtml(actHtml), null);
      }
    } else if (existingActRow) {
      existingActRow.remove();
    }
    return true;
  }

  // The agent-work zone of a reply (steps, then the live status line) sits under the reply text, above a question
  // card and the foot: what happens now is always the last line of the turn.
  function insertTurnWorkEl(turnEl, el, beforeEl) {
    const anchor =
      beforeEl && beforeEl.parentNode === turnEl
        ? beforeEl
        : turnEl.querySelector(':scope > .vs-question-card, :scope > .vs-q-docked-line, :scope > .turn-foot');
    if (anchor) turnEl.insertBefore(el, anchor);
    else turnEl.appendChild(el);
  }

  // A working turn's step log is always rendered open: its own summary is hidden (the live status line under it
  // stands in), and unless the reader asked for every step ("is-tail") only the latest three show. A finished turn
  // shows the "Worked for" summary and stays closed unless the reader opened it.
  function resolveTurnWorkLogState(isLive, savedOpenMap, toolsKey) {
    const readerOpen = Boolean(savedOpenMap && savedOpenMap.get(toolsKey) === true);
    if (isLive) {
      return { open: true, cls: `tools-details is-live-work${readerOpen ? '' : ' is-tail'}` };
    }
    return { open: readerOpen, cls: 'tools-details' };
  }

  // The live status line reads "expanded" when the step log shows every step (or, before any step, the thought is open).
  function isLiveLineExpanded(savedOpenMap, turnIdKey, hasSteps) {
    if (!savedOpenMap) return false;
    return hasSteps
      ? savedOpenMap.get(`${turnIdKey}:tools`) === true
      : savedOpenMap.get(`${turnIdKey}:think`) === true;
  }

  function renderSplitPaneHeadHtml(side, meta) {
    if (!meta) return '';
    const focused = getFocusedSplitPaneSide() === side;
    const tid = meta.tid || '';
    const isNew = Boolean(meta.isNewDraft);
    const isHome = Boolean(meta.isHomeSelected);
    const provKey = S.providerOfFeature(meta.provKey, 'provider_ui_label');
    const iconHtml = isHome
      ? S.UI_ICONS.home
      : S.PROVIDER_ICONS[provKey] || '';
    const titleText = isNew
      ? String(meta.activeRow?.title || 'New Session')
      : isHome
        ? 'Home'
        : String(meta.activeRow?.title || 'Untitled Session');
    const isWorking = Boolean(!isNew && !isHome && tid && isSessionActivelyRunning(tid));
    const qCnt = !isNew && !isHome && meta.matchedRow
      ? Number(meta.matchedRow.pendingQuestionCount || (meta.matchedRow.status === 'waiting' ? 1 : 0))
      : 0;
    const dotCls = isWorking ? 'working' : qCnt > 0 ? 'waiting' : meta.matchedRow?.unread ? 'unread' : '';
    const hasDraft = Boolean(
      !isHome &&
      (isNew
        ? S.sessionHasComposerDraft?.('__new__')
        : tid && S.sessionHasComposerDraft?.(tid))
    );
    const draftHtml = hasDraft
      ? `<span class="split-pane-draft-mark" aria-hidden="true">${S.UI_ICONS.pencil}</span>`
      : '';
    return `<div class="split-pane-head-inner${focused ? ' is-focused' : ''}">` +
      `<div class="split-pane-id">` +
        `<span class="prov-glyph">${iconHtml}</span>` +
        `${dotCls ? `<span class="ide-dot ${dotCls}" aria-hidden="true"></span>` : ''}` +
        `<span class="split-pane-title">${S.esc(titleText)}</span>` +
        `${draftHtml}` +
      `</div>` +
      `<div class="split-pane-actions">` +
        `<button type="button" class="split-pane-btn" data-split-pane-act="swap" data-micro-tip="Swap panes" aria-label="Swap left and right panes">${S.UI_ICONS.swap}</button>` +
        `<button type="button" class="split-pane-btn" data-split-pane-act="close" data-pane="${side}" data-micro-tip="Close pane" aria-label="Close ${side} pane">${S.UI_ICONS.close}</button>` +
      `</div>` +
    `</div>`;
  }

  function applySplitDividerPctCss(pctValue) {
    const host = S.$('chat-split-panes-host');
    if (!host) return;
    const pct = Math.min(72, Math.max(28, Number(pctValue) || 50));
    host.style.setProperty('--split-left-fr', `${pct.toFixed(1)}fr`);
    host.style.setProperty('--split-right-fr', `${(100 - pct).toFixed(1)}fr`);
    const resizer = S.$('chat-split-resizer');
    if (resizer) resizer.setAttribute('aria-valuenow', String(Math.round(pct)));
  }

  function bindSplitViewHostListeners() {
    if (splitHostListenersBound || typeof document === 'undefined') return;
    const host = S.$('chat-split-panes-host');
    if (!host) return;
    splitHostListenersBound = true;
    if (host.dataset.splitBound === '1') return;
    host.dataset.splitBound = '1';

    host.addEventListener('pointerdown', (ev) => {
      if (!isSplitViewLayoutActive() || S.isPinLocked?.()) return;
      if (ev.target?.closest?.('#chat-split-resizer, [data-split-pane-act], #chat-composer-dock')) return;
      const paneEl = ev.target?.closest?.('[data-split-pane]');
      const side = paneEl?.dataset?.splitPane;
      if (!ev.target?.closest?.('.split-pane-head')) {
        // A press inside a pane's stream: the focus it gives a button, <summary>, link or input must not move the
        // composer between panes before the press is released, or the release lands on whatever moved under it
        // and the click is lost. The click handler below switches panes once the click has been dispatched.
        if (side === 'left' || side === 'right') {
          splitStreamPress.at = Date.now();
          splitStreamPress.side = side;
        }
        return;
      }
      if ((side === 'left' || side === 'right') && getFocusedSplitPaneSide() !== side) {
        focusSplitPane(side);
      }
    }, true);

    host.addEventListener('focusin', (ev) => {
      if (!isSplitViewLayoutActive() || S.isPinLocked?.()) return;
      if (ev.target?.closest?.('#chat-split-resizer, [data-split-pane-act], #chat-composer-dock')) return;
      const paneEl = ev.target?.closest?.('[data-split-pane]');
      const side = paneEl?.dataset?.splitPane;
      if (
        splitStreamPress.side === side &&
        Date.now() - splitStreamPress.at < SPLIT_STREAM_PRESS_FOCUS_HOLD_MS &&
        !ev.target?.closest?.('.split-pane-head')
      ) {
        return;
      }
      if ((side === 'left' || side === 'right') && getFocusedSplitPaneSide() !== side) {
        focusSplitPane(side);
      }
    });

    host.addEventListener('click', (ev) => {
      const actBtn = ev.target?.closest?.('[data-split-pane-act]');
      if (actBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        if (S.isPinLocked?.()) return;
        const act = actBtn.dataset.splitPaneAct;
        if (act === 'swap') {
          swapSplitPanes();
        } else if (act === 'close') {
          closeSplitPane(actBtn.dataset.pane || 'right');
        }
        return;
      }
      if (!isSplitViewLayoutActive() || S.isPinLocked?.() || ev.defaultPrevented) return;
      if (ev.target?.closest?.('#chat-split-resizer, #chat-composer-dock, .split-pane-head')) return;
      // A text selection means the press was a selection drag, not a pick, except on the outline rail: its presses
      // never touch the selection, so a rail pick focuses its pane whatever text is selected elsewhere.
      if (!ev.target?.closest?.('.chat-outline-rail') && String(window.getSelection?.()?.toString() || '').trim()) return;
      const paneEl = ev.target?.closest?.('[data-split-pane]');
      const side = paneEl?.dataset?.splitPane;
      if ((side === 'left' || side === 'right') && getFocusedSplitPaneSide() !== side) {
        focusSplitPane(side);
      }
    });

    const resizer = S.$('chat-split-resizer');
    if (resizer && resizer.dataset.resizeBound !== '1') {
      resizer.dataset.resizeBound = '1';
      let dragging = false;
      const commitPct = (pctVal, save = false) => {
        const clamped = Math.min(72, Math.max(28, Math.round(pctVal * 10) / 10));
        S.prefs.splitDividerPct = clamped;
        applySplitDividerPctCss(clamped);
        if (save) S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      };
      resizer.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || S.isPinLocked?.() || !isSplitViewLayoutActive()) return;
        ev.preventDefault();
        dragging = true;
        host.classList.add('is-resizing');
        try {
          resizer.setPointerCapture?.(ev.pointerId);
        } catch {}
      });
      resizer.addEventListener('pointermove', (ev) => {
        if (!dragging) return;
        const rect = host.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        const nextPct = ((ev.clientX - rect.left) / rect.width) * 100;
        commitPct(nextPct, false);
      });
      const stopDrag = (ev) => {
        if (!dragging) return;
        dragging = false;
        host.classList.remove('is-resizing');
        try {
          if (resizer.hasPointerCapture?.(ev.pointerId)) resizer.releasePointerCapture(ev.pointerId);
        } catch {}
        const rect = host.getBoundingClientRect();
        if (rect && rect.width > 0 && Number.isFinite(ev.clientX) && ev.clientX > 0) {
          const nextPct = ((ev.clientX - rect.left) / rect.width) * 100;
          commitPct(nextPct, true);
        } else {
          commitPct(S.prefs.splitDividerPct || 50, true);
        }
      };
      resizer.addEventListener('pointerup', stopDrag);
      resizer.addEventListener('pointercancel', stopDrag);
      resizer.addEventListener('dblclick', (ev) => {
        if (S.isPinLocked?.() || !isSplitViewLayoutActive()) return;
        ev.preventDefault();
        commitPct(50, true);
      });
      resizer.addEventListener('keydown', (ev) => {
        if (S.isPinLocked?.() || !isSplitViewLayoutActive()) return;
        const cur = Number(S.prefs.splitDividerPct) || 50;
        if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          commitPct(cur - 2, true);
        } else if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          commitPct(cur + 2, true);
        } else if (ev.key === 'Home') {
          ev.preventDefault();
          commitPct(50, true);
        }
      });
    }
  }

  function syncSplitViewLayoutDom(leftMeta = null, rightMeta = null) {
    bindSplitViewHostListeners();
    const splitActive = isSplitViewLayoutActive();
    if (!splitActive && lastSyncedSplitActive === false) return;
    lastSyncedSplitActive = splitActive;
    const host = S.$('chat-split-panes-host');
    const headLeft = S.$('split-pane-head-left');
    const headRight = S.$('split-pane-head-right');
    const resizer = S.$('chat-split-resizer');
    const secCol = S.$('chat-secondary-col');
    const focusedSide = splitActive ? getFocusedSplitPaneSide() : 'left';
    if (host) {
      host.classList.toggle('is-split-active', splitActive);
      if (host.dataset.splitFocus !== focusedSide) host.dataset.splitFocus = focusedSide;
      if (splitActive) applySplitDividerPctCss(S.prefs.splitDividerPct || 50);
    }
    if (headLeft) headLeft.hidden = !splitActive;
    if (resizer) resizer.hidden = !splitActive;
    if (secCol) secCol.hidden = !splitActive;

    const topBtn = S.$('btn-split-editor');
    if (topBtn) {
      topBtn.classList.toggle('active', splitActive);
      topBtn.setAttribute('aria-pressed', splitActive ? 'true' : 'false');
      const tip = splitActive ? 'Close split pane' : 'Split editor right';
      topBtn.setAttribute('data-micro-tip', tip);
      topBtn.setAttribute('aria-label', tip);
    }
    const moreSplitLbl = S.$('btn-more-split-view-label');
    if (moreSplitLbl) moreSplitLbl.textContent = splitActive ? 'Close Split Pane' : 'Split Editor Right';
    const moreSplitSt = S.$('chat-more-split-view-state');
    if (moreSplitSt) moreSplitSt.textContent = splitActive ? 'On' : 'Off';

    if (splitActive && S.domPatch?.setHtml) {
      if (headLeft && leftMeta) {
        headLeft.classList.toggle('is-focused', focusedSide === 'left');
        S.domPatch.setHtml(headLeft, renderSplitPaneHeadHtml('left', leftMeta));
      }
      if (headRight && rightMeta) {
        headRight.classList.toggle('is-focused', focusedSide === 'right');
        S.domPatch.setHtml(headRight, renderSplitPaneHeadHtml('right', rightMeta));
      }
    }
  }

  function reconcileSplitViewPrefs(rows = []) {
    if (!S.prefs?.splitViewOpen) return false;
    const activeToken = currentActiveThreadToken();
    const isUsableSplitId = (id) => {
      const clean = String(id || '').trim();
      if (!clean) return false;
      if (clean === '__new__' || clean === '__home__') return true;
      if (clean.startsWith('draft-new-')) return Boolean(S.threadsCache[clean]);
      if (rows.length === 0) return true;
      const row = rows.find((r) => r && r.id === clean);
      if (row) return !row.archived;
      return Boolean(S.threadsCache[clean] || (S.pinnedNavThreadId === clean && Date.now() < S.pinnedNavUntil) || clean === activeToken);
    };
    let left = isUsableSplitId(S.prefs.splitLeftThreadId) ? S.prefs.splitLeftThreadId : '';
    let right = isUsableSplitId(S.prefs.splitRightThreadId) ? S.prefs.splitRightThreadId : '';
    let focus = S.prefs.splitFocusedPane === 'right' ? 'right' : 'left';
    let changed = false;
    if (focus === 'right' && right !== activeToken) {
      right = activeToken;
      changed = true;
    } else if (focus === 'left' && left !== activeToken) {
      left = activeToken;
      changed = true;
    }
    if (!left || !right || left === right) {
      S.prefs.splitViewOpen = false;
      S.prefs.splitLeftThreadId = '';
      S.prefs.splitRightThreadId = '';
      S.prefs.splitFocusedPane = 'left';
      S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      return true;
    }
    if (S.prefs.splitLeftThreadId !== left || S.prefs.splitRightThreadId !== right || S.prefs.splitFocusedPane !== focus) {
      S.prefs.splitLeftThreadId = left;
      S.prefs.splitRightThreadId = right;
      S.prefs.splitFocusedPane = focus;
      S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      return true;
    }
    return changed;
  }

  function noteSplitActiveThreadSelected(tid) {
    if (!S.prefs?.splitViewOpen) return false;
    const clean = String(tid || '').trim() || '__home__';
    if (S.prefs.splitLeftThreadId === clean) {
      S.prefs.splitFocusedPane = 'left';
    } else if (S.prefs.splitRightThreadId === clean) {
      S.prefs.splitFocusedPane = 'right';
    } else if (getFocusedSplitPaneSide() === 'right') {
      S.prefs.splitRightThreadId = clean;
    } else {
      S.prefs.splitLeftThreadId = clean;
    }
    return true;
  }

  function noteSplitEnteredNewSessionMode(nextMode, _opts = {}) {
    if (!S.prefs?.splitViewOpen) return false;
    S.prefs.splitNewPaneMode = nextMode;
    const focus = getFocusedSplitPaneSide();
    const otherSide = focus === 'right' ? 'left' : 'right';
    const otherId = otherSide === 'right' ? S.prefs.splitRightThreadId : S.prefs.splitLeftThreadId;
    if (otherId === '__new__') {
      S.prefs.splitFocusedPane = otherSide;
    } else if (focus === 'right') {
      S.prefs.splitRightThreadId = '__new__';
    } else {
      S.prefs.splitLeftThreadId = '__new__';
    }
    S.clearPinnedNav?.();
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    return true;
  }

  function noteSplitExitedNewSessionMode(candidateId) {
    if (!S.prefs?.splitViewOpen) return false;
    const clean = String(candidateId || '').trim();
    const hasNewLeft = S.prefs.splitLeftThreadId === '__new__';
    const hasNewRight = S.prefs.splitRightThreadId === '__new__';
    if (!hasNewLeft && !hasNewRight) return false;
    const newSide = hasNewRight ? 'right' : 'left';
    const otherId = newSide === 'right' ? S.prefs.splitLeftThreadId : S.prefs.splitRightThreadId;
    if (!clean || clean === otherId) {
      S.prefs.splitViewOpen = false;
      S.prefs.splitLeftThreadId = '';
      S.prefs.splitRightThreadId = '';
      S.prefs.splitFocusedPane = 'left';
      return true;
    }
    if (newSide === 'right') S.prefs.splitRightThreadId = clean;
    else S.prefs.splitLeftThreadId = clean;
    S.prefs.splitFocusedPane = newSide;
    return true;
  }

  function replaceSplitPaneThreadId(fromId, toId) {
    if (!S.prefs?.splitViewOpen || !fromId || !toId) return false;
    let changed = false;
    if (S.prefs.splitLeftThreadId === fromId) {
      S.prefs.splitLeftThreadId = toId;
      changed = true;
    }
    if (S.prefs.splitRightThreadId === fromId) {
      S.prefs.splitRightThreadId = toId;
      changed = true;
    }
    if (changed) S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    return changed;
  }

  function handleSplitMemberRemoved(removedSet) {
    if (!S.prefs?.splitViewOpen || !removedSet || !removedSet.size) return false;
    const leftRm = S.prefs.splitLeftThreadId && removedSet.has(S.prefs.splitLeftThreadId);
    const rightRm = S.prefs.splitRightThreadId && removedSet.has(S.prefs.splitRightThreadId);
    if (!leftRm && !rightRm) return false;
    if (leftRm && rightRm) {
      S.prefs.splitViewOpen = false;
      S.prefs.splitLeftThreadId = '';
      S.prefs.splitRightThreadId = '';
      S.prefs.splitFocusedPane = 'left';
      S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      return true;
    }
    const keepSide = leftRm ? 'right' : 'left';
    const keepId = keepSide === 'right' ? S.prefs.splitRightThreadId : S.prefs.splitLeftThreadId;
    if (getFocusedSplitPaneSide() !== keepSide && keepId) {
      focusSplitPane(keepSide, { skipRender: true });
    } else if (keepId === '__new__' || keepId === '__home__') {
      S.clearPinnedNav?.();
    } else if (keepId) {
      const kRow = (S.appState?.rows || []).find((r) => r && r.id === keepId);
      S.setPinnedNav?.({ threadId: keepId, provider: kRow?.provider || '', durationMs: 45000 });
    }
    S.prefs.splitViewOpen = false;
    S.prefs.splitLeftThreadId = '';
    S.prefs.splitRightThreadId = '';
    S.prefs.splitFocusedPane = 'left';
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    syncSplitViewLayoutDom(null, null);
    return true;
  }

  let splitNewPaneMeta = { parentId: '', groupId: '', repoPrefix: '', repoKnown: false, modelOverride: null };

  function saveCurrentSplitNewPaneMeta() {
    if (!S.isNewSessionMode?.()) return;
    S.prefs.splitNewPaneMode = S.prefs.composerMode;
    splitNewPaneMeta = {
      parentId: String(S.prefs.newSessionParentId || '').trim(),
      groupId: String(S.prefs.newSessionGroupId || '').trim(),
      repoPrefix: sanitizeSavedDraftRepoPrefix(S.prefs.composerRepoPrefix),
      repoKnown: true,
      modelOverride: S.newDraftModelOverride ? { ...S.newDraftModelOverride } : null
    };
    if (
      getSavedNewDraftLinkMeta().hasContent ||
      splitNewPaneMeta.parentId ||
      splitNewPaneMeta.groupId ||
      splitNewPaneMeta.repoPrefix ||
      splitNewPaneMeta.modelOverride
    ) {
      newDraftSavedLink = { ...newDraftSavedLink, ...splitNewPaneMeta };
    }
  }

  function applySplitTargetSelectionPrefs(targetTid) {
    const clean = String(targetTid || '').trim() || '__home__';
    if (clean === '__new__') {
      const savedLink = getSavedNewDraftLinkMeta();
      const restoredMode =
        S.prefs.splitNewPaneMode ||
        (S.hasSignedInProviderRemote?.('antigravity') === false ? 'new-claude' : 'new-antigravity');
      S.prefs.composerMode = restoredMode;
      S.prefs.selectedThreadId = '__new__';
      S.prefs.newSessionParentId = savedLink?.parentId || splitNewPaneMeta.parentId || '';
      S.prefs.newSessionGroupId = savedLink?.groupId || splitNewPaneMeta.groupId || '';
      if (savedLink?.hasContent) {
        if (savedLink.repoKnown) S.prefs.composerRepoPrefix = savedLink.repoPrefix || '';
      } else if (splitNewPaneMeta.repoKnown) {
        S.prefs.composerRepoPrefix = splitNewPaneMeta.repoPrefix || '';
      }
      const modOv = savedLink?.modelOverride || splitNewPaneMeta.modelOverride;
      S.newDraftModelOverride = modOv ? { ...modOv } : null;
      S.clearPinnedNav?.();
    } else if (clean === '__home__') {
      S.prefs.composerMode = 'reply';
      S.prefs.selectedThreadId = '__home__';
      S.prefs.newSessionParentId = '';
      S.prefs.newSessionGroupId = '';
      S.newDraftModelOverride = null;
      S.clearPinnedNav?.();
    } else {
      S.prefs.composerMode = 'reply';
      S.prefs.selectedThreadId = clean;
      S.prefs.lastReplyThreadId = clean;
      S.prefs.newSessionParentId = '';
      S.prefs.newSessionGroupId = '';
      S.newDraftModelOverride = null;
      const pRow = (S.appState?.rows || []).find((r) => r && r.id === clean);
      S.setPinnedNav?.({ threadId: clean, provider: pRow?.provider || '', durationMs: 45000 });
      S.ensureEditorTabOpen?.(clean);
      S.markNotificationsCheckedForSession?.(clean);
    }
  }

  function focusSplitPane(side = 'left', opts = {}) {
    if (S.isPinLocked?.() || !S.prefs?.splitViewOpen) return false;
    const nextSide = side === 'right' ? 'right' : 'left';
    const targetTid = nextSide === 'right' ? S.prefs.splitRightThreadId : S.prefs.splitLeftThreadId;
    if (!targetTid) return false;
    flushComposerDraftSave();
    saveCurrentSplitNewPaneMeta();
    S.prefs.splitFocusedPane = nextSide;
    applySplitTargetSelectionPrefs(targetTid);
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    syncComposerDraftBinding();
    S.updateComposerModePills?.();
    if (targetTid !== '__new__' && targetTid !== '__home__') {
      S.recordFreqUsage?.('threads', targetTid);
      const tRow = (S.appState?.rows || []).find((r) => r && r.id === targetTid);
      if (!S.threadsCache[targetTid]) S.fetchThreadDetail?.(targetTid, tRow?.provider || '').catch(() => {});
    }
    if (!opts.skipRender) {
      renderChatView(false);
      S.renderIdeSidebar?.();
    }
    return true;
  }

  function focusSplitPaneForThread(tid) {
    if (!isSplitViewLayoutActive()) return false;
    if (S.prefs.splitLeftThreadId === tid) return focusSplitPane('left');
    if (S.prefs.splitRightThreadId === tid) return focusSplitPane('right');
    return false;
  }

  function pickDefaultSplitPeerThread(excludeId) {
    const cleanEx = String(excludeId || '').trim();
    const rows = (S.appState?.rows || []).filter((r) => r && r.id && !r.draft && !r.archived);
    const isUsable = (id) => {
      const c = String(id || '').trim();
      if (!c || c === cleanEx || c === '__new__' || c === '__home__') return false;
      const r = rows.find((x) => x && x.id === c);
      return Boolean(r || S.threadsCache[c]);
    };
    const mru = Array.isArray(S.prefs.mruEditorTabIds) ? S.prefs.mruEditorTabIds : [];
    const tabs = Array.isArray(S.prefs.openEditorTabs) ? S.prefs.openEditorTabs : [];
    const pick =
      mru.find(isUsable) ||
      tabs.find(isUsable) ||
      rows.find((r) => r && r.id !== cleanEx && r.open)?.id ||
      rows.find((r) => r && r.id !== cleanEx)?.id ||
      '__new__';
    return pick;
  }

  function openSessionToSide(targetId, opts = {}) {
    if (S.isPinLocked?.()) return false;
    const rawTarget = String(targetId || '').trim();
    if (!rawTarget) return false;
    flushComposerDraftSave();
    saveCurrentSplitNewPaneMeta();
    S.prefs.splitWatchOpen = false;
    S.deactivateInbox?.();
    const curToken = currentActiveThreadToken();
    let leftId = String(opts.leftThreadId || '').trim();
    let rightId = rawTarget;
    if (!leftId) {
      if (S.prefs.splitViewOpen) {
        if (S.prefs.splitLeftThreadId === rightId) {
          focusSplitPane('left');
          return true;
        }
        if (S.prefs.splitRightThreadId === rightId) {
          focusSplitPane('right');
          return true;
        }
        leftId = S.prefs.splitLeftThreadId || curToken;
      } else if (curToken === rightId) {
        leftId = curToken;
        rightId = pickDefaultSplitPeerThread(leftId);
      } else {
        leftId = curToken;
      }
    }
    if (!leftId || leftId === rightId) {
      rightId = pickDefaultSplitPeerThread(leftId || rightId);
    }
    if (leftId !== '__new__' && leftId !== '__home__') S.ensureEditorTabOpen?.(leftId);
    if (rightId !== '__new__' && rightId !== '__home__') S.ensureEditorTabOpen?.(rightId);
    S.prefs.splitViewOpen = true;
    S.prefs.splitLeftThreadId = leftId;
    S.prefs.splitRightThreadId = rightId;
    S.prefs.splitFocusedPane = 'right';
    applySplitTargetSelectionPrefs(rightId);
    if (rightId === '__new__' && !S.prefs.splitNewPaneMode) {
      S.prefs.splitNewPaneMode = S.prefs.composerMode;
    }
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    if (S.prefs.activeTab !== 'chat') S.switchTab?.('chat');
    syncComposerDraftBinding();
    S.updateComposerModePills?.();
    renderChatView(true);
    S.renderIdeSidebar?.();
    for (const tid of [leftId, rightId]) {
      if (tid && tid !== '__new__' && tid !== '__home__') {
        const row = (S.appState?.rows || []).find((r) => r && r.id === tid);
        S.fetchThreadDetail?.(tid, opts.provider || row?.provider || '').catch(() => {});
      }
    }
    return true;
  }

  function swapSplitPanes() {
    if (S.isPinLocked?.() || !S.prefs?.splitViewOpen) return false;
    const prevLeft = S.prefs.splitLeftThreadId;
    const prevRight = S.prefs.splitRightThreadId;
    if (!prevLeft || !prevRight) return false;
    flushComposerDraftSave();
    S.prefs.splitLeftThreadId = prevRight;
    S.prefs.splitRightThreadId = prevLeft;
    S.prefs.splitFocusedPane = S.prefs.splitFocusedPane === 'right' ? 'left' : 'right';
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    renderChatView(false);
    S.syncAndRenderEditorTabs?.();
    return true;
  }

  function closeSplitPane(sideToClose = 'right') {
    if (S.isPinLocked?.() || !S.prefs?.splitViewOpen) return false;
    const closeSide = sideToClose === 'left' ? 'left' : 'right';
    const keepSide = closeSide === 'left' ? 'right' : 'left';
    const keepId = keepSide === 'right' ? S.prefs.splitRightThreadId : S.prefs.splitLeftThreadId;
    flushComposerDraftSave();
    if (getFocusedSplitPaneSide() !== keepSide && keepId) {
      focusSplitPane(keepSide, { skipRender: true });
    } else if (keepId === '__new__' || keepId === '__home__') {
      S.clearPinnedNav?.();
    } else if (keepId) {
      const kRow = (S.appState?.rows || []).find((r) => r && r.id === keepId);
      S.setPinnedNav?.({ threadId: keepId, provider: kRow?.provider || '', durationMs: 45000 });
    }
    S.prefs.splitViewOpen = false;
    S.prefs.splitLeftThreadId = '';
    S.prefs.splitRightThreadId = '';
    S.prefs.splitFocusedPane = 'left';
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    renderChatView(false);
    S.renderIdeSidebar?.();
    return true;
  }

  function toggleSplitViewFromHeader() {
    if (S.isPinLocked?.()) return false;
    if (S.prefs?.splitViewOpen) {
      const sideToClose = getFocusedSplitPaneSide() === 'right' ? 'left' : 'right';
      return closeSplitPane(sideToClose);
    }
    const curToken = currentActiveThreadToken();
    const peerId = pickDefaultSplitPeerThread(curToken);
    return openSessionToSide(peerId, { leftThreadId: curToken });
  }

  // True for a session THEO only reads: a Codex session its PC cannot send to (one started in Codex's own folder, one
  // on an account that left, or any Codex session of a PC that does not run Codex yet). Since Codex Phase 5 the PC
  // says which: its row, else the history this page holds of it (a search hit opens one with no row), carries
  // `readOnly: false` when THEO can send to it (models.js isReadOnlySessionRecord); with no word from a PC (the view
  // pinned to a session not loaded yet) a Codex session is read-only.
  function readOnlyRecordOf(id) {
    const row = (S.appState?.rows || []).find((r) => r && r.id === id) || null;
    if (row) return row;
    const detail = S.threadsCache?.[id] || S.historicalThreadWindowById?.get?.(id) || null;
    if (detail && detail.provider) return detail;
    return S.pinnedNavThreadId === id && S.pinnedNavProvider ? { provider: S.pinnedNavProvider } : null;
  }
  function isReadOnlySession(sessionId) {
    const id = String(sessionId || '').trim();
    if (!id || id === '__new__' || id === '__home__') return false;
    return S.isReadOnlySessionRecord(readOnlyRecordOf(id));
  }
  S.isReadOnlySession = isReadOnlySession;
  // The command door's second half: a command that acts through the engine (no read-only feature, js/models.js
  // commandFeatureKey) on a session listed read-only is refused whatever provider it names, so a reply typed for a Codex
  // session can never go out as an Antigravity or Claude send (red-team 2026-12-12). Same answer as the PC's.
  function readOnlySessionCommandRefusal(cmdObj) {
    if (!cmdObj || typeof cmdObj !== 'object') return null;
    // A read or THEO's own filing passes; a command through the engine (with a row of its own since Codex Phase 5, or
    // none) does not.
    const key = S.commandFeatureKey(cmdObj);
    if (key && !S.isEngineCommandKey(key)) return null;
    const ids = [cmdObj.threadId, cmdObj.id, cmdObj.sessionId, cmdObj.approvalId, ...(Array.isArray(cmdObj.ids) ? cmdObj.ids.slice(0, 200) : [])];
    const hit = ids.map((x) => String(x || '').trim()).find((x) => x && isReadOnlySession(x));
    if (!hit) return null;
    return { ok: false, noRetry: true, blocked: 'provider-not-live', provider: 'codex', error: readOnlySessionNote(hit) };
  }
  S.readOnlySessionCommandRefusal = readOnlySessionCommandRefusal;
  // Why a session is read-only: its PC's own words when it sent them with the history (`readOnlyReason`), else the
  // general case.
  function readOnlySessionNote(sessionIdOrProv) {
    const row = (S.appState?.rows || []).find((r) => r && r.id === sessionIdOrProv) || null;
    const detail = S.threadsCache?.[sessionIdOrProv] || S.historicalThreadWindowById?.get?.(sessionIdOrProv) || null;
    const reason = String((detail && detail.readOnlyReason) || '').replace(/\s+/g, ' ').trim();
    if (reason) return reason.slice(0, 300);
    const label = S.providerLabel((row && row.provider) || (detail && detail.provider) || sessionIdOrProv) || 'This';
    return `${label} session, read-only here: THEO sends only to ${label} sessions it started itself, on a PC that runs ${label}.`;
  }
  // The message box of a read-only session gives way to one line that says so (the form keeps its place), and a
  // button that carries the session on in Claude Code (continueReadOnlyInClaude).
  function syncReadOnlyComposer(meta) {
    const form = S.$('chat-composer-form');
    const note = S.$('composer-readonly-note');
    const on = Boolean(meta && meta.readOnly);
    if (form && form.classList.contains('is-read-only') !== on) form.classList.toggle('is-read-only', on);
    if (!note) return;
    if (note.hidden === on) note.hidden = !on;
    if (on) {
      const tid = String(meta.tid || '').trim();
      const continueHtml = tid
        ? `<button type="button" class="composer-readonly-continue" data-readonly-continue="${S.esc(tid)}"><span class="prov-glyph">${S.PROVIDER_ICONS.claude || ''}</span><span>Continue in Claude Code</span></button>`
        : '';
      const html = `<span class="prov-glyph">${S.PROVIDER_ICONS[meta.viewProv] || ''}</span><span class="composer-readonly-text">${S.esc(readOnlySessionNote(tid || meta.viewProv))}</span>${continueHtml}`;
      if (note.dataset.renderSig !== html) {
        note.dataset.renderSig = html;
        S.domPatch.setHtml(note, html);
      }
    }
  }

  // "Continue in Claude Code" (owner 2026-12-13, Codex plan idea #2): while THEO only reads a provider's sessions
  // (Codex until Phase 5), one tap opens a new Claude Code session linked under the session shown (under its family's
  // root, one level), in its repo, with a draft whose Context line names it. The PC hands that session the read-only
  // one's history when it starts (theo-hub remote.js expandCrossSessionContextForSend reads Codex since Phase 4: the
  // parent and every conversation:// link). Nothing is sent until the owner sends, and the read-only session itself is
  // never written to. A session with no row here (a search hit) or archived is named in the draft but not linked.
  // Returns true when the draft was opened.
  function continueReadOnlyInClaude(sessionId) {
    const id = String(sessionId || '').trim();
    return Boolean(id && !S.isPinLocked?.() && isReadOnlySession(id) && continueInProvider(id, 'claude'));
  }

  // A provider owns its conversation. Start a draft under the same root and reference the exact chat.
  function continueInProvider(id, provider) {
    if (!id || S.isPinLocked?.() || typeof S.enterNewSessionMode !== 'function') return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const row = rows.find((r) => r && r.id === id) || null;
    const detail = S.threadsCache?.[id] || S.historicalThreadWindowById?.get?.(id) || null;
    const rawTitle = String(row?.title || detail?.title || '').trim();
    const shortTitle = typeof S.familyShortTitle === 'function' ? S.familyShortTitle : null;
    // The link's words and the quoted name hold no brackets or quotes (the namers read `Context: [words](link)`) and no
    // backticks: the PC's link scanner (remote.js extractConversationLinkIdsFromPrompt) skips code spans and stops at a
    // fence it cannot close, so a title with ``` would hide the link (red-team 2026-12-13).
    const tidy = (t) => String(t || '').replace(/[`"[\]]/g, '').replace(/\s+/g, ' ').trim();
    const linkTitle = tidy(shortTitle ? shortTitle(rawTitle, { peel: false, max: 120 }) : rawTitle.slice(0, 120)) || 'Session';
    const headTitle = tidy(shortTitle ? shortTitle(rawTitle) : '') || linkTitle;
    const provName = S.providerLabel(row?.provider || detail?.provider || '') || 'Codex';
    const rootId = row && !row.archived ? S.getEffectiveParentIdOrSelf?.(id, rows) || id : '';
    const rootRow = rootId ? rows.find((r) => r && r.id === rootId) || row : null;
    const prompt = `Continue "${headTitle}" from ${provName}.\n\nContext: [${linkTitle}](conversation://${id})`;
    clearSavedNewDraftModelOverride();
    S.enterNewSessionMode(provider, {
      parentId: rootId,
      // Not linked: the saved link of an earlier draft goes too.
      clearParent: !rootId,
      // An archived row lends no group, as everywhere else (red-team 2026-12-13).
      groupId: rootId ? (rootRow && rootRow.group) || row.group || '' : '',
      repoPrefix: groupingRouteForRow(row || detail).repo
    });
    const inp = S.$('composer-input');
    if (!inp) return false;
    // As a grouping button's fill: a box still holding exactly what such a button wrote is replaced, anything else is
    // kept and the draft goes below it.
    const cur = String(inp.value || '').trim();
    if (cur && !composerAttachments.length && readGroupingFills().includes(hashSuggestText(cur))) inp.value = '';
    const filled = insertComposerPrefill(prompt);
    noteGroupingFill(prompt);
    filled?.dispatchEvent(new Event('input', { bubbles: true }));
    // Saved under the new-session key at once, so an app switch right after the tap keeps the draft.
    flushComposerDraftSave();
    S.renderIdeSidebar?.();
    S.renderSessionsView?.();
    return true;
  }
  S.continueReadOnlyInClaude = continueReadOnlyInClaude;
  S.continueInProvider = continueInProvider;

  function resolveStreamSessionMeta(targetToken, rows = [], fallbackNewMode = 'new-antigravity') {
    const clean = String(targetToken || '').trim();
    const isNewDraft = clean === '__new__';
    const effMode = isNewDraft ? (fallbackNewMode || S.prefs.composerMode || 'new-antigravity') : 'reply';
    // The provider a new-session mode starts ('new-codex' since Codex Phase 5); any other mode drafts for Antigravity.
    const newProv = S.newSessionProviderOfMode(effMode) || 'antigravity';
    const isHomeSelected = !isNewDraft && (!clean || clean === '__home__');
    const historicalWindow = !isNewDraft && !isHomeSelected ? S.historicalThreadWindowById?.get?.(clean) || null : null;
    const liveDetail = isNewDraft || isHomeSelected || historicalWindow ? null : S.threadsCache[clean] || null;
    // Earlier pages the owner loaded ("Load earlier") are joined in front of the live view (transport.js).
    const threadDetail =
      isNewDraft || isHomeSelected
        ? null
        : historicalWindow ||
          (liveDetail && S.getThreadViewWithEarlierHistory ? S.getThreadViewWithEarlierHistory(clean, liveDetail) : liveDetail) ||
          null;
    const matchedRow = isNewDraft || isHomeSelected ? null : rows.find((r) => r && r.id === clean) || null;
    const hasRealSelectedThread =
      !isHomeSelected &&
      Boolean(
        matchedRow ||
          (threadDetail &&
            ((Array.isArray(threadDetail.messages) && threadDetail.messages.length > 0) ||
              (threadDetail.title && threadDetail.title !== 'Session')))
      );
    const initialDraftModelCfg = isNewDraft ? S.getEffectiveSessionModelConfig(null, newProv, true) : null;
    const savedNewDraftMeta = isNewDraft && !S.isNewSessionMode?.() ? getSavedNewDraftLinkMeta() : null;
    const newDraftRepo = isNewDraft
      ? S.isNewSessionMode?.()
        ? String(S.prefs.composerRepoPrefix || '').trim()
        : savedNewDraftMeta?.hasContent && savedNewDraftMeta.repoKnown
          ? savedNewDraftMeta.repoPrefix || ''
          : splitNewPaneMeta.repoKnown
            ? splitNewPaneMeta.repoPrefix || ''
            : String(S.prefs.composerRepoPrefix || '').trim()
      : '';
    const activeRow = isNewDraft
      ? {
          id: '__new__',
          title: `New ${/*parity:provider_filter*/ newProv === 'claude' ? 'Claude Code' : newProv === 'codex' ? 'Codex' : 'Antigravity'} Session`,
          provider: newProv,
          folder: newDraftRepo
            ? `Scope: ${newDraftRepo}`
            : 'Workspace',
          model: initialDraftModelCfg.displayLabel,
          effort: initialDraftModelCfg.effort,
          status: 'idle',
          at: Date.now()
        }
      : isHomeSelected || (!hasRealSelectedThread && !(S.pinnedNavThreadId && S.pinnedNavThreadId === clean))
        ? null
        : matchedRow ||
          (clean
            ? {
                id: clean,
                title:
                  (threadDetail?.title && threadDetail.title !== 'Session' ? threadDetail.title : '') ||
                  (S.pinnedNavTitle && S.pinnedNavTitle !== 'Session' ? S.pinnedNavTitle : '') ||
                  'Task Session',
                provider: threadDetail?.provider || S.pinnedNavProvider || 'antigravity',
                folder: threadDetail?.folder || '',
                model: threadDetail?.model || '',
                modelUpdatedAt: Number(threadDetail?.modelUpdatedAt || 0),
                status: 'done',
                at: Date.now()
              }
            : null);
    // Home shows the shared new-session draft as the provider it was typed for (its send goes so, submitComposerPrompt).
    const homeDraftProv = isHomeSelected ? sharedNewDraftProvider() : '';
    const provKey = isNewDraft
      ? newProv
      : homeDraftProv || S.sessionProviderOf(threadDetail?.provider || activeRow?.provider);
    // The provider the view shows (a Codex session as Codex since Codex Phase 4), and whether its box is shut: a
    // provider listed read-only has its history shown and nothing sent (isReadOnlySession).
    const viewProv = isNewDraft
      ? newProv
      : S.providerOfFeature(threadDetail?.provider || activeRow?.provider, 'provider_ui_label');
    const readOnly = Boolean(
      !isNewDraft &&
        !isHomeSelected &&
        activeRow &&
        S.isReadOnlySessionRecord(matchedRow || (threadDetail && threadDetail.provider ? threadDetail : null) || activeRow)
    );
    const isEffectiveDraftModel = Boolean(isNewDraft || isHomeSelected || !activeRow?.id);
    const rawCtx = threadDetail?.contextWindow || {};
    const effectiveRowForModel =
      !isEffectiveDraftModel &&
      activeRow &&
      (!activeRow.model || /^gemini$/i.test(String(activeRow.model).trim())) &&
      (rawCtx.modelLabel || threadDetail?.model)
        ? { ...activeRow, model: rawCtx.modelLabel || threadDetail.model }
        : activeRow;
    const modelCfg = S.getEffectiveSessionModelConfig(effectiveRowForModel, provKey, isEffectiveDraftModel);
    const messages = isEffectiveDraftModel ? [] : coalesceThreadMessages(threadDetail?.messages || []);
    const sessionApprovals = isEffectiveDraftModel
      ? []
      : (S.appState?.approvals || []).filter((a) => a && a.sessionId === clean);
    // The request the last turn's card (and the question panel) shows: the one that asks the turn's own questions, never
    // a request that asks something else (pickTurnQuestionRequest).
    const matchingQuestionApproval = pickTurnQuestionRequest(messages, sessionApprovals);
    return {
      tid: isNewDraft ? '__new__' : isHomeSelected ? '__home__' : clean,
      isNewDraft,
      newProv,
      isHomeSelected,
      historicalWindow,
      threadDetail,
      matchedRow,
      activeRow,
      provKey,
      viewProv,
      readOnly,
      isEffectiveDraftModel,
      modelCfg,
      messages,
      sessionApprovals,
      matchingQuestionApproval
    };
  }

  // VIEW 3: Render Live Chat Workbench
  function renderChatView(forceScroll = false) {
    // A session left for another (or for Home) is marked read before any dot here is drawn (js/sidebar.js).
    S.syncLeftSessionRead?.();
    return S.runViewBoundary('chat', 'Chat Workbench', { elId: 'chat-stream', mode: 'replace' }, () => {
    S.ensureSelectedThread();
    const rows = (S.appState?.rows || []).filter((r) => r.id && !r.draft);
    reconcileSplitViewPrefs(rows);
    if (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder) {
      if (S.isPinLocked?.()) {
        stopVoiceDictation({ abortImmediately: true });
      } else if (String(S.prefs.selectedThreadId || '') !== voiceBoundThreadId) {
        const isNewDraftVoice = S.isNewSessionMode();
        const voiceBoundFromDraft = Boolean(
          String(voiceBoundThreadId || '').startsWith('draft-new-') &&
            !isNewDraftVoice &&
            S.prefs.selectedThreadId &&
            !String(S.prefs.selectedThreadId).startsWith('draft-new-') &&
            (S.threadsCache[S.prefs.selectedThreadId] || lastRenderedThreadId === voiceBoundThreadId)
        );
        if (voiceBoundFromDraft) {
          voiceBoundThreadId = String(S.prefs.selectedThreadId || '');
        } else {
          stopVoiceDictation({ abortImmediately: true });
        }
      }
    }
    syncComposerDraftBinding();
    S.syncAndRenderEditorTabs();
    updateComposerModePills();
    S.syncNewDraftStandbyPrestage?.();
    if (activeChatSearchJump && activeChatSearchJump.sessionId !== S.prefs.selectedThreadId) {
      clearChatSearchHighlight();
    }
    const splitActive = isSplitViewLayoutActive();
    const focusedSide = splitActive ? getFocusedSplitPaneSide() : 'left';
    const focusedMeta = resolveStreamSessionMeta(currentActiveThreadToken(), rows, S.prefs.composerMode);
    const {
      isNewDraft,
      newProv,
      threadDetail,
      matchedRow,
      activeRow,
      provKey,
      isEffectiveDraftModel,
      modelCfg,
      messages,
      matchingQuestionApproval
    } = focusedMeta;
    syncComposerRoutingSelectors(matchedRow, isNewDraft);
    const rawCtx = threadDetail?.contextWindow || {};

    const titleEl = S.$('chat-session-title');
    const editingHeaderTitle = Boolean(
      S.activeIdeRename &&
        S.activeIdeRename.kind === 'chat-session' &&
        activeRow?.id &&
        S.activeIdeRename.id === activeRow.id
    );
    if (titleEl && !editingHeaderTitle) {
      titleEl.textContent = isNewDraft && S.isPhoneHome() ? 'New session' : isNewDraft
        ? String(activeRow?.title || 'New Session')
        : activeRow
          ? String(activeRow.title || 'Untitled Session')
          : 'Home';
    }
    const renameBtn = S.$('btn-chat-rename-title');
    if (renameBtn) {
      renameBtn.hidden = Boolean(isNewDraft || !activeRow?.id || activeRow.id === '__new__');
    }
    const moreRenameBtn = S.$('btn-chat-more-rename');
    if (moreRenameBtn) {
      moreRenameBtn.hidden = Boolean(isNewDraft || !activeRow?.id || activeRow.id === '__new__');
    }

    const badgeEl = S.$('chat-prov-badge');
    if (badgeEl) {
      const iconHtml =
        !isNewDraft && !activeRow
          ? `<span class="prov-glyph">${S.UI_ICONS.home}</span>`
          : `<span class="prov-glyph">${S.PROVIDER_ICONS[focusedMeta.viewProv] || S.PROVIDER_ICONS[provKey] || ''}</span>`;
      S.domPatch.setHtml(badgeEl, iconHtml);
    }
    syncReadOnlyComposer(focusedMeta);
    const folderLabel = isNewDraft
      ? S.prefs.composerRepoPrefix
        ? `Scope: ${S.prefs.composerRepoPrefix}`
        : 'Workspace'
      : threadDetail?.folder ||
        activeRow?.folder ||
        (S.prefs.composerRepoPrefix ? `Scope: ${S.prefs.composerRepoPrefix}` : 'Workspace');
    const folderEl = S.$('chat-folder-pill');
    if (folderEl) {
      folderEl.textContent = folderLabel;
    }
    const phoneTitle = S.$('phone-thread');
    phoneTitle.dataset.thread = activeRow?.id || '';
    phoneTitle.lastElementChild.textContent = isNewDraft ? '' : [folderLabel, activeRow?.deviceName, activeRow?.statusLabel].filter(Boolean).join(' \u00b7 ');
    renderChatPlanFamilySwitcher(activeRow, isNewDraft);

    const activeTidForCompact = S.cleanTargetThreadId(activeRow?.id || S.prefs.selectedThreadId);
    const moreCompactBtn = S.$('btn-chat-more-compact');
    if (moreCompactBtn) {
      moreCompactBtn.hidden = Boolean(isNewDraft || !activeTidForCompact);
    }
    const moreBtn = S.$('btn-chat-more');
    if (moreBtn) {
      moreBtn.classList.toggle('is-active', Boolean(S.prefs.splitWatchOpen));
    }
    const splitStateEl = S.$('chat-more-split-state');
    if (splitStateEl) {
      splitStateEl.textContent = S.prefs.splitWatchOpen ? 'On' : 'Off';
    }
    const splitWatchMenuBtn = S.$('btn-split-watch');
    if (splitWatchMenuBtn) {
      splitWatchMenuBtn.classList.toggle('active', Boolean(S.prefs.splitWatchOpen));
      splitWatchMenuBtn.setAttribute('aria-pressed', S.prefs.splitWatchOpen ? 'true' : 'false');
      splitWatchMenuBtn.setAttribute('aria-checked', S.prefs.splitWatchOpen ? 'true' : 'false');
    }
    const ctxCompactBtn = S.$('btn-ctx-compact');
    if (ctxCompactBtn) {
      const isCompacting = Boolean(activeTidForCompact && pendingCompactByThread.has(activeTidForCompact));
      ctxCompactBtn.disabled = isCompacting;
      ctxCompactBtn.innerHTML = isCompacting ? 'Compacting…' : 'Run <code>/compact</code>';
    }

    S.renderComposerAccount?.(provKey, modelCfg, isNewDraft, activeRow, threadDetail);
    const resolvedModelLabel = modelCfg.displayLabel;
    const compModelEl = S.$('composer-model-label');
    if (compModelEl) {
      compModelEl.textContent = resolvedModelLabel;
    }
    const chatNeonPill = S.$('chat-neon-pill');
    if (chatNeonPill) {
      const showChatNeon = Boolean(
        !isEffectiveDraftModel && activeRow?.id && S.shouldShowSessionNeonPill(activeRow, provKey)
      );
      chatNeonPill.hidden = !showChatNeon;
      chatNeonPill.dataset.switchNeonCarbon = showChatNeon ? String(activeRow.id) : '';
    }
    S.renderModelPickerPopover(provKey, modelCfg);

    const activeTidForOv = !isEffectiveDraftModel ? activeRow?.id || S.prefs.selectedThreadId || '' : '';
    const hasThreadModelOverride = Boolean(
      !isEffectiveDraftModel && activeTidForOv && S.savedSessionModelPick(activeRow, provKey, activeTidForOv)
    );
    const modelForLimit =
      !isEffectiveDraftModel && !hasThreadModelOverride
        ? rawCtx.modelLabel || rawCtx.modelName || threadDetail?.model || activeRow?.model || resolvedModelLabel
        : resolvedModelLabel;
    const rawUsed = isEffectiveDraftModel
      ? 0
      : reconcileCompactionContextTokens(activeTidForCompact, activeRow, threadDetail);
    const rawLimit = hasThreadModelOverride
      ? S.inferDefaultContextLimit(provKey, resolvedModelLabel)
      : Number(
          rawCtx.limitTokens ||
            rawCtx.maxContextTokens ||
            (!isEffectiveDraftModel ? activeRow?.limitTokens || activeRow?.contextLimit : 0) ||
            0
        );
    const rawHardMax = hasThreadModelOverride ? 0 : Number(rawCtx.hardMaxTokens || activeRow?.hardMaxTokens || 0);
    const {
      usedTokens,
      limitTokens,
      hardMaxTokens,
      pct,
      remainingTokens,
      overrunTokens,
      isSoftOverrun,
      overrunArcPct
    } = S.resolveDisplayContextMetrics(provKey, modelForLimit, rawUsed, rawLimit, isEffectiveDraftModel, rawHardMax);
    const breakdownArr =
      isEffectiveDraftModel || usedTokens <= 0
        ? [
            { label: 'System Prompt & Rules', tokens: 0, color: '#D9A54A' },
            { label: 'Tool I/O & Files', tokens: 0, color: '#10B981' },
            { label: 'Conversation & Responses', tokens: 0, color: '#4F8FD6' }
          ]
        : Array.isArray(rawCtx.breakdown)
          ? rawCtx.breakdown
          : [
              { label: 'System Prompt & Rules', tokens: Math.round(usedTokens * 0.35), color: '#D9A54A' },
              { label: 'Tool I/O & Files', tokens: Math.round(usedTokens * 0.45), color: '#10B981' },
              { label: 'Conversation & Responses', tokens: Math.max(0, usedTokens - Math.round(usedTokens * 0.8)), color: '#4F8FD6' }
            ];
    const ctx = {
      usedTokens,
      limitTokens,
      hardMaxTokens,
      pct,
      remainingTokens,
      overrunTokens,
      isSoftOverrun,
      overrunArcPct,
      modelLabel: resolvedModelLabel,
      breakdown: breakdownArr
    };
    const pillBtn = S.$('btn-ctx-window');
    if (pillBtn) {
      pillBtn.classList.toggle('is-soft-overrun', Boolean(ctx.isSoftOverrun));
    }
    const pillLbl = S.$('ctx-pill-label');
    if (pillLbl) {
      pillLbl.innerHTML = `<span class="ctx-pill-tokens">${S.esc(S.fmtCompact(ctx.usedTokens))} / ${S.esc(S.fmtCompact(ctx.limitTokens))} · </span><span class="ctx-pill-pct">${S.esc(String(ctx.pct))}%</span>`;
    }
    const circle = S.$('ctx-ring-circle');
    if (circle) {
      const circum = 56.5;
      const offset = circum - (Math.min(100, Math.max(isEffectiveDraftModel ? 0 : 2, ctx.pct)) / 100) * circum;
      circle.setAttribute('stroke-dashoffset', String(offset));
    }
    const overrunCircle = S.$('ctx-ring-overrun-circle');
    if (overrunCircle) {
      if (ctx.isSoftOverrun) {
        const circum = 56.5;
        const arcOffset = circum - (Math.min(100, Math.max(6, ctx.overrunArcPct)) / 100) * circum;
        overrunCircle.setAttribute('stroke-dashoffset', String(arcOffset));
        overrunCircle.hidden = false;
      } else {
        overrunCircle.setAttribute('stroke-dashoffset', '56.5');
        overrunCircle.hidden = true;
      }
    }
    const overrunPill = S.$('ctx-overrun-pill');
    if (overrunPill) {
      if (ctx.isSoftOverrun) {
        overrunPill.textContent = `+${S.fmtCompact(ctx.overrunTokens)}`;
        overrunPill.hidden = false;
      } else {
        overrunPill.textContent = '';
        overrunPill.hidden = true;
      }
    }

    try {
      renderContextPopover(ctx);
    } catch (err) {
      console.warn('[THEO] Context popover render error:', err?.message || err);
    }
    try {
      S.renderChatBgTasks(activeRow, threadDetail, provKey, isEffectiveDraftModel);
    } catch (err) {
      console.warn('[THEO] Chat bg tasks render error:', err?.message || err);
    }
    syncComposerGitAndModeControls(activeRow, threadDetail, provKey, isEffectiveDraftModel);
    renderComposerStandbyStrip();

    try {
      renderChatQuestionDock(activeRow, messages, matchingQuestionApproval, provKey, isEffectiveDraftModel);
    } catch (err) {
      console.warn('[THEO] Question dock render error:', err?.message || err);
    }
    S.renderSplitWatchPane();
    S.renderSplitInspector(activeRow, threadDetail, messages, provKey, isEffectiveDraftModel);

    // Conversation Stream (Single or Side-by-Side Split View)
    syncComposerPlaceholder(isNewDraft);
    const leftStreamEl = S.$('chat-stream');
    if (!leftStreamEl) return;
    if (!splitActive) {
      syncSplitViewLayoutDom(null, null);
      renderSingleStreamPane({
        pane: 'left',
        streamEl: leftStreamEl,
        meta: focusedMeta,
        forceScroll,
        isFocusedPane: true,
        splitActive: false
      });
    } else {
      const leftTid = getSplitPaneThreadId('left');
      const rightTid = getSplitPaneThreadId('right');
      const leftMeta =
        leftTid === focusedMeta.tid
          ? focusedMeta
          : resolveStreamSessionMeta(leftTid, rows, S.prefs.splitNewPaneMode || S.prefs.composerMode);
      const rightMeta =
        rightTid === focusedMeta.tid
          ? focusedMeta
          : resolveStreamSessionMeta(rightTid, rows, S.prefs.splitNewPaneMode || S.prefs.composerMode);
      syncSplitViewLayoutDom(leftMeta, rightMeta);
      renderSingleStreamPane({
        pane: 'left',
        streamEl: leftStreamEl,
        meta: leftMeta,
        forceScroll: Boolean(forceScroll && focusedSide === 'left'),
        isFocusedPane: focusedSide === 'left',
        splitActive: true
      });
      const rightStreamEl = S.$('chat-split-stream');
      if (rightStreamEl) {
        renderSingleStreamPane({
          pane: 'right',
          streamEl: rightStreamEl,
          meta: rightMeta,
          forceScroll: Boolean(forceScroll && focusedSide === 'right'),
          isFocusedPane: focusedSide === 'right',
          splitActive: true
        });
      }
      syncUnionTurnMaps();
    }
    lastRenderedThreadId = splitPaneStates[focusedSide]?.lastRenderedThreadId || '';
    lastRenderedMsgCount = splitPaneStates[focusedSide]?.lastRenderedMsgCount || 0;
    hasUnseenOffscreenStream = Boolean(splitPaneStates[focusedSide]?.hasUnseenOffscreenStream);
    updateComposerActionButton();
    // Phase 7 Unit 2: the outline rail rebuilds off the render path (at once only when the pane's thread changed).
    S.outlineRail?.noteDirty?.('left', { threadToken: splitPaneStates.left.lastRenderedThreadId || '' });
    if (splitActive || S.outlineRail?.isShown?.('right')) {
      S.outlineRail?.noteDirty?.('right', { threadToken: splitActive ? splitPaneStates.right.lastRenderedThreadId || '' : '' });
    }
    });
  }

  // The prompt text each user turn of a pane was drawn from (the outline rail labels its prompt ticks with it).
  function getOutlinePromptTextMap(side = 'left') {
    if (isSplitViewLayoutActive()) return getSplitPaneState(side === 'right' ? 'right' : 'left').copyPrompts;
    return side === 'right' ? null : copyableUserPromptByKey;
  }

  // The session's first prompt as its PC named it (`firstPrompt`, theo-hub remote.js firstPromptExcerpt), only while
  // it lies before what the pane shows (`historyStartOffset`, which moves back as earlier pages join). Owner text,
  // drawn escaped on one line.
  function getEarlierRowFirstPromptText(view) {
    if (view?.earlierHistory?.reachedStart) return '';
    const fp = view?.firstPrompt;
    const text = typeof fp?.text === 'string' ? fp.text.replace(/\s+/g, ' ').trim().slice(0, 241) : '';
    const off = Number(fp?.offset);
    const start = Number(view?.historyStartOffset || 0);
    return text && Number.isFinite(off) && off >= 0 && off < start ? text : '';
  }

  // The row at the top of a session whose PC left earlier messages out (transport.js loadEarlierThreadHistory).
  // A first line names the prompt the session started with ("Started with: commence phase 8"; owner 2026-12-10,
  // idea #1 of "why isnt the full session showing?"), so a cut session says what it is about without a click.
  function renderEarlierHistoryRowHtml(tid, earlier, firstPromptText = '') {
    const loading = Boolean(earlier?.loading);
    const err = String(earlier?.error || '').trim();
    const loaded = Math.max(0, Number(earlier?.loadedCount || 0) || 0);
    const note = err
      ? err
      : loaded > 0
        ? `${loaded} earlier message${loaded === 1 ? '' : 's'} loaded. Older ones are not shown yet.`
        : 'Earlier messages in this session are not shown.';
    const label = loading ? 'Loading earlier messages…' : err ? 'Try again' : 'Load earlier';
    const firstHtml = firstPromptText
      ? `<span class="chat-earlier-first"><span class="chat-earlier-first-label">Started with:</span> <span class="chat-earlier-first-text" dir="auto">${S.esc(firstPromptText)}</span></span>`
      : '';
    return `<div class="chat-earlier-row${err ? ' is-error' : ''}${loading ? ' is-loading' : ''}${firstHtml ? ' has-first' : ''}" data-dp-key="view:earlier" role="group" aria-label="Earlier messages">${firstHtml}<span class="chat-earlier-note">${S.esc(note)}</span><button type="button" class="chat-earlier-btn" data-load-earlier="${S.esc(tid)}"${loading ? ' disabled aria-busy="true"' : ''}>${S.esc(label)}</button></div>`;
  }

  // The first message in view below the "Load earlier" row, and where it sits in the pane.
  function captureStreamScrollAnchor(streamEl) {
    if (!streamEl || !streamEl.children) return null;
    const paneTop = streamEl.getBoundingClientRect().top;
    for (const child of Array.from(streamEl.children)) {
      const key = child.getAttribute?.('data-dp-key') || '';
      if (!key || key === 'view:earlier') continue;
      const r = child.getBoundingClientRect();
      if (r.height > 0 && r.bottom > paneTop + 1) return { key, offset: r.top - paneTop };
    }
    return null;
  }

  function restoreStreamScrollAnchor(streamEl, anchor) {
    if (!streamEl || !anchor?.key) return false;
    const el = Array.from(streamEl.children || []).find((c) => c.getAttribute?.('data-dp-key') === anchor.key);
    if (!el) return false;
    const delta = el.getBoundingClientRect().top - streamEl.getBoundingClientRect().top - anchor.offset;
    if (Math.abs(delta) >= 1) streamEl.scrollTop += delta;
    return true;
  }

  function renderSingleStreamPane({ pane = 'left', streamEl, meta, forceScroll = false, isFocusedPane = true, splitActive = false }) {
    if (!streamEl || !meta) return;
    const paneState = getSplitPaneState(pane);
    const actionMaps = splitActive ? paneState : directSinglePaneActionMaps;
    if (!splitActive && (paneState.copyTurns.size || paneState.copyPrompts.size || paneState.editTurns.size || paneState.groupingStarts.size)) {
      clearPaneActionMaps(paneState);
    }
    const paneTid = meta.tid;
    const {
      isNewDraft,
      threadDetail,
      activeRow,
      provKey,
      modelCfg,
      messages,
      sessionApprovals,
      matchingQuestionApproval
    } = meta;
    if (isFocusedPane && activeUserTurnEdit && activeUserTurnEdit.threadId !== paneTid) {
      const boundFromDraft = Boolean(
        String(activeUserTurnEdit.threadId || '').startsWith('draft-new-') &&
          !isNewDraft &&
          paneTid &&
          !String(paneTid).startsWith('draft-new-') &&
          (S.threadsCache[paneTid] || paneState.lastRenderedThreadId === activeUserTurnEdit.threadId)
      );
      if (boundFromDraft) {
        activeUserTurnEdit.threadId = paneTid;
      } else {
        activeUserTurnEdit = null;
      }
    }
    if (isNewDraft) {
      clearPaneActionMaps(actionMaps);
      paneState.hasUnseenOffscreenStream = false;
      const targetGrpId = isFocusedPane
        ? S.prefs.newSessionGroupId
        : getSavedNewDraftLinkMeta()?.groupId || splitNewPaneMeta.groupId || '';
      const grpObj = targetGrpId
        ? (S.appState?.groups || []).find((g) => g && g.id === targetGrpId)
        : null;
      const lpHtml = `<div class="launchpad-stream-slot" data-dp-key="view:launchpad">${renderNewSessionLaunchpadHtml(provKey, modelCfg, grpObj)}</div>`;
      S.domPatch.patchKeyed(streamEl, [{ key: 'view:launchpad', html: lpHtml }], {
        key: (it) => it.key,
        create: (it) => {
          const el = S.domPatch.elementFromHtml(it.html);
          el.__turnSig = it.html;
          return el;
        },
        update: (el, it) => {
          if (el.__turnSig === it.html) return el;
          const nextEl = S.domPatch.setOuterHtml(el, it.html);
          nextEl.__turnSig = it.html;
          return nextEl;
        }
      });
      paneState.lastRenderedThreadId = '__new__';
      paneState.lastRenderedMsgCount = 0;
      syncChatJumpToBottomUi(pane);
      return;
    }
    if (
      !forceScroll &&
      activeUserTurnEdit &&
      activeUserTurnEdit.threadId === paneTid &&
      !activeUserTurnEdit.submitting &&
      streamEl.querySelector('.user-edit-textarea')
    ) {
      return;
    }
    if (
      document.activeElement &&
      streamEl.contains(document.activeElement) &&
      document.activeElement.matches('[data-q-writein-input]')
    ) {
      return;
    }
    if (paneTid !== paneState.lastRenderedThreadId) {
      paneState.hasUnseenOffscreenStream = false;
    }
    const prevScrollTop = streamEl.scrollTop;
    const wasNearBottom = getChatStreamDistFromBottom(streamEl) <= CHAT_JUMP_BOTTOM_THRESHOLD_PX;
    // Earlier pages arrived (or their row changed): keep the message the owner was reading where it was.
    const earlierVersion = Number(threadDetail?.earlierHistory?.version || 0);
    const earlierChanged =
      paneTid === paneState.lastRenderedThreadId && earlierVersion !== Number(paneState.lastEarlierVersion || 0);
    const earlierScrollAnchor = earlierChanged && !wasNearBottom ? captureStreamScrollAnchor(streamEl) : null;
    paneState.lastEarlierVersion = earlierVersion;
    const isSyncingThread =
      S.connMode === 'cloud' &&
      paneTid &&
      S.pendingThreadRequests.has(paneTid);
    // While the last turn draws an open question card, the request that card shows (and the session's own stand-in
    // entries) are not drawn again under the turns. Every other request of the session keeps its own card or line: a
    // session can hold several at once (parallel agents), and one never hides another (backlog 2026-12-10).
    let questionRenderedInTurn = false;
    let turnCardApproval = null;

    const buildSessionApprovalItems = (turnCardOpen = false) => {
      const items = [];
      const turnKey = turnCardOpen && turnCardApproval ? String(turnCardApproval.approvalId || turnCardApproval.id || '') : '';
      sessionApprovals.forEach((a, idx) => {
        const aProv = S.providerOfFeature(a.provider, 'headless_approvals');
        const baseKey = `appr:${paneTid || ''}:${a.approvalId || a.id || idx}`;
        const isQ = isQuestionLikeApproval(a);
        if (isQ) {
          if (turnCardOpen && (!approvalRequestId(a) || (turnKey && String(a.approvalId || a.id || '') === turnKey))) return;
          const qList = questionsForRequest(a, messages);
          if (qList.length > 0) {
            const html = renderInteractiveQuestionCardHtml({
              cardKey: `q-chat-${paneTid}-${a.approvalId || 'active'}`,
              sessionId: paneTid,
              provider: aProv,
              approvalId: a.approvalId || paneTid,
              selector: a.selector || '',
              previewImagePath: a.previewImagePath || '',
              docked: isQuestionDockedFor(paneTid, qList, a.approvalId || ''),
              fromRequest: true,
              questions: qList
            });
            items.push({ key: baseKey, sig: html, html, stepSpecs: null });
            return;
          }
        }
        if (a.kind === 'waiting_session' && turnCardOpen) {
          return;
        }
        const html = `
          <div class="approval-card" data-approval-id="${S.esc(a.id)}" style="margin-top:8px">
            <div class="approval-top">
              <span class="approval-prov">
                <span class="prov-glyph">${S.PROVIDER_ICONS[aProv]}</span>
                <span>${/*parity:provider_ui_label*/ aProv === 'claude' ? 'Claude Code' : aProv === 'codex' ? 'Codex' : 'Antigravity'} · Action Required</span>
              </span>
              <span class="approval-tool-badge tabular">${S.esc(a.toolName || 'Permission')}</span>
            </div>
            <div class="approval-title">${formatTurnMarkdown(a.title || activeRow?.title || 'Untitled Session', { inline: true })}</div>
            <div class="approval-detail mono">${S.esc(a.detail || '')}</div>
            ${
              a.kind === 'waiting_session'
                ? `<div class="meta-timestamp" style="margin-top:6px">Waiting for your response — type your reply in the composer below.</div>`
                : `<div class="approval-actions">
                    <button type="button" class="btn-approve" data-approve-act="approve" data-app-id="${S.esc(a.approvalId)}" data-sess-id="${S.esc(a.sessionId)}" data-prov="${aProv}" data-sel="${S.esc(a.selector || '')}" data-lbl="${S.esc(a.toolName || 'Accept')}">✓ Approve</button>
                    <button type="button" class="btn-reject" data-approve-act="reject" data-app-id="${S.esc(a.approvalId)}" data-sess-id="${S.esc(a.sessionId)}" data-prov="${aProv}" data-sel="${S.esc(a.selector || '')}">✕ Deny</button>
                  </div>`
            }
          </div>
        `;
        items.push({ key: baseKey, sig: html, html, stepSpecs: null });
      });
      return items;
    };

    if (!isNewDraft && !activeRow) {
      clearPaneActionMaps(actionMaps);
      paneState.hasUnseenOffscreenStream = false;
      S.renderHomeWorkbenchStream?.(streamEl, { provKey, modelCfg });
      paneState.lastRenderedThreadId = '__home__';
      paneState.lastRenderedMsgCount = 0;
      syncChatJumpToBottomUi(pane);
      return;
    }

    if (messages.length === 0) {
      clearPaneActionMaps(actionMaps);
      paneState.hasUnseenOffscreenStream = false;
      const isOfflineEmpty = Boolean(S.isSurfaceOffline?.() && !isNewDraft);
      const threadErr = String(threadDetail?.loadError || threadDetail?.error || '').trim();
      const emptyStateHtml = threadErr
        ? S.renderSurfaceStateHtml({
            kind: 'error',
            title: 'Unable to load transcript',
            detail: threadErr,
            actionLabel: 'Retry',
            actionAttrs: 'data-ui-state-act="retry-thread"'
          })
        : isOfflineEmpty
          ? S.renderSurfaceStateHtml({
              kind: 'offline',
              title: 'Offline · transcript not cached',
              detail: 'Reconnect to pull the live conversation from your PC.',
              actionLabel: 'Reconnect',
              actionAttrs: 'data-ui-state-act="reconnect"'
            })
          : isSyncingThread || (!S.appState && !isNewDraft)
            ? S.renderSurfaceStateHtml({
                kind: 'loading',
                skeletonRows: 3,
                title: `Requesting live transcript for ${activeRow?.title || 'Untitled Session'}...`
              })
            : S.renderSurfaceStateHtml({
                kind: 'empty',
                title: 'No messages in this session yet.',
                detail: 'Type a prompt below to begin.',
                actionLabel: 'Write prompt',
                actionAttrs: 'data-ui-state-act="focus-composer"'
              });
      const emptyHeadRight = threadErr
        ? 'Error'
        : isOfflineEmpty
          ? 'Offline'
          : isSyncingThread
            ? 'Cloud Relay'
            : 'Ready';
      const emptyHtml = `
        <div class="turn-bubble" data-dp-key="view:empty">
          <div class="turn-head">
            <span class="turn-role">${isSyncingThread ? 'Syncing Transcript…' : S.esc(activeRow?.title || 'Untitled Session')}</span>
            <span>${emptyHeadRight}</span>
          </div>
          <div class="turn-text">${emptyStateHtml}</div>
        </div>
      `;
      const emptySpecs = [
        { key: 'view:empty', sig: emptyHtml, html: emptyHtml, stepSpecs: null },
        ...deliveryStatus(paneTid),
        ...buildSessionApprovalItems(false)
      ];
      S.domPatch.patchKeyed(streamEl, emptySpecs, {
        key: (it) => it.key,
        create: (it) => {
          const el = S.domPatch.elementFromHtml(it.html);
          el.__turnSig = it.sig;
          return el;
        },
        update: (el, it) => {
          if (el.__turnSig === it.sig) return el;
          const nextEl = S.domPatch.setOuterHtml(el, it.html);
          nextEl.__turnSig = it.sig;
          return nextEl;
        }
      });
      paneState.lastRenderedThreadId = paneTid;
      paneState.lastRenderedMsgCount = 0;
      syncChatJumpToBottomUi(pane);
    } else {
      const savedOpenMap = S.getThreadOpenDetailsMap(paneTid, false);
      const sessionBgTasks = S.getSessionBackgroundTasks(activeRow, threadDetail);
      const isThreadActivelyWorking = isSessionActivelyRunning(paneTid);
      // The last reply is live (live status line, latest-three log, "Thinking…") only for foreground work, and the
      // stream patch (patchLiveTurnAgentWorkDom) asks the same question.
      const isTurnWorkLive = isThreadActivelyWorking && isSessionActivelyRunning(paneTid, { foregroundOnly: true });
      clearPaneActionMaps(actionMaps);
      const userTurnMetaByIdx = new Map();
      let runningUserOrd = 0;
      for (let i = 0; i < messages.length; i += 1) {
        const um = messages[i];
        if (!um || um.role !== 'user' || um.kind === 'task-notification') continue;
        const { humanText: uHuman } = extractTaskNotificationsFromText(
          um.text || '',
          um.taskNotifications
        );
        const uParts = buildUserTurnParts(uHuman, String(um.id || `turn-${i}`), um.createdAt || '', savedOpenMap);
        // A steer reached a turn that was already running: it starts no turn, so it takes no turn number and no edit.
        const uIsPrompt = Boolean(
          uParts.cleanPromptText &&
            !uParts.isCompactCmd &&
            !um.optimisticQuestionAnswer &&
            um.kind !== 'steer' &&
            !String(um.id || '').startsWith('agy-q-')
        );
        if (!uIsPrompt) {
          userTurnMetaByIdx.set(i, { parts: uParts, editable: false, turnOrdinal: -1 });
          continue;
        }
        const ord =
          typeof um.turnOrdinal === 'number' && Number.isInteger(um.turnOrdinal) && um.turnOrdinal >= 0
            ? um.turnOrdinal
            : runningUserOrd;
        runningUserOrd = Math.max(runningUserOrd + 1, ord + 1);
        const canEdit = Boolean(um.editable !== false && !threadDetail?.isHistoricalWindow);
        userTurnMetaByIdx.set(i, { parts: uParts, editable: canEdit, turnOrdinal: ord });
      }
      let lastSubstantiveIdx = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (!isNonSubstantiveUserTurn(messages[i])) {
          lastSubstantiveIdx = i;
          break;
        }
      }
      const streamSpecs = [];
      const usedStreamKeys = new Set();
      const allocStreamKey = (prefix, rawId) => {
        const base = `${prefix}:${rawId}`;
        if (!usedStreamKeys.has(base)) {
          usedStreamKeys.add(base);
          return base;
        }
        let n = 2;
        while (usedStreamKeys.has(`${base}:${n}`)) n++;
        const uniq = `${base}:${n}`;
        usedStreamKeys.add(uniq);
        return uniq;
      };
      if (
        !threadDetail?.isHistoricalWindow &&
        threadDetail?.hasEarlier &&
        Number(threadDetail?.historyStartOffset || 0) > 0 &&
        paneTid
      ) {
        const earlierHtml = renderEarlierHistoryRowHtml(
          paneTid,
          threadDetail.earlierHistory || null,
          getEarlierRowFirstPromptText(threadDetail)
        );
        usedStreamKeys.add('view:earlier');
        streamSpecs.push({ key: 'view:earlier', sig: earlierHtml, html: earlierHtml, stepSpecs: null });
      }
      messages.forEach((m, msgIdx) => {
        const isUser = m.role === 'user';
        const isLastTurn =
          msgIdx === messages.length - 1 ||
          (lastSubstantiveIdx >= 0 && msgIdx >= lastSubstantiveIdx);
        const turnIdKey = String(m.id || `turn-${msgIdx}`);

        if (m.role === 'checkpoint') {
          const cpKey = `${turnIdKey}:checkpoint`;
          const isCpOpen = Boolean(savedOpenMap && savedOpenMap.get(cpKey) === true);
          const cpPreview = checkpointPreviewSource(m.text);
          const html = `
            <details class="vs-checkpoint-divider" data-turn-anchor="${S.esc(turnIdKey)}" data-turn-merged-ids="${S.esc((m.mergedIds || []).join(' '))}" data-chat-detail-key="${S.esc(cpKey)}" data-rendered-open="${isCpOpen ? '1' : '0'}"${isCpOpen ? ' open' : ''}>
              <summary class="vs-checkpoint-summary">
                <span class="vs-checkpoint-pill">
                  <span class="vs-compact-badge"><svg class="vs-compact-scissors" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="4.5" cy="4.5" r="2"/><circle cx="4.5" cy="11.5" r="2"/><path d="M13.5 3.5L6.2 10.2M6.2 5.8l7.3 6.7"/></svg><span>compact</span></span>
                  <span class="vs-checkpoint-topic">${formatMarkdownExcerpt(cpPreview, { max: 76 })}</span>
                  <span class="vs-thought-chev" aria-hidden="true">${S.CHEVRON_RIGHT_SVG}</span>
                </span>
              </summary>
              <div class="vs-checkpoint-body turn-text md-rich">${formatTurnMarkdown(m.text || 'Context compacted.')}</div>
            </details>
          `;
          streamSpecs.push({ key: allocStreamKey('cp', turnIdKey), sig: html, html, stepSpecs: null });
          return;
        }

        if (isUser) {
          const { notifications, humanText } = extractTaskNotificationsFromText(
            m.text || '',
            m.taskNotifications
          );
          const hasSpecialUserMarkup = Boolean(
            /^\/compact\b/i.test(humanText) ||
              /\[LIVE WORKSTATION CONTEXT/i.test(m.text || '') ||
              /\[Attached Files saved on workstation\]/i.test(m.text || '')
          );
          const tnHtml = notifications.length
            ? `<div class="turn-task-notif-wrap" data-turn-anchor="${S.esc(turnIdKey)}">${renderTaskNotificationsHtml(
                notifications,
                turnIdKey,
                m.createdAt || '',
                savedOpenMap
              )}</div>`
            : '';
          if (m.kind === 'task-notification' || (!humanText && !hasSpecialUserMarkup) || isRecoveryPrompt(humanText)) {
            if (tnHtml) {
              streamSpecs.push({ key: allocStreamKey('tn', turnIdKey), sig: tnHtml, html: tnHtml, stepSpecs: null });
            }
            return;
          }
          const uParts = buildUserTurnParts(humanText, turnIdKey, m.createdAt || '', savedOpenMap, paneTid);
          const uMeta = userTurnMetaByIdx.get(msgIdx) || {
            parts: uParts,
            editable: false,
            turnOrdinal: -1
          };
          if (!uParts.isCompactCmd && uParts.cleanPromptText) {
            actionMaps.copyPrompts.set(turnIdKey, uParts.cleanPromptText);
          }
          const hasLaterActivity = msgIdx < messages.length - 1 || isThreadActivelyWorking;
          if (uMeta.editable) {
            actionMaps.editTurns.set(turnIdKey, {
              threadId: paneTid,
              turnKey: turnIdKey,
              messageId: String(m.id || ''),
              turnOrdinal: uMeta.turnOrdinal,
              cleanText: uParts.cleanPromptText,
              rawAttachBlock: uParts.rawAttachBlock,
              attachedFiles: uParts.attachedFiles,
              hasLaterActivity
            });
          }
          const isEditingThisTurn = Boolean(
            uMeta.editable &&
              activeUserTurnEdit &&
              activeUserTurnEdit.threadId === paneTid &&
              activeUserTurnEdit.turnKey === turnIdKey
          );
          if (isEditingThisTurn) {
            const editVal = String(
              activeUserTurnEdit.draftText !== undefined ? activeUserTurnEdit.draftText : uParts.cleanPromptText
            );
            const editRowHtml = `
              <div class="user-turn-row is-editing" data-turn-anchor="${S.esc(turnIdKey)}" data-turn-merged-ids="${S.esc((m.mergedIds || []).join(' '))}">
                <div class="turn-bubble user is-editing">
                  <textarea class="user-edit-textarea" rows="2" aria-label="Edit sent message">${S.esc(editVal)}</textarea>
                  ${uParts.attachHtml}
                  ${uParts.ctxHtml}
                  <div class="user-edit-foot">
                    ${
                      hasLaterActivity
                        ? `<label class="user-edit-revert-opt"><input type="checkbox" class="user-edit-revert-cb" data-user-edit-revert="1"${activeUserTurnEdit.revertCode ? ' checked' : ''}><span>Revert file edits</span></label>`
                        : '<span class="user-edit-hint">Edit &amp; resend</span>'
                    }
                    <div class="user-edit-actions">
                      <button type="button" class="user-edit-btn is-cancel" data-user-edit-cancel="1"${activeUserTurnEdit.submitting ? ' disabled' : ''}>Cancel</button>
                      <button type="button" class="user-edit-btn is-send" data-user-edit-submit="1"${activeUserTurnEdit.submitting ? ' disabled' : ''}>${activeUserTurnEdit.submitting ? 'Sending…' : 'Send'}</button>
                    </div>
                  </div>
                </div>
              </div>
            `;
            streamSpecs.push({ key: allocStreamKey('turn', turnIdKey), sig: editRowHtml, html: editRowHtml, stepSpecs: null });
            if (tnHtml) streamSpecs.push({ key: allocStreamKey('tn', turnIdKey), sig: tnHtml, html: tnHtml, stepSpecs: null });
            return;
          }
          const tsAttr = uParts.tsMs > 0 ? ` data-turn-ts="${uParts.tsMs}"` : '';
          const uTimeHtml = uParts.relTime ? `<span class="turn-foot-time"${tsAttr}>${S.esc(uParts.relTime)}</span>` : '';
          const uEditBtnHtml = uMeta.editable
            ? `<button type="button" class="turn-copy-btn user-prompt-edit-btn" data-edit-user-turn="${S.esc(turnIdKey)}" data-micro-tip="Edit &amp; resend" aria-label="Edit message and resend">${EDIT_TURN_SVG}</button>`
            : '';
          const uActsHtml = !uParts.isCompactCmd && uParts.cleanPromptText
            ? `<button type="button" class="turn-copy-btn user-prompt-copy-btn" data-copy-user-turn="${S.esc(turnIdKey)}" data-micro-tip="Copy prompt" aria-label="Copy prompt">${COPY_TURN_SVG}</button><button type="button" class="turn-copy-btn user-prompt-reuse-btn" data-reuse-user-turn="${S.esc(turnIdKey)}" data-micro-tip="Reuse in composer" aria-label="Reuse prompt in composer">${REUSE_TURN_SVG}</button>${uEditBtnHtml}`
            : '';
          // A steer is marked on its own line under the bubble, always shown: the foot below appears only on hover
          // where there is a mouse (B9), and a steered message must read as one at a glance.
          const uSteerHtml =
            m.kind === 'steer'
              ? '<div class="turn-steer-mark" data-micro-tip="Sent into the running turn">Steered</div>'
              : '';
          const uFootHtml = uTimeHtml || uActsHtml
            ? `<div class="turn-foot turn-foot-user tabular">${uTimeHtml}${uActsHtml}</div>`
            : '';
          const userHtml = `
            <div class="user-turn-row${uParts.isCompactCmd ? ' is-compact-cmd' : ''}" data-turn-anchor="${S.esc(turnIdKey)}" data-turn-merged-ids="${S.esc((m.mergedIds || []).join(' '))}">
              <div class="turn-bubble user${uParts.isCompactCmd ? ' is-compact-cmd' : ''}">
                ${uParts.innerHtml}
              </div>
              ${uSteerHtml}
              ${uFootHtml}
            </div>
          `;
          streamSpecs.push({ key: allocStreamKey('turn', turnIdKey), sig: userHtml, html: userHtml, stepSpecs: null });
          if (tnHtml) streamSpecs.push({ key: allocStreamKey('tn', turnIdKey), sig: tnHtml, html: tnHtml, stepSpecs: null });
          return;
        }

        const toolCalls = Array.isArray(m.toolCalls) ? m.toolCalls : [];
        const stepToolCalls = toolCalls.filter((t) => t && t.kind !== 'subagent');
        const subagentsHtml = renderInlineSubagentsHtml(
          toolCalls,
          sessionBgTasks,
          paneTid,
          provKey
        );
        const toolCount = Number(m.totalTurnTools || stepToolCalls.length);
        const activeKindFilter = stepKindFilterByTurnKey.get(turnIdKey) || 'all';
        let editTools = [];
        let readTools = [];
        let cmdTools = [];
        let browserTools = [];
        let stepSpecs = [];
        let toolCardsHtml = '';
        let summaryLabelHtml = '';
        let workCountsHtml = '';
        if (stepToolCalls.length > 0) {
          const stackData = buildAssistantStepsStackData(turnIdKey, stepToolCalls, savedOpenMap, activeKindFilter);
          editTools = stackData.editTools;
          readTools = stackData.readTools;
          cmdTools = stackData.cmdTools;
          browserTools = stackData.browserTools;
          stepSpecs = stackData.stepSpecs;
          toolCardsHtml = stackData.stackHtml;
          const changedFilesSet = new Set(
            editTools.map((t) => t.relPath || t.file || t.summary).filter(Boolean)
          );
          const filesChangedCount = changedFilesSet.size || editTools.length;
          const totalAdded = editTools.reduce((acc, t) => acc + Number(t.addedLines ?? t.added ?? 0), 0);
          const totalRemoved = editTools.reduce((acc, t) => acc + Number(t.removedLines ?? t.removed ?? 0), 0);
          const countsInput = {
            toolCount,
            // totalTurnTools counts every tool call, side agents included: compare it with the raw list.
            seenCount: toolCalls.length,
            readTools,
            cmdTools,
            browserTools,
            filesChangedCount,
            totalAdded,
            totalRemoved
          };
          summaryLabelHtml = buildAssistantToolsSummaryHtml({ m, ...countsInput });
          workCountsHtml = buildWorkCountsParts(countsInput).join(WORK_COUNTS_SEP);
        }
        const lastTool = stepToolCalls[stepToolCalls.length - 1];

        const artifacts = Array.isArray(m.artifacts) ? m.artifacts : [];
        const artifactsHtml = artifacts
          .map((art, aIdx) => {
            const artKey = `${turnIdKey}:art:${aIdx}`;
            const needsPlanFeedback = Boolean(
              art &&
                art.requestFeedback &&
                !art.feedbackResolved &&
                isLastTurn &&
                !isThreadActivelyWorking &&
                !resolvedPlanArtifactKeys.has(artKey)
            );
            const isArtOpen =
              savedOpenMap && savedOpenMap.has(artKey)
                ? savedOpenMap.get(artKey) === true
                : needsPlanFeedback;
            const feedbackBarHtml = needsPlanFeedback
              ? `<div class="vs-artifact-actions" data-artifact-actions-key="${S.esc(artKey)}"><button type="button" class="vs-art-btn is-primary" data-artifact-proceed="${S.esc(artKey)}" data-sess-id="${S.esc(paneTid || '')}" data-prov="${S.esc(provKey)}">${PLAN_PROCEED_SVG}<span>Proceed</span></button><button type="button" class="vs-art-btn" data-artifact-changes="${S.esc(artKey)}">${PLAN_REVISE_SVG}<span>Request Changes</span></button></div>`
              : '';
            return `
              <details class="vs-artifact-card${needsPlanFeedback ? ' is-needs-feedback' : ''}" data-chat-detail-key="${S.esc(artKey)}" data-rendered-open="${isArtOpen ? '1' : '0'}"${isArtOpen ? ' open' : ''}>
                <summary class="vs-artifact-summary">
                  <div class="vs-artifact-head">
                    <svg class="vs-artifact-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2H7a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 0 7 12H3.5A1.5 1.5 0 0 1 2 10.5v-7z"/>
                      <path d="M14 3.5A1.5 1.5 0 0 0 12.5 2H9a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 1 9 12h3.5a1.5 1.5 0 0 0 1.5-1.5v-7z"/>
                    </svg>
                    <span>${S.esc(art.title || 'Walkthrough')}</span>
                  </div>
                  ${art.summary ? `<div class="vs-artifact-desc">${formatTurnMarkdown(art.summary)}</div>` : ''}
                </summary>
                ${art.content ? `<div class="vs-artifact-body turn-text md-rich">${formatTurnMarkdown(art.content)}</div>` : ''}
                ${feedbackBarHtml}
              </details>
            `;
          })
          .join('');

        const assistantTsMs = parseTurnTimestampMs(m.createdAt);
        const timeLabel = assistantTsMs > 0 ? S.timeAgo(assistantTsMs) : '';
        const assistantTsAttr = assistantTsMs > 0 ? ` data-turn-ts="${assistantTsMs}"` : '';

        const turnQuestionsAlreadyServerAnswered =
          Array.isArray(m.questions) && m.questions.length > 0 && m.questions.some((q) => Boolean(q?.answered));
        const effectiveTurnApproval =
          isLastTurn && !turnQuestionsAlreadyServerAnswered ? matchingQuestionApproval : null;
        const resolvedTurnQs = resolveQuestionsForTurn(m, effectiveTurnApproval);
        const cleanedText = resolvedTurnQs.cleanedText;
        // The request the PC names for the last reply's questions while this device does not list it: answered here (its
        // copy stays as that request's locked card) or not on the list yet (not drawn until it is).
        const turnNamedReqUnlisted =
          isLastTurn && !effectiveTurnApproval && !turnQuestionsAlreadyServerAnswered ? turnNamedRequestId(m) : '';
        const turnNamedReqAnswered = Boolean(
          turnNamedReqUnlisted &&
            lookupAnsweredQuestionState({
              sessionId: paneTid,
              approvalId: turnNamedReqUnlisted,
              turnId: turnIdKey,
              questions: resolvedTurnQs.questions,
              isLastTurn
            })?.answered
        );
        // The PC's copy of a held request's question on the last reply, bound to none: not drawn at all, as each request
        // has its own card. A PC on an older build names no request, so two requests that ask exactly it bind neither
        // (red-team R2).
        const turnIsUnboundRequestCopy = Boolean(
          isLastTurn &&
            !effectiveTurnApproval &&
            !turnQuestionsAlreadyServerAnswered &&
            (turnNamedReqUnlisted ? !turnNamedReqAnswered : isTurnRequestCopy(m, sessionApprovals))
        );
        // The id the last reply's card goes under: its bound request's, or the named request it answered here.
        const turnCardAppId = isLastTurn ? String(effectiveTurnApproval?.approvalId || turnNamedReqUnlisted || '') : '';
        // A card bound to a request of its own draws that request's questions, never the reply's copy of them: what the
        // owner sees (and the command it would run) is what goes under that request's id.
        const turnQuestions = turnIsUnboundRequestCopy
          ? []
          : effectiveTurnApproval && approvalRequestId(effectiveTurnApproval)
            ? questionsForRequest(effectiveTurnApproval)
            : resolvedTurnQs.questions;
        const hasTurnQuestions = turnQuestions.length > 0;
        const turnAnsweredState = hasTurnQuestions
          ? lookupAnsweredQuestionState({
              sessionId: paneTid,
              approvalId: turnCardAppId,
              turnId: turnIdKey,
              questions: turnQuestions,
              isLastTurn
            })
          : null;
        if (isLastTurn && hasTurnQuestions && !turnAnsweredState?.answered) {
          questionRenderedInTurn = true;
          turnCardApproval = effectiveTurnApproval || null;
        }

        const isLiveStreamingTurn = Boolean(isLastTurn && m.isStreaming);
        const toolsKey = `${turnIdKey}:tools`;
        // The turn is live while its session works: the live status line is its last line and the step log above it
        // shows the latest steps (resolveTurnWorkLogState).
        const isLiveWorkTurn = Boolean(isLastTurn && isTurnWorkLive);
        const liveAct = deriveClientLiveActivity(m, stepToolCalls, threadDetail, isLiveWorkTurn);
        const turnWork = resolveTurnWorkLogState(Boolean(liveAct), savedOpenMap, toolsKey);

        let changeSetStripHtml = '';
        if (editTools.length > 0) {
          const changedMap = new Map();
          for (const et of editTools) {
            const fp = String(et.relPath || et.file || '').split('#')[0].trim();
            if (!fp) continue;
            const k = fp.replace(/\\/g, '/').toLowerCase();
            const prev = changedMap.get(k);
            changedMap.set(k, {
              target: fp,
              base: fp.split(/[\\/]/).pop() || fp,
              added: Number(prev?.added || 0) + Number(et.addedLines ?? et.added ?? 0),
              removed: Number(prev?.removed || 0) + Number(et.removedLines ?? et.removed ?? 0)
            });
          }
          const changedChips = Array.from(changedMap.values()).slice(0, 6);
          const isTurnActivelyWorking = Boolean(isLastTurn && isThreadActivelyWorking && lastTool);
          if (changedChips.length > 0) {
            changeSetStripHtml = `<div class="turn-changeset-strip" data-dp-key="turn-changeset">
                <div class="turn-cs-files"><span class="turn-cs-kicker">Changed</span>${changedChips
                  .map((cf) => {
                    const isDlv = Boolean(S.getDeliverableKindClient?.(cf.target));
                    const modeAttr = isDlv ? '' : ' data-preview-mode="diff"';
                    return `<button type="button" class="turn-cs-chip" data-preview-file="${S.esc(cf.target)}"${modeAttr}><span>${S.esc(cf.base)}</span>${cf.added > 0 ? `<span class="turn-cs-add tabular">+${cf.added}</span>` : ''}${cf.removed > 0 ? `<span class="turn-cs-del tabular">-${cf.removed}</span>` : ''}</button>`;
                  })
                  .join('')}</div>
                ${
                  isTurnActivelyWorking
                    ? `<span class="turn-cs-live"><span class="turn-cs-pulse"></span><span>${S.esc(lastTool.label || 'Running')} ${S.esc(lastTool.file || lastTool.summary || lastTool.command || '')}</span></span>`
                    : ''
                }
              </div>`;
          }
        }

        const toolsHtml = stepToolCalls.length
          ? `${changeSetStripHtml}<details class="${turnWork.cls}" data-dp-key="turn-tools" data-chat-detail-key="${S.esc(toolsKey)}" data-rendered-open="${turnWork.open ? '1' : '0'}"${turnWork.open ? ' open' : ''}><summary>${summaryLabelHtml}</summary>${toolCardsHtml}</details>`
          : '';

        const isLiveTraceExpanded = isLiveLineExpanded(savedOpenMap, turnIdKey, stepToolCalls.length > 0);
        const liveActivityHtml = liveAct
          ? renderLiveActivityBarHtml(liveAct, turnIdKey, isLiveTraceExpanded, workCountsHtml)
          : '';

        const streamThinkHtml = renderCompactedThoughtHtml({
          m,
          turnIdKey,
          isLastTurn,
          isActivelyWorking: isTurnWorkLive,
          cleanedText,
          hasTurnQuestions,
          savedOpenMap,
          isStreamingTurn: isLiveStreamingTurn,
          foldIntoLiveLine: Boolean(liveAct && stepToolCalls.length === 0 && liveAct.kind === 'thinking')
        });

        const turnGatePreviewPath = String(
          effectiveTurnApproval?.previewImagePath ||
            turnQuestions.find((q) => q?.previewImagePath)?.previewImagePath ||
            ''
        ).trim();
        const suppressDuplicateTurnPreview = Boolean(
          turnGatePreviewPath && cleanedText && textAlreadyEmbedsPreviewPath(cleanedText, turnGatePreviewPath)
        );
        const questionCardHtml = hasTurnQuestions
          ? renderInteractiveQuestionCardHtml({
              cardKey:
                isLastTurn && (effectiveTurnApproval || turnCardAppId)
                  ? `q-chat-${paneTid}-${turnCardAppId || 'active'}`
                  : `q-turn-${paneTid}-${turnIdKey}`,
              sessionId: paneTid,
              provider: provKey,
              approvalId: turnCardAppId || paneTid,
              turnId: turnIdKey,
              stepIndex: effectiveTurnApproval?.stepIndex ?? null,
              selector: (isLastTurn && effectiveTurnApproval?.selector) || '',
              previewImagePath: turnGatePreviewPath,
              suppressDuplicateTurnPreview,
              isLastTurn,
              hasFollowingTurn: !isLastTurn,
              docked: isLastTurn && isQuestionDockedFor(paneTid, turnQuestions, turnCardAppId),
              answeredState: turnAnsweredState,
              plainQuestionFallback:
                !effectiveTurnApproval && !turnCardAppId && (!Array.isArray(m.questions) || m.questions.length === 0),
              // Bound to a request only when the PC names it or that request asks these questions
              // (pickTurnQuestionRequest); a reply's own question names none, and waits while the session holds a request.
              fromRequest: Boolean(isLastTurn && (effectiveTurnApproval || turnCardAppId)),
              questions: turnQuestions
            })
          : '';

        // No "Live Stream" header: the live status line at the foot of the turn, the tab and the sidebar dot already say it.
        const liveFocusBanner = renderLiveFocusBannerHtml(
          isLiveStreamingTurn ? m.focusText : '',
          Boolean(isLiveStreamingTurn || (isLastTurn && isThreadActivelyWorking))
        );
        const liveFocusSlotHtml = isLiveStreamingTurn
          ? `<div class="turn-live-focus-slot" data-dp-key="turn-focus" data-stream-focus-slot="1" data-focus-sig="" ${liveFocusBanner ? '' : 'hidden'}>${liveFocusBanner}</div>`
          : '';
        const stepsCardHtml = isLiveStreamingTurn
          ? `<div class="vs-steps-slot" data-dp-key="turn-steps-slot" data-stream-steps-slot="1" data-steps-sig="" ${Array.isArray(m.stepsChecklist) && m.stepsChecklist.length ? '' : 'hidden'}>${renderStepsChecklistCardHtml(m.stepsChecklist, `stream-${paneTid || ''}`, true)}</div>`
          : renderStepsChecklistCardHtml(
              m.stepsChecklist,
              `${turnIdKey}:checklist`,
              Boolean(isLastTurn && isThreadActivelyWorking)
            );
        const formattedLiveTool = m.activeTool
          ? formatBrowserToolFallbackClient(String(m.activeTool), '').label
          : '';
        // The bare tool-name chip only shows when there is no live status line to name the step (the line says
        // "Reading direct-runner.js"; a chip saying "Read" above it repeated it).
        const liveToolHtml = isLiveStreamingTurn && !liveAct
          ? `<div class="live-tool-chip mono" data-dp-key="turn-live-tool" data-stream-tool-slot="1" ${formattedLiveTool ? '' : 'hidden'}>${formattedLiveTool ? `${S.esc(formattedLiveTool)}` : ''}</div>`
          : '';
        const streamTextHtml = isLiveStreamingTurn
          ? `<div class="turn-text md-rich" data-dp-key="turn-body" data-stream-text-body="1">${cleanedText ? formatTurnMarkdown(cleanedText) : ''}<span class="stream-cursor"></span></div>`
          : cleanedText
            ? `<div class="turn-text md-rich" data-dp-key="turn-body">${formatTurnMarkdown(cleanedText)}</div>`
            : '';
        // Grouping buttons: one per session the reply's "Recommended grouping" line asks for (finished replies only:
        // not while the session is still working on its last turn).
        const groupingBarHtml =
          !isLiveStreamingTurn && cleanedText && !(isLastTurn && isThreadActivelyWorking)
            ? renderGroupingBarHtml(cleanedText, turnIdKey, paneTid, provKey, actionMaps.groupingStarts)
            : '';
        const rawCopySource =
          m.finalReplyText && String(m.finalReplyText).trim()
            ? resolveQuestionsForTurn({ ...m, text: m.finalReplyText }, effectiveTurnApproval).cleanedText || cleanedText
            : cleanedText;
        const turnCopyPayload =
          cleanedText && !isLiveStreamingTurn
            ? unwrapSingleCodeCopyText(rawCopySource || cleanedText)
            : '';
        if (turnCopyPayload) {
          actionMaps.copyTurns.set(turnIdKey, turnCopyPayload);
        }
        const copyBtnHtml = turnCopyPayload
          ? `<button type="button" class="turn-copy-btn" data-copy-turn="${S.esc(turnIdKey)}" data-micro-tip="Copy response" aria-label="Copy response">${COPY_TURN_SVG}</button>`
          : '';
        const showTurnFoot = Boolean(!isLiveStreamingTurn && (timeLabel || turnCopyPayload) && !(liveAct && !cleanedText));

        const turnHtml = `
          <div class="turn-bubble assistant ${isLiveStreamingTurn ? 'is-streaming' : ''}${liveAct ? ' is-live-working' : ''}" data-turn-anchor="${S.esc(turnIdKey)}" data-turn-merged-ids="${S.esc((m.mergedIds || []).join(' '))}" ${isLiveStreamingTurn ? 'data-streaming-turn="1"' : ''}>
            ${liveFocusSlotHtml}
            ${stepsCardHtml}
            ${streamThinkHtml}
            ${liveToolHtml}
            ${streamTextHtml}
            ${groupingBarHtml}
            ${artifactsHtml}
            ${subagentsHtml}
            ${toolsHtml}
            ${liveActivityHtml}
            ${questionCardHtml}
            ${showTurnFoot ? `<div class="turn-foot turn-foot-assistant tabular" data-dp-key="turn-foot">${copyBtnHtml}${timeLabel ? `<span class="turn-foot-time"${assistantTsAttr}>${S.esc(timeLabel)}</span>` : ''}</div>` : ''}
          </div>
        `;
        const stepsSig = stepSpecs.map((s) => s.sig).join('\u0001');
        streamSpecs.push({
          key: allocStreamKey('turn', turnIdKey),
          canAdoptStream: Boolean(isLastTurn && !isLiveStreamingTurn),
          sig: `${turnHtml}\u0002${stepsSig}`,
          turnHtml,
          html: turnHtml,
          stepSpecs
        });
      });

      streamSpecs.push(...deliveryStatus(paneTid));
      streamSpecs.push(...buildSessionApprovalItems(questionRenderedInTurn));
      // A turn cut off mid-command (theo-hub row.cutOff): a notice under the last turn names the command and offers
      // Resume, so the session never reads as finished. Same mark and press as the sidebar pill (sidebar.js).
      const cutOffNoticeHtml =
        activeRow && !isThreadActivelyWorking && typeof S.renderCutOffNoticeHtml === 'function'
          ? S.renderCutOffNoticeHtml(activeRow)
          : '';
      if (cutOffNoticeHtml) {
        streamSpecs.push({ key: `cutoff:${paneTid}`, sig: cutOffNoticeHtml, html: cutOffNoticeHtml, stepSpecs: null });
      }
      const existingStreamKey = streamEl.querySelector(':scope > [data-streaming-turn="1"]')?.getAttribute('data-dp-key') || '';
      const adoptFromStreamKey =
        existingStreamKey && !usedStreamKeys.has(existingStreamKey) ? existingStreamKey : '';
      let adoptedStreamOnce = false;
      S.domPatch.patchKeyed(streamEl, streamSpecs, {
        key: (it) => it.key,
        html: (it) => it.html,
        afterBulkItem: (el, it) => {
          if (it.stepSpecs && it.stepSpecs.length) {
            patchStepsListEl(el.querySelector('.code-steps-list'), it.stepSpecs);
          }
          el.__turnHtml = it.turnHtml || it.html;
          el.__turnSig = it.sig;
        },
        alias: (it) => {
          if (!adoptedStreamOnce && adoptFromStreamKey && it.canAdoptStream) {
            adoptedStreamOnce = true;
            return adoptFromStreamKey;
          }
          return '';
        },
        create: (it) => {
          const el = S.domPatch.elementFromHtml(it.html);
          if (it.stepSpecs && it.stepSpecs.length) {
            patchStepsListEl(el.querySelector('.code-steps-list'), it.stepSpecs);
          }
          el.__turnHtml = it.turnHtml || it.html;
          el.__turnSig = it.sig;
          return el;
        },
        update: (el, it) => {
          if (el.__turnSig === it.sig) return el;
          let targetEl = el;
          if (el.__turnHtml !== (it.turnHtml || it.html)) {
            targetEl = S.domPatch.setOuterHtml(el, it.html);
            targetEl.__turnHtml = it.turnHtml || it.html;
          }
          if (it.stepSpecs) {
            patchStepsListEl(targetEl.querySelector('.code-steps-list'), it.stepSpecs);
          }
          targetEl.__turnSig = it.sig;
          return targetEl;
        }
      });
      hydrateChatInlineImages(streamEl, pane);
      if (isFocusedPane && activeUserTurnEdit && activeUserTurnEdit.threadId === paneTid) {
        const editTa = streamEl.querySelector('.user-edit-textarea');
        if (editTa) {
          editTa.style.height = 'auto';
          editTa.style.height = `${Math.min(240, Math.max(64, editTa.scrollHeight + 2))}px`;
          if (activeUserTurnEdit.shouldFocus) {
            activeUserTurnEdit.shouldFocus = false;
            try {
              editTa.focus({ preventScroll: true });
              const endPos = editTa.value.length;
              if (typeof editTa.setSelectionRange === 'function') {
                editTa.setSelectionRange(endPos, endPos);
              }
            } catch {}
            editTa.closest('.turn-bubble.user')?.scrollIntoView?.({ block: 'nearest' });
          }
        }
      }

      const isActiveSearchJumpHere = Boolean(
        isFocusedPane && activeChatSearchJump && activeChatSearchJump.sessionId === paneTid
      );
      if (isActiveSearchJumpHere) {
        applyActiveChatSearchHighlight();
      } else {
        if (isFocusedPane) {
          const navBar = S.$('chat-search-nav-bar');
          if (navBar) navBar.hidden = true;
        }
        const threadSwitched = paneTid !== paneState.lastRenderedThreadId;
        const initialHydration = paneState.lastRenderedMsgCount === 0 && messages.length > 0;
        if (forceScroll || threadSwitched || initialHydration || wasNearBottom) {
          paneState.hasUnseenOffscreenStream = false;
          streamEl.scrollTop = streamEl.scrollHeight;
        } else if (earlierScrollAnchor && restoreStreamScrollAnchor(streamEl, earlierScrollAnchor)) {
          // Earlier messages went in above: nothing new below, so no "Jump to latest".
        } else {
          streamEl.scrollTop = prevScrollTop;
          if (messages.length > paneState.lastRenderedMsgCount || isThreadActivelyWorking) {
            paneState.hasUnseenOffscreenStream = true;
          }
        }
      }
      paneState.lastRenderedThreadId = paneTid;
      paneState.lastRenderedMsgCount = messages.length;
      syncChatJumpToBottomUi(pane);
    }
  }

  function renderFileChipHtml(rawLabel, rawTargetHref = '') {
    // NUL marks the renderer's placeholders; a label decoded from %00 never carries one (Phase 4).
    const clean = String(rawLabel || '')
      .replace(/\x00/g, '')
      .trim()
      .replace(/^`+|`+$/g, '');
    const href = String(rawTargetHref || '').replace(/\x00/g, '').trim();
    if (/^conversation:\/\//i.test(href)) {
      const convId = href
        .replace(/^conversation:\/\/+/i, '')
        .replace(/[)\s]+$/g, '')
        .trim();
      return `<button type="button" class="md-file-chip is-clickable" data-open-conv="${S.esc(convId)}"><span class="md-chip-ico" aria-hidden="true">⇄</span><span>${S.esc(clean)}</span></button>`;
    }

    let ico = 'File';
    let icoCls = '';
    const extProbe = `${clean} ${href.split('?')[0]}`;
    if (/\.(md|markdown|mdx)(#|$|\s)/i.test(extProbe)) {
      ico = 'M↓';
      icoCls = ' md';
    } else if (/\.py(#|$|\s)/i.test(extProbe)) {
      ico = 'py';
      icoCls = ' py';
    } else if (/\.(ts|tsx)(#|$|\s)/i.test(extProbe)) {
      ico = 'TS';
      icoCls = ' ts';
    } else if (/\.(js|jsx|cjs|mjs)(#|$|\s)/i.test(extProbe)) {
      ico = 'JS';
      icoCls = ' js';
    } else if (/\.cs(#|$|\s)/i.test(extProbe)) {
      ico = 'C#';
      icoCls = ' cs';
    } else if (/\.(sh|ps1|bat|cmd)(#|$|\s)/i.test(extProbe)) {
      ico = '>_';
      icoCls = ' sh';
    } else if (/\.json(#|$|\s)/i.test(extProbe)) {
      ico = '{}';
      icoCls = ' json';
    } else if (/\.pdf(#|$|\s)/i.test(extProbe)) {
      ico = 'PDF';
      icoCls = ' pdf';
    } else if (/\.(pptx|ppsx|pptm)(#|$|\s)/i.test(extProbe)) {
      ico = 'PPT';
      icoCls = ' ppt';
    } else if (/\.(xlsx|xlsm|xls|xlsb|ods|csv|tsv)(#|$|\s)/i.test(extProbe)) {
      ico = 'XLS';
      icoCls = ' xls';
    } else if (/\.(docx?)(#|$|\s)/i.test(extProbe)) {
      ico = 'DOC';
      icoCls = ' doc';
    } else if (/\.(html?|xhtml)(#|$|\s)/i.test(extProbe)) {
      ico = 'HTML';
      icoCls = ' html';
    } else if (/\.svg(#|$|\s)/i.test(extProbe)) {
      ico = 'SVG';
      icoCls = ' css';
    } else if (/\.(png|jpe?g|gif|webp|bmp|ico|avif)(#|$|\s)/i.test(extProbe)) {
      ico = 'IMG';
      icoCls = ' css';
    } else if (/\.css(#|$|\s)/i.test(extProbe)) {
      ico = '<>';
      icoCls = ' css';
    }

    let previewTarget = '';
    if (/^file:\/\//i.test(href)) {
      const stripped = href.replace(/^file:\/\/\/?/i, '').replace(/[)\s]+$/g, '');
      try {
        previewTarget = decodeURIComponent(stripped);
      } catch {
        previewTarget = stripped;
      }
      // A decoded %00 must not become a placeholder mark inside the attribute (Phase 4).
      previewTarget = previewTarget.replace(/\x00/g, '');
    } else if (href) {
      previewTarget = href;
    } else if (
      /\.(md|markdown|mdx|py|js|jsx|ts|tsx|cjs|mjs|json|css|html?|xhtml|svg|ps1|sh|bat|cmd|cs|sql|yml|yaml|toml|xml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|png|jpe?g|gif|webp|bmp|ico|avif)(#L?\d+(?:-L?\d+)?|:\d+(?:-\d+)?|$)/i.test(
        clean
      )
    ) {
      previewTarget = clean;
    }

    if (previewTarget) {
      return `<span class="md-file-chip is-clickable" role="button" tabindex="0" data-preview-file="${S.esc(previewTarget)}"><span class="md-chip-ico${icoCls}">${ico}</span><span>${S.esc(clean)}</span></span>`;
    }
    return `<span class="md-file-chip"><span class="md-chip-ico${icoCls}">${ico}</span><span>${S.esc(clean)}</span></span>`;
  }

  // Decode Markdown destinations once. Tool paths and bare filenames are already literal.
  function localMarkdownPath(href) {
    if (!href.includes('%')) return href;
    try {
      const path = decodeURIComponent(href);
      // Never turn encoded controls, separators or a scheme into a different target.
      if (/[\x00-\x1f\x7f]/.test(path) || /%(?:2f|5c|3a|23)/i.test(href)) return href;
      return path;
    } catch {
      return href;
    }
  }

  function extractInlineImageBaseName(rawTarget = '') {
    const clean = String(rawTarget || '').replace(/[?#].*$/, '').trim();
    const parts = clean.split(/[\\/]/).filter(Boolean);
    const rawName = parts.pop() || clean || 'preview.png';
    try {
      return decodeURIComponent(rawName).replace(/\x00/g, '');
    } catch {
      return rawName;
    }
  }

  function renderInlineImageCardHtml(rawAlt, rawTarget, isBlock = true, sessionId = '') {
    const cleanAlt = String(rawAlt || '').trim();
    const targetUrl = String(rawTarget || '').trim();
    const baseName = extractInlineImageBaseName(targetUrl);
    const thumbId = S.computePreviewLookupKeyClient ? S.computePreviewLookupKeyClient(targetUrl) : '';
    const cachedUrl = thumbId && S.getCachedInlineImageUrl ? S.getCachedInlineImageUrl(thumbId) : '';
    const tag = isBlock ? 'figure' : 'span';
    const capTag = isBlock ? 'figcaption' : 'span';
    const cls = isBlock ? 'md-inline-img-card' : 'md-inline-img-card is-inline';
    const fallbackChip = renderFileChipHtml(cleanAlt || baseName, targetUrl);
    const capHtml = cleanAlt ? `<${capTag} class="md-inline-img-cap">${S.esc(cleanAlt)}</${capTag}>` : '';
    const ariaLabel = cleanAlt ? `View ${cleanAlt} full screen` : `View ${baseName} full screen`;
    const hydratedAttr = cachedUrl ? ' data-img-hydrated="1"' : '';
    const resolvedAttr = cachedUrl ? ` data-resolved-img-url="${S.esc(cachedUrl)}"` : '';
    const cleanSid = String(sessionId || '').trim();
    const sidAttr = cleanSid ? ` data-inline-img-session="${S.esc(cleanSid)}"` : '';
    const imgHtml = cachedUrl
      ? `<img class="md-inline-img" src="${S.esc(cachedUrl)}" alt="${S.esc(cleanAlt || baseName)}" decoding="async">`
      : `<img class="md-inline-img" alt="${S.esc(cleanAlt || baseName)}" decoding="async" hidden>`;
    const skelHtml = cachedUrl
      ? `<span class="md-inline-img-skeleton" data-inline-img-status="1" hidden>Loading preview…</span>`
      : `<span class="md-inline-img-skeleton" data-inline-img-status="1">Loading preview…</span>`;
    return `<${tag} class="${cls}" data-inline-img-src="${S.esc(targetUrl)}" data-inline-img-cap="${S.esc(cleanAlt)}"${sidAttr}${hydratedAttr}${resolvedAttr}><button type="button" class="md-inline-img-btn" data-zoom-inline-img="1" aria-label="${S.esc(ariaLabel)}">${imgHtml}${skelHtml}</button>${capHtml}<span class="md-inline-img-fallback" hidden>${fallbackChip}</span></${tag}>`;
  }

  const CODE_LANG_ALIASES = {
    py: 'python',
    ps1: 'powershell',
    pwsh: 'powershell',
    yml: 'yaml',
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    ts: 'typescript',
    sh: 'bash',
    shell: 'bash',
    zsh: 'bash',
    md: 'markdown'
  };

  function normalizeCodeFenceLang(rawInfo) {
    const tok = String(rawInfo || '')
      .trim()
      .split(/\s+/)[0]
      .replace(/[^a-zA-Z0-9+#._-]/g, '')
      .toLowerCase()
      .slice(0, 24);
    if (!tok) return '';
    return CODE_LANG_ALIASES[tok] || tok;
  }

  function stripMermaidQuotes(s) {
    const t = String(s || '').trim();
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
      return t.slice(1, -1).trim();
    }
    return t;
  }

  // Wraps a diagram label onto at most `maxLines` lines of about `maxChars` characters.
  // Mermaid `<br>` tags and newlines are hard breaks; a word longer than a line is split.
  // Only text that does not fit in the last line is dropped, and that line then ends in an ellipsis.
  function wrapMermaidLabel(text, maxChars, maxLines = 2) {
    const limit = Math.max(4, Math.floor(maxChars));
    const out = [];
    const paras = String(text || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .split('\n')
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    for (const para of paras) {
      let cur = '';
      for (const word of para.split(' ')) {
        for (let i = 0; i < word.length; i += limit) {
          const piece = word.slice(i, i + limit);
          if (!cur) cur = piece;
          else if (i === 0 && cur.length + 1 + piece.length <= limit) cur += ` ${piece}`;
          else {
            out.push(cur);
            cur = piece;
          }
        }
      }
      if (cur) out.push(cur);
    }
    if (out.length <= maxLines) return out;
    const kept = out.slice(0, maxLines);
    const last = kept[maxLines - 1];
    kept[maxLines - 1] = `${last.length >= limit ? last.slice(0, limit - 1).trimEnd() : last}…`;
    return kept;
  }

  // One <text> with a <tspan> per line; the block of lines is centred on `midBaseline`.
  function mermaidTextLinesSvg(lines, x, midBaseline, lineH, attrs) {
    const firstY = midBaseline - ((lines.length - 1) * lineH) / 2;
    const spans = lines.map((ln, i) => `<tspan x="${x}" y="${+(firstY + i * lineH).toFixed(1)}">${S.esc(ln)}</tspan>`).join('');
    return `<text ${attrs}>${spans}</text>`;
  }

  function parseMermaidNodeExpr(rawToken) {
    const raw = String(rawToken || '').trim();
    if (!raw) return null;
    let m;
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)\s*\(\(([\s\S]+?)\)\)$/))) return { id: m[1], label: stripMermaidQuotes(m[2]), shape: 'circle' };
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)\s*\(\[([\s\S]+?)\]\)$/))) return { id: m[1], label: stripMermaidQuotes(m[2]), shape: 'pill' };
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)\s*\[\[([\s\S]+?)\]\]$/))) return { id: m[1], label: stripMermaidQuotes(m[2]), shape: 'rect' };
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)\s*\[([\s\S]+?)\]$/))) return { id: m[1], label: stripMermaidQuotes(m[2]), shape: 'rect' };
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)\s*\(([\s\S]+?)\)$/))) return { id: m[1], label: stripMermaidQuotes(m[2]), shape: 'pill' };
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)\s*\{([\s\S]+?)\}$/))) return { id: m[1], label: stripMermaidQuotes(m[2]), shape: 'diamond' };
    if ((m = raw.match(/^([A-Za-z0-9_.-]+)$/))) return { id: m[1], label: m[1] === '[*]' ? '' : m[1], shape: 'rect' };
    if (raw === '[*]') return { id: '__star__', label: '', shape: 'circle' };
    return null;
  }

  function renderLayeredGraphSvg(nodesMap, edges, dir = 'TD', ariaLabel = 'Mermaid diagram') {
    const nodes = Array.from(nodesMap.values());
    if (!nodes.length) return null;
    const isHoriz = dir === 'LR' || dir === 'RL';
    const reversed = dir === 'BT' || dir === 'RL';
    const inDeg = new Map(nodes.map((n) => [n.id, 0]));
    const adj = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) {
      if (!adj.has(e.from) || !adj.has(e.to)) continue;
      adj.get(e.from).push(e.to);
      inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
    }
    const level = new Map(nodes.map((n) => [n.id, 0]));
    const queue = nodes.filter((n) => (inDeg.get(n.id) || 0) === 0).map((n) => n.id);
    if (!queue.length) queue.push(nodes[0].id);
    const visits = new Map();
    while (queue.length) {
      const cur = queue.shift();
      const curLvl = level.get(cur) || 0;
      for (const nxt of adj.get(cur) || []) {
        const vc = (visits.get(`${cur}->${nxt}`) || 0) + 1;
        if (vc > 2) continue;
        visits.set(`${cur}->${nxt}`, vc);
        if ((level.get(nxt) || 0) <= curLvl) {
          level.set(nxt, Math.min(12, curLvl + 1));
          queue.push(nxt);
        }
      }
    }
    const maxLvl = Math.max(0, ...level.values());
    const layers = new Map();
    for (const n of nodes) {
      const rawLvl = level.get(n.id) || 0;
      const lvl = reversed ? maxLvl - rawLvl : rawLvl;
      if (!layers.has(lvl)) layers.set(lvl, []);
      layers.get(lvl).push(n);
    }
    const padX = 24;
    const padY = 20;
    const boxH = 34;
    const colGap = 48;
    const rowGap = 24;
    const nodeLineH = 14;
    const coords = new Map();
    for (const n of nodes) {
      if (n.shape === 'circle' && !n.label) {
        n.lines = [];
        n.w = 24;
        n.h = 24;
        continue;
      }
      n.lines = wrapMermaidLabel(n.label, 26);
      const longest = Math.max(0, ...n.lines.map((ln) => ln.length));
      const extraH = Math.max(0, n.lines.length - 1) * nodeLineH;
      if (n.shape === 'diamond') {
        // A diamond narrows away from its middle, so a two-line label needs more room.
        n.w = Math.max(96, Math.min(240, longest * 7.2 + 48));
        n.h = boxH + extraH + (extraH ? 10 : 0);
      } else {
        n.w = Math.max(88, Math.min(212, longest * 7.2 + 24));
        n.h = boxH + extraH;
      }
    }
    for (const e of edges) e.lblLines = e.label ? wrapMermaidLabel(e.label, 24) : [];
    // A two-line edge label sits between two rows, so top-down rows then need a little more room.
    const rowLabelExtra = !isHoriz && edges.some((e) => e.lblLines.length > 1) ? 14 : 0;
    let maxW = 260;
    let maxH = 110;
    const sortedLvls = Array.from(layers.keys()).sort((a, b) => a - b);
    if (isHoriz) {
      let curX = padX;
      for (const l of sortedLvls) {
        const colNodes = layers.get(l);
        const colW = Math.max(...colNodes.map((n) => n.w));
        let curY = padY;
        for (const n of colNodes) {
          coords.set(n.id, { x: curX + (colW - n.w) / 2, y: curY, w: n.w, h: n.h, cx: curX + colW / 2, cy: curY + n.h / 2 });
          curY += n.h + rowGap;
          maxH = Math.max(maxH, curY + padY - rowGap);
        }
        curX += colW + colGap;
        maxW = Math.max(maxW, curX + padX - colGap);
      }
    } else {
      const layerWidths = sortedLvls.map((l) => {
        const rowNodes = layers.get(l);
        return rowNodes.reduce((acc, n) => acc + n.w, 0) + Math.max(0, rowNodes.length - 1) * colGap;
      });
      const contentW = Math.max(220, ...layerWidths);
      maxW = contentW + padX * 2;
      let curY = padY;
      for (const l of sortedLvls) {
        const rowNodes = layers.get(l);
        const rowW = rowNodes.reduce((acc, n) => acc + n.w, 0) + Math.max(0, rowNodes.length - 1) * colGap;
        const rowH = Math.max(boxH, ...rowNodes.map((n) => n.h));
        let curX = padX + Math.max(0, (contentW - rowW) / 2);
        for (const n of rowNodes) {
          const y = curY + (rowH - n.h) / 2;
          coords.set(n.id, { x: curX, y, w: n.w, h: n.h, cx: curX + n.w / 2, cy: y + n.h / 2 });
          curX += n.w + colGap;
        }
        curY += rowH + rowGap + 12 + rowLabelExtra;
        maxH = Math.max(maxH, curY + padY - rowGap - rowLabelExtra);
      }
    }
    const arrowId = `theo-mmd-arrow-${++mermaidRenderSeq}`;
    const defs = `<defs><marker id="${arrowId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 1 2 L 9 5 L 1 8 z" fill="var(--text-secondary)"/></marker></defs>`;
    const edgeParts = edges.map((e) => {
      const a = coords.get(e.from);
      const b = coords.get(e.to);
      if (!a || !b) return '';
      const x1 = isHoriz ? (b.cx >= a.cx ? a.x + a.w : a.x) : a.cx;
      const y1 = isHoriz ? a.cy : (b.cy >= a.cy ? a.y + a.h : a.y);
      const x2 = isHoriz ? (b.cx >= a.cx ? b.x : b.x + b.w) : b.cx;
      const y2 = isHoriz ? b.cy : (b.cy >= a.cy ? b.y : b.y + b.h);
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const d = isHoriz ? `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}` : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
      const dashAttr = e.dashed ? ' stroke-dasharray="4 3"' : '';
      const sw = e.thick ? '2.2' : '1.4';
      const markerAttr = e.noArrow ? '' : ` marker-end="url(#${arrowId})"`;
      let lblHtml = '';
      if (e.lblLines.length) {
        const lblLines = e.lblLines;
        const lw = Math.min(190, Math.max(0, ...lblLines.map((ln) => ln.length)) * 7.2 + 16);
        const lh = 18 + Math.max(0, lblLines.length - 1) * 13;
        lblHtml = `<rect x="${mx - lw / 2}" y="${my - lh / 2}" width="${lw}" height="${lh}" rx="4" fill="var(--bg-obsidian)" stroke="var(--border-subtle)" stroke-width="1"/>${mermaidTextLinesSvg(lblLines, mx, my + 3.5, 13, 'text-anchor="middle" fill="var(--text-secondary)" font-size="10.5"')}`;
      }
      return `<path d="${d}" fill="none" stroke="var(--text-secondary)" stroke-width="${sw}"${dashAttr}${markerAttr}/>${lblHtml}`;
    }).join('');
    const nodeParts = nodes.map((n) => {
      const c = coords.get(n.id);
      if (!c) return '';
      let shapeEl = '';
      if (n.shape === 'circle') {
        const r = Math.min(c.w, c.h) / 2;
        shapeEl = `<circle cx="${c.cx}" cy="${c.cy}" r="${r}" fill="${n.label ? 'var(--bg-ink)' : 'var(--steel)'}" stroke="var(--steel)" stroke-width="1.4"/>`;
      } else if (n.shape === 'diamond') {
        shapeEl = `<polygon points="${c.cx},${c.y} ${c.x + c.w},${c.cy} ${c.cx},${c.y + c.h} ${c.x},${c.cy}" fill="var(--bg-ink)" stroke="var(--amber)" stroke-width="1.3"/>`;
      } else {
        const rx = n.shape === 'pill' ? '17' : '6';
        shapeEl = `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${rx}" fill="var(--bg-ink)" stroke="var(--border-subtle)" stroke-width="1.3"/>`;
      }
      const txtEl = n.lines.length ? mermaidTextLinesSvg(n.lines, c.cx, c.cy + 4, nodeLineH, 'text-anchor="middle" fill="var(--text-heading)" font-size="11.5" font-weight="500"') : '';
      return `${shapeEl}${txtEl}`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(maxW)} ${Math.ceil(maxH)}" width="${Math.ceil(maxW)}" height="${Math.ceil(maxH)}" role="img" aria-label="${S.esc(ariaLabel)}">${defs}${edgeParts}${nodeParts}</svg>`;
  }

  function renderMermaidSequenceSvg(lines) {
    const participants = [];
    const partMap = new Map();
    const ensurePart = (id, label = '') => {
      const cleanId = String(id || '').trim();
      if (!cleanId) return null;
      if (!partMap.has(cleanId)) {
        const obj = { id: cleanId, label: stripMermaidQuotes(label || cleanId) };
        partMap.set(cleanId, obj);
        participants.push(obj);
      } else if (label) {
        partMap.get(cleanId).label = stripMermaidQuotes(label);
      }
      return partMap.get(cleanId);
    };
    const msgs = [];
    for (const line of lines.slice(1)) {
      if (line.length > 2000) continue;
      let m;
      if ((m = line.match(/^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/i))) {
        ensurePart(m[1], m[2] || m[1]);
        continue;
      }
      // The sender name is matched lazily so the first hyphen of an arrow is never read as part of
      // the name: `Hub-->>Vault` is Hub with a dashed arrow, not a participant called "Hub-".
      // Arrows: ->> -->> (arrowhead), -> --> (no head), -x --x (cross), -) --) (async, open head),
      // each optionally followed by + or - (activation), which is accepted and not drawn.
      if ((m = line.match(/^([A-Za-z0-9_.-]+?)\s*(--?>>|--?>|--?x|--?\))\s*[+-]?\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/))) {
        ensurePart(m[1]);
        ensurePart(m[3]);
        msgs.push({ from: m[1], arrow: m[2], to: m[3], text: m[4].trim() });
      }
    }
    if (!participants.length || !msgs.length) return null;
    const colW = 148;
    const padX = 24;
    const topY = 16;
    const rowH = 36;
    const lineH = 13;
    const msgCharPx = 6.2;
    for (const p of participants) p.lines = wrapMermaidLabel(p.label, 17);
    const boxH = 30 + (Math.max(1, ...participants.map((p) => p.lines.length)) - 1) * lineH;
    const baseX = new Map(participants.map((p, idx) => [p.id, padX + 60 + idx * colW]));
    let y = topY + boxH + 22 - rowH;
    let textBottom = 0;
    let minLeft = Infinity;
    let maxRight = 0;
    const placed = msgs.map((m) => {
      const x1 = baseX.get(m.from);
      const x2 = baseX.get(m.to);
      const self = x1 === x2;
      // A line may run past the two lifelines, as the old single line did (34 characters,
      // about 210px over a 148px gap); wider spans get longer lines. Text that would still
      // need a third line gets longer lines (up to 64 characters) instead of being cut.
      const lineChars = self ? 26 : Math.max(34, Math.floor(Math.abs(x2 - x1) / 6.4));
      let textLines = wrapMermaidLabel(m.text, lineChars, 3);
      if (textLines.length > 2) textLines = wrapMermaidLabel(m.text, Math.max(lineChars, Math.min(64, Math.ceil(m.text.length / 2) + 8)));
      const extra = Math.max(0, textLines.length - 1) * lineH;
      y += rowH + extra;
      const textW = Math.max(0, ...textLines.map((ln) => ln.length)) * msgCharPx;
      const left = self ? x1 : (x1 + x2) / 2 - textW / 2;
      const right = self ? x1 + 36 + textW : (x1 + x2) / 2 + textW / 2;
      minLeft = Math.min(minLeft, left);
      maxRight = Math.max(maxRight, right);
      if (self) textBottom = Math.max(textBottom, y + 5 + extra / 2);
      return { ...m, x1, x2, self, y, textLines, extra };
    });
    // Shift everything right when a long first message would start left of the margin.
    const shiftX = Math.max(0, Math.ceil(padX - minLeft));
    const xByPart = new Map(Array.from(baseX, ([id, x]) => [id, x + shiftX]));
    for (const m of placed) {
      m.x1 += shiftX;
      m.x2 += shiftX;
    }
    const w = Math.max(300, padX * 2 + (participants.length - 1) * colW + 120 + shiftX, Math.ceil(maxRight + shiftX + padX));
    const totalH = Math.ceil(Math.max(y + 48, textBottom + 26));
    const seqN = ++mermaidRenderSeq;
    const seqArrowId = `theo-seq-arrow-${seqN}`;
    const seqOpenId = `theo-seq-open-${seqN}`;
    const seqCrossId = `theo-seq-cross-${seqN}`;
    const defs = `<defs><marker id="${seqArrowId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 1 2 L 9 5 L 1 8 z" fill="var(--steel)"/></marker><marker id="${seqOpenId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 1.5 1.5 L 8.5 5 L 1.5 8.5" fill="none" stroke="var(--steel)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker><marker id="${seqCrossId}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 3 1.5 L 10 8.5 M 10 1.5 L 3 8.5" fill="none" stroke="var(--steel)" stroke-width="1.6" stroke-linecap="round"/></marker></defs>`;
    const lifeHtml = participants.map((p) => {
      const cx = xByPart.get(p.id);
      const label = mermaidTextLinesSvg(p.lines, cx, topY + boxH / 2 + 4, lineH, 'text-anchor="middle" fill="var(--text-heading)" font-size="11.5" font-weight="600"');
      return `<line x1="${cx}" y1="${topY + boxH}" x2="${cx}" y2="${totalH - 14}" stroke="var(--border-subtle)" stroke-dasharray="4 3" stroke-width="1.2"/><rect x="${cx - 66}" y="${topY}" width="132" height="${boxH}" rx="6" fill="var(--bg-ink)" stroke="var(--border-subtle)" stroke-width="1.3"/>${label}`;
    }).join('');
    const msgHtml = placed.map((m) => {
      const head = m.arrow.slice(-1);
      const markerId = head === ')' ? seqOpenId : head === 'x' ? seqCrossId : m.arrow.endsWith('>>') ? seqArrowId : '';
      const markerAttr = markerId ? ` marker-end="url(#${markerId})"` : '';
      const dashed = m.arrow.startsWith('--') ? ' stroke-dasharray="4 3"' : '';
      if (m.self) {
        const text = m.textLines.length ? mermaidTextLinesSvg(m.textLines, m.x1 + 36, m.y + 5, lineH, 'fill="var(--text-primary)" font-size="11"') : '';
        return `<path d="M ${m.x1} ${m.y - 6} h 32 v 16 h -32" fill="none" stroke="var(--steel)" stroke-width="1.4"${dashed}${markerAttr}/>${text}`;
      }
      const midX = (m.x1 + m.x2) / 2;
      const text = m.textLines.length ? mermaidTextLinesSvg(m.textLines, midX, m.y - 6 - m.extra / 2, lineH, 'text-anchor="middle" fill="var(--text-primary)" font-size="11"') : '';
      return `<line x1="${m.x1}" y1="${m.y}" x2="${m.x2}" y2="${m.y}" stroke="var(--steel)" stroke-width="1.4"${dashed}${markerAttr}/>${text}`;
    }).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${totalH}" width="${w}" height="${totalH}" role="img" aria-label="Sequence diagram">${defs}${lifeHtml}${msgHtml}</svg>`;
  }

  function renderMermaidXyChartSvg(lines) {
    let title = '';
    let xCats = [];
    let barVals = [];
    let lineVals = [];
    for (const line of lines.slice(1)) {
      let m;
      if ((m = line.match(/^title\s+(.+)$/i))) title = stripMermaidQuotes(m[1]);
      else if ((m = line.match(/^x-axis(?:\s+"[^"]*")?\s*\[([^\]]+)\]/i))) {
        xCats = m[1].split(',').map((s) => stripMermaidQuotes(s));
      } else if ((m = line.match(/^bar\s*\[([^\]]+)\]/i))) {
        barVals = m[1].split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n));
      } else if ((m = line.match(/^line\s*\[([^\]]+)\]/i))) {
        lineVals = m[1].split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n));
      }
    }
    const allNums = [...barVals, ...lineVals];
    if (!allNums.length) return null;
    const count = Math.max(xCats.length, barVals.length, lineVals.length, 1);
    const maxVal = Math.max(0, ...allNums);
    const minVal = Math.min(0, ...allNums);
    const span = Math.max(1, maxVal - minVal);
    const w = 540;
    const h = 210;
    const padL = 44;
    const padR = 20;
    const padT = title ? 32 : 18;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const zeroY = padT + (maxVal / span) * plotH;
    const yForVal = (val) => padT + ((maxVal - val) / span) * plotH;
    const slotW = plotW / count;
    const barsHtml = barVals.map((val, i) => {
      const targetY = yForVal(val);
      const bh = Math.max(2, Math.abs(targetY - zeroY));
      const bw = Math.min(34, slotW * 0.54);
      const bx = padL + i * slotW + (slotW - bw) / 2;
      const by = val >= 0 ? Math.min(zeroY - bh, targetY) : zeroY;
      const lblY = val >= 0 ? Math.max(12, by - 4) : Math.min(padT + plotH + 11, by + bh + 11);
      return `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="3" fill="var(--steel)" fill-opacity="0.78"/><text x="${bx + bw / 2}" y="${lblY}" text-anchor="middle" fill="var(--text-secondary)" font-size="10">${val}</text>`;
    }).join('');
    let lineHtml = '';
    if (lineVals.length) {
      const pts = lineVals.map((val, i) => `${padL + i * slotW + slotW / 2},${yForVal(val)}`);
      lineHtml = `<polyline fill="none" stroke="var(--amber)" stroke-width="2" points="${pts.join(' ')}"/>` +
        lineVals.map((val, i) => `<circle cx="${padL + i * slotW + slotW / 2}" cy="${yForVal(val)}" r="3.5" fill="var(--amber)"/>`).join('');
    }
    const xLbls = Array.from({ length: count }, (_, i) => {
      const lx = padL + i * slotW + slotW / 2;
      const lbl = xCats[i] || String(i + 1);
      return `<text x="${lx}" y="${h - 12}" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5">${S.esc(lbl.slice(0, 12))}</text>`;
    }).join('');
    const titleEl = title ? `<text x="${w / 2}" y="18" text-anchor="middle" fill="var(--text-heading)" font-size="12" font-weight="600">${S.esc(title)}</text>` : '';
    const axes = `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--border-subtle)" stroke-width="1.2"/><line x1="${padL}" y1="${zeroY}" x2="${w - padR}" y2="${zeroY}" stroke="var(--border-subtle)" stroke-width="1.2"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="XY Chart">${titleEl}${axes}${barsHtml}${lineHtml}${xLbls}</svg>`;
  }

  function renderMermaidDiagramSvg(code) {
    const rawLines = String(code || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('%%'));
    if (!rawLines.length) return null;
    const head = rawLines[0].toLowerCase();
    if (head.startsWith('sequencediagram')) return renderMermaidSequenceSvg(rawLines);
    if (head.startsWith('xychart')) return renderMermaidXyChartSvg(rawLines);
    if (/^(flowchart|graph|statediagram(?:-v2)?)\b/.test(head)) {
      const dirMatch = head.match(/\b(td|tb|lr|rl|bt)\b/i);
      const dir = dirMatch ? dirMatch[1].toUpperCase() : 'TD';
      const nodesMap = new Map();
      const edges = [];
      const upsertNode = (spec) => {
        if (!spec || !spec.id) return null;
        if (!nodesMap.has(spec.id)) {
          nodesMap.set(spec.id, { ...spec });
        } else {
          const cur = nodesMap.get(spec.id);
          if (spec.label && spec.label !== spec.id && cur.label === cur.id) cur.label = spec.label;
          if (spec.shape !== 'rect' && cur.shape === 'rect') cur.shape = spec.shape;
        }
        return nodesMap.get(spec.id);
      };
      for (const rawLine of rawLines.slice(1)) {
        const line = rawLine.replace(/;+$/, '').trim();
        if (!line || /^(?:subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(line)) continue;
        const seqStateMatch = line.match(/^(\[\*\]|[A-Za-z0-9_.-]+)\s*:\s*(.+)$/);
        if (head.startsWith('statediagram') && seqStateMatch && !line.includes('-->')) {
          upsertNode({ id: seqStateMatch[1] === '[*]' ? '__star__' : seqStateMatch[1], label: stripMermaidQuotes(seqStateMatch[2]), shape: 'rect' });
          continue;
        }
        const edgeRx = /\s*(?:-->\|([^|]+)\||-\.->\|([^|]+)\||==>\|([^|]+)\||--\s+([^->\n]+?)\s+-->|-->|-\.->|==>|---)\s*/;
        if (edgeRx.test(line)) {
          const parts = line.split(/\s*(?:-->\|[^|]+\||-\.->\|[^|]+\||==>\|[^|]+\||--\s+[^->\n]+?\s+-->|-->|-\.->|==>|---)\s*/);
          const ops = line.match(/-->\|[^|]+\||-\.->\|[^|]+\||==>\|[^|]+\||--\s+[^->\n]+?\s+-->|-->|-\.->|==>|---/g) || [];
          for (let i = 0; i < ops.length && i + 1 < parts.length; i++) {
            const fromSpec = parseMermaidNodeExpr(parts[i]);
            let rightRaw = parts[i + 1];
            let stateLbl = '';
            if (head.startsWith('statediagram') && rightRaw.includes(':')) {
              const colonIdx = rightRaw.indexOf(':');
              stateLbl = rightRaw.slice(colonIdx + 1).trim();
              rightRaw = rightRaw.slice(0, colonIdx).trim();
            }
            const toSpec = parseMermaidNodeExpr(rightRaw);
            if (!fromSpec || !toSpec) continue;
            const fromId = fromSpec.id === '__star__' ? '__start__' : fromSpec.id;
            const toId = toSpec.id === '__star__' ? '__end__' : toSpec.id;
            upsertNode({ ...fromSpec, id: fromId });
            upsertNode({ ...toSpec, id: toId });
            const op = ops[i];
            const pipeM = op.match(/\|([^|]+)\|/) || op.match(/^--\s+(.+?)\s+-->$/);
            edges.push({
              from: fromId,
              to: toId,
              label: (pipeM ? pipeM[1].trim() : '') || stateLbl,
              dashed: op.includes('-.'),
              thick: op.includes('=='),
              noArrow: op === '---'
            });
          }
          continue;
        }
        const lone = parseMermaidNodeExpr(line);
        if (lone) upsertNode(lone);
      }
      return nodesMap.size ? renderLayeredGraphSvg(nodesMap, edges, dir, head.startsWith('statediagram') ? 'State diagram' : 'Flowchart') : null;
    }
    return null;
  }

  function renderLatexToHtml(rawExpr) {
    let s = S.esc(String(rawExpr || '').trim());
    const symMap = [
      [/\\alpha\b/g, 'α'], [/\\beta\b/g, 'β'], [/\\gamma\b/g, 'γ'], [/\\delta\b/g, 'δ'],
      [/\\epsilon\b/g, 'ε'], [/\\theta\b/g, 'θ'], [/\\lambda\b/g, 'λ'], [/\\mu\b/g, 'μ'],
      [/\\pi\b/g, 'π'], [/\\sigma\b/g, 'σ'], [/\\phi\b/g, 'φ'], [/\\omega\b/g, 'ω'],
      [/\\Delta\b/g, 'Δ'], [/\\Sigma\b/g, 'Σ'], [/\\Omega\b/g, 'Ω'],
      [/\\sum\b/g, '∑'], [/\\prod\b/g, '∏'], [/\\int\b/g, '∫'], [/\\infty\b/g, '∞'],
      [/\\pm\b/g, '±'], [/\\times\b/g, '×'], [/\\cdot\b/g, '·'], [/\\div\b/g, '÷'],
      [/\\leq?\b/g, '≤'], [/\\geq?\b/g, '≥'], [/\\neq\b/g, '≠'], [/\\approx\b/g, '≈'],
      [/\\in\b/g, '∈'], [/\\notin\b/g, '∉'], [/\\subset\b/g, '⊂'],
      [/\\Rightarrow\b/g, '⇒'], [/\\rightarrow\b|\\to\b/g, '→'], [/\\leftarrow\b/g, '←']
    ];
    for (const [rx, rep] of symMap) s = s.replace(rx, rep);
    for (let pass = 0; pass < 3; pass++) {
      s = s.replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '<span class="md-math-rm">$1</span>');
      s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '<span class="md-frac"><span class="md-frac-num">$1</span><span class="md-frac-den">$2</span></span>');
      s = s.replace(/\\sqrt\{([^{}]*)\}/g, '<span class="md-sqrt">√<span class="md-sqrt-body">$1</span></span>');
    }
    s = s.replace(/\^\{([^{}]*)\}/g, '<sup>$1</sup>').replace(/\^([A-Za-z0-9])/g, '<sup>$1</sup>');
    s = s.replace(/\_\{([^{}]*)\}/g, '<sub>$1</sub>').replace(/\_([A-Za-z0-9])/g, '<sub>$1</sub>');
    s = s.replace(/\\([,;:])/g, ' ');
    return s;
  }

  // `opts.open`: the fence is still being written (a live reply's last block); it stays plain until it closes.
  function renderCodeBlockHtml(rawInfo, rawCode, opts = {}) {
    const cleanLang = normalizeCodeFenceLang(rawInfo);
    const trimmedCode = String(rawCode || '').replace(/\n$/, '');
    const codeKey = `${S.prefs?.selectedThreadId || 'doc'}:${cleanLang}:${trimmedCode.slice(0, 48)}`;
    if (cleanLang === 'mermaid') {
      const mmdSvg = renderMermaidDiagramSvg(trimmedCode);
      if (mmdSvg) {
        const showSource = typeof mermaidSourceViewKeys !== 'undefined' && mermaidSourceViewKeys.has(codeKey);
        return `<div class="md-code-block md-mermaid-block${showSource ? ' is-source' : ''}" data-code-lang="mermaid" data-code-key="${S.esc(codeKey)}"><div class="md-code-head"><span class="code-lang-lbl mono">mermaid</span><div class="md-code-actions"><button type="button" class="md-mermaid-mode-btn${!showSource ? ' active' : ''}" data-mermaid-view="diagram" aria-pressed="${!showSource ? 'true' : 'false'}">Diagram</button><button type="button" class="md-mermaid-mode-btn${showSource ? ' active' : ''}" data-mermaid-view="source" aria-pressed="${showSource ? 'true' : 'false'}">Source</button><button type="button" class="md-mermaid-expand-btn" data-expand-mermaid-btn="1" data-micro-tip="Expand diagram" aria-label="Expand diagram">${EXPAND_MERMAID_SVG}</button><button type="button" class="code-copy-btn" data-copy-code-block="1" data-micro-tip="Copy code" aria-label="Copy code">${COPY_TURN_SVG}</button></div></div><div class="md-mermaid-stage" data-expand-mermaid="1" role="button" tabindex="0" aria-label="Expand diagram">${mmdSvg}</div><pre><code>${S.esc(trimmedCode)}</code></pre></div>`;
      }
    }
    const isWrapped = typeof wrappedCodeBlockKeys !== 'undefined' && wrappedCodeBlockKeys.has(codeKey);
    // Syntax colours (js/highlight.js): a block coloured before comes back coloured at once; a new one is drawn plain
    // and coloured in idle time (code[data-hl]); blocks over the line limit and unknown languages stay plain.
    const hl =
      S.highlight && typeof S.highlight.renderCode === 'function'
        ? S.highlight.renderCode(cleanLang, trimmedCode, { open: Boolean(opts && opts.open) })
        : { html: S.esc(trimmedCode), family: '', pending: false };
    const codeAttrs = hl.pending
      ? ` data-hl="${S.esc(hl.family)}"`
      : hl.family
        ? ` class="is-hl" data-hl-fam="${S.esc(hl.family)}"`
        : '';
    return `<div class="md-code-block${isWrapped ? ' is-wrapped' : ''}" data-code-lang="${S.esc(cleanLang)}" data-code-key="${S.esc(codeKey)}"><div class="md-code-head"><span class="code-lang-lbl mono">${S.esc(cleanLang)}</span><div class="md-code-actions"><button type="button" class="code-wrap-btn${isWrapped ? ' active' : ''}" data-wrap-code-block="1" aria-pressed="${isWrapped ? 'true' : 'false'}" data-micro-tip="Toggle word wrap" aria-label="Toggle word wrap">${WRAP_CODE_SVG}<span>Wrap</span></button><button type="button" class="code-copy-btn" data-copy-code-block="1" data-micro-tip="Copy code" aria-label="Copy code">${COPY_TURN_SVG}</button></div></div><pre><code${codeAttrs}>${hl.html}</code></pre></div>`;
  }

  // Both renderers have already lifted out fences and explicit conversation links.
  // Only an entire inline code span or a standalone ID can become a mention.
  function linkSessionReferences(src, pushChip) {
    const rows = S.appState?.rows;
    if (!rows?.length || !/[a-f0-9]{8}-[a-f0-9]{4}-/i.test(src)) return src;
    return src.replace(
      /\[[^[\]\n]*\]\([^\s)[]+\)|`([^`\n]+)`|(^|[\s("'“‘])@?([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?=$|[\s,;:!?)"'”’]|\.(?!\w))/gi,
      (full, code, prefix, bare) => {
        const id = (code || bare || '').toLowerCase();
        if (id.length !== 36) return full;
        const row = rows.find(r => r?.id === id);
        if (!row) return full;
        const title = String(row.title || '').replace(/\s+/g, ' ').trim().slice(0, 64) || 'Session';
        return (prefix || '') + pushChip(`@${title}`, `conversation://${row.id}`);
      }
    );
  }

  // One markdown path for every surface that shows model text (Upgrade Plan Phase 4): the transcript and thinking,
  // the Inbox, approvals, plan artifacts and question cards, and (through formatMarkdownExcerpt) hover cards and the
  // Home / Inbox lists. Blocks: headings H1..H6 (H5 and H6 drawn as H4), rules, block quotes, nested ordered, bullet
  // and task lists with continuation lines, GFM tables with column alignment, fenced code (coloured by
  // js/highlight.js) and display math. Inline: code, bold, italic and bold-italic (* and _), strikethrough, links,
  // backslash escapes, file chips and math. Every pattern stays linear on transcript text: no nested quantifiers,
  // emphasis bodies are character classes that stop at their own delimiter, and the table, rule, heading and list
  // checks are done by hand.
  // Placeholders carry no "_", "*" or "~" so emphasis can never match inside one.
  function formatTurnMarkdown(rawText, opts = {}) {
    if (!rawText) return '';
    const isInlineMode = Boolean(opts && opts.inline);
    // NUL never reaches the page as text (the HTML parser drops it), and here it marks placeholders: text cannot
    // forge one, and a code block's text matches the colour cache's key.
    let src = String(rawText)
      .replace(/\x00/g, '')
      .replace(/\r\n/g, '\n')
      .replace(/<truncated\s+\d+\s+bytes>/gi, '…');

    // A fence indented under a list item keeps the item's indentation on its placeholder line (so the block stays
    // inside the item) and its code lines lose that indentation.
    const fenceIndentAt = (whole, offset) => {
      let k = offset - 1;
      let width = 0;
      while (k >= 0 && (whole[k] === ' ' || whole[k] === '\t')) {
        width += whole[k] === '\t' ? 4 : 1;
        k--;
      }
      return k < 0 || whole[k] === '\n' ? Math.min(width, 40) : 0;
    };
    const dedentCode = (code, width) =>
      width
        ? code
            .split('\n')
            .map((ln) => {
              let k = 0;
              while (k < width && k < ln.length && ln[k] === ' ') k++;
              return ln.slice(k);
            })
            .join('\n')
        : code;
    const codeBlocks = [];
    if (!isInlineMode) {
      src = src.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, langInfo, code, offset, whole) => {
        const width = fenceIndentAt(whole, offset);
        const idx = codeBlocks.length;
        codeBlocks.push(renderCodeBlockHtml(langInfo, dedentCode(code, width)));
        return `\n${' '.repeat(width)}\x00CODEBLOCK${idx}\x00\n`;
      });
      src = src.replace(/(^|\n)([ \t]{0,12})```([^\n`]*)\n([\s\S]+)$/, (_, lead, indent, langInfo, code) => {
        const width = indent.length;
        const idx = codeBlocks.length;
        codeBlocks.push(renderCodeBlockHtml(langInfo, dedentCode(code, width), { open: true }));
        return `${lead}\n${' '.repeat(width)}\x00CODEBLOCK${idx}\x00\n`;
      });
    }

    const inlineImages = [];
    if (!isInlineMode) {
      // The alt text and the target each stop at the next bracket, so a failed attempt never rescans the line (a run
      // of "![" was quadratic); whether the target is a local image file is checked on the one candidate. Neither holds
      // a lone backtick (the alt text may hold whole code spans, the target none): an image left as it is (remote
      // target) must not swallow half of a code span, or the other half pairs with a later backtick around this pass's
      // placeholders. The two alt branches start on different characters, so the scan stays linear.
      const LOCAL_IMAGE_TARGET_RE = /^(?:file:\/\/\/?|[A-Za-z]:[\\/])[^?#]*\.(?:png|jpe?g|webp|gif)(?:[?#].*)?$/i;
      src = src.replace(
        /(`[^`\n]+`)|!\[((?:[^[\]\n`]|`[^`[\]\n]+`)*)\]\(([^\s)[`]+)\)/g,
        (full, backtickSpan, alt, targetUrl) => {
          if (backtickSpan) return backtickSpan;
          if (!LOCAL_IMAGE_TARGET_RE.test(targetUrl)) return full;
          const idx = inlineImages.length;
          inlineImages.push({ alt, targetUrl });
          return `\x00INLINEIMG${idx}\x00`;
        }
      );
    }

    const chips = [];
    const pushChip = (label, targetHref = '') => {
      const idx = chips.length;
      chips.push(renderFileChipHtml(label, targetHref));
      return `\x00CHIP${idx}\x00`;
    };

    if (!isInlineMode) {
      // Convert [label](file:///...) or [`label`](file:///...) or [label](conversation://...) (even if truncated mid-URL) into VS Code file chips, while skipping backtick spans.
      // A label stops at the next bracket of either kind and a target at the next "[", so a run of "[" or of
      // "[a](x" is scanned once (linear time).
      src = src.replace(
        /(`[^`\n]+`)|\[`?([^`[\]\n\x00]+)`?\]\(((?:file|conversation):\/\/[^)\s[\x00]*)\)?/gi,
        (full, backtickSpan, label, targetUrl) => (backtickSpan ? backtickSpan : pushChip(label, targetUrl))
      );
      // Convert relative local file markdown links (e.g. [showcase.html](bhfirms/memory/.../showcase.html)) into clickable file chips, skipping image syntax ![alt](...)
      src = src.replace(
        /(`[^`\n]+`)|(^|[^!])\[`?([^`[\]\n\x00]+)`?\]\(((?!(?:https?|mailto|tel|javascript|data|blob|file|conversation):|\/\/|#)[^)\s[\x00]+\.(?:html?|xhtml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|md|markdown|mdx|py|js|jsx|ts|tsx|cjs|mjs|json|css|svg|ps1|sh|bat|cmd|cs|sql|yml|yaml|toml|xml|png|jpe?g|gif|webp|bmp|ico|avif)(?:#L?\d+(?:-L?\d+)?|:\d+(?:-\d+)?)?)\)/gi,
        (full, backtickSpan, prefix, label, targetUrl) => (backtickSpan ? backtickSpan : `${prefix}${pushChip(label, localMarkdownPath(targetUrl))}`)
      );
      // Convert any bare file:/// URLs into compact basename chips, while skipping backtick spans
      src = src.replace(/(`[^`\n]+`)|(^|[\s(])file:\/\/\/([^\s)\x00]+)/gi, (full, backtickSpan, prefix, rawPath) => {
        if (backtickSpan) return backtickSpan;
        let base = rawPath;
        try {
          base = decodeURIComponent(rawPath).split(/[\\/]/).pop() || rawPath;
        } catch {
          base = rawPath.split(/[\\/]/).pop() || rawPath;
        }
        return `${prefix}${pushChip(base, `file:///${rawPath}`)}`;
      });
    }

    if (!isInlineMode) src = linkSessionReferences(src, pushChip);
    const inlineCodes = [];
    src = src.replace(/`([^`\n]+)`/g, (_, code) => {
      const trimmedCode = String(code || '').trim();
      if (
        !isInlineMode &&
        !/[\s"'`<>|;&$\x00]/.test(trimmedCode) &&
        /\.(html?|xhtml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|svg)(#L?\d+(?:-L?\d+)?|:\d+(?:-\d+)?)?$/i.test(
          trimmedCode
        )
      ) {
        return pushChip(trimmedCode, trimmedCode);
      }
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="md-inline-code">${S.esc(code)}</code>`);
      return `\x00INLINECODE${idx}\x00`;
    });

    // Protect escaped \$ and parse display/inline LaTeX math after inline backtick spans are already tokenized
    src = src.replace(/\\\$/g, '\x00ESCAPEDDOLLAR\x00');
    const mathDisplays = [];
    const pushMathDisp = (expr) => {
      const idx = mathDisplays.length;
      mathDisplays.push(`<div class="md-math-display">${renderLatexToHtml(expr)}</div>`);
      return `\n\x00MATHDISP${idx}\x00\n`;
    };
    if (!isInlineMode) {
      src = src.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) => pushMathDisp(expr));
      // \[ ... \] by indexOf: once no closer follows a start, none follows a later one either (linear).
      src = ((text) => {
        let out = '';
        let pos = 0;
        for (;;) {
          const i = text.indexOf('\\[', pos);
          if (i < 0) break;
          const j = text.indexOf('\\]', i + 3);
          if (j < 0) break;
          out += text.slice(pos, i) + pushMathDisp(text.slice(i + 2, j));
          pos = j + 2;
        }
        return out + text.slice(pos);
      })(src);
    }

    const mathInlines = [];
    const pushMathInline = (expr) => {
      const idx = mathInlines.length;
      mathInlines.push(`<span class="md-math-inline">${renderLatexToHtml(expr)}</span>`);
      return `\x00MATHINLINE${idx}\x00`;
    };
    // \( ... \) on one line with no ")" inside: the first ")" or newline after a start decides it, and the scan
    // position only moves forward, so the text is read once (the old lazy pattern rescanned per start).
    src = ((text) => {
      let out = '';
      let pos = 0;
      let scan = 0;
      for (;;) {
        const i = text.indexOf('\\(', pos);
        if (i < 0) break;
        if (scan < i + 2) scan = i + 2;
        while (scan < text.length && text[scan] !== ')' && text[scan] !== '\n') scan++;
        if (scan >= text.length) break;
        if (text[scan] === ')' && text[scan - 1] === '\\' && scan - 1 > i + 2) {
          out += text.slice(pos, i) + pushMathInline(text.slice(i + 2, scan - 1));
          pos = scan + 1;
          scan = pos;
        } else {
          out += text.slice(pos, i + 2);
          pos = i + 2;
        }
      }
      return out + text.slice(pos);
    })(src);
    src = src.replace(/\$(?!\s)([^$\n]+?\S|\S)\$(?!\d)/g, (full, expr, off, fullStr) => {
      const prevChar = off > 0 ? fullStr[off - 1] : '';
      if (/\d/.test(prevChar)) return full;
      const trimmedExpr = String(expr || '').trim();
      if (/^\d[\d,.\s]*(?:[kmb]|million|billion)?$/i.test(trimmedExpr)) return full;
      return pushMathInline(trimmedExpr);
    });

    if (!isInlineMode) {
      // Convert bare deliverable filenames (e.g. "open aeg_clerk_assistant_prototype.html.") into clickable chips
      src = src.replace(
        /(^|[\s(])(?!https?:\/\/|file:\/\/\/)([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:html?|xhtml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|svg))(?=$|[\s.,;:!?)\n])/gi,
        (_, prefix, fileName) => `${prefix}${pushChip(fileName, fileName)}`
      );
    }

    // Backslash escapes (CommonMark) only for the marks that would otherwise start emphasis, strikethrough, a table
    // cell, a heading, a link, a quote or a list item: * _ ~ | # [ ] > - +. Any other backslash stays, so most
    // Windows paths in prose keep theirs (C:\Users\.theo); a path segment that starts with one of those marks
    // (C:\_tmp) loses it, as on GitHub. Paths in backticks are code and never change.
    src = src.replace(/\\([*_~|#[\]>+-])/g, (_, ch) => `\x00ESC${ch.charCodeAt(0)}\x00`);

    // Emphasis and strikethrough on escaped text. Italic runs before bold so a *word* inside **bold text** is taken
    // first; each body is a class that stops at its own delimiter, so a scan never crosses one (linear time).
    // Each pass runs only when its mark is present (most lines carry none).
    const formatEmphasis = (html) => {
      let s = html;
      if (s.includes('*')) {
        s = s
          .replace(/\*\*\*(?![\s*])([^*\n]+?)\*\*\*/g, '<strong><em>$1</em></strong>')
          .replace(/(^|[\s([;])\*(?![\s*])([^*\n]*?[^\s*])\*(?=[\s.,;:!?)\]&]|$)/g, '$1<em>$2</em>')
          .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
      }
      if (s.includes('_')) {
        // A single identifier between double underscores is a Python dunder (__init__, __pycache__), not bold.
        s = s
          .replace(/(^|[^\w])__(?![\s_])([^_\n]+?)__(?![A-Za-z0-9])/g, (m, pre, inner) =>
            /^[A-Za-z][A-Za-z0-9]*$/.test(inner) ? m : `${pre}<strong>${inner}</strong>`
          )
          .replace(/(^|[\s([;])_(?![\s_])([^_\n]*?[^\s_])_(?=[\s.,;:!?)\]&]|$)/g, '$1<em>$2</em>');
      }
      if (s.includes('~~')) s = s.replace(/~~(?![\s~])([^~\n]+?)~~/g, '<del>$1</del>');
      return s;
    };

    const restoreInline = (html) =>
      !html.includes('\x00')
        ? html
        : html
        .replace(/\x00MATHINLINE(\d+)\x00/g, (_, i) => mathInlines[Number(i)] || '')
        .replace(/\x00ESCAPEDDOLLAR\x00/g, '$')
        .replace(/\x00INLINECODE(\d+)\x00/g, (_, i) => inlineCodes[Number(i)] || '')
        .replace(/\x00CHIP(\d+)\x00/g, (_, i) => chips[Number(i)] || '')
        .replace(/\x00INLINEIMG(\d+)\x00/g, (_, i) => {
          const item = inlineImages[Number(i)];
          return item ? renderInlineImageCardHtml(item.alt, item.targetUrl, false) : '';
        })
        .replace(/\x00ESC(\d+)\x00/g, (_, c) => S.esc(String.fromCharCode(Number(c))));

    const formatInline = (lineStr) => {
      let s = S.esc(lineStr);
      // Links are lifted out before emphasis so a "_" or "*" inside a URL is never read as a mark. A label stops at
      // the next bracket of either kind and a target at the next "[", so runs of "[" or "[a](h" are scanned once.
      const links = [];
      if (s.includes('](')) s = s.replace(/\[([^[\]]+)\]\(([^)\s[]+)\)/g, (full, labelHtml, rawHref) => {
        const cleanHref = String(rawHref || '')
          .replace(/\x00ESC(\d+)\x00/g, (_, c) => String.fromCharCode(Number(c)))
          .replace(/\x00(?:INLINECODE|CHIP)\d+\x00/g, '')
          .replace(/&amp;/g, '&')
          .trim();
        const label = formatEmphasis(labelHtml);
        // A target still holding a placeholder (math, an image) is not a URL: the label alone.
        const html =
          isInlineMode || !/^(https?:|mailto:)/i.test(cleanHref) || cleanHref.includes('\x00')
            ? label
            : `<a href="${S.esc(cleanHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
        links.push(html);
        return `\x00LINK${links.length - 1}\x00`;
      });
      s = formatEmphasis(s);
      if (links.length) s = s.replace(/\x00LINK(\d+)\x00/g, (_, i) => links[Number(i)] || '');
      return restoreInline(s);
    };

    if (isInlineMode) {
      const stripLeadingQuotes = (line) => {
        let s = String(line || '').trim();
        while (s.charCodeAt(0) === 62) {
          s = s.slice(1);
          if (s.startsWith(' ')) s = s.slice(1);
          s = s.trimStart();
        }
        return s;
      };
      return src
        .split('\n')
        .map((line) => stripLeadingQuotes(line))
        .filter(Boolean)
        .map((line) => formatInline(line))
        .join('<br>');
    }

    // ---- block helpers (hand-written, linear) -------------------------------------------------------------------
    const indentWidth = (line) => {
      let w = 0;
      for (let k = 0; k < line.length; k++) {
        if (line[k] === ' ') w++;
        else if (line[k] === '\t') w += 4;
        else break;
      }
      return w;
    };
    // Drop up to `width` columns of leading whitespace.
    const dedentLine = (line, width) => {
      let w = 0;
      let k = 0;
      while (k < line.length && w < width && (line[k] === ' ' || line[k] === '\t')) {
        w += line[k] === '\t' ? 4 : 1;
        k++;
      }
      return line.slice(k);
    };
    // A thematic break: three or more of one of - * _ with only spaces between.
    const isRuleLine = (t) => {
      if (t.length < 3) return false;
      const ch = t[0];
      if (ch !== '-' && ch !== '*' && ch !== '_') return false;
      let count = 0;
      for (let k = 0; k < t.length; k++) {
        if (t[k] === ch) count++;
        else if (t[k] !== ' ' && t[k] !== '\t') return false;
      }
      return count >= 3;
    };
    const HEADING_RE = /^(#{1,6})[ \t]+(\S.*)$/;
    const stripClosingHashes = (text) => {
      const t = text.trimEnd();
      let k = t.length;
      while (k > 0 && t[k - 1] === '#') k--;
      if (k === t.length) return t;
      if (k === 0) return t;
      return t[k - 1] === ' ' || t[k - 1] === '\t' ? t.slice(0, k).trimEnd() : t;
    };
    const LIST_ITEM_RE = /^([ \t]*)([-*+•]|\d{1,9}[.)])([ \t]+)(\S.*)?$/;
    const matchListItem = (line) => {
      const m = LIST_ITEM_RE.exec(line);
      if (!m) return null;
      const ind = indentWidth(m[1]);
      const marker = m[2];
      const ordered = marker.length > 1 || (marker >= '0' && marker <= '9');
      return {
        ind,
        ordered,
        num: ordered ? Math.min(999999999, parseInt(marker, 10) || 0) : 0,
        co: ind + marker.length + Math.min(Math.max(1, m[3].length), 4),
        content: m[4] || ''
      };
    };
    const TASK_RE = /^\[([ xX])\](?:[ \t]+(.*))?$/;
    const MAX_LIST_DEPTH = 8;
    const MAX_TABLE_COLS = 64;

    const splitTableCells = (rowLine) => {
      let t = rowLine.trim();
      if (t.startsWith('|')) t = t.slice(1);
      if (t.endsWith('|')) t = t.slice(0, -1);
      return t.split('|').map((c) => c.trim());
    };
    // GFM delimiter row ("| :--- | :---: | ---: |"); returns per-column alignment or null.
    const parseTableDelimiter = (line) => {
      if (!line || !line.includes('|') || !line.includes('-')) return null;
      const cells = splitTableCells(line);
      const aligns = [];
      for (const cell of cells) {
        if (!/^:?-+:?$/.test(cell)) return null;
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        aligns.push(left && right ? 'c' : right ? 'r' : left ? 'l' : '');
      }
      return aligns.length ? aligns : null;
    };
    const isBlockPlaceholder = (t) => t.charCodeAt(0) === 0;
    // Only a line that is wholly a block (code, display math, an image card) ends a table; a cell that starts with
    // inline code, a chip, math or an escape is still a row.
    const BLOCK_PLACEHOLDER_LINE_RE = /^\x00(?:CODEBLOCK|MATHDISP|INLINEIMG)\d+\x00$/;

    const renderBlocks = (blockLines, depth = 0, listDepth = 0) => {
      const out = [];
      let paraBuf = [];
      const flushPara = () => {
        if (!paraBuf.length) return;
        out.push(`<p class="md-p">${paraBuf.join('<br>')}</p>`);
        paraBuf = [];
      };

      // A list run starting at `start`: items of one kind (ordered or bullet); deeper item lines and lines indented
      // to the item's content belong to that item and are rendered as a sub-document (so nesting, code, quotes and
      // paragraphs inside an item come from the same renderer). Returns the html and the first line not consumed.
      const renderList = (start) => {
        const first = matchListItem(blockLines[start]);
        const ordered = first.ordered;
        const items = [];
        let i = start;
        while (i < blockLines.length) {
          const it = matchListItem(blockLines[i]);
          if (!it || it.ordered !== ordered) break;
          const body = [it.content];
          let j = i + 1;
          let blanks = 0;
          while (j < blockLines.length) {
            const line = blockLines[j];
            if (!line.trim()) {
              blanks++;
              j++;
              continue;
            }
            const sub = matchListItem(line);
            if (sub && sub.ind <= it.ind) break;
            const lw = indentWidth(line);
            if (!sub && lw < Math.min(it.co, it.ind + 2)) break;
            for (let b = 0; b < blanks; b++) body.push('');
            blanks = 0;
            body.push(dedentLine(line, Math.min(lw, it.co)));
            j++;
          }
          items.push({ it, body });
          // Blank lines between two items of the same list keep the list going.
          let k = j;
          while (k < blockLines.length && !blockLines[k].trim()) k++;
          const next = k < blockLines.length ? matchListItem(blockLines[k]) : null;
          if (next && next.ordered === ordered && next.ind <= it.ind + 3) {
            i = k;
            continue;
          }
          i = j;
          break;
        }
        const startNum = ordered ? items[0].it.num : 0;
        // Native list markers (bullets by depth, numbers from `start`) drawn by CSS ::marker: one node per item, a
        // hanging indent for wrapped lines, and markers that are not copied with the text.
        const itemsHtml = items
          .map(({ body }) => {
            const task = TASK_RE.exec(body[0]);
            if (task) body[0] = task[2] || '';
            while (body.length > 1 && !body[body.length - 1].trim()) body.pop();
            // A body of more than one line is a sub-document (paragraphs, code, quotes, deeper lists); past
            // MAX_LIST_DEPTH its item lines read as paragraphs, so the recursion stops but code still renders.
            // A one-line item that starts with a heading or quote mark (`- # Title`, `- > note`) is a block too.
            const blockLead = body.length === 1 && (body[0].charCodeAt(0) === 62 || HEADING_RE.test(body[0]));
            const bodyHtml =
              body.length === 1 && !blockLead ? formatInline(body[0]) : renderBlocks(body, depth, listDepth + 1);
            if (task) {
              const done = task[1] !== ' ';
              return `<li class="md-task-item${done ? ' is-done' : ''}"><span class="md-task-box" role="img" aria-label="${done ? 'Done' : 'Not done'}"></span>${bodyHtml}</li>`;
            }
            return `<li>${bodyHtml}</li>`;
          })
          .join('');
        const tag = ordered ? 'ol' : 'ul';
        const startAttr = ordered && startNum !== 1 ? ` start="${startNum}"` : '';
        return { html: `<${tag} class="md-list${ordered ? ' md-ol' : ''}"${startAttr}>${itemsHtml}</${tag}>`, next: i };
      };

      for (let i = 0; i < blockLines.length; i++) {
        const rawLine = blockLines[i];
        const trimmed = rawLine.trim();

        if (!trimmed) {
          flushPara();
          continue;
        }

        if (isBlockPlaceholder(trimmed)) {
          const cbMatch = trimmed.match(/^\x00CODEBLOCK(\d+)\x00$/);
          if (cbMatch) {
            flushPara();
            out.push(codeBlocks[Number(cbMatch[1])] || '');
            continue;
          }
          const mdDispMatch = trimmed.match(/^\x00MATHDISP(\d+)\x00$/);
          if (mdDispMatch) {
            flushPara();
            out.push(mathDisplays[Number(mdDispMatch[1])] || '');
            continue;
          }
          const imgBlockMatch = trimmed.match(/^\x00INLINEIMG(\d+)\x00$/);
          if (imgBlockMatch) {
            flushPara();
            const item = inlineImages[Number(imgBlockMatch[1])];
            if (item) {
              out.push(renderInlineImageCardHtml(item.alt, item.targetUrl, true));
            }
            continue;
          }
        }

        if (isRuleLine(trimmed)) {
          flushPara();
          out.push('<hr class="md-hr">');
          continue;
        }

        if (trimmed.charCodeAt(0) === 62) {
          flushPara();
          const innerLines = [];
          while (i < blockLines.length && blockLines[i].trim().charCodeAt(0) === 62) {
            const afterGt = blockLines[i].trim().slice(1);
            innerLines.push(afterGt.startsWith(' ') ? afterGt.slice(1) : afterGt);
            i++;
          }
          i--;
          if (depth < 4) {
            out.push(`<blockquote class="md-blockquote">${renderBlocks(innerLines, depth + 1, listDepth)}</blockquote>`);
          } else {
            const flat = innerLines
              .map((l) => {
                let t = String(l || '').trim();
                while (t.charCodeAt(0) === 62) {
                  t = t.slice(1).trimStart();
                }
                return t ? formatInline(t) : '';
              })
              .filter(Boolean);
            if (flat.length) out.push(`<p class="md-p">${flat.join('<br>')}</p>`);
          }
          continue;
        }

        const hMatch = trimmed.charCodeAt(0) === 35 ? HEADING_RE.exec(trimmed) : null;
        if (hMatch) {
          flushPara();
          const lvl = hMatch[1].length;
          const cls = `md-h${Math.min(lvl, 4)}`;
          out.push(`<h${lvl} class="${cls}">${formatInline(stripClosingHashes(hMatch[2]))}</h${lvl}>`);
          continue;
        }

        // GFM table: a header row with a pipe, then a delimiter row with the same number of cells that sets each
        // column's alignment. Columns are capped at MAX_TABLE_COLS, and the empty cells added to short rows are capped
        // by the size of the header and delimiter rows themselves, so output stays linear in the text (a few short
        // rows under a very wide header cannot multiply into millions of cells).
        const tableAligns = trimmed.includes('|') && i + 1 < blockLines.length ? parseTableDelimiter(blockLines[i + 1].trim()) : null;
        const tableHeaders = tableAligns ? splitTableCells(trimmed) : null;
        if (tableAligns && tableHeaders.length === tableAligns.length) {
          flushPara();
          const headers = tableHeaders.slice(0, MAX_TABLE_COLS);
          const cols = headers.length;
          const alignCls = (k) => (tableAligns[k] === 'c' ? ' class="md-al-c"' : tableAligns[k] === 'r' ? ' class="md-al-r"' : '');
          let padBudget = trimmed.length + blockLines[i + 1].length;
          i += 2; // skip header + delimiter
          const bodyRows = [];
          while (i < blockLines.length) {
            const rowTrim = blockLines[i].trim();
            if (!rowTrim || !rowTrim.includes('|') || BLOCK_PLACEHOLDER_LINE_RE.test(rowTrim)) break;
            const cells = splitTableCells(rowTrim).slice(0, cols);
            while (cells.length < cols && padBudget > 0) {
              cells.push('');
              padBudget--;
            }
            bodyRows.push(cells);
            i++;
          }
          i--; // step back so outer loop increments properly
          const thHtml = headers.map((h, k) => `<th${alignCls(k)}>${formatInline(h)}</th>`).join('');
          const tbHtml = bodyRows
            .map((r) => `<tr>${r.map((c, k) => `<td${alignCls(k)}>${formatInline(c)}</td>`).join('')}</tr>`)
            .join('');
          out.push(
            `<div class="md-table-wrap"><table class="md-table"><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`
          );
          continue;
        }

        if (listDepth < MAX_LIST_DEPTH && matchListItem(rawLine)) {
          flushPara();
          const list = renderList(i);
          out.push(list.html);
          i = list.next - 1;
          continue;
        }

        paraBuf.push(formatInline(trimmed));
      }
      flushPara();
      return out.join('');
    };

    return renderBlocks(src.split('\n'), 0, 0);
  }

  // A tool permission names the file, command or rule being allowed (the host builds it from the tool's input):
  // drawn exactly as sent, never through markdown, so `__init__.py`, `rm -rf __pycache__` and `C:\_tmp\*` read
  // as they will run. Every other question text takes the markdown path.
  function questionTextHtml(verbatim, text, inline = false) {
    const s = String(text || '');
    if (!verbatim) return formatTurnMarkdown(s, inline ? { inline: true } : {});
    return inline ? S.esc(s) : `<span class="approval-verbatim">${S.esc(s)}</span>`;
  }

  // A one-line rendered excerpt of model text for lists and hover cards (Inbox, Home, the session hover card): fenced
  // code becomes an ellipsis, block marks (quotes, headings, bullets, task boxes, table pipes, rules) are dropped, the
  // text is clipped on a word without splitting a code span or an emphasis pair, then drawn by formatTurnMarkdown's
  // inline mode, so an excerpt shows the same bold, code and strikethrough as the transcript.
  function formatMarkdownExcerpt(rawText, opts = {}) {
    const max = Math.max(40, Math.min(600, Number(opts && opts.max) || 220));
    let src = String(rawText || '').replace(/\r\n?/g, '\n');
    if (src.length > 24000) src = src.slice(0, 24000);
    // The info string cannot hold a backtick (as in formatTurnMarkdown), so a run of backticks is scanned once.
    src = src.replace(/```[^\n`]*\n[\s\S]*?(?:```|$)/g, '\n…\n');
    // A link or an image reads as its label (alt text), so a cut never leaves "[label](https://..." or a stray "!"
    // behind; an image without alt text reads as its file name (as its card names it); "[]()" that is not an image
    // stays as written (`arr[]()`). A code span is skipped whole (`handlers[type](payload)` stays code); the label may
    // hold whole code spans and the target no backtick, as in formatTurnMarkdown. Classes stop at their own
    // delimiters and the label's two branches start on different characters: linear.
    src = src.replace(/(`[^`\n]+`)|(!?)\[((?:[^[\]\n`]|`[^`[\]\n]+`)*)\]\(([^)\s[`]*)\)/g, (m, code, bang, label, target) => {
      if (code) return code;
      if (bang) return label.trim() || (target ? extractInlineImageBaseName(target) : '');
      return label || m;
    });
    const parts = [];
    let total = 0;
    for (const raw of src.split('\n')) {
      let line = raw.trim();
      if (!line) continue;
      // A fence line left unpaired (a cut excerpt, a thought that ends on one) is code syntax, not text.
      if (/^(?:`{3,}[^`]*|~{3,}[^~]*)$/.test(line)) continue;
      while (line.charCodeAt(0) === 62) line = line.slice(1).trimStart();
      if (line.charCodeAt(0) === 35) {
        let k = 0;
        while (k < 6 && line[k] === '#') k++;
        if (line[k] === ' ' || line[k] === '\t') line = line.slice(k).trimStart();
      }
      const lead = /^(?:[-*+•]|\d{1,9}[.)])[ \t]+/.exec(line);
      if (lead) line = line.slice(lead[0].length);
      const box = /^\[[ xX]\][ \t]+/.exec(line);
      if (box) line = line.slice(box[0].length);
      // A table row (starts with a pipe) reads as its cells; a pipe elsewhere (`git log | head`) is text.
      if (line.charCodeAt(0) === 124) {
        const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
        if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
        line = cells.join(' · ');
      }
      let ruleChars = 0;
      for (const ch of line) if (ch === '-' || ch === '*' || ch === '_' || ch === ' ') ruleChars++;
      if (line.length >= 3 && ruleChars === line.length) continue;
      if (!line) continue;
      parts.push(line);
      total += line.length + 1;
      if (total > max * 2) break;
    }
    let s = parts.join(' ').replace(/\s+/g, ' ').trim();
    const clipped = s.length > max;
    if (clipped) {
      s = s.slice(0, max);
      const sp = s.lastIndexOf(' ');
      if (sp > max * 0.6) s = s.slice(0, sp);
    }
    // A pair cut in half (here, or by whoever sliced the text before) loses its opening mark, not the words after it.
    // Backticks first; ** ~~ __ are counted only outside code spans, where they are marks.
    const dropUnpaired = (text, mark, outsideCode) => {
      let count = 0;
      let last = -1;
      let inCode = false;
      for (let k = 0; k < text.length; ) {
        if (outsideCode && text[k] === '`') {
          inCode = !inCode;
          k++;
          continue;
        }
        if (!inCode && text.startsWith(mark, k)) {
          count++;
          last = k;
          k += mark.length;
          continue;
        }
        k++;
      }
      return count % 2 ? text.slice(0, last) + text.slice(last + mark.length) : text;
    };
    s = dropUnpaired(s, '`', false);
    for (const mark of ['**', '~~', '__']) s = dropUnpaired(s, mark, true);
    if (clipped) s = `${s.trimEnd()}…`;
    return s ? formatTurnMarkdown(s, { inline: true }) : '';
  }

  function formatUserTurnMarkdown(rawText) {
    if (!rawText) return '';
    let src = String(rawText).replace(/\r\n/g, '\n');

    const codeBlocks = [];
    src = src.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_, langInfo, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(renderCodeBlockHtml(langInfo, code));
      return `\n\x00CODEBLOCK_${idx}\x00\n`;
    });
    src = src.replace(/(^|\n)```([^\n`]*)\n([\s\S]+)$/, (_, lead, langInfo, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push(renderCodeBlockHtml(langInfo, code));
      return `${lead}\n\x00CODEBLOCK_${idx}\x00\n`;
    });

    const chips = [];
    const pushChip = (label, targetHref = '') => {
      const idx = chips.length;
      chips.push(renderFileChipHtml(label, targetHref));
      return `\x00CHIP_${idx}\x00`;
    };

    src = src.replace(
      /(`[^`\n]+`)|\[`?([^`\]\n]+)`?\]\(((?:file|conversation):\/\/[^)\s]*)\)?/gi,
      (full, backtickSpan, label, targetUrl) => (backtickSpan ? backtickSpan : pushChip(label, targetUrl))
    );
    src = src.replace(
      /(`[^`\n]+`)|(^|[^!])\[`?([^`\]\n]+)`?\]\(((?!(?:https?|mailto|tel|javascript|data|blob|file|conversation):|\/\/|#)[^)\s]+\.(?:html?|xhtml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|md|markdown|mdx|py|js|jsx|ts|tsx|cjs|mjs|json|css|svg|ps1|sh|bat|cmd|cs|sql|yml|yaml|toml|xml|png|jpe?g|gif|webp|bmp|ico|avif)(?:#L?\d+(?:-L?\d+)?|:\d+(?:-\d+)?)?)\)/gi,
      (full, backtickSpan, prefix, label, targetUrl) => (backtickSpan ? backtickSpan : `${prefix}${pushChip(label, localMarkdownPath(targetUrl))}`)
    );
    src = src.replace(/(`[^`\n]+`)|(^|[\s(])file:\/\/\/([^\s)]+)/gi, (full, backtickSpan, prefix, rawPath) => {
      if (backtickSpan) return backtickSpan;
      let base = rawPath;
      try {
        base = decodeURIComponent(rawPath).split(/[\\/]/).pop() || rawPath;
      } catch {
        base = rawPath.split(/[\\/]/).pop() || rawPath;
      }
      return `${prefix}${pushChip(base, `file:///${rawPath}`)}`;
    });
    src = src.replace(
      /(`[^`\n]+`)|(^|[\s(])@((?:[A-Za-z]:[\\/]|[A-Za-z0-9_.-]+[\\/])?[A-Za-z0-9_./\\-]+\.(?:html?|xhtml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|md|markdown|mdx|py|js|jsx|ts|tsx|cjs|mjs|json|css|svg|ps1|sh|bat|cmd|cs|sql|yml|yaml|toml|xml|png|jpe?g|gif|webp|bmp|ico|avif)(?:#L?\d+(?:-L?\d+)?|:\d+(?:-\d+)?)?)(?=$|[\s.,;:!?)\n])/gi,
      (full, backtickSpan, prefix, rawTarget) => {
        if (backtickSpan) return backtickSpan;
        const normTarget = rawTarget.replace(/\\/g, '/');
        const displayLabel =
          /^[A-Za-z]:\//.test(normTarget) || normTarget.length > 42
            ? '@' + (normTarget.split('/').pop() || normTarget)
            : '@' + normTarget;
        return `${prefix}${pushChip(displayLabel, rawTarget)}`;
      }
    );

    src = linkSessionReferences(src, pushChip);
    const inlineCodes = [];
    src = src.replace(/`([^`\n]+)`/g, (_, code) => {
      const trimmedCode = String(code || '').trim();
      if (
        !/[\s"'`<>|;&$]/.test(trimmedCode) &&
        /\.(html?|xhtml|pdf|pptx|ppsx|pptm|xlsx|xlsm|xls|xlsb|ods|csv|tsv|docx?|svg)(#L?\d+(?:-L?\d+)?|:\d+(?:-\d+)?)?$/i.test(
          trimmedCode
        )
      ) {
        return pushChip(trimmedCode, trimmedCode);
      }
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="md-inline-code">${S.esc(code)}</code>`);
      return `\x00INLINECODE_${idx}\x00`;
    });

    const formatUserInline = (lineStr) => {
      let s = S.esc(lineStr);
      const links = [];
      const pushLink = (html) => {
        const idx = links.length;
        links.push(html);
        return `\x00LINK_${idx}\x00`;
      };
      s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>');
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (full, labelHtml, rawHref) => {
        const cleanHref = String(rawHref || '')
          .replace(/\x00(?:INLINECODE|CHIP|LINK)_\d+\x00/g, '')
          .replace(/&amp;/g, '&')
          .trim();
        if (!/^(https?:|mailto:)/i.test(cleanHref)) {
          return labelHtml;
        }
        return pushLink(
          `<a href="${S.esc(cleanHref)}" target="_blank" rel="noopener noreferrer">${labelHtml}</a>`
        );
      });
      s = s.replace(
        /(^|[\s(])(https?:\/\/(?:(?!&(?:quot|lt|gt);)[^\s<)])+)/gi,
        (full, prefix, rawUrl) => {
          const mTrail = rawUrl.match(/[.,;:!?]+$/);
          const trail = mTrail ? mTrail[0] : '';
          const core = trail ? rawUrl.slice(0, -trail.length) : rawUrl;
          if (!core) return full;
          const decoded = core.replace(/&amp;/g, '&');
          const safeUrl = S.esc(decoded);
          return `${prefix}${pushLink(
            `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${safeUrl}</a>`
          )}${trail}`;
        }
      );
      s = s.replace(/\x00LINK_(\d+)\x00/g, (_, i) => links[Number(i)] || '');
      s = s.replace(/\x00INLINECODE_(\d+)\x00/g, (_, i) => inlineCodes[Number(i)] || '');
      s = s.replace(/\x00CHIP_(\d+)\x00/g, (_, i) => chips[Number(i)] || '');
      return s;
    };

    const renderUserBlocks = (blockLines, depth = 0) => {
      const out = [];
      let paraBuf = [];
      const flushPara = () => {
        if (!paraBuf.length) return;
        out.push(`<p class="md-p">${paraBuf.join('<br>')}</p>`);
        paraBuf = [];
      };

      for (let i = 0; i < blockLines.length; i++) {
        const trimmed = blockLines[i].trim();
        if (!trimmed) {
          flushPara();
          continue;
        }
        const cbMatch = trimmed.match(/^\x00CODEBLOCK_(\d+)\x00$/);
        if (cbMatch) {
          flushPara();
          out.push(codeBlocks[Number(cbMatch[1])] || '');
          continue;
        }
        if (trimmed.charCodeAt(0) === 62) {
          flushPara();
          const innerLines = [];
          while (i < blockLines.length && blockLines[i].trim().charCodeAt(0) === 62) {
            const afterGt = blockLines[i].trim().slice(1);
            innerLines.push(afterGt.startsWith(' ') ? afterGt.slice(1) : afterGt);
            i++;
          }
          i--;
          if (depth < 4) {
            out.push(`<blockquote class="md-blockquote">${renderUserBlocks(innerLines, depth + 1)}</blockquote>`);
          } else {
            const flat = innerLines
              .map((l) => {
                let t = String(l || '').trim();
                while (t.charCodeAt(0) === 62) {
                  t = t.slice(1).trimStart();
                }
                return t ? formatUserInline(t) : '';
              })
              .filter(Boolean);
            if (flat.length) out.push(`<p class="md-p">${flat.join('<br>')}</p>`);
          }
          continue;
        }
        paraBuf.push(formatUserInline(trimmed));
      }
      flushPara();
      return out.join('');
    };

    return renderUserBlocks(src.split('\n'), 0);
  }

  function closeInlineImageLightbox() {
    const el = document.getElementById('md-img-lightbox');
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  function closeMermaidLightbox(opts = {}) {
    if (typeof activeMermaidLightboxCleanup === 'function') {
      const cleanup = activeMermaidLightboxCleanup;
      activeMermaidLightboxCleanup = null;
      try {
        cleanup();
      } catch {}
    }
    const el = document.getElementById('md-mermaid-lightbox');
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
    const trig = activeMermaidTriggerEl;
    activeMermaidTriggerEl = null;
    if (opts?.restoreFocus && trig && trig.isConnected && !S.isPinLocked?.()) {
      try {
        trig.focus({ preventScroll: true });
      } catch {}
    }
  }

  function cloneMermaidSvgForLightbox(srcSvg) {
    const vbAttr = String(srcSvg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const vbW = vbAttr.length >= 4 && Number.isFinite(vbAttr[2]) && vbAttr[2] > 0 ? vbAttr[2] : 0;
    const vbH = vbAttr.length >= 4 && Number.isFinite(vbAttr[3]) && vbAttr[3] > 0 ? vbAttr[3] : 0;
    const attrW = Number(srcSvg.getAttribute('width'));
    const attrH = Number(srcSvg.getAttribute('height'));
    const natW = Math.max(40, vbW || (Number.isFinite(attrW) && attrW > 0 ? attrW : 400));
    const natH = Math.max(40, vbH || (Number.isFinite(attrH) && attrH > 0 ? attrH : 240));

    const svgClone = srcSvg.cloneNode(true);
    svgClone.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
    const idMap = new Map();
    const walkEls = [svgClone, ...svgClone.querySelectorAll('*')];
    for (const el of walkEls) {
      for (const attr of Array.from(el.attributes || [])) {
        if (/^on/i.test(attr.name)) {
          el.removeAttribute(attr.name);
        }
      }
      const oldId = el.getAttribute('id');
      if (oldId) {
        const nextId = `${oldId}-lb`;
        idMap.set(oldId, nextId);
        el.setAttribute('id', nextId);
      }
    }
    if (idMap.size > 0) {
      for (const el of walkEls) {
        for (const attr of Array.from(el.attributes || [])) {
          let val = attr.value;
          if (!val) continue;
          let changed = false;
          for (const [oldId, nextId] of idMap) {
            if (val.includes(`#${oldId}`)) {
              const escaped = oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              val = val
                .replace(new RegExp(`url\\(#${escaped}\\)`, 'g'), `url(#${nextId})`)
                .replace(new RegExp(`^#${escaped}$`, 'g'), `#${nextId}`);
              changed = true;
            }
          }
          if (changed) el.setAttribute(attr.name, val);
        }
      }
    }
    svgClone.setAttribute('width', String(natW));
    svgClone.setAttribute('height', String(natH));
    svgClone.classList.add('md-mermaid-lightbox-svg');
    return { svgClone, natW, natH };
  }

  function openMermaidLightbox(blockEl, triggerEl = null) {
    if (!blockEl || S.isPinLocked?.()) return false;
    const srcSvg = blockEl.querySelector('.md-mermaid-stage > svg');
    if (!srcSvg) return false;

    S.closeFloatingUiMenus?.();
    closeInlineImageLightbox();
    closeMermaidLightbox();
    activeMermaidTriggerEl =
      triggerEl ||
      blockEl.querySelector('.md-mermaid-expand-btn') ||
      blockEl.querySelector('.md-mermaid-stage');

    const { svgClone, natW, natH } = cloneMermaidSvgForLightbox(srcSvg);
    const caption = String(srcSvg.getAttribute('aria-label') || 'Mermaid diagram').trim() || 'Mermaid diagram';

    const wrap = document.createElement('div');
    wrap.id = 'md-mermaid-lightbox';
    wrap.className = 'md-mermaid-lightbox';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', `${caption} viewer`);

    const head = document.createElement('div');
    head.className = 'md-mermaid-lightbox-head';
    const capEl = document.createElement('div');
    capEl.className = 'md-mermaid-lightbox-cap';
    capEl.textContent = caption;

    const controls = document.createElement('div');
    controls.className = 'md-mermaid-lightbox-controls';

    const mkBtn = (cls, text, zoomAction, tip, aria) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      if (zoomAction) b.setAttribute('data-mmd-zoom', zoomAction);
      b.setAttribute('data-micro-tip', tip);
      b.setAttribute('aria-label', aria);
      b.textContent = text;
      return b;
    };

    const outBtn = mkBtn('md-mermaid-lb-btn', '−', 'out', 'Zoom out', 'Zoom out');
    const pctBtn = mkBtn('md-mermaid-lb-pct tabular', '100%', '100', 'Reset zoom to 100%', 'Reset zoom to 100%');
    const inBtn = mkBtn('md-mermaid-lb-btn', '+', 'in', 'Zoom in', 'Zoom in');
    const fitBtn = mkBtn('md-mermaid-lb-fit', 'Fit', 'fit', 'Fit diagram to screen', 'Fit diagram to screen');
    const closeBtn = mkBtn('md-mermaid-lb-close', '✕', '', 'Close preview', 'Close diagram preview');
    closeBtn.setAttribute('data-mmd-lightbox-close', '1');

    controls.appendChild(outBtn);
    controls.appendChild(pctBtn);
    controls.appendChild(inBtn);
    controls.appendChild(fitBtn);
    controls.appendChild(closeBtn);
    head.appendChild(capEl);
    head.appendChild(controls);

    const viewport = document.createElement('div');
    viewport.className = 'md-mermaid-lightbox-viewport';
    viewport.setAttribute('data-mmd-viewport', '1');
    const canvas = document.createElement('div');
    canvas.className = 'md-mermaid-lightbox-canvas';
    canvas.setAttribute('data-mmd-canvas', '1');
    canvas.appendChild(svgClone);
    viewport.appendChild(canvas);

    wrap.appendChild(head);
    wrap.appendChild(viewport);
    document.body.appendChild(wrap);

    const MIN_ZOOM = 0.2;
    const MAX_ZOOM = 4.0;
    const clampZoom = (z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z) || 1));

    const getViewportSize = () => ({
      vpW: Math.max(120, viewport.clientWidth || ((window.innerWidth || 390) - 24)),
      vpH: Math.max(120, viewport.clientHeight || ((window.innerHeight || 600) - 76))
    });

    const computeFitZoom = () => {
      const { vpW, vpH } = getViewportSize();
      return clampZoom(Math.min((vpW - 28) / natW, (vpH - 28) / natH, 1.5));
    };

    const state = {
      zoom: 1,
      panX: 14,
      panY: 14,
      fitZoom: computeFitZoom(),
      didGestureMove: false,
      downOnBackdrop: false
    };

    const clampPan = (px, py, z) => {
      const { vpW, vpH } = getViewportSize();
      const scaledW = natW * z;
      const scaledH = natH * z;
      const keepX = Math.min(64, Math.max(28, scaledW * 0.25));
      const keepY = Math.min(64, Math.max(28, scaledH * 0.25));
      const minX = keepX - scaledW;
      const maxX = vpW - keepX;
      const minY = keepY - scaledH;
      const maxY = vpH - keepY;
      return {
        x: minX <= maxX ? Math.max(minX, Math.min(maxX, px)) : Math.round((vpW - scaledW) / 2),
        y: minY <= maxY ? Math.max(minY, Math.min(maxY, py)) : Math.round((vpH - scaledH) / 2)
      };
    };

    const applyTransform = () => {
      const clamped = clampPan(state.panX, state.panY, state.zoom);
      state.panX = clamped.x;
      state.panY = clamped.y;
      canvas.style.transform = `translate(${Math.round(state.panX * 100) / 100}px, ${Math.round(state.panY * 100) / 100}px) scale(${Math.round(state.zoom * 10000) / 10000})`;
      const pct = Math.round(state.zoom * 100);
      wrap.dataset.zoomPct = String(pct);
      pctBtn.textContent = `${pct}%`;
      outBtn.disabled = state.zoom <= MIN_ZOOM + 0.01;
      inBtn.disabled = state.zoom >= MAX_ZOOM - 0.01;
    };

    const centerAtZoom = (targetZoom, alignStartIfOverflow = false) => {
      const z = clampZoom(targetZoom);
      const { vpW, vpH } = getViewportSize();
      const scaledW = natW * z;
      const scaledH = natH * z;
      state.zoom = z;
      state.panX = alignStartIfOverflow && scaledW > vpW - 28 ? 14 : Math.round((vpW - scaledW) / 2);
      state.panY = alignStartIfOverflow && scaledH > vpH - 28 ? 14 : Math.round((vpH - scaledH) / 2);
      applyTransform();
    };

    const zoomAtClientPoint = (targetZoom, clientX, clientY) => {
      const nextZoom = clampZoom(targetZoom);
      const rect = viewport.getBoundingClientRect();
      const fx = Number.isFinite(clientX) ? clientX - rect.left : rect.width / 2;
      const fy = Number.isFinite(clientY) ? clientY - rect.top : rect.height / 2;
      const dx = (fx - state.panX) / state.zoom;
      const dy = (fy - state.panY) / state.zoom;
      state.zoom = nextZoom;
      state.panX = fx - dx * nextZoom;
      state.panY = fy - dy * nextZoom;
      applyTransform();
    };

    const zoomAtViewportCenter = (targetZoom) => {
      const rect = viewport.getBoundingClientRect();
      zoomAtClientPoint(targetZoom, rect.left + rect.width / 2, rect.top + rect.height / 2);
    };

    if (state.fitZoom < 0.75) {
      centerAtZoom(1, true);
    } else {
      centerAtZoom(Math.min(state.fitZoom, 1.15), false);
    }

    const activePointers = new Map();
    let gestureStartX = 0;
    let gestureStartY = 0;

    const getTwoPointerStats = () => {
      const pts = Array.from(activePointers.values());
      if (pts.length < 2) return null;
      const [a, b] = pts;
      return {
        mx: (a.x + b.x) / 2,
        my: (a.y + b.y) / 2,
        dist: Math.hypot(b.x - a.x, b.y - a.y)
      };
    };

    const onPointerDown = (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      state.didGestureMove = false;
      state.downOnBackdrop = false;
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (activePointers.size === 1) {
        gestureStartX = ev.clientX;
        gestureStartY = ev.clientY;
      }
      try {
        viewport.setPointerCapture?.(ev.pointerId);
      } catch {}
    };

    const onPointerMove = (ev) => {
      if (!activePointers.has(ev.pointerId)) return;
      const prevPt = activePointers.get(ev.pointerId);
      if (activePointers.size === 1) {
        const dx = ev.clientX - prevPt.x;
        const dy = ev.clientY - prevPt.y;
        activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (!state.didGestureMove && Math.hypot(ev.clientX - gestureStartX, ev.clientY - gestureStartY) > 3) {
          state.didGestureMove = true;
          viewport.classList.add('is-dragging');
        }
        state.panX += dx;
        state.panY += dy;
        applyTransform();
        return;
      }
      const prevStats = getTwoPointerStats();
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const nextStats = getTwoPointerStats();
      if (!prevStats || !nextStats) return;
      state.didGestureMove = true;
      viewport.classList.add('is-dragging');
      state.panX += nextStats.mx - prevStats.mx;
      state.panY += nextStats.my - prevStats.my;
      if (prevStats.dist > 6 && nextStats.dist > 6) {
        const nextZoom = state.zoom * (nextStats.dist / prevStats.dist);
        zoomAtClientPoint(nextZoom, nextStats.mx, nextStats.my);
      } else {
        applyTransform();
      }
    };

    const onPointerEnd = (ev) => {
      if (activePointers.has(ev.pointerId)) {
        activePointers.delete(ev.pointerId);
      }
      try {
        if (viewport.hasPointerCapture?.(ev.pointerId)) {
          viewport.releasePointerCapture(ev.pointerId);
        }
      } catch {}
      if (activePointers.size === 0) {
        viewport.classList.remove('is-dragging');
      } else if (activePointers.size === 1) {
        const [remId, remPt] = activePointers.entries().next().value;
        activePointers.set(remId, { x: remPt.x, y: remPt.y });
      }
    };

    viewport.addEventListener('pointerdown', onPointerDown);
    viewport.addEventListener('pointermove', onPointerMove);
    viewport.addEventListener('pointerup', onPointerEnd);
    viewport.addEventListener('pointercancel', onPointerEnd);

    const preventSafariGesture = (ev) => ev.preventDefault();
    viewport.addEventListener('gesturestart', preventSafariGesture);
    viewport.addEventListener('gesturechange', preventSafariGesture);

    viewport.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const factor = Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.008 : 0.0022));
        zoomAtClientPoint(state.zoom * factor, ev.clientX, ev.clientY);
      },
      { passive: false }
    );

    viewport.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      state.fitZoom = computeFitZoom();
      if (state.zoom > 1.05 && Math.abs(state.zoom - state.fitZoom) > 0.08) {
        centerAtZoom(state.fitZoom, false);
      } else {
        zoomAtClientPoint(Math.min(MAX_ZOOM, Math.max(1.6, state.zoom * 1.65)), ev.clientX, ev.clientY);
      }
    });

    controls.addEventListener('click', (ev) => {
      const zoomBtn = ev.target?.closest?.('[data-mmd-zoom]');
      if (zoomBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const act = zoomBtn.getAttribute('data-mmd-zoom');
        if (act === 'out') zoomAtViewportCenter(state.zoom / 1.25);
        else if (act === 'in') zoomAtViewportCenter(state.zoom * 1.25);
        else if (act === '100') zoomAtViewportCenter(1);
        else if (act === 'fit') {
          state.fitZoom = computeFitZoom();
          centerAtZoom(state.fitZoom, false);
        }
        return;
      }
      if (ev.target?.closest?.('[data-mmd-lightbox-close="1"]')) {
        ev.preventDefault();
        ev.stopPropagation();
        closeMermaidLightbox({ restoreFocus: true });
      }
    });

    const onWrapPointerDown = (ev) => {
      state.downOnBackdrop = ev.target === wrap;
    };
    wrap.addEventListener('pointerdown', onWrapPointerDown);

    wrap.addEventListener('click', (ev) => {
      const shouldClose = ev.target === wrap && state.downOnBackdrop;
      state.downOnBackdrop = false;
      if (shouldClose) {
        closeMermaidLightbox({ restoreFocus: true });
      }
    });

    const onKeyDown = (ev) => {
      if (!document.getElementById('md-mermaid-lightbox') || S.isPinLocked?.()) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        closeMermaidLightbox({ restoreFocus: true });
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) {
        if (String(ev.key || '').toLowerCase() === 'k') {
          ev.preventDefault();
          ev.stopPropagation();
        }
        return;
      }
      const tag = String(ev.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || ev.target?.isContentEditable) return;
      if (ev.key === '+' || ev.key === '=') {
        ev.preventDefault();
        ev.stopPropagation();
        zoomAtViewportCenter(state.zoom * 1.25);
      } else if (ev.key === '-' || ev.key === '_') {
        ev.preventDefault();
        ev.stopPropagation();
        zoomAtViewportCenter(state.zoom / 1.25);
      } else if (ev.key === '0') {
        ev.preventDefault();
        ev.stopPropagation();
        zoomAtViewportCenter(1);
      } else if (ev.key === 'f' || ev.key === 'F') {
        ev.preventDefault();
        ev.stopPropagation();
        state.fitZoom = computeFitZoom();
        centerAtZoom(state.fitZoom, false);
      } else if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        ev.stopPropagation();
        state.panX += 48;
        applyTransform();
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        ev.stopPropagation();
        state.panX -= 48;
        applyTransform();
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        ev.stopPropagation();
        state.panY += 48;
        applyTransform();
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        ev.stopPropagation();
        state.panY -= 48;
        applyTransform();
      }
    };

    const onResize = () => {
      state.fitZoom = computeFitZoom();
      applyTransform();
    };

    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);

    activeMermaidLightboxCleanup = () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      wrap.removeEventListener('pointerdown', onWrapPointerDown);
      viewport.removeEventListener('pointerdown', onPointerDown);
      viewport.removeEventListener('pointermove', onPointerMove);
      viewport.removeEventListener('pointerup', onPointerEnd);
      viewport.removeEventListener('pointercancel', onPointerEnd);
      viewport.removeEventListener('gesturestart', preventSafariGesture);
      viewport.removeEventListener('gesturechange', preventSafariGesture);
      S.hideIdeMicroTip?.();
    };

    try {
      closeBtn.focus({ preventScroll: true });
    } catch {}
    return true;
  }

  function openInlineImageLightbox(url, caption = '') {
    if (!url) return;
    closeMermaidLightbox();
    closeInlineImageLightbox();
    const wrap = document.createElement('div');
    wrap.id = 'md-img-lightbox';
    wrap.className = 'md-img-lightbox';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', caption || 'Image preview');

    const head = document.createElement('div');
    head.className = 'md-img-lightbox-head';
    const capEl = document.createElement('div');
    capEl.className = 'md-img-lightbox-cap';
    capEl.textContent = caption || 'Preview';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'md-img-lightbox-close';
    closeBtn.setAttribute('aria-label', 'Close preview');
    closeBtn.textContent = '✕';
    head.appendChild(capEl);
    head.appendChild(closeBtn);

    const img = document.createElement('img');
    img.className = 'md-img-lightbox-img';
    img.src = url;
    img.alt = caption || 'Preview';

    wrap.appendChild(head);
    wrap.appendChild(img);
    wrap.addEventListener('click', (ev) => {
      if (ev.target === wrap || ev.target === closeBtn) {
        closeInlineImageLightbox();
      }
    });
    document.body.appendChild(wrap);
  }

  function hydrateChatInlineImages(containerEl = null, pane = 'left') {
    const root = containerEl || S.$('chat-stream');
    if (!root || !S.fetchInlineImagePreview) return;
    const cards = root.querySelectorAll('[data-inline-img-src]:not([data-img-hydrated="1"])');
    if (!cards.length) return;
    const paneTid = getSplitPaneThreadId(pane) || S.prefs.selectedThreadId || '';
    const sid = S.cleanTargetThreadId ? S.cleanTargetThreadId(paneTid) : String(paneTid);
    for (const card of cards) {
      card.setAttribute('data-img-hydrated', '1');
      const rawSrc = card.getAttribute('data-inline-img-src') || '';
      if (!rawSrc) continue;
      const cardSid = String(card.getAttribute('data-inline-img-session') || sid || '').trim();
      const row = (S.appState?.rows || []).find((r) => r && r.id === cardSid) || null;
      const targetDeviceId = row?.deviceId || '';
      S.fetchInlineImagePreview(rawSrc, cardSid, targetDeviceId)
        .then((out) => {
          if (!card.isConnected) return;
          const btn = card.querySelector('[data-zoom-inline-img="1"]');
          const img = card.querySelector('.md-inline-img');
          const skel = card.querySelector('[data-inline-img-status="1"]');
          const fb = card.querySelector('.md-inline-img-fallback');
          if (out && out.ok && out.url && img) {
            img.src = out.url;
            img.hidden = false;
            img.addEventListener('load', () => syncChatJumpToBottomUi(pane), { once: true });
            if (skel) skel.hidden = true;
            if (fb) fb.hidden = true;
            if (btn) btn.hidden = false;
            card.dataset.resolvedImgUrl = out.url;
          } else {
            if (btn) btn.hidden = true;
            if (fb) fb.hidden = false;
            card.dataset.imgFailed = '1';
          }
        })
        .catch(() => {
          if (!card.isConnected) return;
          const btn = card.querySelector('[data-zoom-inline-img="1"]');
          const fb = card.querySelector('.md-inline-img-fallback');
          if (btn) btn.hidden = true;
          if (fb) fb.hidden = false;
          card.dataset.imgFailed = '1';
        });
    }
  }

  if (typeof document !== 'undefined' && !window.__theoInlineImgListenersInstalled) {
    window.__theoInlineImgListenersInstalled = true;
    document.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('[data-zoom-inline-img="1"]');
      if (!btn) return;
      const card = btn.closest('[data-inline-img-src]');
      const url = card?.dataset?.resolvedImgUrl || '';
      if (!url) return;
      ev.preventDefault();
      ev.stopPropagation();
      const src = card.getAttribute('data-inline-img-src') || '';
      const cap = card.getAttribute('data-inline-img-cap') || extractInlineImageBaseName(src);
      const live = S.getCachedInlineImageUrl ? S.getCachedInlineImageUrl(src) : url;
      if (live) {
        openInlineImageLightbox(live, cap);
        return;
      }
      // The image cache keeps 40 pictures and revokes the oldest one's blob URL, which this card may
      // still show: open a copy of the picture the card has already decoded, never a dead URL.
      const shown = card.querySelector('img.md-inline-img');
      const sayGone = () => S.showToast?.('That picture is no longer loaded here: reopen the session to load it again');
      if (!shown || !shown.complete || !shown.naturalWidth) {
        sayGone();
        return;
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = shown.naturalWidth;
        canvas.height = shown.naturalHeight;
        canvas.getContext('2d').drawImage(shown, 0, 0);
        canvas.toBlob((blob) => {
          if (!blob) {
            sayGone();
            return;
          }
          const copyUrl = URL.createObjectURL(blob);
          openInlineImageLightbox(copyUrl, cap);
          const lbImg = document.querySelector('#md-img-lightbox .md-img-lightbox-img');
          if (lbImg) {
            const freeCopy = () => URL.revokeObjectURL(copyUrl);
            lbImg.addEventListener('load', freeCopy, { once: true });
            lbImg.addEventListener('error', freeCopy, { once: true });
          } else {
            URL.revokeObjectURL(copyUrl);
          }
        }, 'image/png');
      } catch {
        sayGone();
      }
    });
    // A picture in the composer (pasted or picked, not sent yet) opens full screen from its own data URL.
    document.addEventListener('click', (ev) => {
      const viewBtn = ev.target?.closest?.('[data-view-attach]');
      if (!viewBtn || S.isPinLocked?.()) return;
      const att = composerAttachments.find((a) => a && a.id === viewBtn.getAttribute('data-view-attach'));
      if (!isViewableComposerImage(att)) return;
      ev.preventDefault();
      ev.stopPropagation();
      openInlineImageLightbox(att.dataUrl, att.name || 'Image');
    });
    document.addEventListener('keydown', (ev) => {
      if (ev && ev.key === 'Escape' && document.getElementById('md-img-lightbox')) {
        ev.preventDefault();
        closeInlineImageLightbox();
      }
    });
    // A sent screenshot that cannot be drawn (its blob revoked before it decoded, or a format this
    // browser cannot show) is the name chip again, never an empty box. `error` does not bubble.
    document.addEventListener(
      'error',
      (ev) => {
        const img = ev.target;
        if (!img || img.tagName !== 'IMG' || !img.classList?.contains('md-inline-img')) return;
        const card = img.closest('.user-attach-img');
        if (!card) return;
        img.hidden = true;
        const btn = card.querySelector('[data-zoom-inline-img="1"]');
        if (btn) btn.hidden = true;
        const fb = card.querySelector('.md-inline-img-fallback');
        if (fb) fb.hidden = false;
        card.removeAttribute('data-resolved-img-url');
        card.dataset.imgFailed = '1';
      },
      true
    );
  }

  if (typeof document !== 'undefined' && !window.__theoChatCopyListenersInstalled) {
    window.__theoChatCopyListenersInstalled = true;
    document.addEventListener('keydown', (ev) => {
      if (S.isPinLocked?.()) return;
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const mmdStage = ev.target?.closest?.('.md-mermaid-stage[data-expand-mermaid="1"]');
      if (!mmdStage || ev.target !== mmdStage) return;
      const blockEl = mmdStage.closest('.md-mermaid-block');
      if (!blockEl || blockEl.classList.contains('is-source')) return;
      ev.preventDefault();
      ev.stopPropagation();
      openMermaidLightbox(blockEl, mmdStage);
    });
    // "Load earlier" at the top of a session (transport.js loadEarlierThreadHistory). Synchronous: the load runs
    // on its own and redraws the pane when the page arrives.
    document.addEventListener('click', (ev) => {
      const earlierBtn = ev.target?.closest?.('[data-load-earlier]');
      if (!earlierBtn || S.isPinLocked?.()) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (earlierBtn.disabled) return;
      const tid = String(earlierBtn.getAttribute('data-load-earlier') || '').trim();
      if (tid) S.loadEarlierThreadHistory?.(tid)?.catch?.(() => {});
    });
    document.addEventListener('click', (ev) => {
      if (S.isPinLocked?.()) return;
      const mmdBtn = ev.target?.closest?.('[data-mermaid-view]');
      if (mmdBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const blockEl = mmdBtn.closest('.md-mermaid-block');
        if (!blockEl) return;
        const wantSource = mmdBtn.getAttribute('data-mermaid-view') === 'source';
        blockEl.classList.toggle('is-source', wantSource);
        blockEl.querySelectorAll('[data-mermaid-view]').forEach((b) => {
          const act = (b.getAttribute('data-mermaid-view') === 'source') === wantSource;
          b.classList.toggle('active', act);
          b.setAttribute('aria-pressed', act ? 'true' : 'false');
        });
        const codeKey = blockEl.getAttribute('data-code-key') || '';
        if (codeKey) {
          if (wantSource) mermaidSourceViewKeys.add(codeKey);
          else mermaidSourceViewKeys.delete(codeKey);
        }
        return;
      }
      const mmdExpandBtn = ev.target?.closest?.('[data-expand-mermaid-btn="1"]');
      if (mmdExpandBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const blockEl = mmdExpandBtn.closest('.md-mermaid-block');
        if (blockEl && !blockEl.classList.contains('is-source')) {
          openMermaidLightbox(blockEl, mmdExpandBtn);
        }
        return;
      }
      const mmdStage = ev.target?.closest?.('.md-mermaid-stage[data-expand-mermaid="1"]');
      if (mmdStage) {
        const blockEl = mmdStage.closest('.md-mermaid-block');
        if (!blockEl || blockEl.classList.contains('is-source')) return;
        const sel = window.getSelection ? String(window.getSelection() || '').trim() : '';
        if (sel) return;
        ev.preventDefault();
        ev.stopPropagation();
        openMermaidLightbox(blockEl, mmdStage);
        return;
      }
      const stepsToggleBtn = ev.target?.closest?.('[data-toggle-steps-card]');
      if (stepsToggleBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const card = stepsToggleBtn.closest('.vs-steps-card');
        const list = card?.querySelector('.vs-steps-list');
        const key = stepsToggleBtn.getAttribute('data-toggle-steps-card') || '';
        const nextOpen = card ? !card.classList.contains('is-open') : true;
        if (card) card.classList.toggle('is-open', nextOpen);
        if (list) list.hidden = !nextOpen;
        stepsToggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (key) {
          if (nextOpen) {
            openStepsCardKeys.add(key);
            closedStepsCardKeys.delete(key);
          } else {
            closedStepsCardKeys.add(key);
            openStepsCardKeys.delete(key);
          }
        }
        return;
      }
      const proceedBtn = ev.target?.closest?.('[data-artifact-proceed]');
      if (proceedBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const artKey = proceedBtn.getAttribute('data-artifact-proceed') || '';
        const sessId = proceedBtn.getAttribute('data-sess-id') || S.prefs.selectedThreadId || '';
        const prov = proceedBtn.getAttribute('data-prov') || 'antigravity';
        if (artKey) resolvedPlanArtifactKeys.add(artKey);
        submitQuickPromptToSession(sessId, prov, 'Proceed with the plan.', {
          forceMode: 'orchestrator',
          onRollback: () => {
            if (artKey) resolvedPlanArtifactKeys.delete(artKey);
          }
        });
        return;
      }
      const changesBtn = ev.target?.closest?.('[data-artifact-changes]');
      if (changesBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const inp = S.$('composer-input');
        insertComposerPrefill('Please revise the plan: ');
        try {
          inp?.focus?.({ preventScroll: true });
          if (inp && typeof inp.setSelectionRange === 'function') {
            inp.setSelectionRange(inp.value.length, inp.value.length);
          }
        } catch {}
        return;
      }
      const wrapCodeBtn = ev.target?.closest?.('[data-wrap-code-block]');
      if (wrapCodeBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const blockEl = wrapCodeBtn.closest('.md-code-block');
        if (!blockEl) return;
        const isNowWrapped = blockEl.classList.toggle('is-wrapped');
        wrapCodeBtn.classList.toggle('active', isNowWrapped);
        wrapCodeBtn.setAttribute('aria-pressed', isNowWrapped ? 'true' : 'false');
        const codeKey = blockEl.getAttribute('data-code-key') || '';
        if (codeKey) {
          if (isNowWrapped) {
            if (wrappedCodeBlockKeys.size >= 200) {
              const oldest = wrappedCodeBlockKeys.values().next().value;
              if (oldest !== undefined) wrappedCodeBlockKeys.delete(oldest);
            }
            wrappedCodeBlockKeys.add(codeKey);
          } else {
            wrappedCodeBlockKeys.delete(codeKey);
          }
        }
        return;
      }
      const reuseUserBtn = ev.target?.closest?.('[data-reuse-user-turn]');
      if (reuseUserBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const key = reuseUserBtn.getAttribute('data-reuse-user-turn') || '';
        const panePs = getSplitPaneState(paneSideForTarget(reuseUserBtn));
        const promptVal = panePs.copyPrompts.get(key) || copyableUserPromptByKey.get(key) || '';
        const inp = S.$('composer-input');
        if (!promptVal || !inp) return;
        insertComposerPrefill(promptVal);
        slashPopoverActiveIdx = 0;
        closeSlashPopover();
        try {
          inp.focus({ preventScroll: true });
        } catch {
          inp.focus();
        }
        try {
          inp.setSelectionRange(inp.value.length, inp.value.length);
        } catch {}
        const prevTimer = copyButtonResetTimers.get(reuseUserBtn);
        if (prevTimer) clearTimeout(prevTimer);
        reuseUserBtn.classList.add('is-copied');
        reuseUserBtn.innerHTML = CHECK_TURN_SVG;
        reuseUserBtn.setAttribute('data-micro-tip', 'Loaded');
        reuseUserBtn.setAttribute('aria-label', 'Loaded in composer');
        S.reconcileIdeMicroTip?.();
        S.showToast?.('Loaded prompt into composer');
        const t = setTimeout(() => {
          copyButtonResetTimers.delete(reuseUserBtn);
          if (!reuseUserBtn.isConnected) return;
          reuseUserBtn.classList.remove('is-copied');
          reuseUserBtn.innerHTML = REUSE_TURN_SVG;
          reuseUserBtn.setAttribute('data-micro-tip', 'Reuse in composer');
          reuseUserBtn.setAttribute('aria-label', 'Reuse prompt in composer');
        }, 1400);
        copyButtonResetTimers.set(reuseUserBtn, t);
        return;
      }
      const copyTurnBtn = ev.target?.closest?.('[data-copy-turn]');
      const copyUserBtn = !copyTurnBtn ? ev.target?.closest?.('[data-copy-user-turn]') : null;
      const copyCodeBtn = !copyTurnBtn && !copyUserBtn ? ev.target?.closest?.('[data-copy-code-block]') : null;
      const btn = copyTurnBtn || copyUserBtn || copyCodeBtn;
      if (!btn) {
        const inlineCodeEl = ev.target?.closest?.('#view-chat .chat-stream .turn-bubble .turn-text .md-inline-code');
        if (!inlineCodeEl) return;
        if (inlineCodeEl.closest('a, button, summary, [role="button"]')) return;
        const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
        if (sel && !sel.isCollapsed && String(sel.toString() || '').length > 0) return;
        const inlinePayload = inlineCodeEl.textContent || '';
        if (!inlinePayload) return;
        ev.preventDefault();
        ev.stopPropagation();
        writeClipboardText(inlinePayload).then((ok) => {
          if (!ok) {
            S.showToast?.('Could not copy to clipboard');
            return;
          }
          if (!inlineCodeEl.isConnected) return;
          const prevTimer = copyButtonResetTimers.get(inlineCodeEl);
          if (prevTimer) clearTimeout(prevTimer);
          inlineCodeEl.classList.add('is-copied');
          inlineCodeEl.setAttribute('data-copied', '1');
          const t = setTimeout(() => {
            copyButtonResetTimers.delete(inlineCodeEl);
            if (!inlineCodeEl.isConnected) return;
            inlineCodeEl.classList.remove('is-copied');
            inlineCodeEl.removeAttribute('data-copied');
          }, 1400);
          copyButtonResetTimers.set(inlineCodeEl, t);
        });
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      let payload = '';
      let resetLabel = 'Copy response';
      if (copyTurnBtn) {
        const key = copyTurnBtn.getAttribute('data-copy-turn') || '';
        const panePs = getSplitPaneState(paneSideForTarget(copyTurnBtn));
        payload = panePs.copyTurns.get(key) || copyableTurnTextByKey.get(key) || '';
      } else if (copyUserBtn) {
        resetLabel = 'Copy prompt';
        const key = copyUserBtn.getAttribute('data-copy-user-turn') || '';
        const panePs = getSplitPaneState(paneSideForTarget(copyUserBtn));
        payload = panePs.copyPrompts.get(key) || copyableUserPromptByKey.get(key) || '';
      } else if (copyCodeBtn) {
        resetLabel = 'Copy code';
        const codeEl = copyCodeBtn.closest('.md-code-block')?.querySelector('pre > code');
        payload = codeEl ? codeEl.textContent || '' : '';
      }
      if (!payload) return;
      writeClipboardText(payload).then((ok) => {
        if (!ok) {
          S.showToast?.('Could not copy to clipboard');
          return;
        }
        const prevTimer = copyButtonResetTimers.get(btn);
        if (prevTimer) clearTimeout(prevTimer);
        btn.classList.add('is-copied');
        btn.innerHTML = CHECK_TURN_SVG;
        btn.setAttribute('data-micro-tip', 'Copied');
        btn.setAttribute('aria-label', 'Copied');
        S.reconcileIdeMicroTip?.();
        S.showToast?.('Copied to clipboard');
        const t = setTimeout(() => {
          copyButtonResetTimers.delete(btn);
          if (!btn.isConnected) return;
          btn.classList.remove('is-copied');
          btn.innerHTML = COPY_TURN_SVG;
          btn.setAttribute('data-micro-tip', resetLabel);
          btn.setAttribute('aria-label', resetLabel);
        }, 2000);
        copyButtonResetTimers.set(btn, t);
      });
    });
  }

  function renderContextPopover(ctx) {
    const sumEl = S.$('ctx-meter-summary');
    const barEl = S.$('ctx-stacked-bar');
    const listEl = S.$('ctx-breakdown-list');
    if (!sumEl || !barEl || !listEl) return;

    const overrun = Math.max(0, Number(ctx.usedTokens || 0) - Number(ctx.limitTokens || 0));
    const rem = Math.max(
      0,
      Number.isFinite(Number(ctx.remainingTokens))
        ? Number(ctx.remainingTokens)
        : Number(ctx.limitTokens || 0) - Number(ctx.usedTokens || 0)
    );
    sumEl.innerHTML =
      overrun > 0
        ? `<strong>${S.fmtInt(ctx.usedTokens)}</strong> tokens used of <strong>${S.fmtInt(ctx.limitTokens)}</strong> (${ctx.pct}%) · <span>+${S.fmtInt(overrun)} over soft target (auto-compacts next turn)</span>`
        : `<strong>${S.fmtInt(ctx.usedTokens)}</strong> tokens used of <strong>${S.fmtInt(ctx.limitTokens)}</strong> (${ctx.pct}%) · <span>${S.fmtInt(rem)} remaining</span>`;
    const bannerEl = S.$('ctx-overrun-banner');
    if (bannerEl) {
      if (ctx.isSoftOverrun && Number(ctx.hardMaxTokens || 0) > Number(ctx.limitTokens || 0)) {
        bannerEl.textContent = `Soft compaction target ${S.fmtCompact(ctx.limitTokens)} · Hard context ceiling ${S.fmtCompact(ctx.hardMaxTokens)} (+${S.fmtInt(overrun)} headroom before wall)`;
        bannerEl.hidden = false;
      } else {
        bannerEl.textContent = '';
        bannerEl.hidden = true;
      }
    }
    const bd = Array.isArray(ctx.breakdown) ? ctx.breakdown : [];
    const totalBd = Math.max(1, bd.reduce((acc, item) => acc + Number(item.tokens || 0), 0));
    const safeCssColor = (c) => (/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)$/.test(String(c || '').trim()) ? String(c).trim() : '#D9A54A');
    barEl.innerHTML = bd
      .map((item) => {
        const w = Math.max(4, Math.round((Number(item.tokens || 0) / totalBd) * 100));
        return `<div style="width:${w}%;background:${safeCssColor(item.color)}" aria-label="${S.esc(item.label)}"></div>`;
      })
      .join('');
    listEl.innerHTML = bd
      .map(
        (item) => `
        <div class="ctx-bd-item">
          <span style="display:flex;align-items:center;gap:6px">
            <span style="width:8px;height:8px;border-radius:50%;background:${safeCssColor(item.color)}"></span>
            <span>${S.esc(item.label)}</span>
          </span>
          <strong>${S.fmtCompact(item.tokens)}</strong>
        </div>
      `
      )
      .join('');
  }

  // Unsaved work per PC, at the top of Workspaces (the evening digest's unsaved-work notification opens here).
  // Each PC: every unsaved git working folder (repo, branch, owner, idle time), folders idle past the report's
  // threshold (24 h) marked amber; a PC with none shows one quiet "all saved" line; a report older than 2 h
  // says when it was last checked.
  const uwExpandedPcs = new Set();
  let composerAttachments = [];
  let slashPopoverItems = [];
  let slashPopoverActiveIdx = 0;
  let slashPopoverTrigger = null;

  // Unsent drafts, one per session (v144). The composer is one textarea shared by every session, so text or
  // attachments typed for one session used to stay in the box when another session was opened, and Send then
  // delivered them there. The box now belongs to one session at a time (composerDraftBoundKey): when the
  // selected session changes, the box is put away under the session it was typed for and the newly selected
  // session's own draft is brought back; a send clears only its own session's draft.
  // Within the page every draft is kept in memory at full size (text and files), and that is what a session
  // switch reads back. localStorage only carries drafts across a reload: text and @workspace mentions, capped
  // and pruned after 14 days, because it also holds the session cache; file data is never written there.
  const COMPOSER_DRAFTS_KEY = 'theo_composer_drafts_v1';
  const COMPOSER_DRAFT_NEW_KEY = '__new__';
  const COMPOSER_DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
  const COMPOSER_DRAFT_MAX_ENTRIES = 40;
  const COMPOSER_DRAFT_MAX_TEXT = 32000;
  const COMPOSER_DRAFT_MAX_TOTAL = 240000;
  const COMPOSER_DRAFT_MEM_MAX_ENTRIES = 200;
  const COMPOSER_DRAFT_MEM_MAX_ATT_CHARS = 64 * 1024 * 1024;
  const COMPOSER_DRAFT_ALIAS_MAX = 100;
  let composerDraftBoundKey = null;
  let composerDraftBoundSig = null;
  // Phase handoff (v156): raised by every "+ Phase N", every new draft and every change of the draft the box holds,
  // so a fill can only land in the draft it was started for.
  let phaseHandoffGen = 0;
  let composerDraftSaveTimer = 0;
  let newDraftSavedLink = { parentId: '', groupId: '', repoPrefix: '', repoKnown: false, modelOverride: null };
  const composerDraftMemByKey = new Map();
  const composerDraftAliases = new Map();
  // Unsent-draft mark (v147): the cached set of draft keys, what the surfaces last showed, and the pending redraw.
  let composerDraftMarkKeys = null;
  let composerDraftMarkShownSig = '';
  let composerDraftMarkTimer = 0; // 1 while a redraw check is queued
  let composerDraftMarkPressAt = 0; // when the pointer went down, 0 when it is up
  let composerDraftMarkDeferred = false; // a redraw check waits for the pointer to come up
  let composerDraftMarkPressFallback = 0; // ends a press whose release never arrived

  function composerDraftKeyFor(threadId) {
    const id = String(threadId || '').trim();
    return !id || id === COMPOSER_DRAFT_NEW_KEY || id === '__home__' ? COMPOSER_DRAFT_NEW_KEY : id;
  }

  // A draft-new-* session that has since received its real id answers to that id.
  function resolveComposerDraftKey(key) {
    let k = key;
    for (let i = 0; i < 8 && composerDraftAliases.has(k); i += 1) k = composerDraftAliases.get(k);
    return k;
  }

  function currentComposerDraftKey() {
    return S.isNewSessionMode?.() ? COMPOSER_DRAFT_NEW_KEY : composerDraftKeyFor(S.prefs?.selectedThreadId);
  }

  function composerDraftSig(text, atts) {
    const ids = (Array.isArray(atts) ? atts : []).map((a) => String(a?.id || a?.name || '')).join('\u0001');
    return `${String(text || '')}\u0000${ids}`;
  }

  function pruneComposerDraftItems(items, now = Date.now()) {
    const live = Object.entries(items && typeof items === 'object' ? items : {}).filter(
      ([k, d]) =>
        k &&
        d &&
        typeof d === 'object' &&
        typeof d.text === 'string' &&
        (d.text.trim() || (Array.isArray(d.refs) && d.refs.length > 0)) &&
        now - Number(d.at || 0) < COMPOSER_DRAFT_TTL_MS
    );
    live.sort((a, b) => Number(b[1].at || 0) - Number(a[1].at || 0));
    const out = {};
    let kept = 0;
    let total = 0;
    for (const [k, d] of live) {
      if (kept >= COMPOSER_DRAFT_MAX_ENTRIES) break;
      const size = d.text.length + JSON.stringify(d.refs || []).length;
      if (total + size > COMPOSER_DRAFT_MAX_TOTAL) continue;
      total += size;
      kept += 1;
      out[k] = d;
    }
    return out;
  }

  function readComposerDraftStore() {
    const raw = S.loadJson(COMPOSER_DRAFTS_KEY, null);
    return { v: 1, items: pruneComposerDraftItems(raw && typeof raw === 'object' ? raw.items : null) };
  }

  // Only @workspace mentions (no file data) are written to localStorage.
  function lightComposerAttachmentRefs(list) {
    return (Array.isArray(list) ? list : [])
      .filter((a) => a && a.kind === 'repo' && !a.dataUrl && !a.textContent)
      .slice(0, 8)
      .map((a) => ({
        id: String(a.id || ''),
        kind: 'repo',
        name: String(a.name || '').slice(0, 240),
        repoPath: String(a.repoPath || a.name || '').slice(0, 600),
        sizeLabel: String(a.sizeLabel || '').slice(0, 40)
      }))
      .filter((a) => a.name);
  }

  function composerAttachmentChars(atts) {
    return (Array.isArray(atts) ? atts : []).reduce(
      (n, a) => n + String(a?.dataUrl || '').length + String(a?.textContent || '').length,
      0
    );
  }

  // Memory stays bounded: at most 200 sessions, and when file data passes 64 MB the oldest drafts give up their
  // files first (their text and @mentions stay). The newest draft always keeps its files.
  function trimComposerDraftMemory() {
    while (composerDraftMemByKey.size > COMPOSER_DRAFT_MEM_MAX_ENTRIES) {
      composerDraftMemByKey.delete(composerDraftMemByKey.keys().next().value);
    }
    let total = 0;
    for (const entry of composerDraftMemByKey.values()) total += composerAttachmentChars(entry.atts);
    if (total <= COMPOSER_DRAFT_MEM_MAX_ATT_CHARS) return;
    const keys = Array.from(composerDraftMemByKey.keys()).slice(0, -1);
    for (const k of keys) {
      if (total <= COMPOSER_DRAFT_MEM_MAX_ATT_CHARS) break;
      // The open session's files are in the box and would not be written back while it is unchanged.
      if (k === composerDraftBoundKey) continue;
      const entry = composerDraftMemByKey.get(k);
      const heavy = composerAttachmentChars(entry?.atts);
      if (!heavy) continue;
      entry.atts = entry.atts.filter((a) => a && !a.dataUrl && !a.textContent);
      total -= heavy;
    }
  }

  function sanitizeSavedDraftRepoPrefix(raw) {
    const clean = String(raw || '').trim().slice(0, 120);
    if (!clean || /[\r\n\0]/.test(clean)) return '';
    if (S.RETIRED_WORKSPACE_IDS?.has(clean)) return '';
    return clean;
  }

  function sanitizeSavedDraftModelOverride(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const rawProv = String(raw.provider || '').trim();
    // A draft's saved model is kept for a provider a new session can be started for (Codex since Codex Phase 5).
    if (!S.SESSION_PROVIDERS.includes(rawProv)) return null;
    const prov = rawProv;
    const rawModId = String(raw.modelId || '').trim();
    const modelId = rawModId && /^[A-Za-z0-9._[\]-]{1,80}$/.test(rawModId) ? rawModId : '';
    const rawCustom = String(raw.customModel || '').trim();
    const customModel = rawCustom && /^[A-Za-z0-9.\s()-]{1,64}$/.test(rawCustom) ? rawCustom : '';
    if (!modelId && !customModel) return null;
    if (rawModId && !modelId) return null;
    const effLow = String(raw.effort || '').trim().toLowerCase();
    const effort = ['low', 'medium', 'high', 'xhigh'].includes(effLow) ? effLow : '';
    const accountId = String(raw.accountId || '').trim().slice(0, 120);
    const autoPrestaged = Boolean(accountId && raw.autoPrestaged === true);
    const fromId = autoPrestaged ? String(raw.autoPrestagedFromId || '').trim().slice(0, 120) : '';
    const trigWinRaw = autoPrestaged ? String(raw.autoPrestagedTriggerWindow || '').trim() : '';
    const trigWin = trigWinRaw === '5hr' || trigWinRaw === '7d' ? trigWinRaw : '';
    const clampPct = (v) => {
      if (v === undefined || v === null || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
    };
    const trigPct = autoPrestaged ? clampPct(raw.autoPrestagedTriggerPct) : null;
    const headPct = autoPrestaged ? clampPct(raw.autoPrestagedHeadroomPct) : null;
    return {
      provider: prov,
      modelId,
      ...(customModel ? { customModel } : {}),
      effort,
      ...(accountId ? { accountId } : {}),
      // The "active account stays" promise for a standby staged in its own folder (js/models.js markDraftOwnFolder).
      ...(accountId && raw.ownFolder === true ? { ownFolder: true } : {}),
      ...(raw.fromPhasePlanModel === true ? { fromPhasePlanModel: true } : {}),
      ...(autoPrestaged ? { autoPrestaged: true } : {}),
      ...(autoPrestaged && raw.autoPrestageOnly === true ? { autoPrestageOnly: true } : {}),
      ...(fromId ? { autoPrestagedFromId: fromId } : {}),
      ...(trigWin ? { autoPrestagedTriggerWindow: trigWin } : {}),
      ...(trigPct !== null ? { autoPrestagedTriggerPct: trigPct } : {}),
      ...(headPct !== null ? { autoPrestagedHeadroomPct: headPct } : {})
    };
  }

  // One session's draft as this page knows it: memory first, else what the last reload left in storage.
  function readComposerDraftEntry(key) {
    const mem = composerDraftMemByKey.get(key);
    if (mem) return mem;
    const saved = readComposerDraftStore().items[key] || null;
    if (!saved) return null;
    const savedMod = key === COMPOSER_DRAFT_NEW_KEY ? sanitizeSavedDraftModelOverride(saved.modelOverride) : null;
    const hasSavedRepoKey = key === COMPOSER_DRAFT_NEW_KEY && Object.prototype.hasOwnProperty.call(saved, 'repoPrefix');
    const savedRepo = hasSavedRepoKey ? sanitizeSavedDraftRepoPrefix(saved.repoPrefix) : '';
    const entry = {
      text: String(saved.text || ''),
      atts: Array.isArray(saved.refs) ? saved.refs.map((r) => ({ ...r })) : [],
      ...(key === COMPOSER_DRAFT_NEW_KEY && saved.parentId ? { parentId: String(saved.parentId).trim() } : {}),
      ...(key === COMPOSER_DRAFT_NEW_KEY && saved.groupId ? { groupId: String(saved.groupId).trim() } : {}),
      ...(hasSavedRepoKey ? { repoPrefix: savedRepo, repoKnown: true } : key === COMPOSER_DRAFT_NEW_KEY ? { repoKnown: false } : {}),
      ...(savedMod ? { modelOverride: savedMod } : {})
    };
    if (key === COMPOSER_DRAFT_NEW_KEY) {
      newDraftSavedLink = {
        parentId: entry.parentId || '',
        groupId: entry.groupId || '',
        repoPrefix: savedRepo,
        repoKnown: hasSavedRepoKey,
        modelOverride: savedMod ? { ...savedMod } : null
      };
    }
    composerDraftMemByKey.set(key, entry);
    trimComposerDraftMemory();
    noteComposerDraftMarksChanged();
    return entry;
  }

  function setSavedNewDraftLinkMeta(parentId = '', groupId = '', repoPrefix = undefined) {
    const cleanPid = String(parentId || '').trim();
    const cleanGid = String(groupId || '').trim();
    const nextRepoKnown = repoPrefix !== undefined ? true : Boolean(newDraftSavedLink.repoKnown);
    const cleanRepo =
      repoPrefix !== undefined
        ? sanitizeSavedDraftRepoPrefix(repoPrefix)
        : sanitizeSavedDraftRepoPrefix(newDraftSavedLink.repoPrefix);
    const keptMod = sanitizeSavedDraftModelOverride(newDraftSavedLink.modelOverride);
    newDraftSavedLink = {
      parentId: cleanPid,
      groupId: cleanGid,
      repoPrefix: cleanRepo,
      repoKnown: nextRepoKnown,
      modelOverride: keptMod ? { ...keptMod } : null
    };
    const mem = composerDraftMemByKey.get(COMPOSER_DRAFT_NEW_KEY);
    if (mem) {
      mem.parentId = cleanPid;
      mem.groupId = cleanGid;
      mem.repoKnown = nextRepoKnown;
      if (repoPrefix !== undefined) mem.repoPrefix = cleanRepo;
    }
    try {
      const store = readComposerDraftStore();
      const prev = store.items[COMPOSER_DRAFT_NEW_KEY];
      if (prev && (prev.text?.trim() || (prev.refs && prev.refs.length))) {
        if (cleanPid) prev.parentId = cleanPid;
        else delete prev.parentId;
        if (cleanGid) prev.groupId = cleanGid;
        else delete prev.groupId;
        if (repoPrefix !== undefined) prev.repoPrefix = cleanRepo;
        S.saveJson(COMPOSER_DRAFTS_KEY, store);
      }
    } catch {}
  }

  function syncSavedNewDraftRepoPrefix() {
    const inNew = Boolean(S.isNewSessionMode?.());
    const repoKnown = inNew ? true : Boolean(newDraftSavedLink.repoKnown);
    const repo = inNew
      ? sanitizeSavedDraftRepoPrefix(S.prefs?.composerRepoPrefix)
      : sanitizeSavedDraftRepoPrefix(newDraftSavedLink.repoPrefix);
    if (inNew) {
      splitNewPaneMeta.repoPrefix = repo;
      splitNewPaneMeta.repoKnown = true;
    }
    newDraftSavedLink = {
      parentId: String(newDraftSavedLink.parentId || '').trim(),
      groupId: String(newDraftSavedLink.groupId || '').trim(),
      repoPrefix: repo,
      repoKnown,
      modelOverride: sanitizeSavedDraftModelOverride(newDraftSavedLink.modelOverride)
    };
    const mem = composerDraftMemByKey.get(COMPOSER_DRAFT_NEW_KEY);
    if (mem && (String(mem.text || '').trim() || (Array.isArray(mem.atts) && mem.atts.length))) {
      mem.repoKnown = repoKnown;
      if (repoKnown) mem.repoPrefix = repo;
      else delete mem.repoPrefix;
    } else if (mem) {
      delete mem.repoPrefix;
      mem.repoKnown = false;
    }
    if (repoKnown) {
      try {
        const store = readComposerDraftStore();
        const prev = store.items[COMPOSER_DRAFT_NEW_KEY];
        if (prev && (prev.text?.trim() || (prev.refs && prev.refs.length))) {
          prev.repoPrefix = repo;
          S.saveJson(COMPOSER_DRAFTS_KEY, store);
        }
      } catch {}
    }
  }

  function syncSavedNewDraftModelOverride() {
    const mod = sanitizeSavedDraftModelOverride(S.newDraftModelOverride);
    newDraftSavedLink = {
      parentId: String(newDraftSavedLink.parentId || '').trim(),
      groupId: String(newDraftSavedLink.groupId || '').trim(),
      repoPrefix: sanitizeSavedDraftRepoPrefix(newDraftSavedLink.repoPrefix),
      repoKnown: Boolean(newDraftSavedLink.repoKnown),
      modelOverride: mod ? { ...mod } : null
    };
    const mem = composerDraftMemByKey.get(COMPOSER_DRAFT_NEW_KEY);
    if (mem) {
      if (mod) mem.modelOverride = { ...mod };
      else delete mem.modelOverride;
    }
    try {
      const store = readComposerDraftStore();
      const prev = store.items[COMPOSER_DRAFT_NEW_KEY];
      if (prev && (prev.text?.trim() || (prev.refs && prev.refs.length))) {
        if (mod) prev.modelOverride = { ...mod };
        else delete prev.modelOverride;
        S.saveJson(COMPOSER_DRAFTS_KEY, store);
      }
    } catch {}
  }

  function clearSavedNewDraftModelOverride() {
    newDraftSavedLink = {
      parentId: String(newDraftSavedLink.parentId || '').trim(),
      groupId: String(newDraftSavedLink.groupId || '').trim(),
      repoPrefix: sanitizeSavedDraftRepoPrefix(newDraftSavedLink.repoPrefix),
      repoKnown: Boolean(newDraftSavedLink.repoKnown),
      modelOverride: null
    };
    const mem = composerDraftMemByKey.get(COMPOSER_DRAFT_NEW_KEY);
    if (mem) delete mem.modelOverride;
    try {
      const store = readComposerDraftStore();
      const prev = store.items[COMPOSER_DRAFT_NEW_KEY];
      if (prev && prev.modelOverride) {
        delete prev.modelOverride;
        S.saveJson(COMPOSER_DRAFTS_KEY, store);
      }
    } catch {}
  }

  function clearSavedNewDraftLinkMeta({ keepGroup = false, clearRepo = false } = {}) {
    const keptMod = sanitizeSavedDraftModelOverride(newDraftSavedLink.modelOverride);
    newDraftSavedLink = {
      parentId: '',
      groupId: keepGroup ? String(newDraftSavedLink.groupId || '').trim() : '',
      repoPrefix: clearRepo ? '' : sanitizeSavedDraftRepoPrefix(newDraftSavedLink.repoPrefix),
      repoKnown: clearRepo ? false : Boolean(newDraftSavedLink.repoKnown),
      modelOverride: keptMod ? { ...keptMod } : null
    };
    const mem = composerDraftMemByKey.get(COMPOSER_DRAFT_NEW_KEY);
    if (mem) {
      mem.parentId = '';
      if (!keepGroup) mem.groupId = '';
      if (clearRepo) {
        delete mem.repoPrefix;
        mem.repoKnown = false;
      }
    }
    try {
      const store = readComposerDraftStore();
      const prev = store.items[COMPOSER_DRAFT_NEW_KEY];
      if (prev) {
        delete prev.parentId;
        if (!keepGroup) delete prev.groupId;
        if (clearRepo) delete prev.repoPrefix;
        S.saveJson(COMPOSER_DRAFTS_KEY, store);
      }
    } catch {}
  }

  // The new-session draft as it stands, read only: the box while it holds that draft, else the saved entry. Say yes on
  // the release tiers card (js/views.js startTierYesSession) reads it before it touches the draft.
  function peekNewSessionDraft() {
    const inp = S.$('composer-input');
    if (inp && composerDraftBoundKey === COMPOSER_DRAFT_NEW_KEY) {
      return { text: String(inp.value || ''), atts: composerAttachments.length };
    }
    const entry = readComposerDraftEntry(COMPOSER_DRAFT_NEW_KEY);
    return { text: String(entry?.text || ''), atts: Array.isArray(entry?.atts) ? entry.atts.length : 0 };
  }

  // The provider the shared new-session draft was typed for, when it has saved text (Home and the new-session view share
  // it): prefs.newDraftTabProv, kept by the new-session view and set to Antigravity when text starts on Home
  // (writeComposerDraftEntry). '' with no saved text. Reads the saved copy only (no marks, no load side effects), so a
  // render can ask; red-team round 3 on the last-tab fix (Home showed and sent a Claude draft as Antigravity).
  function sharedNewDraftProvider() {
    const entry = composerDraftMemByKey.get(COMPOSER_DRAFT_NEW_KEY) || readComposerDraftStore().items[COMPOSER_DRAFT_NEW_KEY] || null;
    const hasText = Boolean(
      entry && (String(entry.text || '').trim() || (entry.atts && entry.atts.length) || (entry.refs && entry.refs.length))
    );
    if (!hasText) return '';
    const prov = S.prefs?.newDraftTabProv;
    // Any provider a new session starts for (Codex since Phase 5): a Codex draft left on Home is still Codex's.
    return S.SESSION_PROVIDERS.includes(prov) ? prov : '';
  }

  // The composer has one live new-session slot. Keep a displaced linked draft under
  // its parent, with the same lifetime and attachment limits as any other draft.
  function parkLinkedDraft(parentId) {
    const key = '__linked__:' + parentId;
    const live = COMPOSER_DRAFT_NEW_KEY;
    const entry = readComposerDraftEntry(live);
    const provider = S.newSessionProviderOfMode(S.prefs.composerMode) || sharedNewDraftProvider();
    const hasContent = Boolean(entry?.text.trim() || entry?.atts.length);
    if (hasContent) {
      const store = readComposerDraftStore();
      composerDraftMemByKey.set(key, { ...entry, provider });
      if (store.items[live]) {
        store.items[key] = { ...store.items[live], provider };
        delete store.items[live];
        S.saveJson(COMPOSER_DRAFTS_KEY, store);
      }
    }
    clearComposerDraft(live);
    S.newDraftModelOverride = null;
    splitNewPaneMeta = { ...newDraftSavedLink };
    if (composerDraftBoundKey === live) loadComposerDraftInto(live);
    return hasContent;
  }

  function resumeLinkedDraft(parentId) {
    const key = '__linked__:' + parentId;
    const store = readComposerDraftStore();
    const entry = composerDraftMemByKey.get(key) || store.items[key];
    if (!entry?.provider) return false;
    flushComposerDraftSave();
    if (getSavedNewDraftLinkMeta().hasContent) {
      S.showToast('Finish or clear the current draft before reopening the saved linked draft.');
      return true;
    }
    if (!S.canStartProviderSession(entry.provider)) {
      S.showToast('The provider for this linked draft is unavailable. Your draft is saved.');
      return true;
    }
    S.enterNewSessionMode(entry.provider, {
      parentId, groupId: entry.groupId || '', repoPrefix: sanitizeSavedDraftRepoPrefix(entry.repoPrefix)
    });
    S.newDraftModelOverride = sanitizeSavedDraftModelOverride(entry.modelOverride);
    mergeIntoComposerDraft(COMPOSER_DRAFT_NEW_KEY, entry.text, entry.atts || entry.refs);
    clearComposerDraft(key);
    S.renderChatView(true);
    S.renderIdeSidebar();
    S.renderSessionsView?.();
    return true;
  }

  function getSavedNewDraftLinkMeta() {
    const inp = S.$('composer-input');
    const isLiveNew = Boolean(inp && composerDraftBoundKey === COMPOSER_DRAFT_NEW_KEY);
    const entry = readComposerDraftEntry(COMPOSER_DRAFT_NEW_KEY);
    const liveHasContent = isLiveNew && Boolean(String(inp.value || '').trim() || composerAttachments.length);
    const storedHasContent = Boolean(entry && (String(entry.text || '').trim() || (entry.atts && entry.atts.length)));
    const liveNewKnown = Boolean(isLiveNew && S.isNewSessionMode?.());
    const repoKnown = liveNewKnown
      ? true
      : storedHasContent
        ? Boolean(entry?.repoKnown)
        : Boolean(newDraftSavedLink.repoKnown);
    return {
      hasContent: liveHasContent || storedHasContent,
      parentId: String(entry?.parentId || newDraftSavedLink.parentId || '').trim(),
      groupId: String(entry?.groupId || newDraftSavedLink.groupId || '').trim(),
      repoKnown,
      repoPrefix: sanitizeSavedDraftRepoPrefix(
        liveNewKnown
          ? S.prefs?.composerRepoPrefix
          : storedHasContent
            ? entry?.repoPrefix || ''
            : newDraftSavedLink.repoPrefix
      ),
      modelOverride: sanitizeSavedDraftModelOverride(entry?.modelOverride || newDraftSavedLink.modelOverride)
    };
  }

  // Saves one session's draft in memory at full size (an empty draft is kept as an empty entry, so a stale stored
  // copy can never come back in this page) and, capped and best effort, in localStorage for reloads.
  function writeComposerDraftEntry(key, text, attachments) {
    if (!key) return;
    const fullText = String(text || '');
    const fullAtts = Array.isArray(attachments) ? attachments.filter(Boolean) : [];
    const hasDraftBody = Boolean(fullText.trim() || fullAtts.length);
    const isNewKey = key === COMPOSER_DRAFT_NEW_KEY;
    const prevHomeEntry = isNewKey && !S.isNewSessionMode?.() && S.prefs?.selectedThreadId === '__home__'
      ? composerDraftMemByKey.get(key) || readComposerDraftStore().items[key] || null
      : null;
    if (isNewKey && !hasDraftBody && prevHomeEntry && prevHomeEntry.repoPrefix && S.prefs.composerRepoPrefix === prevHomeEntry.repoPrefix) {
      S.prefs.composerRepoPrefix = '';
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      const folderEl = S.$('chat-folder-pill');
      if (folderEl) folderEl.textContent = 'Workspace';
      syncComposerRoutingSelectors(null, false);
    }
    // Text that starts on Home is Home's: Antigravity, unlinked, on Home's model. The shared draft's provider is set so
    // and a link or model an empty new session left behind is dropped (red-team rounds 3 and 4: a provider left over
    // sent Home's text to Claude, a group left over sent it into that group), read before this write replaces the saved
    // copy. A draft typed elsewhere and edited on Home keeps its own (sharedNewDraftProvider).
    if (isNewKey && hasDraftBody && !S.isNewSessionMode?.() && S.prefs?.selectedThreadId === '__home__') {
      const prevEntry = prevHomeEntry;
      const prevHadText = Boolean(
        prevEntry &&
          (String(prevEntry.text || '').trim() || (prevEntry.atts && prevEntry.atts.length) || (prevEntry.refs && prevEntry.refs.length))
      );
      if (!prevHadText) {
        newDraftSavedLink = { parentId: '', groupId: '', repoPrefix: '', repoKnown: true, modelOverride: null };
        if (/*parity:open_session_and_draft*/ /*codex:as-claude*/ S.prefs.newDraftTabProv !== 'antigravity') {
          S.prefs.newDraftTabProv = 'antigravity';
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      }
    }
    // In the new-session view the link it shows is the draft's (prefs); a link kept from an earlier empty new session
    // is not (red-team round 4: text typed in an unlinked new session was saved into the group a new session left
    // empty before had). Elsewhere (Home, a kept draft) the saved link stands.
    const inNewSessionView = Boolean(S.isNewSessionMode?.());
    const effPid = isNewKey && hasDraftBody
      ? String((inNewSessionView ? S.prefs?.newSessionParentId : newDraftSavedLink.parentId) || '').trim()
      : '';
    const effGid = isNewKey && hasDraftBody
      ? String((inNewSessionView ? S.prefs?.newSessionGroupId : newDraftSavedLink.groupId) || '').trim()
      : '';
    const effRepoKnown = isNewKey && hasDraftBody
      ? Boolean(inNewSessionView || newDraftSavedLink.repoKnown)
      : false;
    const effRepo = isNewKey && hasDraftBody && effRepoKnown
      ? sanitizeSavedDraftRepoPrefix(inNewSessionView ? S.prefs?.composerRepoPrefix : newDraftSavedLink.repoPrefix)
      : '';
    const effMod = isNewKey && hasDraftBody
      ? sanitizeSavedDraftModelOverride(
          (S.isNewSessionMode?.() ? S.newDraftModelOverride : null) || newDraftSavedLink.modelOverride
        )
      : null;
    if (isNewKey && hasDraftBody) {
      newDraftSavedLink = {
        parentId: effPid,
        groupId: effGid,
        repoPrefix: effRepo,
        repoKnown: effRepoKnown,
        modelOverride: effMod ? { ...effMod } : null
      };
    } else if (isNewKey) {
      newDraftSavedLink = { parentId: '', groupId: '', repoPrefix: '', repoKnown: false, modelOverride: null };
    }
    composerDraftMemByKey.delete(key);
    composerDraftMemByKey.set(key, {
      text: fullText,
      atts: fullAtts.slice(),
      ...(effPid ? { parentId: effPid } : {}),
      ...(effGid ? { groupId: effGid } : {}),
      ...(isNewKey ? (effRepoKnown ? { repoPrefix: effRepo, repoKnown: true } : { repoKnown: false }) : {}),
      ...(effMod ? { modelOverride: effMod } : {})
    });
    trimComposerDraftMemory();
    try {
      const store = readComposerDraftStore();
      const cleanText = fullText.slice(0, COMPOSER_DRAFT_MAX_TEXT);
      const refs = lightComposerAttachmentRefs(fullAtts);
      const prev = store.items[key] || null;
      if (cleanText.trim() || refs.length) {
        const prevRepoMatched =
          !isNewKey ||
          (effRepoKnown
            ? Boolean(prev && Object.prototype.hasOwnProperty.call(prev, 'repoPrefix') && String(prev.repoPrefix || '') === effRepo)
            : !prev || !Object.prototype.hasOwnProperty.call(prev, 'repoPrefix'));
        if (
          prev &&
          prev.text === cleanText &&
          JSON.stringify(prev.refs || []) === JSON.stringify(refs) &&
          String(prev.parentId || '') === effPid &&
          String(prev.groupId || '') === effGid &&
          prevRepoMatched &&
          JSON.stringify(prev.modelOverride || null) === JSON.stringify(effMod)
        ) {
          return;
        }
        store.items[key] = {
          text: cleanText,
          refs,
          ...(effPid ? { parentId: effPid } : {}),
          ...(effGid ? { groupId: effGid } : {}),
          ...(effRepoKnown ? { repoPrefix: effRepo } : {}),
          ...(effMod ? { modelOverride: effMod } : {}),
          at: Date.now()
        };
      } else {
        if (!prev) return;
        delete store.items[key];
      }
      store.items = pruneComposerDraftItems(store.items);
      S.saveJson(COMPOSER_DRAFTS_KEY, store);
    } catch {
      // Storage refused the copy; the memory copy above still holds the draft.
    } finally {
      noteComposerDraftMarksChanged();
    }
  }

  function resizeComposerInput(inp) {
    if (!inp) return;
    inp.style.height = 'auto';
    if (!inp.value) {
      delete inp.dataset.draftResizePending;
      return;
    }
    if (inp.scrollHeight > 0) {
      inp.style.height = `${Math.min(140, inp.scrollHeight)}px`;
      delete inp.dataset.draftResizePending;
    } else {
      // The box is not laid out (chat view hidden): it is sized the next time the chat view renders.
      inp.dataset.draftResizePending = '1';
    }
  }

  // Box -> its session's draft. A box unchanged since it was loaded or saved writes nothing, so an idle window
  // never overwrites or deletes a draft another window saved for the same session.
  function stashComposerDraft(key) {
    const inp = S.$('composer-input');
    if (!inp || !key) return;
    const sig = composerDraftSig(inp.value, composerAttachments);
    if (key === composerDraftBoundKey && sig === composerDraftBoundSig) return;
    writeComposerDraftEntry(key, inp.value, composerAttachments);
    if (key === composerDraftBoundKey) composerDraftBoundSig = sig;
  }

  // The caller has already bound the box to `key`.
  function loadComposerDraftInto(key) {
    const inp = S.$('composer-input');
    if (!inp) return;
    const entry = readComposerDraftEntry(key);
    if (key === COMPOSER_DRAFT_NEW_KEY && S.isNewSessionMode?.()) {
      const hasSavedContent = Boolean(entry && (String(entry.text || '').trim() || (entry.atts && entry.atts.length)));
      if (hasSavedContent && entry.repoKnown && !S.prefs.composerRepoPrefix && entry.repoPrefix) {
        S.prefs.composerRepoPrefix = entry.repoPrefix;
        S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      }
      if (!S.newDraftModelOverride && entry?.modelOverride) {
        const curProv = S.newSessionProviderOfMode(S.prefs?.composerMode) || 'antigravity';
        if (entry.modelOverride.provider === curProv) {
          S.newDraftModelOverride = { ...entry.modelOverride };
          const compModelEl = S.$('composer-model-label');
          if (compModelEl && typeof S.getEffectiveSessionModelConfig === 'function') {
            compModelEl.textContent = S.getEffectiveSessionModelConfig(null, curProv, true).displayLabel;
          }
        }
      }
    }
    inp.value = entry ? entry.text : '';
    composerAttachments = entry ? entry.atts.slice() : [];
    composerDraftBoundSig = composerDraftSig(inp.value, composerAttachments);
    resizeComposerInput(inp);
    closeSlashPopover();
    renderComposerAttachments();
  }

  // Binds the box to the selected session. Returns 'moved' when text or files typed for the previous session were
  // put away, 'shown' when only the newly selected session's own draft appeared, and false when nothing visible
  // changed, so a send that raced a session change can stop instead of delivering text to the wrong session.
  function syncComposerDraftBinding() {
    S.syncOrchestrationThread?.();
    const inp = S.$('composer-input');
    if (!inp) return false;
    const key = currentComposerDraftKey();
    if (
      key === COMPOSER_DRAFT_NEW_KEY &&
      S.isNewSessionMode?.() &&
      !newDraftSavedLink.parentId &&
      S.prefs?.newSessionParentId
    ) {
      newDraftSavedLink = {
        parentId: String(S.prefs.newSessionParentId || '').trim(),
        groupId: String(S.prefs.newSessionGroupId || '').trim(),
        repoPrefix: sanitizeSavedDraftRepoPrefix(S.prefs.composerRepoPrefix),
        repoKnown: true,
        modelOverride: sanitizeSavedDraftModelOverride(S.newDraftModelOverride) || newDraftSavedLink.modelOverride || null
      };
    }
    if (composerDraftBoundKey === key) {
      if (inp.dataset.draftResizePending === '1' && inp.scrollHeight > 0) resizeComposerInput(inp);
      return false;
    }
    const hadContent = Boolean(String(inp.value || '').trim() || composerAttachments.length);
    if (composerDraftBoundKey === null) {
      composerDraftBoundKey = key;
      // The draft marks read the open session from its box, so a change of open session is a change for them.
      noteComposerDraftMarksChanged();
      if (hadContent) {
        stashComposerDraft(key);
      } else {
        loadComposerDraftInto(key);
      }
      return false;
    }
    clearTimeout(composerDraftSaveTimer);
    composerDraftSaveTimer = 0;
    stashComposerDraft(composerDraftBoundKey);
    composerDraftBoundKey = key;
    // The box now holds another draft: a phase handoff on its way is for the one put away (v156).
    phaseHandoffGen += 1;
    noteComposerDraftMarksChanged();
    loadComposerDraftInto(key);
    if (hadContent) return 'moved';
    return String(inp.value || '').trim() || composerAttachments.length ? 'shown' : false;
  }

  function flushComposerDraftSave() {
    clearTimeout(composerDraftSaveTimer);
    composerDraftSaveTimer = 0;
    if (composerDraftBoundKey === null) return;
    stashComposerDraft(composerDraftBoundKey);
  }

  function scheduleComposerDraftSave() {
    if (composerDraftBoundKey === null) return;
    clearTimeout(composerDraftSaveTimer);
    composerDraftSaveTimer = setTimeout(flushComposerDraftSave, 400);
  }

  function clearComposerDraft(key) {
    if (!key) return;
    clearTimeout(composerDraftSaveTimer);
    composerDraftSaveTimer = 0;
    if (key === COMPOSER_DRAFT_NEW_KEY) {
      newDraftSavedLink = { parentId: '', groupId: '', repoPrefix: '', repoKnown: false, modelOverride: null };
    }
    writeComposerDraftEntry(key, '', []);
    if (key === composerDraftBoundKey) composerDraftBoundSig = composerDraftSig('', []);
  }

  // Puts text (and attachments) back into one session's draft: into the box when the box belongs to that
  // session, otherwise into its saved draft. Restored text goes first and anything typed since is kept below it;
  // restored attachments go first unless `attachAtEnd`.
  function mergeIntoComposerDraft(rawKey, text, attachments = [], { onlyIfEmpty = false, attachAtEnd = false } = {}) {
    const key = rawKey ? resolveComposerDraftKey(rawKey) : rawKey;
    const addText = String(text || '');
    const addAtts = Array.isArray(attachments) ? attachments.filter(Boolean) : [];
    if (!key || (!addText.trim() && !addAtts.length)) return;
    const inp = S.$('composer-input');
    const isLive = Boolean(inp && composerDraftBoundKey === key);
    const cur = isLive ? null : readComposerDraftEntry(key);
    const curText = isLive ? String(inp.value || '') : String(cur?.text || '');
    if (onlyIfEmpty && curText.trim()) return;
    const curAtts = isLive ? composerAttachments : cur?.atts || [];
    const nextText = !curText.trim() ? addText : addText.trim() ? `${addText}\n\n${curText}` : curText;
    const seenIds = new Set();
    const nextAtts = [];
    for (const a of attachAtEnd ? [...curAtts, ...addAtts] : [...addAtts, ...curAtts]) {
      const id = String(a?.id || '');
      if (!a || (id && seenIds.has(id))) continue;
      if (id) seenIds.add(id);
      nextAtts.push(a);
    }
    if (isLive) {
      inp.value = nextText;
      composerAttachments = nextAtts;
      resizeComposerInput(inp);
      renderComposerAttachments();
    }
    writeComposerDraftEntry(key, nextText, nextAtts);
    if (isLive) composerDraftBoundSig = composerDraftSig(nextText, nextAtts);
  }

  // Puts text into one session's draft just before `anchor`, a line THEO wrote there itself. Nothing changes unless
  // the anchor still starts a line, exactly once (the owner may have deleted, rewritten or typed onto it), and,
  // with `requireText`, that text is still in the draft too; so text typed anywhere else is kept. In the box the
  // text goes in with setRangeText, which keeps the caret and selection on the owner's own text. Returns true when
  // the text went in.
  function insertIntoComposerDraftBefore(rawKey, anchor, text, { requireText = '' } = {}) {
    const key = rawKey ? resolveComposerDraftKey(rawKey) : rawKey;
    const add = String(text || '');
    const mark = String(anchor || '');
    if (!key || !mark || !add.trim()) return false;
    // Dictation writes into the box as it hears; an insert now would be overwritten or split a word.
    if (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder) return false;
    const inp = S.$('composer-input');
    const isLive = Boolean(inp && composerDraftBoundKey === key);
    const cur = isLive ? null : readComposerDraftEntry(key);
    const curText = isLive ? String(inp.value || '') : String(cur?.text || '');
    const at = curText.indexOf(mark);
    if (at < 0 || curText.indexOf(mark, at + mark.length) >= 0) return false;
    if (at > 0 && curText[at - 1] !== '\n') return false;
    if (requireText && !curText.includes(String(requireText))) return false;
    if (curText.includes(add.trim())) return false;
    const nextText = `${curText.slice(0, at)}${add}${curText.slice(at)}`;
    const atts = isLive ? composerAttachments : cur?.atts || [];
    if (isLive) {
      if (typeof inp.setRangeText === 'function') {
        inp.setRangeText(add, at, at, 'preserve');
      } else {
        inp.value = nextText;
      }
      resizeComposerInput(inp);
      updateComposerActionButton();
    }
    writeComposerDraftEntry(key, nextText, atts);
    if (isLive) composerDraftBoundSig = composerDraftSig(nextText, atts);
    return true;
  }

  // A button that writes into the box adds to what is there instead of replacing it, since the box may hold a
  // restored draft. A /command or [repo] tag goes in front; other text goes below. Pressing it twice adds nothing.
  function insertComposerPrefill(text, { position = 'append' } = {}) {
    const inp = S.$('composer-input');
    const add = String(text || '');
    if (!inp || !add.trim()) return inp;
    if (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder) {
      stopVoiceDictation({ abortImmediately: true });
    }
    const cur = String(inp.value || '');
    if (!cur.trim()) {
      inp.value = add;
    } else if (position === 'prefix') {
      if (!cur.startsWith(add.trim())) inp.value = `${add}${cur.replace(/^\s+/, '')}`;
    } else if (!cur.includes(add.trim())) {
      inp.value = `${cur.replace(/\s+$/, '')}\n\n${add}`;
    }
    resizeComposerInput(inp);
    updateComposerActionButton();
    scheduleComposerDraftSave();
    return inp;
  }

  // A draft session (draft-new-*) received its real id: its draft, and the box if it holds that draft, move along,
  // and a send still in flight from the old id restores its text under the new one.
  function migrateComposerDraftKey(fromId, toId) {
    const from = composerDraftKeyFor(fromId);
    const to = composerDraftKeyFor(toId);
    if (!String(fromId || '').trim() || !String(toId || '').trim() || from === to) return;
    composerDraftAliases.delete(from);
    composerDraftAliases.set(from, to);
    while (composerDraftAliases.size > COMPOSER_DRAFT_ALIAS_MAX) {
      composerDraftAliases.delete(composerDraftAliases.keys().next().value);
    }
    if (composerDraftBoundKey === from) {
      const other = readComposerDraftEntry(to);
      composerDraftBoundKey = to;
      composerDraftBoundSig = null;
      writeComposerDraftEntry(from, '', []);
      mergeIntoComposerDraft(to, other?.text || '', other?.atts || []);
      stashComposerDraft(to);
      return;
    }
    const moved = readComposerDraftEntry(from);
    if (!moved || (!moved.text.trim() && !moved.atts.length)) return;
    writeComposerDraftEntry(from, '', []);
    mergeIntoComposerDraft(to, moved.text, moved.atts);
  }

  // Another window changed saved drafts (sent one, typed one): this page forgets its copy of each session that
  // window changed, so opening that session here shows the newer draft rather than text that may already have been
  // sent. Kept: the session open in this page's box, and drafts holding files (those never reach storage).
  window.addEventListener('storage', (ev) => {
    if (ev.key !== COMPOSER_DRAFTS_KEY) return;
    let oldItems = {};
    let newItems = {};
    try {
      oldItems = JSON.parse(ev.oldValue || '{}')?.items || {};
    } catch {}
    try {
      newItems = JSON.parse(ev.newValue || '{}')?.items || {};
    } catch {}
    for (const k of new Set([...Object.keys(oldItems), ...Object.keys(newItems)])) {
      if (k === composerDraftBoundKey) continue;
      if (JSON.stringify(oldItems[k] || null) === JSON.stringify(newItems[k] || null)) continue;
      if (k === COMPOSER_DRAFT_NEW_KEY && !newItems[k]) {
        newDraftSavedLink = { parentId: '', groupId: '', repoPrefix: '', repoKnown: false, modelOverride: null };
      }
      const mem = composerDraftMemByKey.get(k);
      if (mem && !mem.atts.some((a) => a && (a.dataUrl || a.textContent))) composerDraftMemByKey.delete(k);
    }
    noteComposerDraftMarksChanged();
  });

  // Unsent-draft mark (v147). Since v144 a draft is out of sight until its session is opened, so session rows,
  // editor tabs and Sessions cards show a small pencil while their session holds unsent text or files. The open
  // session gets it too, as an editor shows a changed file on its own tab. The keys holding a draft are worked
  // out from the same memory and storage copies a session switch reads (memory wins where it has an entry); a
  // change to them redraws those surfaces once, and only when the set of sessions with a draft actually changed.
  function collectComposerDraftMarkKeys() {
    const keys = new Set();
    let stored = {};
    try {
      stored = readComposerDraftStore().items;
    } catch {}
    for (const k of Object.keys(stored)) {
      // The open session follows its own box: a copy another window saved for it is not in the box (the box is
      // only reloaded on a session change), so it does not mark this window's open session.
      if (k === composerDraftBoundKey) continue;
      if (!composerDraftMemByKey.has(k)) keys.add(k);
    }
    for (const [k, entry] of composerDraftMemByKey) {
      if (entry && (String(entry.text || '').trim() || (Array.isArray(entry.atts) && entry.atts.length > 0))) keys.add(k);
    }
    return keys;
  }

  function composerDraftMarkSigOf(keys) {
    return Array.from(keys).sort().join('\u0000');
  }

  function sessionHasComposerDraft(threadId) {
    const id = String(threadId || '').trim();
    if (!id) return false;
    if (!composerDraftMarkKeys) composerDraftMarkKeys = collectComposerDraftMarkKeys();
    const key = composerDraftKeyFor(id);
    return composerDraftMarkKeys.has(key) || composerDraftMarkKeys.has(resolveComposerDraftKey(key));
  }

  function refreshComposerDraftMarks() {
    composerDraftMarkTimer = 0;
    // A press is in progress (its mousedown may be what blurred the box and saved the draft): wait for the release,
    // so a mark appearing does not move a tab or row under that press and lose its click.
    const heldMs = composerDraftMarkPressAt ? Date.now() - composerDraftMarkPressAt : -1;
    if (heldMs >= 0 && heldMs < 5000) {
      if (!composerDraftMarkDeferred) {
        composerDraftMarkDeferred = true;
        // A release the page never hears of (pointer let go outside the window) still lets the mark through.
        clearTimeout(composerDraftMarkPressFallback);
        composerDraftMarkPressFallback = setTimeout(endComposerDraftMarkPress, 5000 - heldMs + 20);
      }
      return;
    }
    composerDraftMarkKeys = collectComposerDraftMarkKeys();
    const sig = `${composerDraftMarkSigOf(composerDraftMarkKeys)}\u0001${S.getLinkedNewDraftRenderSig?.() || ''}`;
    if (sig === composerDraftMarkShownSig) return;
    composerDraftMarkShownSig = sig;
    for (const redraw of [S.renderIdeSidebar, S.syncAndRenderEditorTabs, S.renderSessionsView]) {
      try {
        if (typeof redraw === 'function') redraw();
      } catch (err) {
        console.warn('[THEO] Draft mark redraw failed:', err?.message || err);
      }
    }
  }

  // A microtask runs once the current task (a save, a send, a render) has finished and before any timer, so the
  // mark appears with the save that caused it, several writes in one task cost one check, and the redraw never runs
  // inside a render that is still building the sidebar.
  function noteComposerDraftMarksChanged() {
    composerDraftMarkKeys = null;
    if (composerDraftMarkTimer) return;
    composerDraftMarkTimer = 1;
    queueMicrotask(refreshComposerDraftMarks);
  }

  // After the release the redraw waits one more task, so the click that belongs to the press is dispatched first.
  function endComposerDraftMarkPress() {
    composerDraftMarkPressAt = 0;
    clearTimeout(composerDraftMarkPressFallback);
    composerDraftMarkPressFallback = 0;
    if (!composerDraftMarkDeferred) return;
    composerDraftMarkDeferred = false;
    setTimeout(noteComposerDraftMarksChanged, 0);
  }
  window.addEventListener('pointerdown', () => { composerDraftMarkPressAt = Date.now(); }, true);
  window.addEventListener('pointerup', endComposerDraftMarkPress, true);
  window.addEventListener('pointercancel', endComposerDraftMarkPress, true);
  window.addEventListener('blur', endComposerDraftMarkPress);

  try {
    composerDraftMarkShownSig = composerDraftMarkSigOf(collectComposerDraftMarkKeys());
  } catch {}

  const SLASH_COMMAND_CATALOG = [
    { id: '/compact', label: '/compact', desc: 'Summarize context window & free tokens', kind: 'action', act: 'compact', baseWeight: 95 },
    { id: '/plan', label: '/plan', desc: 'Draft a step-by-step architecture & implementation plan', kind: 'prompt', insert: '/plan ', baseWeight: 88 },
    { id: '/boost', label: '/boost', desc: 'Deep multi-perspective reasoning & rigorous verification', kind: 'prompt', insert: '/boost ', baseWeight: 84 },
    { id: '/goal', label: '/goal', desc: 'Autonomous thorough execution until goal is achieved', kind: 'prompt', insert: '/goal ', baseWeight: 80 },
    { id: '/recommend', label: '/recommend', desc: 'Recommend best account, model & effort across signed-in pools', kind: 'action', act: 'recommend', baseWeight: 79 },
    { id: '/new-agy', label: '/new-agy', desc: 'Start a fresh Google Antigravity session tab', kind: 'action', act: 'new-agy', baseWeight: 76 },
    { id: '/new-claude', label: '/new-claude', desc: 'Start a fresh Claude Code session tab', kind: 'action', act: 'new-claude', baseWeight: 74 },
    { id: '/new-codex', label: '/new-codex', desc: 'Start a fresh Codex session tab', kind: 'action', act: 'new-codex', baseWeight: 73.8 },
    { id: '/opus-audit', label: '/opus-audit', desc: 'Route Cross-Check to healthiest Opus 5.5 pool', kind: 'action', act: 'opus-audit', baseWeight: 73.5 },
    { id: '/opus-propagate', label: '/opus-propagate', desc: 'Route 5-vertical propagation to healthiest Opus 5.5 pool', kind: 'action', act: 'opus-propagate', baseWeight: 73.4 },
    { id: '/opus-prose', label: '/opus-prose', desc: 'Route EN | عربي | FR or docs to healthiest Opus 5.5 pool', kind: 'action', act: 'opus-prose', baseWeight: 73.3 },
    { id: '/mode-bypass', label: '/mode-bypass', desc: 'Fleet Claude Mode: Bypass (full control across every PC)', kind: 'action', act: 'claude-mode-bypass', baseWeight: 73 },
    { id: '/mode-auto', label: '/mode-auto', desc: 'Fleet Claude Mode: Auto (classifier safety check across every PC)', kind: 'action', act: 'claude-mode-auto', baseWeight: 71 },
    { id: '/mode-plan', label: '/mode-plan', desc: 'Fleet Claude Mode: Plan (read-only planning across every PC)', kind: 'action', act: 'claude-mode-plan', baseWeight: 70 },
    { id: '/inspector', label: '/inspector', desc: 'Toggle Split Inspector (Files & Preview, Git, Tasks & Outline)', kind: 'action', act: 'inspector', baseWeight: 72 },
    { id: '/bgtasks', label: '/bgtasks', desc: 'Inspect live background tasks & subagents', kind: 'action', act: 'bgtasks', baseWeight: 68 },
    { id: '/stop', label: '/stop', desc: 'Interrupt the currently running session', kind: 'action', act: 'stop', baseWeight: 64 },
    { id: '/sync', label: '/sync', desc: 'Force immediate Bridge & Cloud Relay sync', kind: 'action', act: 'sync', baseWeight: 60 },
    { id: '/palette', label: '/palette', desc: 'Switch Color Palette (Graphite, Velvet, Espresso, Daylight)', kind: 'action', act: 'palette', baseWeight: 56 },
    { id: '/theme', label: '/theme', desc: 'Toggle between Dark and Daylight themes', kind: 'action', act: 'theme', baseWeight: 52 }
  ];

  function closeSlashPopover() {
    const pop = S.$('composer-slash-popover');
    if (pop) {
      pop.hidden = true;
      if (S.domPatch?.clear) S.domPatch.clear(pop);
      else pop.textContent = '';
    }
    slashPopoverItems = [];
    slashPopoverActiveIdx = 0;
    slashPopoverTrigger = null;
    syncComposerPromptSuggestions();
  }

  function attachMentionItemToComposer({ name, repoPath = '', kind = 'repo', sizeLabel = 'workspace' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return;
    const exists = composerAttachments.some(
      (a) => a && a.kind === kind && String(a.name || '').toLowerCase() === cleanName.toLowerCase()
    );
    if (!exists) {
      composerAttachments.push({
        id: `att-mention-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        name: cleanName,
        repoPath: repoPath || cleanName,
        sizeLabel
      });
      renderComposerAttachments();
    }
  }

  function detectComposerTrigger(inp) {
    if (!inp) return null;
    const val = String(inp.value || '');
    const caret = typeof inp.selectionStart === 'number' ? inp.selectionStart : val.length;
    const before = val.slice(0, caret);

    // Leading slash command: "/..." at very start of input (no spaces yet)
    const slashMatch = before.match(/^\/([^\s/]*)$/);
    if (slashMatch && !val.slice(caret).startsWith('/')) {
      return {
        mode: 'slash',
        query: slashMatch[1].toLowerCase(),
        startIdx: 0,
        endIdx: caret
      };
    }

    // Inline @session, @workspace or @file mention right before caret (up to 4 words)
    const atMatch = before.match(/(?:^|\s)@([^\n\r@]{0,48})$/);
    if (atMatch && !atMatch[1].includes('](')) {
      const rawQ = atMatch[1];
      const words = rawQ.trim().split(/\s+/).filter(Boolean);
      if (words.length <= 4) {
        const atIdx = before.lastIndexOf('@');
        return {
          mode: 'mention',
          query: rawQ.toLowerCase(),
          rawQuery: rawQ,
          hasSpaces: /\s/.test(rawQ),
          startIdx: atIdx,
          endIdx: caret
        };
      }
    }
    return null;
  }

  function buildComposerSessionMentionCandidates(rawQuery = '') {
    const allRows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const groupMap = new Map();
    for (const g of Array.isArray(S.appState?.groups) ? S.appState.groups : []) {
      if (g && g.id) groupMap.set(String(g.id), String(g.name || g.id));
    }
    const isNew = Boolean(S.isNewSessionMode?.());
    const curTid = isNew ? '' : String(S.prefs?.selectedThreadId || '').trim();
    const curRow = curTid ? allRows.find((r) => r && r.id === curTid) || null : null;
    const rawRefPid = isNew
      ? String(S.prefs?.newSessionParentId || '').trim()
      : String(curRow?.parentId || curTid || '').trim();
    const activeRootId = rawRefPid
      ? S.getEffectiveParentIdOrSelf?.(rawRefPid, allRows) || rawRefPid
      : '';
    const activeGroup = isNew
      ? String(S.prefs?.newSessionGroupId || '').trim()
      : String(curRow?.group || '').trim();

    const qClean = String(rawQuery || '').toLowerCase().trim();
    const qTokens = qClean ? qClean.split(/\s+/).filter(Boolean) : [];
    const seenIds = new Set();
    const pool = [];
    const nowMs = Date.now();

    for (const r of allRows) {
      if (!r || !r.id || r.archived || r.draft || S.isDraftSessionId?.(r.id)) continue;
      const rid = String(r.id).trim();
      if (!rid || seenIds.has(rid)) continue;
      if (!isNew && curTid && rid === curTid) continue;
      seenIds.add(rid);

      const prov = S.providerOfFeature(r.provider, 'provider_ui_label');
      const title = String(r.title || 'Session').replace(/\s+/g, ' ').trim();
      const groupName = r.groupName || (r.group ? groupMap.get(String(r.group)) || String(r.group) : '');
      const folder = String(r.folder || r.workspaceLabel || '').trim();
      const provWords = /*parity:cross_session_context_reader*/ prov === 'claude' ? 'claude code opus sonnet' : prov === 'codex' ? 'codex openai gpt' : 'antigravity agy gemini carbon';
      const hay = `${title} ${rid} ${groupName} ${folder} ${r.branch || ''} ${provWords} ${r.model || ''}`.toLowerCase();
      if (qTokens.length && !qTokens.every((t) => hay.includes(t))) continue;

      pool.push({ r, rid, prov, title, groupName, folder });
    }

    const freqOrdered = S.rankByFreq(pool, 'threads', (x) => x.rid, () => 0);
    const freqRankById = new Map();
    freqOrdered.forEach((x, i) => freqRankById.set(x.rid, i));

    const scored = pool.map((x) => {
      const { r, rid, prov, title, groupName, folder } = x;
      const rowRootId = S.getEffectiveParentIdOrSelf?.(rid, allRows) || rid;
      const isLive = Boolean(
        r.running ||
          r.streaming ||
          r.waitingApproval ||
          r.pendingQuestion ||
          r.status === 'working' ||
          r.status === 'running' ||
          r.status === 'waiting'
      );
      const rawTs = Number(r.lastWorkedAt || r.updatedAt || 0);
      const tsMs = rawTs > 0 && rawTs < 1e11 ? rawTs * 1000 : rawTs;
      const ageMs = tsMs > 0 ? Math.max(0, nowMs - tsMs) : Infinity;

      let score = 0;
      if (activeRootId && rowRootId === activeRootId) score += 65;
      if (isLive) score += 38;
      if (activeGroup && r.group && String(r.group) === activeGroup) score += 28;
      if (r.pinned) score += 16;
      if (ageMs < 30 * 60000) score += 32;
      else if (ageMs < 6 * 3600000) score += 24;
      else if (ageMs < 24 * 3600000) score += 16;
      else if (ageMs < 7 * 86400000) score += 8;

      const fIdx = freqRankById.has(rid) ? freqRankById.get(rid) : pool.length;
      score += Math.max(0, 24 - fIdx * 2);

      const titleLow = title.toLowerCase();
      if (qClean) {
        if (titleLow.startsWith(qClean) || rid.toLowerCase().startsWith(qClean)) score += 35;
        else if (titleLow.includes(qClean)) score += 15;
      }

      const safeTitle = title.replace(/\[/g, '(').replace(/\]/g, ')').slice(0, 64) || 'Session';
      const ageStr = tsMs > 0 && typeof S.timeAgo === 'function' ? S.timeAgo(tsMs) : '';
      const desc = [
        /*parity:provider_ui_label*/ prov === 'claude' ? 'Claude' : prov === 'codex' ? 'Codex' : 'Antigravity',
        isLive ? 'Live' : '',
        groupName || folder,
        ageStr
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        id: `sess:${rid}`,
        sessionId: rid,
        freqKey: rid,
        provider: prov,
        badge: /*parity:cross_session_context_reader*/ prov === 'claude' ? 'C' : prov === 'codex' ? 'X' : 'A',
        isLive,
        label: safeTitle,
        safeTitle,
        desc,
        kind: 'mention-session',
        section: 'sessions',
        _score: score,
        _tsMs: tsMs
      };
    });

    scored.sort((a, b) => b._score - a._score || b._tsMs - a._tsMs);
    return scored;
  }

  function updateComposerSlashPopover() {
    const inp = S.$('composer-input');
    const pop = S.$('composer-slash-popover');
    if (!inp || !pop || S.isPinLocked()) {
      closeSlashPopover();
      return;
    }
    const trig = detectComposerTrigger(inp);
    if (!trig) {
      closeSlashPopover();
      return;
    }

    let items = [];
    if (trig.mode === 'slash') {
      const q = trig.query;
      const matches = SLASH_COMMAND_CATALOG.filter(
        (c) => !q || c.id.slice(1).includes(q) || c.desc.toLowerCase().includes(q)
      );
      const exact = q ? matches.filter((c) => c.id.slice(1) === q) : [];
      const rest = q ? matches.filter((c) => c.id.slice(1) !== q) : matches;
      items = exact
        .concat(S.rankByFreq(rest, 'commands', (c) => c.id, (c) => c.baseWeight))
        .slice(0, 8);
    } else if (trig.mode === 'mention') {
      const q = trig.query.trim();
      const qTokens = q ? q.split(/\s+/).filter(Boolean) : [];
      const sessionCandidates = buildComposerSessionMentionCandidates(trig.rawQuery || q);
      const wsCandidates = [];
      const seenKeys = new Set();
      for (const w of S.appState?.workspaces || []) {
        if (!w || !w.name) continue;
        const key = String(w.name);
        if (seenKeys.has(key.toLowerCase())) continue;
        seenKeys.add(key.toLowerCase());
        wsCandidates.push({
          id: `ws:${key}`,
          freqKey: key,
          label: `@${key}`,
          desc: `${w.group || 'Workspace'} · ⎇ ${w.branch || 'main'}${w.dirtyCount ? ` · ${w.dirtyCount} modified` : ''}`,
          kind: 'mention-repo',
          section: 'workspaces',
          attachName: `[${key}]`,
          repoPath: w.path || key,
          repoPrefix: key,
          baseWeight: 50 + Number(w.dirtyCount || 0) * 8
        });
        const det = S.workspacesDetailCache[w.id];
        const modList = det?.modifiedFiles || det?.statusFiles || det?.files || [];
        if (Array.isArray(modList) && modList.length > 0) {
          for (const f of modList.slice(0, 12)) {
            const fp = String(f?.path || f?.file || '').trim();
            if (!fp) continue;
            const fKey = `${key}/${fp}`;
            if (seenKeys.has(fKey.toLowerCase())) continue;
            seenKeys.add(fKey.toLowerCase());
            wsCandidates.push({
              id: `file:${fKey}`,
              freqKey: fKey,
              label: `@${fp}`,
              desc: `${key} · Modified file`,
              kind: 'mention-file',
              section: 'workspaces',
              attachName: fKey,
              repoPath: fKey,
              baseWeight: 35
            });
          }
        }
      }
      const activeTd = S.threadsCache[S.prefs.selectedThreadId];
      if (activeTd && Array.isArray(activeTd.messages)) {
        for (const m of activeTd.messages) {
          for (const tc of m?.toolCalls || []) {
            const fp = String(tc?.relPath || String(tc?.file || '').split('#')[0] || '').trim();
            if (!fp || seenKeys.has(fp.toLowerCase())) continue;
            seenKeys.add(fp.toLowerCase());
            wsCandidates.push({
              id: `tfile:${fp}`,
              freqKey: fp,
              label: `@${fp}`,
              desc: 'Session touched file',
              kind: 'mention-file',
              section: 'workspaces',
              attachName: fp,
              repoPath: fp,
              baseWeight: 42
            });
          }
        }
      }
      const wsMatches = wsCandidates.filter((m) => {
        if (!qTokens.length) return true;
        const hay = `${m.freqKey} ${m.label} ${m.desc}`.toLowerCase();
        return qTokens.every((t) => hay.includes(t));
      });
      const exactWs = q
        ? wsMatches.filter(
            (m) => m.freqKey.toLowerCase() === q || m.label.slice(1).toLowerCase() === q
          )
        : [];
      const restWs = q
        ? wsMatches.filter(
            (m) => m.freqKey.toLowerCase() !== q && m.label.slice(1).toLowerCase() !== q
          )
        : wsMatches;
      const rankedWs = exactWs.concat(
        S.rankByFreq(restWs, 'repos', (m) => m.freqKey, (m) => m.baseWeight)
      );
      const hasSess = sessionCandidates.length > 0;
      const hasWs = rankedWs.length > 0;
      const topSessions = hasSess ? sessionCandidates.slice(0, hasWs ? 5 : 8) : [];
      const topWs = hasWs ? rankedWs.slice(0, hasSess ? 4 : 8) : [];
      const freqMap = S.prefs?.freqUsage || {};
      const topSessFreq = topSessions.reduce(
        (m, x) => Math.max(m, Number(freqMap.threads?.[x.sessionId] || 0)),
        0
      );
      const topWsFreq = topWs.reduce(
        (m, x) => Math.max(m, Number(freqMap.repos?.[x.freqKey] || 0)),
        0
      );
      items = topWsFreq > topSessFreq ? topWs.concat(topSessions) : topSessions.concat(topWs);
    }

    if (!items.length) {
      closeSlashPopover();
      return;
    }

    slashPopoverItems = items;
    slashPopoverTrigger = trig;
    if (slashPopoverActiveIdx >= items.length || slashPopoverActiveIdx < 0) {
      slashPopoverActiveIdx = 0;
    }

    closeComposerPlusMenu();
    pop.hidden = false;
    let lastSection = '';
    const html = items
      .map((it, idx) => {
        let secHtml = '';
        if (trig.mode === 'mention' && it.section && it.section !== lastSection) {
          lastSection = it.section;
          const secLabel = it.section === 'sessions' ? 'Sessions' : 'Workspaces & Files';
          secHtml = `<div class="slash-pop-sec" role="presentation">${secLabel}</div>`;
        }
        const isAct = idx === slashPopoverActiveIdx;
        if (it.kind === 'mention-session') {
          return `${secHtml}<button type="button" class="slash-pop-item is-session${isAct ? ' active' : ''}" role="option" aria-selected="${isAct}" data-slash-pick="${idx}"><span class="slash-pop-prov is-${it.provider}${it.isLive ? ' is-live' : ''}">${S.esc(it.badge)}</span><span class="slash-pop-lbl">${S.esc(it.label)}</span><span class="slash-pop-desc">${S.esc(it.desc)}</span></button>`;
        }
        return `${secHtml}<button type="button" class="slash-pop-item${isAct ? ' active' : ''}" role="option" aria-selected="${isAct}" data-slash-pick="${idx}"><span class="slash-pop-lbl mono">${S.esc(it.label)}</span><span class="slash-pop-desc">${S.esc(it.desc)}</span></button>`;
      })
      .join('');
    if (S.domPatch?.setHtml) S.domPatch.setHtml(pop, html);
    else pop.textContent = '';
    syncComposerPromptSuggestions();
  }

  async function applySlashPopoverSelection(idx) {
    const item = slashPopoverItems[idx];
    const trig = slashPopoverTrigger;
    const inp = S.$('composer-input');
    closeSlashPopover();
    if (!item || !inp) return;
    if (voiceRecInstance || voiceDrainingRec) {
      stopVoiceDictation({ abortImmediately: true });
    }

    const val = String(inp.value || '');
    const before = trig ? val.slice(0, trig.startIdx) : '';
    const after = trig ? val.slice(trig.endIdx) : '';

    if (item.kind === 'prompt') {
      S.recordFreqUsage('commands', item.id);
      const nextVal = `${item.insert}${after.replace(/^\s+/, '')}`;
      inp.value = nextVal;
      inp.focus();
      inp.setSelectionRange(item.insert.length, item.insert.length);
      updateComposerActionButton();
      scheduleComposerDraftSave();
      return;
    }

    if (item.kind === 'action') {
      S.recordFreqUsage('commands', item.id);
      inp.value = after.trim();
      inp.style.height = 'auto';
      updateComposerActionButton();
      // The command left the box: save what is left so the session's draft (and its mark) match the box.
      scheduleComposerDraftSave();
      if (item.act === 'compact') {
        await triggerActiveSessionCompact();
      } else if (item.act === 'recommend') {
        openComposerRecommendCard({ source: 'slash' });
      } else if (item.act === 'new-agy' || item.act === 'new-claude' || item.act === 'new-codex') {
        const nextProv = S.newSessionProviderOfMode(item.act) || 'antigravity';
        S.activeOpusRouteWorkload = '';
        if (S.isNewSessionMode?.()) {
          S.enterNewSessionMode(nextProv);
        } else {
          // Text and files typed with the command are meant for the new session: they leave this session's draft
          // and go in front of whatever the new-session box already holds.
          const carryText = String(inp.value || '');
          const carryAtts = composerAttachments.slice();
          inp.value = '';
          composerAttachments = [];
          renderComposerAttachments();
          S.enterNewSessionMode(nextProv);
          mergeIntoComposerDraft(currentComposerDraftKey(), carryText, carryAtts);
        }
      } else if (item.act === 'opus-audit') {
        S.applyOpusWorkloadRoute('cross-check');
      } else if (item.act === 'opus-propagate') {
        S.applyOpusWorkloadRoute('propagate');
      } else if (item.act === 'opus-prose') {
        S.applyOpusWorkloadRoute('prose');
      } else if (item.act === 'claude-mode-bypass') {
        await S.setFleetClaudeModeRemote('bypassPermissions');
      } else if (item.act === 'claude-mode-auto') {
        await S.setFleetClaudeModeRemote('auto');
      } else if (item.act === 'claude-mode-plan') {
        await S.setFleetClaudeModeRemote('plan');
      } else if (item.act === 'bgtasks') {
        const ctxPop = S.$('ctx-popover');
        if (ctxPop) ctxPop.hidden = true;
        const bgPop = S.$('bg-tasks-popover');
        if (bgPop) bgPop.hidden = false;
        renderChatView();
      } else if (item.act === 'inspector') {
        if (S.prefs.activeTab !== 'chat') S.switchTab('chat');
        S.setInspectorOpen(!S.prefs.inspectorOpen);
      } else if (item.act === 'toggle-3p-quota') {
        await S.setHideThirdPartyQuota(!S.isThirdPartyQuotaHidden());
      } else if (item.act === 'palette') {
        const pPop = S.$('theme-palette-popover');
        if (pPop) {
          S.syncPalettePickerUi();
          pPop.hidden = false;
          S.positionPalettePopover(S.$('btn-palette-picker'));
        }
      } else if (item.act === 'stop') {
        await stopActiveSession(S.prefs.selectedThreadId);
      } else if (item.act === 'sync') {
        await S.syncData({ toast: true });
      } else if (item.act === 'theme') {
        S.applyTheme(S.prefs.theme === 'dark' ? 'light' : 'dark', true);
      }
      return;
    }

    if (item.kind === 'mention-session') {
      S.recordFreqUsage('threads', item.sessionId);
      const mentionMd = `[@${item.safeTitle}](conversation://${item.sessionId}) `;
      const cleanAfter = after.startsWith(' ') ? after.slice(1) : after;
      const nextText = `${before}${mentionMd}${cleanAfter}`;
      inp.value = nextText;
      inp.focus();
      const pos = Math.min(nextText.length, before.length + mentionMd.length);
      inp.setSelectionRange(pos, pos);
      resizeComposerInput(inp);
      updateComposerActionButton();
      scheduleComposerDraftSave();
      return;
    }

    if (item.kind === 'mention-repo' || item.kind === 'mention-file') {
      S.recordFreqUsage('repos', item.freqKey);
      attachMentionItemToComposer({
        name: item.attachName,
        repoPath: item.repoPath,
        kind: 'repo',
        sizeLabel: item.kind === 'mention-repo' ? 'workspace' : 'file ref'
      });
      if (item.kind === 'mention-repo' && item.repoPrefix && S.isNewSessionMode()) {
        S.prefs.composerRepoPrefix = item.repoPrefix;
        syncSavedNewDraftRepoPrefix();
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        syncComposerRoutingSelectors(null, true);
        const folderEl = S.$('chat-folder-pill');
        if (folderEl) folderEl.textContent = `Scope: ${item.repoPrefix}`;
        S.syncAndRenderEditorTabs?.();
      }
      const nextText = `${before}${after}`.replace(/\s{2,}/g, ' ');
      inp.value = nextText;
      inp.focus();
      const pos = Math.min(nextText.length, before.length);
      inp.setSelectionRange(pos, pos);
      updateComposerActionButton();
      scheduleComposerDraftSave();
    }
  }

  function fmtFileBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  // Only a picture this device holds as an image data URL opens full screen from the composer.
  function isViewableComposerImage(a) {
    return Boolean(a && a.kind === 'image' && /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(String(a.dataUrl || '')));
  }

  function renderComposerAttachments() {
    const tray = S.$('composer-attachments');
    if (!tray) return;
    scheduleComposerDraftSave();
    if (!composerAttachments.length) {
      tray.hidden = true;
      tray.innerHTML = '';
      updateComposerActionButton();
      return;
    }
    const activeRow = (S.appState?.rows || []).find((r) => r.id === S.prefs.selectedThreadId) || null;
    const targetDev =
      activeRow?.deviceId ||
      (S.prefs.composerTargetDevice && S.prefs.composerTargetDevice !== 'auto' ? S.prefs.composerTargetDevice : '');
    const liveWs = S.hasLiveAttachmentTransport(targetDev);
    const fileAtts = composerAttachments.filter((a) => a && a.kind !== 'repo');
    const cloudChars = S.calcAttachmentsPayloadChars(S.compactAttachmentsForCloudFallback(fileAtts));
    const cloudExceeded = !liveWs && fileAtts.length > 0 && cloudChars > S.MAX_CLOUD_FALLBACK_CHARS;

    tray.hidden = false;
    tray.innerHTML =
      composerAttachments
        .map((a) => {
          const iconHtml =
            a.kind === 'image' && a.dataUrl
              ? `<img src="${S.esc(a.dataUrl)}" class="composer-attach-thumb" alt="">`
              : a.kind === 'repo'
                ? `<span class="composer-attach-kind">Repo</span>`
                : `<span class="composer-attach-kind">File</span>`;
          const isLargeChunk = liveWs && String(a.dataUrl || '').length > 520000;
          const isOverCloud = !liveWs && a.kind !== 'repo' && !a.textContent && String(a.dataUrl || '').length > S.MAX_CLOUD_FALLBACK_CHARS;
          const metaTxt = [a.sizeLabel, isLargeChunk ? 'chunked WS' : ''].filter(Boolean).join(' · ');
          // A pasted or picked picture opens full screen from its thumbnail or name, before it is sent.
          const nameHtml = `<span class="composer-attach-name">${S.esc(a.name)}</span>`;
          const labelHtml = isViewableComposerImage(a)
            ? `<button type="button" class="composer-attach-view" data-view-attach="${S.esc(a.id)}" aria-label="${S.esc(`View ${a.name || 'image'} full screen`)}">${iconHtml}${nameHtml}</button>`
            : `${iconHtml}${nameHtml}`;
          return `
          <span class="composer-attach-pill${isOverCloud ? ' is-over-cloud-cap' : ''}">
            ${labelHtml}
            ${metaTxt ? `<span class="composer-attach-meta tabular">${S.esc(metaTxt)}</span>` : ''}
            <button type="button" class="composer-attach-remove" data-remove-attach="${S.esc(a.id)}" aria-label="Remove attachment">✕</button>
          </span>
        `;
        })
        .join('') +
      (cloudExceeded
        ? `<div class="composer-attach-warn">Cloud Store fallback limits attachments to ~250 KB total. Connect live Edge WS for chunked uploads up to 8 MB, or remove large files.</div>`
        : '');
    updateComposerActionButton();
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ''));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(file);
    });
  }

  async function compressImageFile(file, opts = {}) {
    const rawDataUrl = await readFileAsDataUrl(file);
    const maxDim = Number(opts.maxDim || 1440);
    const quality = Number(opts.quality || 0.82);
    if (file.size <= 220 * 1024 && !opts.force) return rawDataUrl;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          let w = img.naturalWidth || img.width || 800;
          let h = img.naturalHeight || img.height || 600;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    });
  }

  async function handleComposerFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let addedCount = 0;
    const isNewFileCtx = Boolean(S.isNewSessionMode() || !S.prefs.selectedThreadId || S.prefs.selectedThreadId === '__new__' || S.prefs.selectedThreadId === '__home__');
    const activeFileRow = !isNewFileCtx ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs.selectedThreadId) || null : null;
    const targetFileDev = S.isPhoneHome() && S.isNewSessionMode() ? phoneDraftDestination().deviceId : isNewFileCtx
      ? (S.prefs.composerTargetDevice && S.prefs.composerTargetDevice !== 'auto' ? S.prefs.composerTargetDevice : '')
      : activeFileRow?.deviceId || '';
    const liveWs = S.hasLiveAttachmentTransport(targetFileDev);
    // Reading and compressing are async: files belong to the session they were picked in, even if another
    // session is opened before they are ready.
    const attachOwnerKey = composerDraftBoundKey;
    const startCount = composerAttachments.length;
    const added = [];
    for (const file of files) {
      if (startCount + added.length >= 8) {
        S.showToast('Maximum 8 attachments per message');
        break;
      }
      if (Number(file.size || 0) > S.MAX_LIVE_WS_ATTACHMENT_BYTES) {
        S.showToast(`${file.name || 'File'} (${fmtFileBytes(file.size)}) exceeds the 8 MB limit`);
        continue;
      }
      const isImg = String(file.type || '').startsWith('image/');
      const isText =
        /\.(txt|md|json|csv|py|js|ts|tsx|jsx|html|css|sql|xml|yaml|yml|ps1|sh|log|ini|env|toml)$/i.test(
          file.name || ''
        ) || String(file.type || '').startsWith('text/');
      let dataUrl = '';
      let textContent = '';
      try {
        if (isImg) {
          dataUrl = await compressImageFile(file);
          if (!liveWs && dataUrl.length > S.MAX_CLOUD_FALLBACK_CHARS) {
            const smaller = await compressImageFile(file, { maxDim: 1024, quality: 0.72, force: true });
            if (smaller && smaller.length < dataUrl.length) dataUrl = smaller;
          }
        } else {
          if (isText && file.size <= 512 * 1024 && typeof file.text === 'function') {
            textContent = (await file.text()).slice(0, 64000);
          }
          dataUrl = await readFileAsDataUrl(file);
        }
        if (!dataUrl && !textContent) {
          S.showToast(`Unable to read ${file.name || 'file'}`);
          continue;
        }
        added.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: isImg ? 'image' : 'file',
          name: file.name || 'attachment',
          mime: file.type || 'application/octet-stream',
          size: file.size || 0,
          sizeLabel: fmtFileBytes(file.size || 0),
          dataUrl,
          textContent
        });
        addedCount += 1;
      } catch {}
    }
    const movedAway = attachOwnerKey !== null && composerDraftBoundKey !== resolveComposerDraftKey(attachOwnerKey);
    if (movedAway) {
      mergeIntoComposerDraft(attachOwnerKey, '', added, { attachAtEnd: true });
    } else {
      composerAttachments.push(...added.slice(0, Math.max(0, 8 - composerAttachments.length)));
      renderComposerAttachments();
    }
    if (addedCount > 0) {
      S.showToast(
        movedAway
          ? `Attached ${addedCount} file${addedCount === 1 ? '' : 's'} to the session ${addedCount === 1 ? 'it was' : 'they were'} picked in`
          : `Attached ${addedCount} file${addedCount === 1 ? '' : 's'}`
      );
    }
    if (!movedAway) S.$('composer-input')?.focus();
  }

  function openRepoFilePicker() {
    if (S.isPinLocked()) return;
    S.cmdPaletteMode = 'repo-file';
    const modal = S.$('cmd-modal');
    const input = S.$('cmd-input');
    if (!modal || !input) return;
    const wasHidden = modal.hidden;
    modal.hidden = false;
    if (wasHidden) S.pushUiHistoryState('cmd-modal');
    input.placeholder = 'Filter BHFIRMS workspace or modified git file to attach…';
    input.value = '';
    S.renderCommandPaletteResults('');
    setTimeout(() => input.focus(), 30);
  }

  async function submitInteractiveQuestionCard(cardKey, skipped = false) {
    const meta = renderedQuestionsByCardKey.get(cardKey);
    if (!meta) return;
    const draft = getQuestionDraft(cardKey);
    const questions = Array.isArray(meta.questions) ? meta.questions : [];
    const sessId = String(meta.sessionId || S.prefs.selectedThreadId || '').trim();
    if (meta.fromRequest && S.stalePhoneRequest(sessId)) return;
    const provider = S.providerOfFeature(meta.provider, 'headless_approvals');
    // A Claude Code dialog takes one of its own choices; it is never skipped or answered in words from here.
    const isDialogCard = isDialogQuestionList(questions);
    if (isDialogCard && (skipped || isAnswerOnPcQuestionList(questions))) {
      S.showToast('Answer this one on the PC.');
      return;
    }
    // A card that names no request of its own (a reply's question) is never sent, nor skipped, while the session holds
    // a request: a PC on an older build would apply it to that request (backlog 2026-12-10).
    if (waitingRequestBlockingCard(sessId, meta.approvalId, meta.fromRequest)) {
      S.showToast(WAITING_REQUEST_FIRST_TEXT);
      S.renderAll();
      return;
    }

    const responses = [];
    const allSelectedIds = [];
    const allSelectedTexts = [];
    const writeIns = [];
    const answersMap = {};
    const summaryParts = [];
    let hasSecretTotp = false;

    if (!skipped) {
      let totalChosen = countDraftSelections(draft, questions.length);
      // If user clicked Submit Answer without selecting anything, auto-select Recommended option(s) if present
      if (totalChosen === 0) {
        questions.forEach((q, qIdx) => {
          const opts = Array.isArray(q.options) ? q.options : [];
          const recIndices = [];
          opts.forEach((opt, oIdx) => {
            if (opt.isRecommended) recIndices.push(String(oIdx));
          });
          if (recIndices.length > 0) {
            draft.selectedByQ[qIdx] = new Set(
              q.isMultiSelect ? recIndices : [recIndices[0]]
            );
          }
        });
        totalChosen = countDraftSelections(draft, questions.length);
      }

      if (totalChosen === 0 && questions.some((q) => Array.isArray(q.options) && q.options.length > 0)) {
        S.showToast(
          isDialogCard ? 'Pick an answer first' : 'Tap one or more options above (or type a custom answer) first'
        );
        return;
      }

      for (let qIdx = 0; qIdx < questions.length; qIdx += 1) {
        const q = questions[qIdx];
        const selSet = draft.selectedByQ[qIdx] || new Set();
        const rawWriteIn = String(draft.writeInByQ[qIdx] || '').trim();
        if (isColdGateTotpQuestion(q) && selSet.size === 0) {
          const digits = extractCleanTotpDigits(rawWriteIn);
          const hasOpts = Array.isArray(q.options) && q.options.length > 0;
          if (digits.length !== 6 && (rawWriteIn || !hasOpts)) {
            S.showToast(
              hasOpts
                ? 'Enter all 6 digits from Authenticator (or choose an option below)'
                : 'Enter all 6 digits from Authenticator'
            );
            return;
          }
        }
      }

      questions.forEach((q, qIdx) => {
        const opts = Array.isArray(q.options) ? q.options : [];
        const selSet = draft.selectedByQ[qIdx] || new Set();
        const rawWriteIn = String(draft.writeInByQ[qIdx] || '').trim();
        const isTotpQ = isColdGateTotpQuestion(q);
        const totpDigits = isTotpQ ? extractCleanTotpDigits(rawWriteIn) : '';
        const isValidTotpAnswer = Boolean(isTotpQ && selSet.size === 0 && /^\d{6}$/.test(totpDigits));
        const writeIn = isValidTotpAnswer ? totpDigits : rawWriteIn;
        if (isValidTotpAnswer) hasSecretTotp = true;
        const qSelIds = [];
        const qSelTexts = [];
        const qCleanTexts = [];

        Array.from(selSet)
          .map((idxStr) => Number(idxStr))
          .filter((n) => Number.isFinite(n) && n >= 0 && n < opts.length)
          .sort((a, b) => a - b)
          .forEach((oIdx) => {
            const opt = opts[oIdx];
            qSelIds.push(String(opt.id || oIdx + 1));
            qSelTexts.push(opt.text);
            qCleanTexts.push(opt.cleanText || opt.text);
            allSelectedIds.push(String(opt.id || oIdx + 1));
            allSelectedTexts.push(opt.text);
          });

        if (writeIn) {
          writeIns.push(writeIn);
        }

        const answerPieces = [...qCleanTexts];
        if (writeIn) answerPieces.push(writeIn);
        const answerText = answerPieces.join('; ');
        const displayAnswerText = isValidTotpAnswer ? '•••••• (6-digit code sent)' : answerText;
        if (q.question && answerText) {
          answersMap[q.question] = answerText;
        }
        if (displayAnswerText) {
          summaryParts.push(
            questions.length > 1 ? `${q.question}: ${displayAnswerText}` : displayAnswerText
          );
        }

        responses.push({
          question: q.question || '',
          isMultiSelect: Boolean(q.isMultiSelect),
          options: opts.map((o, idx) => ({ id: String(o.id || idx + 1), text: o.text })),
          selectedOptionIds: qSelIds,
          selectedTexts: qSelTexts,
          writeInResponse: writeIn,
          answerText,
          skipped: false
        });
      });
    } else {
      questions.forEach((q) => {
        const opts = Array.isArray(q.options) ? q.options : [];
        responses.push({
          question: q.question || '',
          isMultiSelect: Boolean(q.isMultiSelect),
          options: opts.map((o, idx) => ({ id: String(o.id || idx + 1), text: o.text })),
          selectedOptionIds: [],
          selectedTexts: [],
          writeInResponse: '',
          answerText: '',
          skipped: true
        });
      });
    }

    const humanSummary = skipped
      ? 'Skipped question'
      : hasSecretTotp && summaryParts.length === 0
        ? '•••••• (6-digit code sent)'
        : summaryParts.join('\n') || writeIns.join('; ') || allSelectedTexts.join('; ') || 'Submitted answer';

    draft.submitted = true;
    draft.submittedSkipped = Boolean(skipped);
    draft.submittedSummary = humanSummary;

    const row = (S.appState?.rows || []).find((r) => r.id === sessId);
    const resolvedStepIdx = extractQuestionsStepIndex(
      questions,
      meta.stepIndex ?? row?.pendingQuestion?.stepIndex ?? row?.stepCount ?? null
    );
    // What this answer changes here, so a refusal, an answer the PC could not deliver, or (for a live-only code) a
    // dead link can put it back.
    const answerUndo = {
      stateObj: S.appState || null,
      pendingRec: null,
      approvals: Array.isArray(S.appState?.approvals) ? S.appState.approvals : null,
      approvalsAfter: null,
      row: row
        ? {
            pendingQuestion: row.pendingQuestion,
            status: row.status,
            statusLabel: row.statusLabel,
            dot: row.dot,
            at: row.at
          }
        : null,
      asstMsg: null,
      asstQuestions: null,
      optMsgId: '',
      workedStamp: 0,
      prevLastWorkedAt: 0,
      frame: null
    };
    const isToolPermCard = questions.some((q) => q && q.isToolPermission);
    // "No" on a tool permission is a deny, as its ✕ Deny button is: never a message in the transcript, and never sent
    // on as one, so a dead one is dismissed like a skip. A "Yes" is not a message either (see the stand-in turn below).
    const denyOnly = Boolean(
      !skipped &&
        isToolPermCard &&
        allSelectedIds.length > 0 &&
        allSelectedIds.every((id) => id === 'deny') &&
        writeIns.length === 0
    );

    // The request this card answers, if it names one of its own. Whether it is the question the last turn shows is read
    // before the request leaves the list.
    const answeredReq = requestIdOf(meta.approvalId, sessId);
    const sessionApprovalsBefore = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).filter(
      (a) => a && a.sessionId === sessId
    );
    const turnBoundReq = answeredReq
      ? approvalRequestId(pickTurnQuestionRequest(coalesceThreadMessages(S.threadsCache[sessId]?.messages || []), sessionApprovalsBefore))
      : '';
    const answerIsTurnQuestion = !answeredReq || turnBoundReq === answeredReq;

    if (sessId) {
      recordQuestionAnswered({
        sessionId: sessId,
        approvalId: meta.approvalId || '',
        turnId: meta.turnId || '',
        stepIndex: resolvedStepIdx,
        questions,
        summary: humanSummary,
        skipped
      });
      answerUndo.pendingRec = pendingAnsweredSessions.get(answerRecKey(sessId, meta.approvalId || '')) || null;
    }

    S.haptic(20);
    S.playChime('approve');

    if (Array.isArray(S.appState?.approvals)) {
      S.appState.approvals = S.appState.approvals.filter((a) => {
        if (!a) return false;
        if (a.sessionId !== sessId || isDialogCard) return a.approvalId !== meta.approvalId;
        // An answer to a request of its own takes that request off; an answer for the session itself takes off the
        // session's own entries. A request of its own that this card did not answer stays on the list.
        if (answeredReq) return a.approvalId !== answeredReq && a.id !== answeredReq;
        return Boolean(approvalRequestId(a));
      });
      answerUndo.approvalsAfter = S.appState.approvals;
    }
    if (sessId) {
      S.markNotificationsCheckedForSession(sessId);
    }

    const othersWaiting = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).some(
      (a) => a && a.sessionId === sessId && a.kind !== 'waiting_session'
    );
    if (row) {
      const pqReq = requestIdOf(row.pendingQuestion?.approvalId, sessId);
      if (!pqReq || pqReq === answeredReq) row.pendingQuestion = null;
    }
    // Another request still waiting keeps the session waiting: the row is not stamped as running.
    if (row && !othersWaiting) {
      row.status = 'working';
      row.statusLabel = 'Running';
      row.dot = 'running';
      row.at = Date.now();
      answerUndo.prevLastWorkedAt = Number(S.pendingRowOverrides?.get(row.id)?.lastWorkedAt || 0);
      answerUndo.workedStamp = row.at;
      S.noteRowOverride(row.id, { lastWorkedAt: row.at });
      if (Array.isArray(S.appState?.rows)) {
        S.appState.rows.sort(S.compareRowsPinnedFirst);
      }
    }

    if (
      sessId &&
      !isDialogCard &&
      answerIsTurnQuestion &&
      questions.length > 0 &&
      Array.isArray(S.threadsCache[sessId]?.messages)
    ) {
      const lastAsstMsg = [...S.threadsCache[sessId].messages]
        .reverse()
        .find((m) => m && m.role === 'assistant');
      if (lastAsstMsg) {
        answerUndo.asstMsg = lastAsstMsg;
        answerUndo.asstQuestions = lastAsstMsg.questions;
        const stampedQs = questions.map((q) => ({
          ...q,
          answered: true,
          skipped: Boolean(skipped),
          answerSummary: humanSummary
        }));
        lastAsstMsg.questions = stampedQs;
      }
    }

    // A dialog choice or any answer to a tool's permission (allow or deny) is not a message in the transcript: no
    // stand-in user turn for it. One read as a message the owner never typed until the PC's next frame, and made the
    // question the reply itself asks read "Answered", as no longer the last turn (backlog 2026-12-11).
    if (sessId && !skipped && !denyOnly && !isDialogCard && !isToolPermCard) {
      if (!S.threadsCache[sessId]) {
        S.threadsCache[sessId] = {
          id: sessId,
          provider,
          title: row?.title || 'Session',
          messages: []
        };
      }
      if (!Array.isArray(S.threadsCache[sessId].messages)) {
        S.threadsCache[sessId].messages = [];
      }
      const baseCountBeforePush = S.threadsCache[sessId].messages.filter((m) => !m?.optimistic).length;
      const optMsgId = `opt-ans-${Date.now()}`;
      answerUndo.optMsgId = optMsgId;
      S.threadsCache[sessId].messages.push({
        id: optMsgId,
        role: 'user',
        text: humanSummary,
        createdAt: new Date().toISOString(),
        optimistic: true,
        optimisticQuestionAnswer: true,
        baseMsgCount: baseCountBeforePush,
        optimisticAt: Date.now()
      });
    }

    S.persistCache();
    S.renderAll();

    // Frames are kept for this answer only while it is out; the finally always lets go of them (a kept frame is a
    // whole app state, and the record behind it lives on in the ledger).
    let answerRes = null;
    if (answerUndo.pendingRec) answersAwaitingPc.add(answerUndo.pendingRec);
    try {
      answerRes = await S.dispatchRemoteCommand({
        type: 'answerQuestion',
        kind: 'question',
        decision: skipped ? 'skip' : 'answer',
        skipped,
        isToolPermission: isToolPermCard,
        ...(isDialogCard ? { isDialog: true } : {}),
        ...(hasSecretTotp ? { liveOnly: true } : {}),
        approvalId: answerWireApprovalId(provider, sessId, meta.approvalId),
        sessionId: sessId,
        threadId: sessId,
        provider,
        selector: meta.selector || '',
        selectedOptionIds: allSelectedIds,
        selectedTexts: allSelectedTexts,
        writeInResponse: writeIns.join('\n'),
        responses,
        answers: answersMap,
        answerText: humanSummary,
        plainQuestionFallback: Boolean(meta.plainQuestionFallback)
      });
    } finally {
      if (answerUndo.pendingRec) {
        answersAwaitingPc.delete(answerUndo.pendingRec);
        answerUndo.frame = lastOverrideFrameByRec.get(answerUndo.pendingRec) || null;
        lastOverrideFrameByRec.delete(answerUndo.pendingRec);
      }
    }

    const refusedByPc = pcDidNotTakeAnswer(answerRes, { liveOnly: hasSecretTotp, skipped: skipped || denyOnly });
    const liveCodeDropped = Boolean(
      hasSecretTotp &&
        (!answerRes ||
          answerRes.ok === false ||
          answerRes.mode === 'no_live_link' ||
          answerRes.mode === 'ws_timeout')
    );
    if (refusedByPc || liveCodeDropped) {
      // Not taken by the PC, or a live-only code that never reached it: the card opens again with the picks still
      // on it, and an expired code is never kept.
      forgetQuestionAnswered({
        sessionId: sessId,
        approvalId: meta.approvalId || '',
        turnId: meta.turnId || '',
        stepIndex: resolvedStepIdx,
        questions
      });
      draft.submitted = false;
      draft.submittedSkipped = false;
      draft.submittedSummary = '';
      const putBack = restoreQuestionAfterRefusal(sessId, answerUndo);
      answerUndo.frame = null;
      if (answerUndo.asstMsg) answerUndo.asstMsg.questions = answerUndo.asstQuestions;
      // Open again: put back on the list, or asked in the reply itself (its card comes from the transcript). A reply copy
      // that names a request no longer on this device's list draws no card (red-team R1 Low), so it is not open again.
      const namedReq = turnNamedRequestId(answerUndo.asstMsg);
      const namedReqOffList = Boolean(
        namedReq &&
          !(Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).some(
            (a) => a && a.sessionId === sessId && approvalRequestId(a) === namedReq
          )
      );
      const reopened =
        putBack ||
        (!namedReqOffList && Array.isArray(answerUndo.asstQuestions) && answerUndo.asstQuestions.length > 0);
      if (answerUndo.optMsgId && Array.isArray(S.threadsCache[sessId]?.messages)) {
        S.threadsCache[sessId].messages = S.threadsCache[sessId].messages.filter(
          (m) => m && m.id !== answerUndo.optMsgId
        );
      }
      S.persistCache();
      S.renderAll();
      const info = S.readDirectPcReply ? S.readDirectPcReply(answerRes) : null;
      // Only what the PC said: a reply can come back `resolved: false` while a slow VS Code window still acts on it.
      const what = isToolPermCard ? 'that approval' : 'your answer';
      S.showToast(
        liveCodeDropped
          ? String(answerRes?.error || 'Live link unavailable. Reconnect and enter a fresh Authenticator code.')
          : isDialogCard || hasSecretTotp
            ? String(info?.reply?.error || answerRes?.error || 'The PC did not take that answer. Answer it on the PC.')
            : String(
                answerRes?.out?.error ||
                  (answerRes?.ok === false ? answerRes?.error : '') ||
                  (skipped || denyOnly
                    ? reopened
                      ? 'The PC did not take that. The question is open again.'
                      : 'The PC did not take that, and the question is no longer waiting there.'
                    : !reopened
                      ? `The PC says ${what} did not reach the session, and the question is no longer waiting there.`
                      : isToolPermCard
                        ? 'The PC says that approval did not reach the session. The card is open again.'
                        : 'The PC says your answer did not reach the session. The question is open again; you can also type your answer as a message.')
              )
      );
      // A plain sync does nothing while a live link is up. The local bridge is asked for the PC's own state; over the
      // Edge relay a forced sync would read the store's older copy instead, so the next frame is left to say.
      const askPcNow = Boolean(S.connMode === 'local' && S.localBridgeBase);
      setTimeout(() => S.syncData?.(askPcNow ? { force: true } : {}), 300);
      return;
    }
    answerUndo.frame = null;

    S.showToast(
      skipped
        ? 'Skipped remote question'
        : `✓ Answered: ${humanSummary.slice(0, 85)}${humanSummary.length > 85 ? '…' : ''}`
    );
  }

  // A run held for the owner's answer: a fresh live frame that still says working with pendingPermissionCount
  // (transport.js handleStreamDelta). It is not running for the dots (isSessionActivelyRunning), but the composer keeps
  // treating it as running, as it did before that frame stopped counting: a typed message waits as Queue Next (the PC
  // refuses a plain send while the run holds a card) and an empty Enter is Stop.
  function isSessionHeldForAnswer(tid) {
    const cleanId = String(tid || S.prefs.selectedThreadId || '').trim();
    if (!cleanId || S.stoppedSessionsById.has(cleanId)) return false;
    const live = S.liveStreamsByThreadId.get(cleanId);
    return Boolean(
      live &&
        live.status === 'working' &&
        Number(live.pendingPermissionCount || 0) > 0 &&
        Date.now() - Number(live.receivedAt || 0) < 45000
    );
  }

  // opts.foregroundOnly: running only because a background task runs (a dev server or watcher left going after the
  // reply) does not count. The reply's live status line and latest-three step log use it (turn flow): a finished
  // reply with a server still up reads finished, with its "Worked for" line.
  function isSessionActivelyRunning(tid, opts = null) {
    const foregroundOnly = Boolean(opts && opts.foregroundOnly);
    const cleanId = String(tid || S.prefs.selectedThreadId || '').trim();
    if (!cleanId) return false;
    const row = (S.appState?.rows || []).find((r) => r && r.id === cleanId);
    const detail = S.threadsCache[cleanId] || null;
    if (detail?.cloudSend && !(S.liveStreamsByThreadId.get(cleanId)?.receivedAt >= detail.cloudSend.started)) return false;
    const msgs = coalesceThreadMessages(detail?.messages || []);
    const nonOptMsgs = msgs.filter((m) => !m.optimistic);
    const findLastSubstantive = (arr) => {
      for (let i = arr.length - 1; i >= 0; i--) {
        if (!isNonSubstantiveUserTurn(arr[i])) return arr[i];
      }
      return null;
    };
    const lastSubstantiveMsg = findLastSubstantive(msgs);
    const lastSubstantiveNonOptMsg = findLastSubstantive(nonOptMsgs);

    const stopRec = S.stoppedSessionsById.get(cleanId);
    if (stopRec) {
      const hasNewOptimisticUserTurn = Boolean(
        lastSubstantiveMsg &&
          lastSubstantiveMsg.optimistic &&
          Number(lastSubstantiveMsg.optimisticAt || 0) > stopRec.at
      );
      const lastNonOptTimeMs = lastSubstantiveNonOptMsg?.createdAt
        ? Date.parse(lastSubstantiveNonOptMsg.createdAt)
        : 0;
      const hasNewServerUserTurn = Boolean(
        lastSubstantiveNonOptMsg &&
          lastSubstantiveNonOptMsg.role === 'user' &&
          lastSubstantiveNonOptMsg.id &&
          lastSubstantiveNonOptMsg.id !== stopRec.lastMsgId &&
          lastNonOptTimeMs > stopRec.at + 1000
      );
      if (hasNewOptimisticUserTurn || hasNewServerUserTurn) {
        S.stoppedSessionsById.delete(cleanId);
      } else if (Date.now() - stopRec.at < 300000) {
        return false;
      } else {
        S.stoppedSessionsById.delete(cleanId);
      }
    }

    const liveStream = S.liveStreamsByThreadId.get(cleanId);
    if (liveStream && liveStream.status === 'working' && Date.now() - Number(liveStream.receivedAt || 0) < 45000) {
      // A frame held for the owner's answer (pendingPermissionCount, transport.js handleStreamDelta) is not running,
      // and it is newer than a snapshot built before the question that still says working: the question shows the
      // waiting dot, never the running one (owner 2026-12-10).
      return !(Number(liveStream.pendingPermissionCount || 0) > 0);
    }
    if (S.isRowHostOffline?.(row)) {
      return false;
    }
    if (row?.status === 'waiting' || row?.pendingQuestion) {
      return false;
    }
    const effBgRunning = Number(
      S.getSessionBackgroundTasks?.(row, S.threadsCache?.[cleanId])?.runningCount ??
        row?.bgRunningCount ??
        0
    );
    const legacyBgTaskRunning = Boolean(
      row?.bgTask?.state === 'running' &&
        !S.isExpiredOneShotBgTimer?.(row.bgTask) &&
        (!Array.isArray(row?.bgTasks) || row.bgTasks.length === 0 || effBgRunning > 0)
    );
    if (
      row?.status === 'working' ||
      row?.dot === 'running' ||
      (!foregroundOnly && (legacyBgTaskRunning || effBgRunning > 0))
    ) {
      return true;
    }
    if (lastSubstantiveMsg) {
      if (lastSubstantiveMsg.optimistic && Date.now() - Number(lastSubstantiveMsg.optimisticAt || 0) < 90000) {
        return true;
      }
      const msgTimeMs = lastSubstantiveMsg.createdAt ? Date.parse(lastSubstantiveMsg.createdAt) : 0;
      const isFreshUserDispatch =
        msgTimeMs > 0 &&
        Date.now() - msgTimeMs < 35 * 1000 &&
        (!row || msgTimeMs > Number(row.at || 0));
      if (lastSubstantiveMsg.role === 'user' && isFreshUserDispatch) {
        return true;
      }
    }
    return false;
  }

  function syncComposerPlaceholder(isNewDraft = S.isNewSessionMode?.()) {
    const compInpEl = S.$('composer-input');
    if (!compInpEl) return;
    const activeOpusSpec =
      isNewDraft && S.activeOpusRouteWorkload
        ? (S.OPUS_WORKLOAD_ROUTES || []).find((w) => w.id === S.activeOpusRouteWorkload)
        : null;
    const vw = typeof window !== 'undefined' ? window.innerWidth || 1024 : 1024;
    const basePh =
      activeOpusSpec?.hint ||
      (vw <= 420 ? 'Ask anything, @ or /…' : 'Ask anything, @ to mention, / for actions');
    compInpEl.dataset.defaultPlaceholder = basePh;
    if (isNewDraft || !hasVisibleComposerSuggestion()) {
      compInpEl.placeholder = basePh;
    }
  }

  function closeComposerPlusMenu() {
    const menu = S.$('composer-plus-menu');
    if (menu) menu.hidden = true;
    S.$('btn-composer-attach')?.setAttribute('aria-expanded', 'false');
  }

  function toggleComposerPlusMenu(forceOpen = null) {
    if (S.isPinLocked?.()) return;
    const menu = S.$('composer-plus-menu');
    const btn = S.$('btn-composer-attach');
    if (!menu) return;
    const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : menu.hidden;
    if (nextOpen) {
      closeSlashPopover();
      const modPop = S.$('model-picker-popover');
      if (modPop) modPop.hidden = true;
      S.modelPickerAdjustEffortOpen = false;
      S.resetModelPickerPreview?.();
      S.$('composer-model-btn')?.setAttribute('aria-expanded', 'false');
      S.$('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      const ctxPop = S.$('ctx-popover');
      if (ctxPop) ctxPop.hidden = true;
      const bgPop = S.$('bg-tasks-popover');
      if (bgPop) bgPop.hidden = true;
      const moreMenu = S.$('chat-more-menu');
      if (moreMenu) moreMenu.hidden = true;
      S.$('btn-chat-more')?.setAttribute('aria-expanded', 'false');
      const palPop = S.$('theme-palette-popover');
      if (palPop) palPop.hidden = true;
      S.$('btn-palette-picker')?.setAttribute('aria-expanded', 'false');
      S.closeIdeContextMenu?.();
      S.hideIdeMicroTip?.();
    }
    menu.hidden = !nextOpen;
    btn?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    syncComposerPromptSuggestions();
  }

  function syncVoiceButtonUi(recording, transcribing = voiceTranscribing) {
    const btn = S.$('btn-composer-voice');
    if (!btn) return;
    const on = Boolean(recording);
    const tx = Boolean(!on && transcribing);
    btn.classList.toggle('is-recording', on);
    btn.classList.toggle('is-transcribing', tx);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const lbl = tx ? 'Transcribing voice audio' : on ? 'Stop voice dictation' : 'Voice dictation';
    btn.setAttribute('aria-label', lbl);
    btn.setAttribute('data-micro-tip', lbl);
    updateComposerActionButton({ skipRecSync: true });
    syncComposerPromptSuggestions();
  }

  function isVoiceDictationActive() {
    return Boolean(voiceRecInstance || voiceMediaRecorder);
  }

  function cleanupVoiceMediaTracks() {
    if (voiceMediaTimerId) {
      clearTimeout(voiceMediaTimerId);
      voiceMediaTimerId = 0;
    }
    const stream = voiceMediaStream;
    voiceMediaStream = null;
    if (stream && typeof stream.getTracks === 'function') {
      try {
        for (const tr of stream.getTracks()) {
          if (tr && typeof tr.stop === 'function') tr.stop();
        }
      } catch {}
    }
    voiceMediaRecorder = null;
    voiceMediaChunks = [];
  }

  function blobToBase64Payload(blob) {
    return new Promise((resolve, reject) => {
      if (!blob || typeof FileReader !== 'function') {
        reject(new Error('FileReader unavailable'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const comma = res.indexOf(',');
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(reader.error || new Error('Failed to read recorded audio'));
      reader.readAsDataURL(blob);
    });
  }

  function applyVoiceTranscriptToTarget(transcript, targetCtx) {
    const cleanTx = String(transcript || '').trim();
    if (!cleanTx) return;
    const targetKey = resolveComposerDraftKey(targetCtx?.draftKey || currentComposerDraftKey());
    const activeKey = currentComposerDraftKey();
    const targetInp = S.$('composer-input');
    if (
      targetKey === activeKey &&
      !S.isPinLocked?.() &&
      targetInp &&
      String(targetInp.value || '') === String(targetCtx?.expectedRawVal || '')
    ) {
      const nextVal = `${targetCtx.basePrefix || ''}${cleanTx}${targetCtx.baseSuffix || ''}`;
      voiceProgrammaticInput = true;
      try {
        targetInp.value = nextVal;
        const caretPos = (String(targetCtx.basePrefix || '') + cleanTx).length;
        if (typeof targetInp.setSelectionRange === 'function') {
          try {
            targetInp.setSelectionRange(caretPos, caretPos);
          } catch {}
        }
        targetInp.style.height = 'auto';
        targetInp.style.height = `${Math.min(132, targetInp.scrollHeight)}px`;
      } finally {
        voiceProgrammaticInput = false;
      }
      updateComposerActionButton();
      updateComposerSlashPopover();
      scheduleComposerDraftSave();
      return;
    }
    mergeIntoComposerDraft(targetKey, cleanTx, []);
    updateComposerActionButton();
    S.showToast?.('Voice transcript added to session draft');
  }

  function captureVoiceTargetContext() {
    const inp = S.$('composer-input');
    if (!inp) return null;
    const draftKey = composerDraftBoundKey !== null ? composerDraftBoundKey : currentComposerDraftKey();
    const val = String(inp.value || '');
    const start = typeof inp.selectionStart === 'number' ? inp.selectionStart : val.length;
    const end = typeof inp.selectionEnd === 'number' ? inp.selectionEnd : start;
    const before = val.slice(0, start);
    const after = val.slice(end);
    return {
      draftKey,
      expectedRawVal: val,
      before,
      after,
      basePrefix: before && !/\s$/.test(before) ? `${before} ` : before,
      baseSuffix: after && !/^\s/.test(after) ? ` ${after}` : after
    };
  }

  function pickPreferredMediaRecorderMime(Ctor) {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    if (typeof Ctor?.isTypeSupported !== 'function') return '';
    for (const c of candidates) {
      try {
        if (Ctor.isTypeSupported(c)) return c;
      } catch {}
    }
    return '';
  }

  async function startMediaRecorderVoiceFallback(captureCtx) {
    if (S.isPinLocked?.()) return false;
    const MR =
      (typeof window !== 'undefined' && (window.__THEO_MOCK_MEDIA_RECORDER || window.MediaRecorder)) ||
      null;
    const getUserMedia =
      typeof window !== 'undefined' && typeof window.__THEO_MOCK_GET_USER_MEDIA === 'function'
        ? (constraints) => window.__THEO_MOCK_GET_USER_MEDIA(constraints)
        : typeof navigator !== 'undefined' && navigator?.mediaDevices?.getUserMedia
          ? (constraints) => navigator.mediaDevices.getUserMedia(constraints)
          : null;
    if (!MR || !getUserMedia) {
      S.showToast?.('Voice dictation is not supported in this browser');
      return false;
    }
    const ctx = captureCtx || captureVoiceTargetContext();
    if (!ctx) return false;
    const mySeq = ++voiceMediaSeq;
    let stream = null;
    try {
      stream = await getUserMedia({ audio: true });
    } catch (err) {
      if (mySeq !== voiceMediaSeq) return false;
      const errName = String(err?.name || '').toLowerCase();
      if (errName.includes('notallowed') || errName.includes('permission')) {
        S.showToast?.('Microphone permission denied for voice dictation');
      } else if (errName.includes('notfound') || errName.includes('devicesnotfound')) {
        S.showToast?.('No microphone input detected');
      } else {
        S.showToast?.('Unable to access microphone');
      }
      syncVoiceButtonUi(false, false);
      return false;
    }

    if (mySeq !== voiceMediaSeq || S.isPinLocked?.()) {
      if (stream && typeof stream.getTracks === 'function') {
        try {
          for (const tr of stream.getTracks()) tr?.stop?.();
        } catch {}
      }
      return false;
    }

    const chosenMime = pickPreferredMediaRecorderMime(MR);
    let rec = null;
    try {
      rec = chosenMime ? new MR(stream, { mimeType: chosenMime }) : new MR(stream);
    } catch {
      try {
        rec = new MR(stream);
      } catch {
        rec = null;
      }
    }
    if (!rec) {
      try {
        for (const tr of stream.getTracks?.() || []) tr?.stop?.();
      } catch {}
      syncVoiceButtonUi(false, false);
      S.showToast?.('Unable to start audio recording');
      return false;
    }

    voiceMediaStream = stream;
    voiceMediaRecorder = rec;
    voiceMediaChunks = [];
    voiceBoundThreadId = String(S.prefs.selectedThreadId || '');
    voiceMediaMime = String(rec.mimeType || chosenMime || 'audio/webm');

    rec.ondataavailable = (ev) => {
      if (mySeq !== voiceMediaSeq) return;
      if (ev?.data && ev.data.size > 0) {
        voiceMediaChunks.push(ev.data);
      }
    };

    rec.onerror = () => {
      if (mySeq !== voiceMediaSeq) return;
      voiceMediaSeq += 1;
      voiceTranscribing = false;
      cleanupVoiceMediaTracks();
      syncVoiceButtonUi(false, false);
      S.showToast?.('Voice recording failed');
    };

    rec.onstop = async () => {
      const cancelled = mySeq !== voiceMediaSeq;
      const chunks = [...voiceMediaChunks];
      const mime = voiceMediaMime || String(rec.mimeType || 'audio/webm');
      cleanupVoiceMediaTracks();
      if (cancelled || S.isPinLocked?.()) {
        voiceTranscribing = false;
        syncVoiceButtonUi(false, false);
        return;
      }
      if (chunks.length === 0) {
        voiceTranscribing = false;
        syncVoiceButtonUi(false, false);
        S.showToast?.('No audio recorded');
        return;
      }
      voiceTranscribing = true;
      syncVoiceButtonUi(false, true);
      try {
        const blob = new Blob(chunks, { type: mime.split(';')[0] || 'audio/webm' });
        const audioB64 = await blobToBase64Payload(blob);
        const navLang = String((typeof navigator !== 'undefined' && navigator.language) || 'en')
          .slice(0, 2)
          .toLowerCase();
        const activeRow = (S.appState?.rows || []).find((r) => r.id === S.prefs.selectedThreadId);
        const out = await S.transcribeComposerVoiceAudio({
          mime,
          audioB64,
          language: navLang === 'ar' || navLang === 'fr' ? navLang : 'en',
          targetDeviceId: activeRow?.deviceId || ''
        });
        if (mySeq !== voiceMediaSeq) return;
        if (out?.ok && out?.transcript) {
          applyVoiceTranscriptToTarget(out.transcript, ctx);
        } else if (out?.emptySpeech) {
          S.showToast?.('No speech detected');
        } else {
          S.showToast?.(out?.error || 'Voice transcription failed');
        }
      } catch {
        if (mySeq === voiceMediaSeq) {
          S.showToast?.('Voice transcription failed');
        }
      } finally {
        if (mySeq === voiceMediaSeq) {
          voiceTranscribing = false;
          syncVoiceButtonUi(false, false);
        }
      }
    };

    voiceTranscribing = false;
    syncVoiceButtonUi(true, false);
    voiceMediaTimerId = setTimeout(() => {
      if (mySeq === voiceMediaSeq && voiceMediaRecorder) {
        stopVoiceDictation({ abortImmediately: false });
      }
    }, 55000);
    try {
      rec.start(250);
      return true;
    } catch {
      voiceMediaSeq += 1;
      cleanupVoiceMediaTracks();
      syncVoiceButtonUi(false, false);
      S.showToast?.('Unable to start audio recording');
      return false;
    }
  }

  function stopVoiceDictation(opts = {}) {
    const abortImmediately = Boolean(opts?.abortImmediately);
    if (abortImmediately) {
      voiceRecSeq += 1;
      voiceMediaSeq += 1;
      voiceTranscribing = false;
      const rec = voiceRecInstance || voiceDrainingRec;
      const mr = voiceMediaRecorder;
      voiceRecInstance = null;
      voiceDrainingRec = null;
      voiceBoundThreadId = '';
      voiceBasePrefix = '';
      voiceBaseSuffix = '';
      voiceLastWritten = '';
      cleanupVoiceMediaTracks();
      syncVoiceButtonUi(false, false);
      if (rec) {
        try {
          if (typeof rec.abort === 'function') rec.abort();
          else if (typeof rec.stop === 'function') rec.stop();
        } catch {}
      }
      if (mr) {
        try {
          if (typeof mr.stop === 'function' && mr.state !== 'inactive') mr.stop();
        } catch {}
      }
      return;
    }
    if (voiceMediaRecorder) {
      const mr = voiceMediaRecorder;
      if (voiceMediaTimerId) {
        clearTimeout(voiceMediaTimerId);
        voiceMediaTimerId = 0;
      }
      voiceTranscribing = true;
      syncVoiceButtonUi(false, true);
      try {
        if (typeof mr.stop === 'function' && mr.state !== 'inactive') {
          mr.stop();
        } else {
          voiceMediaSeq += 1;
          voiceTranscribing = false;
          cleanupVoiceMediaTracks();
          syncVoiceButtonUi(false, false);
        }
      } catch {
        stopVoiceDictation({ abortImmediately: true });
      }
      return;
    }
    const rec = voiceRecInstance;
    voiceRecInstance = null;
    if (rec) voiceDrainingRec = rec;
    syncVoiceButtonUi(false, false);
    if (rec) {
      try {
        if (typeof rec.stop === 'function') rec.stop();
      } catch {
        stopVoiceDictation({ abortImmediately: true });
      }
    }
  }

  function startVoiceDictation() {
    if (S.isPinLocked?.() || voiceTranscribing) return false;
    const inp = S.$('composer-input');
    if (!inp) return false;
    if (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder) {
      stopVoiceDictation({ abortImmediately: true });
    }
    const captureCtx = captureVoiceTargetContext();
    const Ctor =
      (typeof window !== 'undefined' &&
        (window.__THEO_MOCK_SPEECH_REC || window.SpeechRecognition || window.webkitSpeechRecognition)) ||
      null;
    if (!Ctor) {
      return startMediaRecorderVoiceFallback(captureCtx);
    }
    const mySeq = ++voiceRecSeq;
    voiceBoundThreadId = String(S.prefs.selectedThreadId || '');
    const val = captureCtx.expectedRawVal;
    voiceLastWritten = val;
    const before = captureCtx.before;
    const after = captureCtx.after;
    voiceBasePrefix = captureCtx.basePrefix;
    voiceBaseSuffix = captureCtx.baseSuffix;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';

    rec.onresult = (ev) => {
      if (mySeq !== voiceRecSeq) return;
      if (S.isPinLocked?.() || String(S.prefs.selectedThreadId || '') !== voiceBoundThreadId) {
        stopVoiceDictation({ abortImmediately: true });
        return;
      }
      const targetInp = S.$('composer-input');
      if (!targetInp) return;
      if (String(targetInp.value || '') !== voiceLastWritten) {
        stopVoiceDictation({ abortImmediately: true });
        return;
      }
      const resList = ev?.results;
      let transcript = '';
      if (resList && typeof resList.length === 'number') {
        const parts = [];
        for (let i = 0; i < resList.length; i += 1) {
          const item = resList[i];
          const alt = item && (item[0] || item);
          const chunk = String(alt?.transcript || '').trim();
          if (chunk && parts[parts.length - 1] !== chunk) parts.push(chunk);
        }
        transcript = parts.join(' ').trim();
      } else if (typeof ev?.transcript === 'string') {
        transcript = ev.transcript.trim();
      }
      const nextVal = transcript ? `${voiceBasePrefix}${transcript}${voiceBaseSuffix}` : `${before}${after}`;
      voiceProgrammaticInput = true;
      try {
        targetInp.value = nextVal;
        voiceLastWritten = nextVal;
        const caretPos = transcript ? (voiceBasePrefix + transcript).length : before.length;
        if (typeof targetInp.setSelectionRange === 'function') {
          try {
            targetInp.setSelectionRange(caretPos, caretPos);
          } catch {}
        }
        targetInp.style.height = 'auto';
        targetInp.style.height = `${Math.min(132, targetInp.scrollHeight)}px`;
      } finally {
        voiceProgrammaticInput = false;
      }
      updateComposerActionButton();
      updateComposerSlashPopover();
      scheduleComposerDraftSave();
    };

    rec.onerror = (ev) => {
      if (mySeq !== voiceRecSeq) return;
      const errCode = String(ev?.error || '').toLowerCase();
      if (
        errCode === 'service-not-allowed' ||
        errCode === 'network' ||
        errCode === 'language-not-supported'
      ) {
        voiceRecSeq += 1;
        voiceRecInstance = null;
        voiceDrainingRec = null;
        voiceBoundThreadId = '';
        voiceBasePrefix = '';
        voiceBaseSuffix = '';
        voiceLastWritten = '';
        syncVoiceButtonUi(false, false);
        startMediaRecorderVoiceFallback(captureCtx);
        return;
      }
      if (errCode === 'not-allowed') {
        S.showToast?.('Microphone permission denied for voice dictation');
      } else if (errCode === 'audio-capture') {
        S.showToast?.('No microphone input detected');
      } else if (errCode && errCode !== 'aborted' && errCode !== 'no-speech') {
        S.showToast?.(`Voice dictation stopped (${errCode})`);
      }
      if (errCode !== 'no-speech') {
        voiceRecSeq += 1;
        voiceRecInstance = null;
        voiceDrainingRec = null;
        voiceBoundThreadId = '';
        voiceBasePrefix = '';
        voiceBaseSuffix = '';
        voiceLastWritten = '';
        syncVoiceButtonUi(false, false);
      }
    };

    rec.onend = () => {
      if (mySeq !== voiceRecSeq) return;
      voiceRecSeq += 1;
      voiceRecInstance = null;
      voiceDrainingRec = null;
      voiceBoundThreadId = '';
      voiceBasePrefix = '';
      voiceBaseSuffix = '';
      voiceLastWritten = '';
      syncVoiceButtonUi(false, false);
    };

    voiceRecInstance = rec;
    syncVoiceButtonUi(true, false);
    try {
      rec.start();
      return true;
    } catch {
      voiceRecSeq += 1;
      voiceRecInstance = null;
      voiceDrainingRec = null;
      voiceBoundThreadId = '';
      voiceBasePrefix = '';
      voiceBaseSuffix = '';
      voiceLastWritten = '';
      syncVoiceButtonUi(false, false);
      return startMediaRecorderVoiceFallback(captureCtx);
    }
  }

  function toggleVoiceDictation() {
    if (S.isPinLocked?.()) return false;
    if (voiceTranscribing) {
      S.showToast?.('Transcribing voice audio');
      return false;
    }
    if (isVoiceDictationActive()) {
      stopVoiceDictation({ abortImmediately: false });
      return false;
    }
    return startVoiceDictation();
  }

  const SUGGEST_RETURN_SVG =
    '<svg class="suggest-pill-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 3.5v4.2a2 2 0 0 1-2 2H4"/><path d="M6.8 7L4 9.7l2.8 2.8"/></svg>';
  const SUGGEST_DISMISS_SVG =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
  let activeComposerSuggestionState = { threadId: '', turnKey: '', primary: '', chips: [] };
  let lastRenderedSuggestSig = '';
  const dismissedSuggestionTurnKeys = new Set();

  function sanitizeClientSuggestedPrompt(raw) {
    let s = String(raw || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    s = s.replace(/^(?:[-*•↳]+\s*)+/, '').trim();
    if (
      s.length >= 2 &&
      ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("'") && s.endsWith("'")) ||
        (s.startsWith('`') && s.endsWith('`')))
    ) {
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/\s+/g, ' ').trim();
    if (s.length < 2 || s.length > 110 || isRecoverySuggestion(s)) return '';
    if (s.endsWith(':')) return '';
    if (/^[\s\u200E\u200F\u061C]*[/!]/.test(s) && /[^\S ]|[\u200E\u200F\u061C\p{Co}\p{Cn}]/u.test(s)) {
      return '';
    }
    if (/[\p{Co}\p{Cn}]/u.test(s)) return '';
    if (/^(?:ask anything|reply to|how can i help|none|n\/a|null)$/i.test(s)) return '';
    return s;
  }

  function computeAssistantTurnSuggestionKey(messages) {
    if (!Array.isArray(messages) || messages.length === 0) return '';
    let lastMsg = null;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
      lastMsg = m;
      break;
    }
    if (!lastMsg || lastMsg.role !== 'assistant') return '';
    if (lastMsg.isStreaming || lastMsg.isError || lastMsg.isApiErrorMessage) return '';
    const raw = String(lastMsg.finalReplyText || lastMsg.text || '').trim();
    if (!raw || raw.length < 18) return '';
    let hash = 2166136261;
    const tail = raw.slice(-240);
    for (let i = 0; i < tail.length; i += 1) {
      hash ^= tail.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    const idPart = String(lastMsg.id || lastMsg.stepIndex || lastMsg.createdAt || '').trim().slice(0, 40);
    return `${messages.length}:${idPart}:${raw.length}:${hash.toString(36)}`;
  }

  function extractLastUserTurnTextForSuggestion(messages) {
    if (!Array.isArray(messages)) return '';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m && m.role === 'user' && !isNonSubstantiveUserTurn(m)) {
        return String(m.text || '').trim().slice(-500);
      }
    }
    return '';
  }

  function stripCodeAndFootersForSuggestion(rawText) {
    let s = String(rawText || '').replace(/\r\n?/g, '\n');
    s = s.replace(/```[\s\S]*?```/g, '\n');
    const lines = s.split('\n');
    while (lines.length > 0) {
      const last = lines[lines.length - 1].trim();
      if (
        !last ||
        /^(?:Memory\s*\(\.md\):|Cross-Industry Check:)/i.test(last)
      ) {
        lines.pop();
        continue;
      }
      break;
    }
    return lines.join('\n').trim();
  }

  // Numbered choices in a reply (v150). Options ("Option 1..9" / "Option A..D"), numbered suggestions or
  // ideas ("Suggestion #2", "Idea 3"), or a numbered list under a heading that names them. The chips follow
  // what the reply itself recommends: before v150 they always read "Work on #1" / "Park #2" whatever the
  // reply said. With no clear recommendation they stay neutral and none becomes the Tab suggestion.
  const CHOICE_LIST_ITEM_RE = /^\s{0,3}(?:[-*]\s+)?(?:\*\*|__)?([1-9])[.)](?:\*\*|__)?\s+/;
  // Steps ("Next steps", "What I ran") are not choices, so they are not in this list.
  const CHOICE_INTRO_RE =
    /\b(?:suggest(?:ions?|ed|s)?|improvements?|ideas?|options?|recommend(?:ations?|ed|s)?|choices?|approach(?:es)?|alternatives?|proposals?|lateral)\b/i;
  // A pick in the reply's own voice (first person, a "(Recommended)" label, "my pick"): counts with an
  // explicit reference or on a numbered item's own line. "The docs recommend Option 1" is not a pick.
  const CHOICE_FIRST_PERSON_RE =
    /\b(?:i(?:'|’)?d|i would|i)\s+(?:still\s+|strongly\s+|probably\s+|definitely\s+)?(?:recommend|suggest|go with|pick|choose|start with|build|do|take|ship|prioriti[sz]e|lean towards?|vote for)\b|\(recommended\)|\brecommended:|\bis (?:the )?recommended\b|\bmy (?:top )?(?:pick|recommendation|vote)\b|\btop pick\b|\bclear winner\b/i;
  // An imperative pick that opens the clause: "Go with Option B." (needs an explicit reference).
  const CHOICE_IMPERATIVE_RE = /^(?:so\s+|then\s+|just\s+)?(?:go with|pick|choose)\b/i;
  // Praise without a pick: counts only when the clause names the choice itself.
  const CHOICE_WEAK_RE =
    /\b(?:the best|strongest|highest[- ](?:impact|value|payoff|leverage)|worth (?:doing|building|it)|i prefer|do (?:this|that|it) first|biggest (?:win|impact|payoff))\b/i;
  const CHOICE_NEG_RE =
    /\b(?:park(?:ed)?|skip|drop|defer|not worth|wouldn(?:'|’)?t|would not|avoid|hold off|step backwards|not recommended|isn(?:'|’)?t recommended|lower priority|low (?:payoff|impact|value))\b/i;
  // "I don't recommend Option 1", "no longer recommend", "isn't the strongest", "not the best fit".
  const CHOICE_NEGATED_PICK_RE =
    /\b(?:not|isn(?:'|’)?t|aren(?:'|’)?t|no longer|never|don(?:'|’)?t|doesn(?:'|’)?t|do not|wouldn(?:'|’)?t|can(?:'|’)?t|cannot|no need to)\s+(?:\w+\s+){0,3}?(?:recommend\w*|go with|pick|choose|suggest|the best|best|strongest|worth|my pick|ideal|right (?:one|call|choice))\b/i;
  // Questions, conditionals and lines addressed to the owner are not the reply's pick:
  // "If you'd rather go with Option 2, say so.", "Reply \"go with 2\"", "worth it only if traffic grows".
  const CHOICE_SKIP_CLAUSE_RE =
    /(?:^|\s)(?:if|whether|unless|in case)\s|^(?:you|your|reply|tell me|say|let me know|just say|type)\b|\?\s*$/i;
  const CHOICE_ORDINALS = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4 };
  const CHOICE_CLAUSE_SPLIT_RE =
    /[;,]|(?<=[.!?])\s+|\s+(?:but|whereas|while)\s+|\s+and\s+(?=(?:i(?:'|’)?d\s+|i\s+would\s+)?(?:park|skip|drop|defer|go with|build|do|pick|start|avoid)\b)/i;

  function collectNumberedChoices(body) {
    const text = String(body || '');
    const opts = new Set();
    let optLast = -1;
    for (const m of text.matchAll(/\bOption\s*#?([1-9])\b/gi)) {
      opts.add(m[1]);
      optLast = Math.max(optLast, m.index);
    }
    for (const m of text.matchAll(/\b[Oo]ption\s+([A-D])\b/g)) {
      opts.add(m[1]);
      optLast = Math.max(optLast, m.index);
    }
    const sugs = new Set();
    let sugLast = -1;
    for (const m of text.matchAll(/\b(?:Suggestion|Idea|Recommendation|Improvement)\s*#?([1-9])\b/gi)) {
      sugs.add(m[1]);
      sugLast = Math.max(sugLast, m.index);
    }
    const sortKeys = (set) => Array.from(set).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (opts.size >= 2 && (sugs.size < 2 || optLast >= sugLast)) {
      return { kind: 'option', items: sortKeys(opts), listLines: null };
    }
    if (sugs.size >= 2) return { kind: 'suggestion', items: sortKeys(sugs), listLines: null };

    // A numbered list 1..n (2 to 6 items) whose heading or lead-in line names suggestions, ideas or options.
    const lines = text.split('\n');
    let best = null;
    for (let i = 0; i < lines.length; i += 1) {
      const first = lines[i].match(CHOICE_LIST_ITEM_RE);
      if (!first || first[1] !== '1') continue;
      let count = 1;
      const itemLines = new Map([[i, '1']]);
      for (let j = i + 1; j < lines.length; j += 1) {
        const mm = lines[j].match(CHOICE_LIST_ITEM_RE);
        if (!mm) {
          if (/^\s*#{1,6}\s/.test(lines[j])) break;
          continue;
        }
        if (Number(mm[1]) !== count + 1) break;
        count += 1;
        itemLines.set(j, mm[1]);
      }
      const intro = [];
      for (let k = i - 1; k >= 0 && intro.length < 2; k -= 1) {
        if (lines[k].trim()) intro.push(lines[k]);
      }
      const introText = intro.join(' ');
      if (count >= 2 && count <= 6 && CHOICE_INTRO_RE.test(introText)) {
        const items = [];
        for (let n = 1; n <= count; n += 1) items.push(String(n));
        best = { kind: /\boptions?\b/i.test(introText) ? 'option' : 'suggestion', items, listLines: itemLines };
      }
    }
    return best || { kind: '', items: [], listLines: null };
  }

  function choiceRefsInClause(clause, kind, items) {
    const refs = new Set();
    const add = (k) => {
      if (items.includes(k)) refs.add(k);
    };
    if (kind === 'option') {
      for (const m of clause.matchAll(/\bOption\s*#?([1-9])\b/gi)) add(m[1]);
      for (const m of clause.matchAll(/\b[Oo]ption\s+([A-D])\b/g)) add(m[1]);
    } else {
      for (const m of clause.matchAll(/\b(?:Suggestion|Idea|Recommendation|Improvement|Item|Number)\s*#?([1-9])\b/gi)) add(m[1]);
    }
    for (const m of clause.matchAll(/(?:^|[^\w&])#([1-9])\b/g)) add(m[1]);
    // A bare pick: "I'd go with 1", "go with B", "pick #2"
    for (const m of clause.matchAll(/\b(?:go with|pick|choose|recommend|take)\s+(?:number\s+)?#?([1-9])\b/gi)) add(m[1]);
    for (const m of clause.matchAll(/\b(?:[Gg]o with|[Pp]ick|[Cc]hoose|[Rr]ecommend|[Tt]ake)\s+([A-D])\b/g)) add(m[1]);
    for (const m of clause.matchAll(
      /\bthe\s+(first|second|third|fourth|fifth)(?:\s+(?:one|option|suggestion|idea|approach|item)\b|(?=\s*(?:[,.;:!?)]|$|\s+(?:and|but|or)\b)))/gi
    )) {
      const idx = CHOICE_ORDINALS[m[1].toLowerCase()];
      if (idx !== undefined && items[idx] !== undefined) refs.add(items[idx]);
    }
    return refs;
  }

  function scoreNumberedChoices(body, choice) {
    const scores = new Map(choice.items.map((k) => [k, 0]));
    const lines = String(body || '').split('\n');
    for (let li = 0; li < lines.length; li += 1) {
      const lineItem = choice.listLines ? choice.listLines.get(li) || '' : '';
      for (const rawClause of lines[li].split(CHOICE_CLAUSE_SPLIT_RE)) {
        const clause = String(rawClause || '').trim();
        if (!clause || CHOICE_SKIP_CLAUSE_RE.test(clause)) continue;
        const negatedPick = CHOICE_NEGATED_PICK_RE.test(clause);
        const first = !negatedPick && CHOICE_FIRST_PERSON_RE.test(clause);
        const imperative = !negatedPick && !first && CHOICE_IMPERATIVE_RE.test(clause);
        const weak = !negatedPick && !first && !imperative && CHOICE_WEAK_RE.test(clause);
        const neg = negatedPick || CHOICE_NEG_RE.test(clause);
        const pos = first || imperative || weak;
        if (pos === neg) continue;
        // "Option 2 over Option 1": only the part before the comparison is the one picked.
        const cmp = clause.search(/\b(?:over|rather than|instead of)\b/i);
        const head = pos && cmp > 0 ? clause.slice(0, cmp) : clause;
        let refs = choiceRefsInClause(head, choice.kind, choice.items);
        // A numbered item's own line speaks for that item only for a first-person pick or a rejection: an
        // item that reads "Go with D1" or "Start with the cache" describes the choice, it does not pick it.
        if (refs.size === 0 && lineItem && (first || neg)) refs = new Set([lineItem]);
        const delta = neg ? -2 : first || imperative ? 2 : 1;
        for (const k of refs) scores.set(k, (scores.get(k) || 0) + delta);
      }
    }
    return scores;
  }

  function buildNumberedChoiceChips(body) {
    const choice = collectNumberedChoices(body);
    if (choice.items.length < 2) return { chips: [], recommended: '', kind: '' };
    const label = (k) => (choice.kind === 'option' ? `Go with Option ${k}` : `Work on #${k}`);
    const scores = scoreNumberedChoices(body, choice);
    const ranked = choice.items
      .map((k, idx) => ({ k, idx, s: scores.get(k) || 0 }))
      .sort((a, b) => b.s - a.s || a.idx - b.idx);
    const top = ranked[0];
    const hasRec = Boolean(top && top.s > 0 && (!ranked[1] || ranked[1].s < top.s));
    if (hasRec) {
      const next = ranked.slice(1).find((r) => r.s >= 0);
      return { chips: [label(top.k), ...(next ? [label(next.k)] : [])], recommended: label(top.k), kind: choice.kind };
    }
    const neutral = choice.items.filter((k) => (scores.get(k) || 0) >= 0).slice(0, 3);
    return { chips: neutral.map(label), recommended: '', kind: choice.kind };
  }

  function hashSuggestText(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(36);
  }

  function normalizePromptSentence(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[’`]/g, "'")
      .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Match an invitation to implement, not a report of what someone previously requested.
  function offersPlanImplementation(tail) {
    const plain = tail.replace(/[*_`"'“”‘’]/g, '');
    return plain.split(/(?<=[.!?])\s+|\n+/).some((sentence) => {
      const line = sentence.trim();
      const request = line.replace(/^(?:please |you can (?:now )?)?(?:send|type|say|reply with|enter) (?:a (?:fresh|new) )?/i, '');
      if (request !== line && /^implement the plan(?: message)?(?: in this (?:thread|session))?[.!]?$/i.test(request)) return true;
      if (/^(?:shall i|should i|want me to|would you like me to|do you want me to) implement the plan\s*\?$/i.test(line)) return true;
      return /^(?:the |your )?plan (?:is )?ready(?: to implement| for implementation)?[.!]?$/i.test(line);
    });
  }

  function extractDeterministicPromptSuggestions(messages, activeRow, threadDetail) {
    const cleanMessages = Array.isArray(messages) ? messages : [];
    const lastAssistant = [...cleanMessages].reverse().find((m) => m && m.role === 'assistant');
    const rawAssistantText = String(lastAssistant?.finalReplyText || lastAssistant?.text || '').trim();
    const cleanBody = stripCodeAndFootersForSuggestion(rawAssistantText);
    const chips = [];
    const pushChip = (cand) => {
      const clean = sanitizeClientSuggestedPrompt(cand);
      if (!clean) return;
      if (chips.some((c) => c.toLowerCase() === clean.toLowerCase())) return;
      if (chips.length < 3) chips.push(clean);
    };

    // Numbered options / suggestions / ideas: follow the reply's own recommendation (v150)
    const choice = buildNumberedChoiceChips(cleanBody);
    for (const c of choice.chips) pushChip(c);

    // Phase plans (v152): between two phases (none under way) the session's plan names the next one.
    const rowPlan =
      activeRow && !activeRow.archived && !isPhasePlanDismissed(activeRow.id, activeRow.phasePlan) ? activeRow.phasePlan : null;
    const planPrompt =
      rowPlan && typeof rowPlan === 'object' && !rowPlan.current && rowPlan.next ? phasePlanStartPrompt(rowPlan) : '';
    const escRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const planUnitRe = planPrompt
      ? new RegExp(`^Commence ${escRe(rowPlan.label || 'Phase')} ${escRe(rowPlan.next.id)}(?!\\w|\\.\\w)`, 'i')
      : null;
    // The plan takes Tab only when this reply is about it: it names the next unit, the one just before it, or
    // "the next phase". Any other reply keeps its own suggestion path and the plan is one chip.
    let replyNamesPlan = false;
    if (planPrompt) {
      const lbl = escRe(rowPlan.label || 'Phase');
      const items = Array.isArray(rowPlan.items) ? rowPlan.items : [];
      const nIdx = items.findIndex((x) => x && x.id === rowPlan.next.id);
      const ids = [rowPlan.next.id, nIdx > 0 ? items[nIdx - 1]?.id : ''].filter(Boolean).map(escRe);
      replyNamesPlan =
        new RegExp(`\\b${lbl}s?\\s+(?:${ids.join('|')})(?!\\w|\\.\\w)`, 'i').test(cleanBody) ||
        new RegExp(`\\bnext\\s+${lbl}\\b`, 'i').test(cleanBody);
    }

    // Tier 1: Live Claude prompt_suggestion pass-through (never while working)
    const isWorkingRow = activeRow?.status === 'working' || threadDetail?.status === 'working';
    const liveClaudeSug = !isWorkingRow
      ? sanitizeClientSuggestedPrompt(threadDetail?.promptSuggestion || activeRow?.promptSuggestion || '')
      : '';
    if (liveClaudeSug) {
      const liveChips = chips.filter((c) => c.toLowerCase() !== liveClaudeSug.toLowerCase());
      if (planPrompt && liveChips.length < 3 && liveClaudeSug.toLowerCase() !== planPrompt.toLowerCase()) {
        liveChips.push(planPrompt);
      }
      return {
        primary: liveClaudeSug,
        chips: liveChips.slice(0, 3),
        source: 'claude_live',
        cleanBody
      };
    }

    // Tier 2: Deterministic tail cues on last 2 non-empty paragraphs
    const paras = cleanBody
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const tailWindow = paras.slice(-2).join(' ');
    let primary = '';

    const phaseMatch = tailWindow.match(
      /(?:ready\b[^.!?\n]{0,60}?\b(?:kick off|start|begin|commence)|next step is)\s+((?:Phase|Wave|Step|Stage)\s+[0-9A-Za-z.-]+)/i
    );
    if (phaseMatch && phaseMatch[1]) {
      const cleanPhase = phaseMatch[1].replace(/[.,;:!?]+$/, '').trim();
      primary = cleanPhase ? sanitizeClientSuggestedPrompt(`Commence ${cleanPhase}`) : '';
    } else if (
      /\b(?:confirm if you want me to|shall i|want me to|would you like me to|should i go ahead and)\b[^?\n]{0,90}?\b(build\s*(?:\+|and)\s*(?:release|ship|deploy))\b/i.test(
        tailWindow
      )
    ) {
      primary = 'Yes, build and release this';
    } else if (offersPlanImplementation(paras.slice(-2).join('\n'))) {
      primary = 'Implement the plan';
    } else if (
      /\b(?:approve the plan|proceed with (?:the )?(?:plan|implementation)|ready to execute)\b/i.test(
        tailWindow
      )
    ) {
      primary = 'Proceed with the plan';
    } else if (
      /\b(?:if you agree|if that looks good|if you(?:'d| would) like,\s*(?:i|we) can|shall i proceed|want me to go ahead|would you like me to proceed)\b/i.test(
        tailWindow
      )
    ) {
      primary = 'Yes, proceed';
    }
    // A reply that clearly recommends one of its numbered choices makes that choice the Tab suggestion
    // when no handoff cue above matched. Neutral choices stay chips (the reply did not pick one).
    if (!primary && choice.recommended) primary = sanitizeClientSuggestedPrompt(choice.recommended);
    // The plan's next phase: the Tab suggestion when the reply offered nothing, the titled form of a bare
    // "Commence Phase 3" cue, otherwise one chip.
    if (planPrompt) {
      if ((!primary && replyNamesPlan) || (planUnitRe && planUnitRe.test(primary))) primary = planPrompt;
      else if (!chips.some((c) => c.toLowerCase() === planPrompt.toLowerCase())) {
        if (chips.length >= 3) chips.pop();
        chips.push(planPrompt);
      }
    }

    return {
      primary,
      chips: chips.filter((c) => !primary || c.toLowerCase() !== primary.toLowerCase()).slice(0, 3),
      source: primary ? 'deterministic' : 'none',
      cleanBody
    };
  }

  function applyComposerSuggestionDom(primary, chips, tid, turnKey, defaultPh) {
    const stripEl = S.$('composer-suggest-strip');
    const inp = S.$('composer-input');
    const cleanPrimary = sanitizeClientSuggestedPrompt(primary);
    const cleanChips = [];
    const seen = new Set(cleanPrimary ? [cleanPrimary.toLowerCase()] : []);
    for (const c of Array.isArray(chips) ? chips : []) {
      const cc = sanitizeClientSuggestedPrompt(c);
      if (!cc) continue;
      const low = cc.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      cleanChips.push(cc);
      if (cleanChips.length >= 3) break;
    }
    activeComposerSuggestionState = {
      threadId: tid || '',
      turnKey: turnKey || '',
      primary: cleanPrimary,
      chips: cleanChips
    };

    if (inp) {
      inp.placeholder = cleanPrimary || defaultPh;
      inp.classList.toggle('has-prompt-suggestion', Boolean(cleanPrimary));
    }

    if (!stripEl) return;
    if (!cleanPrimary && cleanChips.length === 0) {
      if (!stripEl.hidden) stripEl.hidden = true;
      if (lastRenderedSuggestSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedSuggestSig = '';
      }
      return;
    }

    const sig = `${tid}|${turnKey}|${cleanPrimary}|${cleanChips.join('\u0001')}`;
    if (sig !== lastRenderedSuggestSig) {
      const parts = [];
      if (cleanPrimary) {
        parts.push(
          `<button type="button" class="composer-suggest-pill is-primary" data-suggest-fill="${S.esc(cleanPrimary)}" aria-label="Fill prompt: ${S.esc(cleanPrimary)}">${SUGGEST_RETURN_SVG}<span class="suggest-pill-text">${S.esc(cleanPrimary)}</span><span class="suggest-pill-kbd" aria-hidden="true">Tab</span></button>`
        );
      }
      for (const chip of cleanChips) {
        parts.push(
          `<button type="button" class="composer-suggest-pill" data-suggest-fill="${S.esc(chip)}" aria-label="Fill prompt: ${S.esc(chip)}"><span class="suggest-pill-text">${S.esc(chip)}</span></button>`
        );
      }
      parts.push(
        `<button type="button" class="composer-suggest-dismiss" data-suggest-dismiss="1" aria-label="Dismiss suggested prompt">${SUGGEST_DISMISS_SVG}</button>`
      );
      stripEl.innerHTML = parts.join('');
      lastRenderedSuggestSig = sig;
    }
    stripEl.hidden = false;
  }

  function syncComposerPromptSuggestions() {
    const inp = S.$('composer-input');
    const stripEl = S.$('composer-suggest-strip');
    const defaultPh =
      inp?.dataset?.defaultPlaceholder || 'Ask anything, @ to mention workspace, / for actions…';

    if (
      !inp ||
      S.isPinLocked?.() ||
      S.isNewSessionMode?.() ||
      Boolean(voiceRecInstance || voiceDrainingRec || voiceMediaRecorder || voiceTranscribing)
    ) {
      applyComposerSuggestionDom('', [], '', '', defaultPh);
      return;
    }

    const tid = String(S.prefs.selectedThreadId || '').trim();
    const slashPop = S.$('composer-slash-popover');
    const plusMenu = S.$('composer-plus-menu');
    const qDock = S.$('chat-question-dock');
    const hasOpenPop = Boolean((slashPop && !slashPop.hidden) || (plusMenu && !plusMenu.hidden));
    const hasOpenQ = Boolean(qDock && !qDock.hidden);
    const hasDraft = Boolean(String(inp.value || '') !== '' || composerAttachments.length > 0);
    const isEditingSentTurn = Boolean(activeUserTurnEdit && activeUserTurnEdit.threadId === tid);

    if (!tid || hasOpenPop || hasOpenQ || hasDraft || isEditingSentTurn || isSessionActivelyRunning(tid)) {
      applyComposerSuggestionDom('', [], '', '', defaultPh);
      return;
    }

    const activeRow = (S.appState?.rows || []).find((r) => r && r.id === tid) || null;
    if (!activeRow && !S.threadsCache[tid]) {
      applyComposerSuggestionDom('', [], '', '', defaultPh);
      return;
    }
    if (activeRow && (activeRow.status === 'failed' || activeRow.status === 'waiting' || activeRow.pendingQuestion)) {
      applyComposerSuggestionDom('', [], '', '', defaultPh);
      return;
    }

    const threadDetail = S.threadsCache[tid] || null;
    const messages = coalesceThreadMessages(threadDetail?.messages || []);
    const turnKey = computeAssistantTurnSuggestionKey(messages);
    if (!turnKey) {
      applyComposerSuggestionDom('', [], '', '', defaultPh);
      return;
    }

    const dismissKey = `${tid}::${turnKey}`;
    if (dismissedSuggestionTurnKeys.has(dismissKey)) {
      applyComposerSuggestionDom('', [], '', '', defaultPh);
      return;
    }

    const det = extractDeterministicPromptSuggestions(messages, activeRow, threadDetail);
    let primary = det.primary;
    let chips = det.chips;
    let chipsFromAi = false;

    if (!primary && typeof S.getCachedPromptSuggestion === 'function') {
      const cached = S.getCachedPromptSuggestion(dismissKey);
      if (cached) {
        const aiPrimary = sanitizeClientSuggestedPrompt(cached.primary || '');
        const aiChips = Array.isArray(cached.chips) ? cached.chips : [];
        if (aiPrimary) primary = aiPrimary;
        if (!chips.length && aiChips.length) {
          chips = aiChips;
          chipsFromAi = true;
        }
      } else if (typeof S.requestPromptSuggestion === 'function' && det.cleanBody.length >= 20) {
        const provKey = S.liveProviderOf((threadDetail?.provider || activeRow?.provider));
        const userText = extractLastUserTurnTextForSuggestion(messages);
        const targetDeviceId = activeRow?.deviceId || '';
        S.requestPromptSuggestion({
          threadId: tid,
          turnKey,
          provider: provKey,
          userText,
          assistantText: det.cleanBody,
          targetDeviceId
        })
          .then(() => {
            if (S.prefs.selectedThreadId !== tid) return;
            // Re-sync only once an answer is cached: the next sync then reads it and asks no more. A null
            // during back-off re-synced v148's chip-only turns straight back into this request, a microtask
            // loop that froze the page once neutral chips stopped being promoted to Tab (v150).
            if (!S.getCachedPromptSuggestion?.(dismissKey)) return;
            syncComposerPromptSuggestions();
          })
          .catch(() => {});
      }
      const settledOrOffline =
        Boolean(cached) ||
        det.cleanBody.length < 20 ||
        Boolean(S.isPromptSuggestSettled?.(dismissKey)) ||
        (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH);
      // Only the AI's own chips are promoted: a neutral numbered choice stays a chip, so Tab never picks
      // "Option 1" for the owner when the reply recommended none (v150).
      if (!primary && chips.length > 0 && settledOrOffline && chipsFromAi) {
        primary = chips[0];
        chips = chips.slice(1);
      }
    }

    applyComposerSuggestionDom(primary, chips, tid, turnKey, defaultPh);
  }

  function getPrimaryComposerSuggestion() {
    const inp = S.$('composer-input');
    if (!inp || String(inp.value || '') !== '' || composerAttachments.length > 0) return '';
    return activeComposerSuggestionState.primary || '';
  }

  function hasVisibleComposerSuggestion() {
    const stripEl = S.$('composer-suggest-strip');
    return Boolean(
      (stripEl && !stripEl.hidden) || activeComposerSuggestionState.primary
    );
  }

  function hasComposerAttachments() {
    return composerAttachments.length > 0;
  }

  function acceptComposerSuggestion(rawText) {
    const inp = S.$('composer-input');
    const clean = sanitizeClientSuggestedPrompt(rawText);
    if (!inp || !clean) return false;
    inp.value = clean;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    try {
      inp.focus({ preventScroll: true });
    } catch {
      try {
        inp.focus();
      } catch {}
    }
    try {
      if (typeof inp.setSelectionRange === 'function') {
        inp.setSelectionRange(clean.length, clean.length);
      }
    } catch {}
    syncComposerPromptSuggestions();
    return true;
  }

  function dismissComposerSuggestion() {
    const tid = activeComposerSuggestionState.threadId || String(S.prefs.selectedThreadId || '').trim();
    const tk = activeComposerSuggestionState.turnKey || '';
    if (tid && tk) {
      dismissedSuggestionTurnKeys.add(`${tid}::${tk}`);
      while (dismissedSuggestionTurnKeys.size > 200) {
        const first = dismissedSuggestionTurnKeys.values().next().value;
        if (!first) break;
        dismissedSuggestionTurnKeys.delete(first);
      }
    }
    syncComposerPromptSuggestions();
  }

  const RECOMMEND_SPARK_SVG =
    '<svg class="rec-spark-ico" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2l1.4 3.8L13.2 7.2l-3.8 1.4L8 12.4 6.6 8.6 2.8 7.2l3.8-1.4z"/></svg>';
  let recUiSyncTimer = 0;
  let recUiPointerDown = false;
  let recUiPendingSync = false;
  let activeRecommendCardState = { open: false, boundKey: '', fromMetaPrompt: false, source: '' };
  let lastComposerRecResult = null;
  let lastRenderedRecommendCardSig = '';
  let lastRenderedMismatchSig = '';
  let lastRenderedStandbyStripSig = '';
  let activeMismatchDismissSig = '';
  const dismissedMismatchSigs = new Set();

  function renderComposerStandbyStrip() {
    const stripEl = S.$('composer-standby-strip');
    if (!stripEl) return;
    const st = S.getNewDraftStandbyPrestageState?.() || null;
    if (!st) {
      if (!stripEl.hidden) stripEl.hidden = true;
      if (lastRenderedStandbyStripSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedStandbyStripSig = '';
      }
      return;
    }
    const sig = [
      st.provider,
      st.activeAccountId,
      st.activeDisplayName,
      st.targetAccountId,
      st.targetDisplayName,
      st.triggerWindow,
      st.triggerUsedPct,
      st.targetHeadroomPct,
      st.ownFolder ? 1 : 0
    ].join('|');
    if (sig !== lastRenderedStandbyStripSig) {
      const pctNote = st.targetHeadroomPct !== null ? ` (${st.targetHeadroomPct}% free)` : '';
      const reasonText =
        st.triggerUsedPct !== null ? `· ${st.activeDisplayName} ${st.triggerWindow} at ${st.triggerUsedPct}%` : '';
      const trigClause =
        st.triggerUsedPct !== null
          ? `Active account ${st.activeDisplayName} is at ${st.triggerUsedPct}% (${st.triggerWindow}). `
          : '';
      const tipText = st.ownFolder
        ? `${trigClause}This new chat starts on ${st.targetDisplayName}${pctNote} in its own folder without switching your active account.`
        : `${trigClause}This new chat is staged to start on ${st.targetDisplayName}${pctNote} when you send.`;
      stripEl.innerHTML = `
        <span class="standby-strip-main">
          <span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS?.[st.provider] || ''}</span>
          <span class="standby-strip-copy" data-micro-tip="${S.esc(tipText)}">Standby staged: <strong>${S.esc(st.targetDisplayName)}</strong>${S.esc(pctNote)}${reasonText ? ` <span class="standby-strip-reason">${S.esc(reasonText)}</span>` : ''}</span>
        </span>
        <span class="standby-strip-acts">
          <button type="button" class="standby-strip-undo" data-standby-prestage-undo="1" aria-label="${S.esc(`Undo standby pre-staging and use ${st.activeDisplayName}`)}">Undo</button>
        </span>
      `;
      lastRenderedStandbyStripSig = sig;
    }
    stripEl.hidden = false;
  }

  function enterNewSessionCarryingDraft(provider = 'antigravity', opts = {}) {
    const inp = S.$('composer-input');
    const wasNew = typeof S.isNewSessionMode === 'function' ? S.isNewSessionMode() : false;
    if (wasNew) {
      S.enterNewSessionMode?.(provider, opts);
      return true;
    }
    const carryText = inp ? String(inp.value || '') : '';
    const carryAtts = composerAttachments.slice();
    const oldKey = currentComposerDraftKey();
    if (inp) inp.value = '';
    composerAttachments = [];
    renderComposerAttachments();
    if (oldKey) clearComposerDraft(oldKey);
    S.enterNewSessionMode?.(provider, opts);
    if (carryText.trim() || carryAtts.length) {
      mergeIntoComposerDraft(currentComposerDraftKey(), carryText, carryAtts);
      updateComposerActionButton();
    }
    return true;
  }

  let recUiPointerTimer = 0;

  function bindRecUiPointerGuard(el) {
    if (!el || el.dataset.recPointerBound) return;
    el.dataset.recPointerBound = '1';
    el.addEventListener('pointerdown', () => {
      recUiPointerDown = true;
      clearTimeout(recUiPointerTimer);
      recUiPointerTimer = setTimeout(() => {
        recUiPointerTimer = 0;
        if (!recUiPointerDown) return;
        recUiPointerDown = false;
        if (recUiPendingSync) {
          recUiPendingSync = false;
          syncComposerRecommendationUi();
        }
      }, 5000);
    });
    if (!window.__theoRecPointerReleaseBound) {
      window.__theoRecPointerReleaseBound = true;
      const release = () => {
        clearTimeout(recUiPointerTimer);
        recUiPointerTimer = 0;
        if (!recUiPointerDown) return;
        recUiPointerDown = false;
        if (recUiPendingSync) {
          recUiPendingSync = false;
          setTimeout(() => syncComposerRecommendationUi(), 0);
        }
      };
      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
      window.addEventListener('blur', release, true);
      window.addEventListener('contextmenu', release, true);
    }
  }

  function hideComposerRecommendCard() {
    activeRecommendCardState = { open: false, boundKey: '', fromMetaPrompt: false, source: '' };
    const cardEl = S.$('composer-recommend-card');
    if (cardEl && !cardEl.hidden) cardEl.hidden = true;
    if (cardEl && lastRenderedRecommendCardSig !== '') {
      cardEl.innerHTML = '';
      lastRenderedRecommendCardSig = '';
    }
  }

  // The provider the message box is on: a new-session draft's, Home's kept draft's, else the open session's.
  function composerContextProvider() {
    if (S.isNewSessionMode?.()) return S.newSessionProviderOfMode(S.prefs.composerMode) || '';
    const sel = String(S.prefs.selectedThreadId || '').trim();
    if (!sel || sel === '__home__' || sel === '__new__') return sharedNewDraftProvider();
    const row = (S.appState?.rows || []).find((r) => r && r.id === sel) || null;
    return S.providerOfFeature(row?.provider || S.threadsCache?.[sel]?.provider, 'provider_ui_label');
  }
  // The recommender compares the Gemini and Claude accounts and models (the model_recommendation row is not built
  // for Codex): in a Codex draft or session it offers nothing, so no card or strip can turn the draft into another
  // provider's or score it as an Antigravity one.
  function isCodexComposerContext() {
    return /*parity:model_recommendation*/ composerContextProvider() === 'codex';
  }

  function openComposerRecommendCard({ source = 'button', fromMetaPrompt = false } = {}) {
    if (S.isPinLocked?.()) return false;
    if (isCodexComposerContext()) {
      S.showToast?.('Recommendations compare Gemini and Claude models. This is a Codex session: pick its model in the ChatGPT tab.');
      return false;
    }
    activeRecommendCardState = {
      open: true,
      boundKey: currentComposerDraftKey(),
      fromMetaPrompt: Boolean(fromMetaPrompt),
      source: String(source || 'button')
    };
    syncComposerRecommendationUi();
    return true;
  }

  function scheduleComposerRecommendationSync(delayMs = 250) {
    clearTimeout(recUiSyncTimer);
    recUiSyncTimer = setTimeout(() => {
      recUiSyncTimer = 0;
      syncComposerRecommendationUi();
    }, Math.max(0, Number(delayMs || 0)));
  }

  function syncComposerRecommendationUi(opts = {}) {
    const cardEl = S.$('composer-recommend-card');
    const stripEl = S.$('composer-mismatch-strip');
    if (!cardEl && !stripEl) return;
    bindRecUiPointerGuard(cardEl);
    bindRecUiPointerGuard(stripEl);
    if (recUiPointerDown) {
      recUiPendingSync = true;
      return;
    }

    const draftKey = currentComposerDraftKey();
    if (activeRecommendCardState.open && activeRecommendCardState.boundKey && activeRecommendCardState.boundKey !== draftKey) {
      activeRecommendCardState = { open: false, boundKey: '', fromMetaPrompt: false, source: '' };
    }

    const modPop = S.$('model-picker-popover');
    if (modPop && !modPop.hidden && typeof S.renderModelPickerRecommendation === 'function') {
      S.renderModelPickerRecommendation();
    }

    if (S.isPinLocked?.() || isCodexComposerContext()) {
      hideComposerRecommendCard();
      if (stripEl && !stripEl.hidden) stripEl.hidden = true;
      if (stripEl && lastRenderedMismatchSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedMismatchSig = '';
      }
      return;
    }

    const inp = S.$('composer-input');
    const promptText = String(inp?.value || '');
    const trimmed = promptText.trim();
    const voiceBusy = Boolean(voiceRecInstance || voiceDrainingRec || voiceMediaRecorder || voiceTranscribing);
    const hasSlashTrigger = /^\s*\/(plan|boost|goal|opus-)\b/i.test(trimmed) && trimmed.length >= 6;
    const isCardOpen = Boolean(activeRecommendCardState.open);
    if (opts.onlyOpenPanels && !isCardOpen) return;
    const shouldCheckMismatch = !isCardOpen && !voiceBusy && (trimmed.length >= 24 || hasSlashTrigger);

    if (!isCardOpen && !shouldCheckMismatch) {
      if (cardEl && !cardEl.hidden) cardEl.hidden = true;
      if (cardEl && lastRenderedRecommendCardSig !== '') {
        cardEl.innerHTML = '';
        lastRenderedRecommendCardSig = '';
      }
      if (stripEl && !stripEl.hidden) stripEl.hidden = true;
      if (stripEl && lastRenderedMismatchSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedMismatchSig = '';
      }
      activeMismatchDismissSig = '';
      return;
    }

    const rec = S.recommendAccountAndModel?.({
      promptText,
      attachments: composerAttachments
    });
    if (!rec) return;
    lastComposerRecResult = rec;
    const fmt = S.formatModelRecommendationText?.(rec);
    if (!fmt) return;

    if (isCardOpen && cardEl) {
      if (stripEl && !stripEl.hidden) stripEl.hidden = true;
      if (stripEl && lastRenderedMismatchSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedMismatchSig = '';
      }
      const acctRowsHtml = (fmt.accountComparisons || [])
        .map((ac) => {
          const statusTxt = ac.isWinner
            ? 'Best'
            : ac.isBusyBlocked
              ? 'Busy'
              : ac.atFailoverLimit
                ? 'Limit'
                : ac.unprobedStandby
                  ? 'Unprobed'
                  : ac.isActiveAccount
                    ? 'Active'
                    : 'Standby';
          const statusCls = ac.isWinner
            ? ' is-best'
            : ac.isBusyBlocked || ac.atFailoverLimit
              ? ' is-warn'
              : ac.isActiveAccount
                ? ' is-active'
                : '';
          const remTxt = ac.remainingPct !== null ? `${ac.remainingPct}%` : '--';
          const expTxt = ac.expiringSoonHours !== null ? ` · ${ac.resetInLabel}` : '';
          const isProbing = Boolean(S.isAccountQuotaProbing?.(ac.accountId));
          const rowBtnHtml = `
            <button type="button" class="rec-card-acct-row${ac.isWinner ? ' is-winner' : ''}${ac.isBusyBlocked ? ' is-busy' : ''}" data-rec-card-pick-acct="${S.esc(ac.accountId)}" data-rec-acct-prov="${S.esc(ac.provider)}" data-rec-acct-model="${S.esc(ac.modelId)}" data-rec-acct-effort="${S.esc(ac.effort)}">
              <span class="prov-glyph">${S.PROVIDER_ICONS?.[ac.provider] || ''}</span>
              <span class="rec-acct-name">${S.esc(ac.targetLabel)}</span>
              <span class="rec-acct-model">${S.esc(ac.modelDisplay)}</span>
              <span class="rec-acct-status${statusCls}">${S.esc(statusTxt)}</span>
              <span class="rec-acct-pct tabular">${S.esc(`${remTxt}${expTxt}`)}</span>
            </button>
          `;
          if (!ac.unprobedStandby) {
            return `<div class="rec-card-acct-item">${rowBtnHtml}</div>`;
          }
          return `
            <div class="rec-card-acct-item">
              ${rowBtnHtml}
              <button type="button" class="rec-acct-probe-btn" data-probe-standby-account="${S.esc(ac.accountId)}" data-probe-acct-prov="${S.esc(ac.provider)}"${isProbing ? ' disabled aria-busy="true"' : ''} aria-label="${S.esc(`Probe ${ac.targetLabel} quota now`)}">${isProbing ? 'Probing...' : 'Probe now'}</button>
            </div>
          `;
        })
        .join('');

      const canUseHere = Boolean(rec.suggestNewSession && rec.inPlaceRecommendation);
      const canSendAnyway = Boolean(activeRecommendCardState.fromMetaPrompt && trimmed);
      const sig = `${draftKey}|${fmt.targetSummary}|${fmt.reason}|${fmt.runnerUpText}|${fmt.actionLabel}|${canUseHere ? 1 : 0}|${canSendAnyway ? 1 : 0}|${acctRowsHtml.length}|${(fmt.accountComparisons || []).map((a) => `${a.accountId}:${a.remainingPct}:${a.isWinner}:${a.isBusyBlocked ? 1 : 0}${a.atFailoverLimit ? 1 : 0}${a.isActiveAccount ? 1 : 0}:${a.unprobedStandby ? 1 : 0}:${S.isAccountQuotaProbing?.(a.accountId) ? 1 : 0}`).join(',')}`;
      if (sig !== lastRenderedRecommendCardSig) {
        const primaryActionLabel = fmt.actionLabel === 'Use' ? 'Apply' : fmt.actionLabel;
        cardEl.innerHTML = `
          <div class="rec-card-head">
            <span class="rec-card-head-left">
              ${RECOMMEND_SPARK_SVG}
              <span class="rec-card-title">Model Recommendation</span>
              <span class="rec-card-intent-pill">${S.esc(fmt.intentBadge)}</span>
            </span>
            <span class="rec-card-actions">
              ${
                fmt.available
                  ? fmt.isAlreadySelected
                    ? '<span class="rec-card-selected-pill">Selected</span>'
                    : `<button type="button" class="rec-card-apply-btn" data-rec-card-apply="primary">${S.esc(primaryActionLabel)}</button>`
                  : ''
              }
              ${
                canUseHere
                  ? '<button type="button" class="rec-card-sec-btn" data-rec-card-apply="inplace">Use here</button>'
                  : ''
              }
              ${
                canSendAnyway
                  ? '<button type="button" class="rec-card-sec-btn" data-rec-card-send-anyway="1">Send as prompt</button>'
                  : ''
              }
              <button type="button" class="rec-card-dismiss-btn" data-rec-card-dismiss="1" aria-label="Dismiss recommendation">${SUGGEST_DISMISS_SVG}</button>
            </span>
          </div>
          <div class="rec-card-body">
            <div class="rec-card-headline">${S.esc(fmt.headline)}</div>
            <div class="rec-card-reason">${S.esc(fmt.reason)}</div>
            ${fmt.runnerUpText ? `<div class="rec-card-runnerup">${S.esc(fmt.runnerUpText)}</div>` : ''}
          </div>
          ${acctRowsHtml ? `<div class="rec-card-acct-list" role="group" aria-label="Compare signed-in account pools">${acctRowsHtml}</div>` : ''}
        `;
        lastRenderedRecommendCardSig = sig;
      }
      cardEl.hidden = false;
      return;
    }

    if (cardEl && !cardEl.hidden) cardEl.hidden = true;
    if (cardEl && lastRenderedRecommendCardSig !== '') {
      cardEl.innerHTML = '';
      lastRenderedRecommendCardSig = '';
    }

    if (opts.onlyOpenPanels || !stripEl) return;
    if (!rec.shouldHintInComposer || !fmt.available) {
      if (!stripEl.hidden) stripEl.hidden = true;
      if (lastRenderedMismatchSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedMismatchSig = '';
      }
      activeMismatchDismissSig = '';
      return;
    }

    const dismissSig = `${draftKey}|${rec.hintReason}|${fmt.winner?.accountId || ''}|${fmt.winner?.modelId || ''}|${fmt.winner?.effort || ''}|${rec.currentSelection?.modelId || ''}|${rec.currentSelection?.accountId || ''}`;
    activeMismatchDismissSig = dismissSig;
    if (dismissedMismatchSigs.has(dismissSig)) {
      if (!stripEl.hidden) stripEl.hidden = true;
      if (lastRenderedMismatchSig !== '') {
        stripEl.innerHTML = '';
        lastRenderedMismatchSig = '';
      }
      return;
    }

    const btnText = fmt.needsNewSession ? 'New Chat' : 'Switch';
    const renderSig = `${dismissSig}|${fmt.compactHintText}|${btnText}`;
    if (renderSig !== lastRenderedMismatchSig) {
      stripEl.innerHTML = `
        <span class="mismatch-strip-main">
          ${RECOMMEND_SPARK_SVG}
          <span class="mismatch-strip-copy" data-micro-tip="${S.esc(fmt.text)}">${S.esc(fmt.compactHintText)}</span>
        </span>
        <span class="mismatch-strip-acts">
          <button type="button" class="mismatch-strip-apply" data-mismatch-apply="1">${S.esc(btnText)}</button>
          <button type="button" class="mismatch-strip-dismiss" data-mismatch-dismiss="1" aria-label="Dismiss model suggestion">${SUGGEST_DISMISS_SVG}</button>
        </span>
      `;
      lastRenderedMismatchSig = renderSig;
    }
    stripEl.hidden = false;
  }

  function handleComposerSuggestKeydown(e) {
    if (!e || S.isPinLocked?.() || Boolean(voiceRecInstance || voiceDrainingRec || voiceMediaRecorder || voiceTranscribing)) return false;
    if (e.isComposing || e.keyCode === 229) return false;
    const plusMenu = S.$('composer-plus-menu');
    const plusOpen = Boolean(plusMenu && !plusMenu.hidden);
    const slashPop = S.$('composer-slash-popover');
    const slashOpen = Boolean(slashPop && !slashPop.hidden);
    if (plusOpen || slashOpen) return false;
    const inp = e.target;
    if (
      !inp ||
      String(inp.value || '') !== '' ||
      composerAttachments.length > 0 ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey
    ) {
      return false;
    }
    if (e.key === 'Tab' || e.key === ' ' || e.key === 'Spacebar' || e.key === 'ArrowLeft') {
      const sug = getPrimaryComposerSuggestion();
      if (sug) {
        e.preventDefault();
        acceptComposerSuggestion(sug);
        return true;
      }
    }
    if (e.key === 'Escape' && hasVisibleComposerSuggestion()) {
      e.preventDefault();
      e.stopPropagation();
      dismissComposerSuggestion();
      return true;
    }
    return false;
  }

  function hydrateQueuedClientAttachments(srvQ, locQ) {
    const srvAtts = Array.isArray(srvQ?.attachments) ? srvQ.attachments : [];
    if (
      locQ &&
      !locQ.cancelledUntil &&
      locQ.prompt === srvQ?.prompt &&
      Array.isArray(locQ.clientAttachments) &&
      locQ.clientAttachments.length
    ) {
      return locQ.clientAttachments.map((a, idx) => ({
        ...a,
        ...(srvAtts[idx]?.stagedFile && !a.stagedFile ? { stagedFile: srvAtts[idx].stagedFile } : {})
      }));
    }
    return srvAtts.map((a, idx) => ({
      id: a?.id || `qatt-${Date.now()}-${idx}`,
      name: String(a?.name || 'attachment'),
      mime: String(a?.mime || 'application/octet-stream'),
      size: Number(a?.size || 0),
      sizeLabel: a?.sizeLabel || fmtFileBytes(Number(a?.size || 0)),
      kind: /^image\//i.test(String(a?.mime || '')) ? 'image' : 'file',
      dataUrl: a?.dataUrl || '',
      textContent: a?.textContent || '',
      ...(a?.stagedFile ? { stagedFile: String(a.stagedFile) } : {})
    }));
  }

  function getQueuedFollowUpForSession(sessionId) {
    const sid = String(sessionId || '').trim();
    if (!sid || sid === '__new__' || sid.startsWith('draft-')) return null;
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const detail = S.threadsCache[sid] || null;
    const srv = row?.queuedFollowUp || detail?.queuedFollowUp || null;
    const loc = localQueuedFollowUpsBySession.get(sid) || null;
    if (loc?.cancelledUntil) {
      if (srv && Number(srv.updatedAt || 0) > Number(loc.cancelledAt || 0)) {
        localQueuedFollowUpsBySession.delete(sid);
      } else if (!srv && Date.now() > loc.cancelledUntil) {
        localQueuedFollowUpsBySession.delete(sid);
      } else if (Date.now() < loc.cancelledUntil) {
        return null;
      }
    }
    if (srv && srv.prompt) {
      const useLocal = Boolean(loc && !loc.cancelledUntil && Number(loc.updatedAt || 0) > Number(srv.updatedAt || 0));
      if (loc && !useLocal && (!Array.isArray(loc.clientAttachments) || !loc.clientAttachments.length || loc.prompt !== srv.prompt)) {
        localQueuedFollowUpsBySession.delete(sid);
      }
      const chosen = useLocal ? loc : srv;
      return {
        ...chosen,
        clientAttachments: hydrateQueuedClientAttachments(chosen, loc)
      };
    }
    if (loc && !loc.cancelledUntil && loc.prompt && Date.now() - Number(loc.optimisticAt || 0) < 8000) {
      return loc;
    }
    return null;
  }

  function syncComposerQueuedStrip() {
    const strip = S.$('composer-queued-strip');
    if (!strip) return;
    const sid = String(S.prefs.selectedThreadId || '').trim();
    const isNew = Boolean(S.isNewSessionMode?.() || !sid || sid === '__new__' || sid.startsWith('draft-'));
    const q = !isNew ? getQueuedFollowUpForSession(sid) : null;
    if (!q || !q.prompt) {
      strip.hidden = true;
      strip.classList.remove('is-paused');
      if (strip.innerHTML) strip.innerHTML = '';
      return;
    }
    const paused = Boolean(q.paused);
    const reason = String(q.pauseReason || '');
    const badgeLabel = paused
      ? reason === 'needs_input'
        ? 'Paused · Needs Input'
        : reason === 'plan_feedback'
          ? 'Paused · Plan Ready'
          : 'Paused'
      : 'Queued Next';
    const preview = String(q.prompt || '').replace(/\s+/g, ' ').trim();
    // A message waiting for the turn to end can go into it now instead (Steer), when the run can take one.
    const canSteerQueued = !paused && canSteerSession(sid);
    strip.hidden = false;
    strip.classList.toggle('is-paused', paused);
    strip.innerHTML = `
      <div class="composer-queued-copy">
        <span class="composer-queued-badge">${S.esc(badgeLabel)}</span>
        <span class="composer-queued-text">${S.esc(preview)}</span>
      </div>
      <div class="composer-queued-acts">
        ${canSteerQueued ? '<button type="button" class="composer-queued-btn is-primary" data-queued-act="steer" data-micro-tip="Send it into the running turn now">Steer</button>' : ''}
        ${paused ? '<button type="button" class="composer-queued-btn is-primary" data-queued-act="send-now">Send Now</button>' : ''}
        <button type="button" class="composer-queued-btn" data-queued-act="edit">Edit</button>
        <button type="button" class="composer-queued-btn" data-queued-act="cancel">Cancel</button>
      </div>
    `;
  }

  // Phase plans (v152). The host reads each session's whole transcript for a phased plan ("Phase 1..5",
  // "Wave 2", "Stage B") and puts a small summary on the session row (row.phasePlan: label, total, finished,
  // current, next, items). The strip above the composer reminds the owner which phase is under way and which
  // comes next. Start fills the box and never sends (a running session queues it through Queue Next).
  // Dismissing hides it for this plan position only: it returns when the phase under way or the next changes.
  const PHASE_PLAN_DISMISS_KEY = 'theo_phase_plan_dismissed_v1';
  const PHASE_PLAN_DISMISS_MAX = 200;
  const PHASE_PLAN_ST_LABEL = { done: 'Done', passed: 'Moved on', skipped: 'Skipped', started: 'Under way', open: '' };
  const PLAN_STRIP_SVG =
    '<svg class="plan-strip-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="3.5" cy="4" r="1.4"/><circle cx="3.5" cy="12" r="1.4"/><path d="M3.5 5.4v5.2"/><path d="M7 4h6.5M7 12h6.5M7 8h4.5"/></svg>';
  let phasePlanDismissed = null;
  let lastPlanStripSig = null;
  let planStripOpen = false;
  let planStripPointerDown = false;
  let planStripPendingSync = false;

  function loadPhasePlanDismissed() {
    if (phasePlanDismissed) return phasePlanDismissed;
    let arr = [];
    try {
      arr = JSON.parse(localStorage.getItem(PHASE_PLAN_DISMISS_KEY) || '[]');
    } catch {}
    phasePlanDismissed = new Set(
      Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.length < 240).slice(-PHASE_PLAN_DISMISS_MAX) : []
    );
    return phasePlanDismissed;
  }

  function savePhasePlanDismissed() {
    try {
      localStorage.setItem(
        PHASE_PLAN_DISMISS_KEY,
        JSON.stringify(Array.from(loadPhasePlanDismissed()).slice(-PHASE_PLAN_DISMISS_MAX))
      );
    } catch {}
  }

  function getSessionPhasePlan(sessionId) {
    const sid = String(sessionId || '').trim();
    if (!sid || sid === '__new__' || /^(?:draft-|cmd-)/.test(sid)) return null;
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const plan = row && !row.archived ? row.phasePlan : null;
    if (!plan || typeof plan !== 'object' || (!plan.next && !plan.current)) return null;
    return plan;
  }

  function getEffectivePlanContext(sessionId) {
    const sid = String(sessionId || '').trim();
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    if (S.isNewSessionMode?.() || sid === '__new__') {
      const pid = S.prefs.newSessionParentId
        ? S.getEffectiveParentIdOrSelf?.(S.prefs.newSessionParentId, rows) || String(S.prefs.newSessionParentId || '').trim()
        : '';
      if (!pid) return null;
      const pRow = rows.find((r) => r && r.id === pid && !r.archived) || null;
      const pPlan = pRow?.phasePlan;
      if (!pPlan || typeof pPlan !== 'object' || (!pPlan.next && !pPlan.current)) return null;
      return { plan: pPlan, ownerId: pRow.id, ownerRow: pRow, inherited: true };
    }
    if (!sid || /^(?:draft-|cmd-)/.test(sid)) return null;
    const row = rows.find((r) => r && r.id === sid) || null;
    if (!row || row.archived) return null;
    if (row.phasePlan && typeof row.phasePlan === 'object' && (row.phasePlan.next || row.phasePlan.current)) {
      return { plan: row.phasePlan, ownerId: row.id, ownerRow: row, inherited: false };
    }
    if (S.isSessionActivelyRunning?.(row.id) || row.status === 'working') return null;
    const pid = S.getEffectiveParentId?.(row, rows) || '';
    if (!pid) return null;
    const pRow = rows.find((r) => r && r.id === pid && !r.archived) || null;
    const pPlan = pRow?.phasePlan;
    if (!pPlan || typeof pPlan !== 'object' || (!pPlan.next && !pPlan.current)) return null;
    return { plan: pPlan, ownerId: pRow.id, ownerRow: pRow, inherited: true };
  }

  function phasePlanUnitName(plan, unit) {
    return unit && unit.id ? `${plan?.label || 'Phase'} ${unit.id}` : '';
  }

  function phasePlanUnitPrompt(plan, unit) {
    if (!unit || !unit.id) return '';
    const name = phasePlanUnitName(plan, unit);
    return sanitizeClientSuggestedPrompt(unit.title ? `Commence ${name}: ${unit.title}` : `Commence ${name}`);
  }

  function phasePlanStartPrompt(plan) {
    return phasePlanUnitPrompt(plan, plan?.next);
  }

  function phasePlanDismissKey(sid, plan) {
    return `${sid}|${plan?.label || ''}|${plan?.current?.id || ''}|${plan?.next?.id || ''}`;
  }

  let lastPlanFamilySig = '';

  function renderChatPlanFamilySwitcher(activeRow, isNewDraft = false) {
    const wrap = S.$('chat-plan-family-wrap');
    const btn = S.$('btn-chat-plan-family');
    const menu = S.$('chat-plan-family-menu');
    const moreLinkBtn = S.$('btn-chat-more-link');
    const moreLinkMeta = S.$('chat-more-link-meta');
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const activeId = !isNewDraft ? String(activeRow?.id || '').trim() : '';
    const effPid = isNewDraft
      ? S.prefs.newSessionParentId
        ? rows.length > 0
          ? S.getEffectiveParentIdOrSelf?.(S.prefs.newSessionParentId, rows) || ''
          : String(S.prefs.newSessionParentId || '').trim()
        : ''
      : activeRow && !activeRow.archived
        ? S.getEffectiveParentId?.(activeRow, rows) || ''
        : '';
    const rootId = effPid || (!isNewDraft && activeRow && !activeRow.archived ? activeId : '');
    const rootRow = rootId ? rows.find((r) => r && r.id === rootId && !r.archived) || (rootId === activeId ? activeRow : null) : null;
    const kids = rootRow && rootRow.id ? S.getLinkedChildrenForParent?.(rootRow.id, rows) || [] : [];
    const hasFamily = Boolean(rootRow && (effPid || kids.length > 0));

    if (moreLinkBtn) {
      const canManageLink = Boolean(
        (!isNewDraft && activeId && !activeRow?.archived && !activeId.startsWith('draft-')) ||
          isNewDraft
      );
      moreLinkBtn.hidden = !canManageLink;
      const lbl = moreLinkBtn.querySelector('span:first-child');
      if (lbl) lbl.textContent = effPid ? 'Change Parent Plan…' : 'Link under Plan…';
      if (moreLinkMeta) {
        moreLinkMeta.textContent = effPid
          ? String(rootRow?.title || 'Plan').slice(0, 20)
          : kids.length > 0
            ? `${kids.length} linked`
            : 'Sub-session';
      }
    }

    if (!wrap || !btn || !menu) return;
    if (!hasFamily) {
      wrap.hidden = true;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      lastPlanFamilySig = '';
      return;
    }

    const familyTotal = kids.length + (isNewDraft ? 2 : 1);
    const parentTitle = String(rootRow.title || 'Plan').trim() || 'Plan';
    const isChildView = Boolean(effPid);
    const pillSig = `${activeId || '__new__'}|${rootRow.id}|${parentTitle}|${isChildView ? 1 : 0}|${isNewDraft ? 1 : 0}|${kids.map((k) => `${k.id}:${k.title || ''}:${k.status || ''}:${k.unread ? 1 : 0}`).join(',')}`;
    wrap.hidden = false;
    if (pillSig === lastPlanFamilySig) return;
    lastPlanFamilySig = pillSig;

    btn.innerHTML = isChildView
      ? `<span class="chat-plan-family-arrow" aria-hidden="true">↳</span><span class="chat-plan-family-name">${S.esc(parentTitle)}</span><span class="chat-plan-family-cnt">· ${familyTotal}</span>`
      : `<span class="chat-plan-family-cnt">${kids.length} linked</span><span class="chat-plan-family-chev" aria-hidden="true">▾</span>`;
    btn.setAttribute(
      'aria-label',
      isChildView ? `Linked under ${parentTitle}. Switch family sessions` : `${kids.length} linked sessions. Switch family sessions`
    );

    const statusDotCls = (r) =>
      S.isSessionActivelyRunning?.(r.id) || r.status === 'working'
        ? 'working'
        : r.status === 'waiting'
          ? 'waiting'
          : r.unread
            ? 'unread'
            : r.open
              ? 'open'
              : 'closed';
    const rootProv = S.providerOfFeature(rootRow.provider, 'provider_ui_label');
    const rootPlanTag = rootRow.phasePlan
      ? `${rootRow.phasePlan.finished || 0}/${rootRow.phasePlan.total || 0}`
      : 'Plan';
    const rootItemHtml = `<button type="button" class="ctx-menu-item${!isNewDraft && activeId === rootRow.id ? ' active' : ''}" data-family-open="${S.esc(rootRow.id)}" data-prov="${rootProv}" role="menuitem">
      <span class="ctx-menu-label"><span class="ide-dot ${statusDotCls(rootRow)}"></span><span class="chat-family-menu-title">${S.esc(parentTitle)}</span></span>
      <span class="meta-timestamp tabular">${S.esc(rootPlanTag)}</span>
    </button>`;
    const kidsHtml = kids
      .map((k) => {
        const kProv = S.providerOfFeature(k.provider, 'provider_ui_label');
        return `<button type="button" class="ctx-menu-item${!isNewDraft && activeId === k.id ? ' active' : ''}" data-family-open="${S.esc(k.id)}" data-prov="${kProv}" role="menuitem">
          <span class="ctx-menu-label"><span class="ide-dot ${statusDotCls(k)}"></span><span class="chat-family-menu-title">${S.esc(k.title || 'Linked session')}</span></span>
          <span class="meta-timestamp">${!isNewDraft && activeId === k.id ? 'Active' : ''}</span>
        </button>`;
      })
      .join('');
    const draftLineHtml = isNewDraft
      ? `<div class="ctx-menu-item active" role="menuitem"><span class="ctx-menu-label"><span class="ide-dot open"></span><span class="chat-family-menu-title">New Linked Draft</span></span><span class="meta-timestamp">Now</span></div>`
      : '';
    const unlinkItemHtml = isChildView
      ? `<button type="button" class="ctx-menu-item danger" data-family-unlink="${S.esc(isNewDraft ? '__new__' : activeId)}" role="menuitem">
          <span>${isNewDraft ? 'Detach Draft from Plan' : 'Unlink from Plan'}</span>
        </button>`
      : '';
    menu.innerHTML = `
      ${rootItemHtml}
      ${kidsHtml}
      ${draftLineHtml}
      <div class="ctx-menu-sep" role="separator"></div>
      <button type="button" class="ctx-menu-item" data-family-new-linked="${S.esc(rootRow.id)}" data-prov="${rootProv}" role="menuitem">
        <span>+ New Linked Session</span>
      </button>
      ${unlinkItemHtml}
    `;
  }

  const PHASE_PLAN_EFFORT_WORD = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh' };
  const PHASE_PLAN_MODEL_NAME = {
    'gemini-4-carbon': 'Carbon',
    'gemini-4-hydrogen': 'Hydrogen',
    'gemini-4-argon': 'Argon',
    'gemini-3.8-flash': 'Flash',
    'orchestrator-carbon': 'Orch · Carbon',
    'orchestrator-argon': 'Orch · Argon',
    'claude-opus-5-5': 'Opus 5.5',
    'claude-fable-5-2': 'Fable 5.2',
    'claude-sonnet-5-5': 'Sonnet 5.5'
  };

  // Gemini 4 Argon and Gemini 3.8 Flash left Antigravity's picker on 2026-12-13 (agy.exe refuses them). While the
  // catalog does not list the one a plan or a grouping line names, that session starts on Gemini 4 Carbon at the named
  // tier (the PC would send it there too: theo-hub remote.js retiredAntigravityModelFailover) and its chip says Carbon.
  const RETIRED_AGY_PICK_IDS = new Set(['gemini-4-argon', 'gemini-3.8-flash']);
  function isRetiredUnlistedAgyPick(modelId) {
    const id = String(modelId || '').trim().toLowerCase();
    if (!RETIRED_AGY_PICK_IDS.has(id)) return false;
    const cat = typeof S.getEffectiveModelCatalog === 'function' ? S.getEffectiveModelCatalog('antigravity') : [];
    return !(Array.isArray(cat) && cat.some((m) => m && m.id === id));
  }

  function sanitizeClientPhaseModelSpec(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const prov = String(raw.provider || '').trim().toLowerCase();
    if (/*parity:phase_plan_reminder*/ prov !== 'claude' && prov !== 'antigravity') return null;
    let modelId = String(raw.modelId || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{1,47}$/.test(modelId)) return null;
    if (isRetiredUnlistedAgyPick(modelId)) modelId = 'gemini-4-carbon';
    const effort = String(raw.effort || '').trim().toLowerCase();
    if (effort !== '' && effort !== 'low' && effort !== 'medium' && effort !== 'high' && effort !== 'xhigh') {
      return null;
    }
    return { provider: prov, modelId, effort };
  }

  function formatPhaseModelShortLabel(spec) {
    const clean = sanitizeClientPhaseModelSpec(spec);
    if (!clean) return '';
    let base = PHASE_PLAN_MODEL_NAME[clean.modelId] || clean.modelId;
    if (/*parity:phase_plan_reminder*/ clean.provider === 'antigravity' && (clean.modelId === 'claude-opus-5-5' || clean.modelId === 'claude-sonnet-5-5')) {
      base = `3P ${base}`;
    }
    const effWord = PHASE_PLAN_EFFORT_WORD[clean.effort] || '';
    return effWord ? `${base} ${effWord}` : base;
  }

  function resolvePhaseUnitModelSpec(plan, unitId = '') {
    if (!plan || typeof plan !== 'object') return null;
    const uid = phaseHandoffCanonId(unitId) || phaseHandoffCanonId(plan?.next?.id || '');
    if (!uid) return null;
    const items = Array.isArray(plan.items) ? plan.items : [];
    const hitItem = items.find((it) => it && phaseHandoffCanonId(it.id) === uid) || null;
    if (hitItem?.model) return sanitizeClientPhaseModelSpec(hitItem.model);
    if (plan.next && phaseHandoffCanonId(plan.next.id) === uid && plan.next.model) {
      return sanitizeClientPhaseModelSpec(plan.next.model);
    }
    if (plan.current && phaseHandoffCanonId(plan.current.id) === uid && plan.current.model) {
      return sanitizeClientPhaseModelSpec(plan.current.model);
    }
    return null;
  }

  function findPhaseUnitLinkedChildId(ownerId, plan, unit) {
    if (!ownerId || !unit || typeof S.getDirectChildRows !== 'function') return '';
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const rootId = S.getEffectiveParentIdOrSelf?.(ownerId, rows) || ownerId;
    const kids = S.getDirectChildRows(rootId).filter((r) => r && r.id && !r.archived && r.id !== ownerId);
    if (!kids.length) return '';
    const unitRaw = String(unit.id || '').trim();
    const escRe = (v) => String(v || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lbl = escRe(String(plan?.label || 'Phase').trim());
    const pat = unitRaw ? new RegExp(`\\b${lbl}\\s*${escRe(unitRaw)}\\b`, 'i') : null;
    const matched = kids.find((k) => {
      if (k.phaseUnitId && String(k.phaseUnitId).trim() === unitRaw) return true;
      return Boolean(pat && pat.test(String(k.title || '')));
    });
    return matched ? matched.id : '';
  }

  function renderPlanStripHtml(plan, ctx = null) {
    if (!plan || !plan.total) return '';
    const total = Math.max(0, Number(plan.total) || 0);
    const finished = Math.min(total, Math.max(0, Number(plan.finished) || 0));
    const label = String(plan.label || 'Phase');
    const cur = plan.current && plan.current.id ? plan.current : null;
    const nxt = plan.next && plan.next.id ? plan.next : null;
    const ownerId = String(ctx?.ownerId || S.prefs.selectedThreadId || '').trim();
    const nxtModel = nxt ? resolvePhaseUnitModelSpec(plan, nxt.id) : null;
    const nxtModelLbl = nxtModel ? formatPhaseModelShortLabel(nxtModel) : '';
    const curChildId = cur ? findPhaseUnitLinkedChildId(ownerId, plan, cur) : '';
    // Spaces between the parts are real text so the line reads "Up next Phase 3 Title" to a screen reader;
    // a flex container ignores them for layout.
    const unitHtml = (u) =>
      ` <b class="plan-strip-unit">${S.esc(phasePlanUnitName(plan, u))}</b>${u.title ? ` <span class="plan-strip-title">${S.esc(u.title)}</span>` : ''}`;
    const startPrompt = phasePlanStartPrompt(plan);
    const items = Array.isArray(plan.items) ? plan.items : [];
    const listHtml =
      planStripOpen && items.length
        ? `<ol class="plan-strip-list" aria-label="${S.esc(`${label}s in this plan`)}">${items
            .map((it) => {
              const st = Object.prototype.hasOwnProperty.call(PHASE_PLAN_ST_LABEL, it?.st) ? it.st : 'open';
              const isNext = Boolean(nxt && it.id === nxt.id);
              const baseSt = isNext ? 'Up next' : PHASE_PLAN_ST_LABEL[st];
              const itModel = sanitizeClientPhaseModelSpec(it?.model) || resolvePhaseUnitModelSpec(plan, it?.id || '');
              const itModelLbl = itModel ? formatPhaseModelShortLabel(itModel) : '';
              const stText = baseSt && itModelLbl ? `${baseSt} · ${itModelLbl}` : baseSt || itModelLbl;
              const itemPrompt = st === 'open' || isNext ? phasePlanUnitPrompt(plan, it) : '';
              const unitChildId = findPhaseUnitLinkedChildId(ownerId, plan, it);
              const itemLinkedAria = itModelLbl
                ? `Open new linked session for ${phasePlanUnitName(plan, it)} (${itModelLbl})`
                : `Open new linked session for ${phasePlanUnitName(plan, it)}`;
              const itemLinkedTip = itModelLbl ? ` data-micro-tip="${S.esc(`New linked session · ${itModelLbl}`)}"` : '';
              const itemActsHtml = itemPrompt
                ? `<span class="plan-item-acts"><button type="button" class="plan-item-act" data-plan-start-linked="${S.esc(itemPrompt)}" data-plan-owner="${S.esc(ownerId)}" data-plan-unit="${S.esc(it.id)}"${itemLinkedTip} aria-label="${S.esc(itemLinkedAria)}">+ New</button><button type="button" class="plan-item-act is-secondary is-split-pane-btn" data-plan-start-split="${S.esc(itemPrompt)}" data-plan-owner="${S.esc(ownerId)}" data-plan-unit="${S.esc(it.id)}" data-micro-tip="Plan on left, phase on right" aria-label="${S.esc(`Open plan on left and ${phasePlanUnitName(plan, it)} on right`)}">Split</button><button type="button" class="plan-item-act is-secondary" data-plan-start="${S.esc(itemPrompt)}" data-plan-owner="${S.esc(ownerId)}" data-plan-unit="${S.esc(it.id)}" aria-label="${S.esc(`Fill this chat with: ${itemPrompt}`)}">Here</button></span>`
                : unitChildId
                  ? `<span class="plan-item-acts"><button type="button" class="plan-item-act is-secondary is-split-pane-btn" data-plan-open-split-child="${S.esc(unitChildId)}" data-plan-owner="${S.esc(ownerId)}" data-micro-tip="Plan on left, phase on right" aria-label="${S.esc(`Open plan on left and ${phasePlanUnitName(plan, it)} on right`)}">Split</button></span>`
                  : '';
              return `<li class="plan-item is-${st}${isNext ? ' is-next' : ''}"><span class="plan-item-mark" aria-hidden="true"></span><span class="plan-item-name tabular">${S.esc(`${label} ${it.id}`)}</span> <span class="plan-item-title">${S.esc(it.title || '')}</span>${stText ? ` <span class="plan-item-st">${S.esc(stText)}</span>` : ''}${itemActsHtml}</li>`;
            })
            .join('')}</ol>`
        : '';
    const inheritedLbl = ctx?.inherited && ctx?.ownerRow?.title
      ? `<span class="plan-strip-inherited" data-micro-tip="${S.esc(`Inherited from ${ctx.ownerRow.title}`)}" aria-label="${S.esc(`Inherited from ${ctx.ownerRow.title}`)}">↳</span>`
      : '';
    const nxtLinkedAria = nxtModelLbl
      ? `Open new linked session for ${phasePlanUnitName(plan, nxt)} (${nxtModelLbl})`
      : `Open new linked session for ${phasePlanUnitName(plan, nxt)}`;
    const nxtLinkedTip = nxtModelLbl ? ` data-micro-tip="${S.esc(`New linked session · ${nxtModelLbl}`)}"` : '';
    return `
      <div class="plan-strip-main${nxt ? ' has-next' : ''}${cur ? ' has-current' : ''}">
        <button type="button" class="plan-strip-toggle" data-plan-toggle="1" aria-expanded="${planStripOpen ? 'true' : 'false'}" aria-label="${S.esc(`${finished} of ${total} ${label.toLowerCase()}s done. ${planStripOpen ? 'Hide' : 'Show'} the plan`)}">
          ${PLAN_STRIP_SVG}<span class="plan-strip-count tabular">${finished}/${total}</span>
        </button>
        ${inheritedLbl}
        <span class="plan-strip-copy">
          ${cur ? `<span class="plan-strip-now"><span class="plan-strip-lbl">Now</span>${unitHtml(cur)}</span>` : ''}
          ${nxt ? `<span class="plan-strip-next"><span class="plan-strip-lbl">Up next</span>${unitHtml(nxt)}</span>` : ''}
        </span>
        ${
          nxt && startPrompt
            ? `<div class="plan-strip-split" role="group" aria-label="Start next phase">
                <button type="button" class="plan-strip-start is-primary" data-plan-start-linked="${S.esc(startPrompt)}" data-plan-owner="${S.esc(ownerId)}" data-plan-unit="${S.esc(nxt.id)}"${nxtLinkedTip} aria-label="${S.esc(nxtLinkedAria)}">+ <span class="plan-strip-start-unit">${S.esc(phasePlanUnitName(plan, nxt))}</span><span class="plan-strip-start-short">Start</span></button>
                <button type="button" class="plan-strip-start is-secondary is-split-pane-btn" data-plan-start-split="${S.esc(startPrompt)}" data-plan-owner="${S.esc(ownerId)}" data-plan-unit="${S.esc(nxt.id)}" data-micro-tip="Plan on left, phase on right" aria-label="${S.esc(`Open plan on left and ${phasePlanUnitName(plan, nxt)} on right`)}">${S.UI_ICONS.splitCols}<span>Split</span></button>
                <button type="button" class="plan-strip-start is-secondary" data-plan-start="${S.esc(startPrompt)}" data-plan-owner="${S.esc(ownerId)}" data-plan-unit="${S.esc(nxt.id)}" aria-label="${S.esc(`Fill this chat with: ${startPrompt}`)}">Here</button>
                <button type="button" class="plan-strip-start is-split-chev" data-plan-toggle="1" aria-expanded="${planStripOpen ? 'true' : 'false'}" aria-label="Show phase start options">${S.CHEVRON_DOWN_SVG}</button>
              </div>`
            : curChildId
              ? `<div class="plan-strip-split" role="group" aria-label="Open current phase in split view">
                  <button type="button" class="plan-strip-start is-secondary is-split-pane-btn" data-plan-open-split-child="${S.esc(curChildId)}" data-plan-owner="${S.esc(ownerId)}" data-micro-tip="Plan on left, phase on right" aria-label="Open plan on left and active phase on right">${S.UI_ICONS.splitCols}<span>Split</span></button>
                </div>`
              : ''
        }
        <button type="button" class="plan-strip-dismiss" data-plan-dismiss="1" aria-label="Hide until the plan moves on">${SUGGEST_DISMISS_SVG}</button>
      </div>
      ${listHtml}
    `;
  }

  function syncComposerPlanStrip() {
    const strip = S.$('composer-plan-strip');
    if (!strip) return;
    // Review is independent of the progress parser (including link-only plans).
    const review = !S.isPinLocked?.() && S.prefs.selectedThreadId
      ? S.appState?.rows?.find?.(r => r.id === S.prefs.selectedThreadId && !r.archived)?.planReview : '';
    let notice = S.$('composer-plan-review');
    if (review && !notice) {
      notice = document.createElement('div');
      notice.id = 'composer-plan-review';
      notice.className = 'composer-plan-strip';
      notice.setAttribute('role','status');
      strip.before(notice);
    }
    if (notice) {
      notice.hidden = !review;
      if (notice.textContent !== (review || '')) notice.textContent = review || '';
    }
    if (!strip.dataset.planPointerBound) {
      strip.dataset.planPointerBound = '1';
      // A rebuild under a held pointer loses the click (v147): wait for the release.
      strip.addEventListener('pointerdown', () => {
        planStripPointerDown = true;
      });
      const release = () => {
        if (!planStripPointerDown) return;
        planStripPointerDown = false;
        if (planStripPendingSync) {
          planStripPendingSync = false;
          setTimeout(syncComposerPlanStrip, 0);
        }
      };
      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
    }
    const sid = String(S.prefs.selectedThreadId || '').trim();
    const ctx = !S.isPinLocked?.() ? getEffectivePlanContext(sid) : null;
    const plan = ctx?.plan || null;
    const ownerId = ctx?.ownerId || sid;
    const dismissed = plan ? isPhasePlanDismissed(ownerId, plan) : false;
    const sig = plan && !dismissed
      ? `${sid}|${ownerId}|${ctx?.inherited ? 1 : 0}|${plan.sig || ''}|${plan.current?.id || ''}|${plan.next?.id || ''}|${plan.finished}|${plan.total}|${planStripOpen ? 1 : 0}`
      : '';
    if (sig === lastPlanStripSig) return;
    // Pointer state only: Safari never focuses a tapped button, so focus cannot tell a press is under way.
    if (planStripPointerDown) {
      planStripPendingSync = true;
      return;
    }
    lastPlanStripSig = sig;
    if (!sig) {
      strip.hidden = true;
      strip.innerHTML = '';
      return;
    }
    strip.innerHTML = renderPlanStripHtml(plan, ctx);
    strip.classList.toggle('is-open', planStripOpen);
    strip.hidden = false;
  }

  function startPhaseFromPlanStrip(prompt, ownerId = '', unitId = '') {
    const clean = sanitizeClientSuggestedPrompt(prompt);
    if (!clean) return;
    if (ownerId || unitId) {
      const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
      const effOwnerId = String(ownerId || '').trim();
      const ownerRow = effOwnerId ? rows.find((r) => r && r.id === effOwnerId && !r.archived) || null : null;
      const plan = ownerRow?.phasePlan || getEffectivePlanContext(S.prefs.selectedThreadId)?.plan || null;
      const unitModel = resolvePhaseUnitModelSpec(plan, unitId);
      if (unitModel && typeof S.setSessionModelConfig === 'function') {
        if (S.isNewSessionMode?.()) {
          if (S.prefs) {
            const nextMode = /*parity:phase_plan_reminder*/ unitModel.provider === 'claude' ? 'new-claude' : 'new-antigravity';
            if (S.prefs.composerMode !== nextMode) {
              S.prefs.composerMode = nextMode;
              S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
              S.updateComposerModePills?.();
            }
          }
          S.setSessionModelConfig({
            provider: unitModel.provider,
            modelId: unitModel.modelId,
            effort: unitModel.effort,
            persistProviderDefault: false,
            fromPhasePlanModel: true
          });
        } else {
          const curSid = String(S.prefs.selectedThreadId || '').trim();
          const curRow = curSid ? rows.find((r) => r && r.id === curSid && !r.archived) || null : null;
          if (curRow && curRow.provider === unitModel.provider && !isSessionActivelyRunning(curRow.id)) {
            S.setSessionModelConfig({
              provider: unitModel.provider,
              modelId: unitModel.modelId,
              effort: unitModel.effort,
              persistProviderDefault: false,
              fromPhasePlanModel: true
            });
          }
        }
      }
    }
    const inp = insertComposerPrefill(clean);
    if (!inp) return;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    try {
      inp.focus({ preventScroll: true });
      inp.setSelectionRange(inp.value.length, inp.value.length);
    } catch {}
  }

  // The last "+ Phase N" press, so a second press inside the linked draft it opened keeps the session it came from.
  // It holds only while that draft is still the one in the box (its counter value has not moved since).
  let lastPhaseHandoffPress = { rootId: '', fromSessionId: '', gen: -1 };
  // An IME composition (Android keyboards, predictive text, CJK input) is under way in the box: a fill waits for it.
  let composerImeComposing = false;
  document.addEventListener(
    'compositionstart',
    (e) => {
      if (e.target && e.target.id === 'composer-input') composerImeComposing = true;
    },
    true
  );
  // compositionend can go missing (the box removed, or an app switch mid-word on some Android keyboards): leaving
  // the box ends the composition too, so the flag never sticks.
  for (const evName of ['compositionend', 'focusout']) {
    document.addEventListener(
      evName,
      (e) => {
        if (e.target && e.target.id === 'composer-input') composerImeComposing = false;
      },
      true
    );
  }

  function startPhaseInLinkedSession(prompt, ownerId = '', unitId = '') {
    const clean = sanitizeClientSuggestedPrompt(prompt);
    if (!clean) return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const fallbackId = String(S.prefs.selectedThreadId || '').trim();
    const rootId =
      S.getEffectiveParentIdOrSelf?.(ownerId || S.prefs.newSessionParentId || fallbackId, rows) ||
      String(ownerId || S.prefs.newSessionParentId || '').trim();
    const ownerRow = rootId ? rows.find((r) => r && r.id === rootId && !r.archived) || null : null;
    // The plan the button belongs to: the strip's own owner (a linked session can hold a plan of its own), else the root.
    const planOwnerId = String(ownerId || '').trim() || rootId;
    const planRow = rows.find((r) => r && r.id === planOwnerId && !r.archived) || ownerRow;
    // The session the button was pressed in, read before the new draft replaces the selection. A press inside the
    // linked draft that an earlier press opened keeps that earlier session.
    const fromSessionId = !S.isNewSessionMode?.()
      ? fallbackId
      : lastPhaseHandoffPress.rootId === rootId && lastPhaseHandoffPress.gen === phaseHandoffGen
        ? lastPhaseHandoffPress.fromSessionId
        : '';
    // The family root by its short title (sidebar.js familyShortTitle): never a title that already quotes another.
    const safeTitle =
      (typeof S.familyShortTitle === 'function'
        ? S.familyShortTitle(ownerRow?.title || '')
        : String(ownerRow?.title || '').replace(/[\[\]]/g, '').trim()) || 'Parent Plan';
    const contextLine = rootId ? `Context: [Plan: ${safeTitle}](conversation://${rootId})` : '';
    const prefill = rootId ? `${clean}\n\n${contextLine}` : clean;
    const plan = planRow?.phasePlan;
    const unitModel = resolvePhaseUnitModelSpec(plan, unitId);
    const prov = unitModel
      ? unitModel.provider
      : /*parity:phase_plan_reminder*/ S.liveProviderOf(ownerRow?.provider);
    planStripOpen = false;
    S.enterNewSessionMode(prov, {
      parentId: rootId,
      groupId: ownerRow?.group || '',
      prefillPrompt: prefill
    });
    if (unitModel && typeof S.setSessionModelConfig === 'function') {
      S.setSessionModelConfig({
        provider: prov,
        modelId: unitModel.modelId,
        effort: unitModel.effort,
        persistProviderDefault: false,
        fromPhasePlanModel: true
      });
    }
    // Taken after the new draft and pre-selected model are in place: anything that replaces or swaps
    // that draft from here on raises the counter, and the fill then writes nothing.
    phaseHandoffGen += 1;
    const gen = phaseHandoffGen;
    lastPhaseHandoffPress = { rootId, fromSessionId, gen };
    const label = String(plan?.label || '').trim();
    const unit = phaseHandoffCanonId(unitId);
    // The host caps items at 24 and an older cached row may carry none: its next or current unit still counts.
    const unitListed = Boolean(
      unit &&
        ((Array.isArray(plan?.items) && plan.items.some((it) => it && it.id === unit)) ||
          plan?.next?.id === unit ||
          plan?.current?.id === unit)
    );
    if (rootId && planRow && label && unitListed) {
      fillPhaseHandoff({
        gen,
        rootId,
        planOwnerId: planRow.id,
        planAt: Number(plan?.planAt || 0),
        label,
        unitId: unit,
        planTitle: planRow.title || safeTitle,
        contextLine,
        commenceLine: clean,
        fromSessionId
      }).catch(() => {});
    }
    return true;
  }

  function startPhaseInSplitView(prompt, ownerId = '', unitId = '') {
    if (S.isPinLocked?.()) return false;
    const clean = sanitizeClientSuggestedPrompt(prompt);
    if (!clean) return false;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const fallbackId = String(S.prefs.selectedThreadId || '').trim();
    const rootId =
      S.getEffectiveParentIdOrSelf?.(ownerId || S.prefs.newSessionParentId || fallbackId, rows) ||
      String(ownerId || S.prefs.newSessionParentId || fallbackId || '').trim();
    const planOwnerRow = rows.find((r) => r && r.id === (ownerId || rootId)) || null;
    const existingChild = findPhaseUnitLinkedChildId(ownerId || rootId, planOwnerRow?.phasePlan, { id: unitId });
    if (existingChild) {
      return openSessionToSide(existingChild, { leftThreadId: rootId });
    }
    flushComposerDraftSave();
    S.prefs.splitWatchOpen = false;
    S.deactivateInbox?.();
    if (rootId && rootId !== '__new__' && rootId !== '__home__') {
      S.ensureEditorTabOpen?.(rootId);
    }
    S.prefs.splitViewOpen = true;
    S.prefs.splitLeftThreadId = rootId || '__home__';
    S.prefs.splitRightThreadId = '__new__';
    S.prefs.splitFocusedPane = 'right';
    S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    const ok = startPhaseInLinkedSession(prompt, ownerId || rootId, unitId);
    if (rootId && rootId !== '__new__' && rootId !== '__home__' && !S.threadsCache[rootId]) {
      const rRow = rows.find((r) => r && r.id === rootId);
      S.fetchThreadDetail?.(rootId, rRow?.provider || '').catch(() => {});
    }
    return ok;
  }

  // Grouping buttons (owner 2026-12-08, idea backlog "one tap to start a grouping"). Hard Rule 18 handoffs close
  // with one line such as "Recommended grouping: Session A = #2 + #3 (same header, one release). Session B = #1
  // alone. Park #4." Each session in that line becomes a button under the reply. A tap opens a new session linked to
  // the one the reply is in (its family, group, provider, repo and PC) with the full text of those ideas typed in, so
  // a grouping becomes a build without copying text between sessions. The tap is the owner's yes for those ideas
  // (Hard Rule 18), and the draft is never sent by itself. Fixed line rules over the reply's own text, no model call
  // (Hard Rule 15). Only labelled sessions ("Session A = ...", the form Hard Rule 18 writes) get buttons, and every
  // rule fails closed: a session gets one only when it says plainly which ideas go in it (an allow-list of words) and
  // every one of them is found in the reply; anything parked, excluded, ranged, conditional or unreadable gets none,
  // free prose gets none, and a grouping line inside a quote or a code block is an example. Every regex fed reply text
  // is anchored or bounded.
  const GROUPING_TEXT_MAX = 60000;
  const GROUPING_LINE_MAX = 1200;
  const GROUPING_BODY_MAX = 1600;
  const GROUPING_MAX_SESSIONS = 6;
  const GROUPING_MAX_REFS = 8;
  const GROUPING_ITEM_MAX_CHARS = 1500;
  const GROUPING_ITEM_MAX_LINES = 14;
  const GROUPING_ITEM_SCAN_LINES = 200;
  const GROUPING_SCAN_BACK = 400;
  const GROUPING_PARSE_CACHE_MAX = 40;
  const GROUPING_RECENT_FILLS_MAX = 12;
  // Drafts this tab filled from a grouping button (hashes, kept across a reload): a second tap replaces such a draft
  // instead of adding to it.
  const GROUPING_FILLS_KEY = 'theo_grouping_fills_v1';
  const groupingParseCache = new Map();
  // "Session A = ...", "session B: ...", "Batch 2 - ...", "Session A (#2 + #3)", or a bare "A = ..." (a bare letter
  // needs "="). "In one session" or "Build: S" is not a label.
  const GROUPING_LABEL_RE =
    /\b(?:[Ss]ession|[Bb]atch) ([A-H]|[1-9])\b ?(?:=|:|[–—]|-(?= )|(?= ?\())|(?<![\w#])([A-H]) ?=(?!=)/g;
  // A line that names labelled sessions in a form the label rule does not read shows no buttons at all.
  const GROUPING_LABEL_MENTION_RE = /\b(?:session|batch) [A-H1-9]\b/i;
  const GROUPING_UNIT_RE =
    /\b([Pp]hase|[Ww]ave|[Ss]tage|[Mm]ilestone|[Ss]print)s? ((?:\d{1,2}(?:\.\d{1,2})?[a-z]?|[A-H])(?: ?(?:\+|,|&|and) ?(?:\d{1,2}(?:\.\d{1,2})?[a-z]?|[A-H]))*)(?![\w.])/g;
  const GROUPING_UNIT_ID_RE = /\d{1,2}(?:\.\d{1,2})?[a-z]?|[A-H]/g;
  const GROUPING_HASH_RE = /(?:^|[^\w&])#(\d{1,2})(?!\w|\.\d)/g;
  // A bare number counts only at the start of a part or after a build verb or an idea word: "build 1 and 2
  // together", "Do 2 now", "ideas 1 + 3". A unit after it ("run 2 suites", "3 hours") makes it a count.
  const GROUPING_RUN_RE =
    /(?:^|\b(?:[Bb]uild|[Dd]o|[Ss]hip|[Tt]ake|[Rr]un|[Ss]tart|[Ff]old|[Tt]hen|[Ii]deas?|[Ss]uggestions?|[Ii]mprovements?|[Rr]ecommendations?|[Ii]tems?|[Pp]oints?|[Nn]umbers?|[Ff]ix(?:es)?) )(#?\d{1,2}(?: ?(?:\+|,|&|and|with) ?#?\d{1,2})*)(?![\w%:/]|\.\d)(?! ?(?:h|hrs?|hours?|mins?|minutes?|days?|weeks?|x|files?|sessions?|releases?|times?|lines?|steps?|suites?|checks?|tests?|kb|mb)\b)/g;
  // "#1-#3", "#1–#3", "ideas 1-3", "Phases 2 to 4": a range is not read, so that session gets no button.
  const GROUPING_RANGE_RE = /#?\d{1,2} ?(?:[-–—]|to|through|thru) ?#?\d{1,2}\b/i;
  // A part that parks, excludes, defers or waits: its ideas stay out, and such a part naming no idea of its own
  // ("otherwise park", "not now") keeps the whole session out.
  const GROUPING_NEG_RE =
    /\b(?:not|except|excluding|without|minus|park(?:ed|s|ing)?|skip(?:ped|s)?|drop(?:ped|s)?|defer(?:red|s)?|later|next (?:week|month|sprint|release|session)|tomorrow|hold(?:s| off)?|leave|leaves|declin\w*|stays?|won['’]?t|don['’]?t|no need|depends? on|blocked|wait(?:s|ing)?|only if|if time|time (?:allows|permits)|if there(?:['’]s| is) time|optional(?:ly)?|maybe|nice to have|needs? (?:the |your |an? )?(?:owner|decision|call|answer|go-ahead|yes|approval))\b/i;
  // A part handing ideas to a session already running starts nothing here: "give #4 to the date-picker session",
  // "build it in the Phase 6 session" (but "in one session" / "in the same session" is a grouping).
  const GROUPING_HANDOFF_RE =
    /\b(?:give|hand|pass|send|assign|move)\b[^.;]{0,80}?\bto (?:the |that |its |another |an? )?[\w-]{0,40} ?(?:session|chat|thread)\b|\b(?:owned|taken|handled) by\b|\bbelongs? (?:to|in)\b|\bin (?:the|that) (?!same\b|single\b|next\b|new\b)[\w-]{1,30}(?: [\w-]{1,30}){0,3} (?:session|chat|thread)\b/i;
  // Idea names and the words that only join them ("#2 + #3", "build 1 and 2", "Phases 1 and 2").
  const GROUPING_BARE_RE =
    /\b(?:build|do|ship|take|run|start|fold|ideas?|suggestions?|improvements?|recommendations?|items?|points?|numbers?|fix(?:es)?|phases?|waves?|stages?|milestones?|sprints?|and|plus|with|also|both)\b|[+,&#]|\b\d{1,2}(?:\.\d{1,2})?[a-z]?\b|\b[A-H]\b/gi;
  // Words that may close a plain list of ideas without changing what it means ("#3 and #4 together").
  const GROUPING_LIST_TAIL_RE =
    /\b(?:together|now|in|one|the|same|single|release|session|bundle|all|on|antigravity|claude|carbon|opus|fable|sonnet|haiku|argon|hydrogen|flash|gemini|extra|high|xhigh|medium|low|effort)\b/gi;
  // The allow-list: the only words a session's ideas may come with outside its brackets ("alone", "together", "in
  // one session", "side by side", a model name). Anything else makes the session unclear; prose belongs in brackets.
  const GROUPING_ALLOWED_RE =
    /\bside by side\b|\b(?:together|alone|now|first|today|both|all|in|one|the|same|single|session|release|bundle|on|antigravity|claude|carbon|opus|fable|sonnet|haiku|argon|hydrogen|flash|gemini|extra|high|xhigh|medium|low|effort)\b|[.:!?]/gi;
  // "1. text", "- 2) text", "**3.** text", "**4. Title** text": the number, then its text.
  const GROUPING_ITEM_RE = /^(?:[-*+] )?(\*\*|__)?(\d{1,2})[.)](\*\*|__)? (.*)$/;
  // "#2: text", "**#2 Title.** text", "Idea 3 - text": a label, then a separator or an opening bold.
  const GROUPING_LABELLED_RE =
    /^(?:[-*+] )?(\*\*|__)?(?:#|(?:[Ii]dea|[Ss]uggestion|[Ii]mprovement|[Rr]ecommendation|[Ii]tem|[Oo]ption|[Ff]ix) #?)(\d{1,2})(?![\w.])(\*\*|__)? ?([:)–—-]|\.(?= ))? ?(?:\*\*|__)? ?(.*)$/;
  const GROUPING_HEADING_RE = /^(#{1,6}) /;
  // A title on its own line ("**What you need to do**", "Next steps:"): it ends a list or a phase section.
  const GROUPING_TITLE_RE = /^(?:(?:\*\*|__)[^*_]{1,80}(?:\*\*|__):?|[^:|]{1,80}:)$/;
  const GROUPING_IDEA_INTRO_RE =
    /\b(?:suggest\w*|ideas?|improvements?|recommend\w*|lateral|options?|follow[- ]?ups?|not built|backlog)\b/i;
  const GROUPING_IDEA_TABLE_RE = /\b(?:ideas?|suggestions?|improvements?|recommendations?)\b|\|\s*#\s*\|/i;
  const GROUPING_BUILD_TAG_RE = /\bBuild: ?(?:\*\*|__)?[SML]\b[^\n]{0,200}/;

  // The reply's lines: fenced code and over-long lines are blanked, quote markers stripped and noted, whitespace
  // runs collapsed; `indent` is the line's own indent after the quote markers. A very long reply keeps its end, where
  // the grouping line is.
  function groupingLines(text) {
    const out = [];
    let fence = '';
    const src = String(text || '').replace(/\r\n?/g, '\n').slice(-GROUPING_TEXT_MAX);
    for (const raw of src.split('\n')) {
      const fm = raw.match(/^ {0,3}(?:> ?){0,8}(```|~~~)/);
      if (fm) {
        if (!fence) fence = fm[1];
        else if (fm[1] === fence) fence = '';
        out.push({ text: '', code: true, quoted: false, indent: 0 });
        continue;
      }
      if (fence || raw.length > GROUPING_LINE_MAX) {
        out.push({ text: '', code: true, quoted: false, indent: 0 });
        continue;
      }
      let s = raw;
      let quoted = false;
      for (let k = 0; k < 8; k += 1) {
        const qm = s.match(/^ {0,3}> ?/);
        if (!qm) break;
        s = s.slice(qm[0].length);
        quoted = true;
      }
      const indent = (s.match(/^[ \t]*/) || [''])[0].replace(/\t/g, '    ').length;
      out.push({ text: s.trim().replace(/\s+/g, ' '), code: false, quoted, indent });
    }
    return out;
  }

  // "Recommended grouping: ...", "**Recommended grouping:** ...", "### Recommended grouping" (sessions on the next
  // lines). Returns the text after the colon ('' when the sessions follow), or null. Without a colon the line is
  // prose ("Recommended grouping is ...") unless it is a heading or a bold title on its own.
  function groupingHeadBody(t) {
    let s = String(t || '');
    const isHeading = GROUPING_HEADING_RE.test(s);
    s = s.replace(/^(?:#{1,6} |[-*+] )/, '').replace(/^(?:\*\*|__)/, '');
    if (!/^recommended grouping\b/i.test(s)) return null;
    s = s.slice('recommended grouping'.length).replace(/^ ?\([^()]{0,60}\)/, '');
    const m = s.match(/^(\*\*|__)?( ?:)?(\*\*|__)? ?/);
    const rest = s.slice(m ? m[0].length : 0);
    if (m && m[2]) return rest;
    return !rest && (isHeading || (m && (m[1] || m[3]))) ? '' : null;
  }

  // Where the first top-level clause from `from` ends: a full stop before a space, a semicolon or a line break,
  // never inside brackets ("(both daily_ops.css, S + S)").
  function groupingClauseEnd(s, from) {
    let depth = 0;
    for (let i = from; i < s.length; i += 1) {
      const c = s[i];
      if (c === '(') depth += 1;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (c === '\n') return i;
      else if (depth === 0 && (c === ';' || (c === '.' && (i + 1 >= s.length || s[i + 1] === ' ')))) return i;
    }
    return s.length;
  }

  function groupingSplitParens(seg) {
    let depth = 0;
    let outside = '';
    let cur = '';
    const noteEntries = [];
    let openAt = 0;
    for (const c of String(seg || '')) {
      if (c === '(') {
        if (depth > 0) cur += c;
        else {
          cur = '';
          openAt = outside.length;
        }
        depth += 1;
      } else if (c === ')' && depth > 0) {
        depth -= 1;
        if (depth === 0) {
          const clean = cur.trim();
          if (clean) noteEntries.push({ text: clean, at: openAt });
        } else {
          cur += c;
        }
      } else if (depth > 0) {
        cur += c;
      } else if (/\s/.test(c)) {
        if (outside && !outside.endsWith(' ')) outside += ' ';
      } else {
        outside += c;
      }
    }
    const trimmed = outside.trimEnd();
    for (const entry of noteEntries) {
      if (entry.at > trimmed.length) entry.at = trimmed.length;
    }
    return { outside: trimmed, notes: noteEntries.map((n) => n.text), noteEntries };
  }

  const GROUPING_MODEL_HINT_RE = /\b(?:carbon|opus|fable|sonnet|haiku|argon|hydrogen|flash|neon|orchestrator)\b/i;
  const GROUPING_MODEL_COND_RE = /\b(?:or|vs\.?|versus|else|otherwise|if|unless|instead|fallback)\b/i;
  const GROUPING_MODEL_TAIL_TRIM_RE =
    /(?:\s+(?:side by side|in|one|the|same|single|session|release|bundle|together|alone|now|first|today|both|all))+$/i;

  function splitTopLevelNoteChips(note) {
    const out = [];
    let depth = 0;
    let start = 0;
    const s = String(note || '');
    for (let i = 0; i < s.length; i += 1) {
      const c = s[i];
      if (c === '(') depth += 1;
      else if (c === ')' && depth > 0) depth -= 1;
      else if (depth === 0 && (c === ',' || c === ';' || c === '·')) {
        const part = s.slice(start, i).trim();
        if (part) out.push(part);
        start = i + 1;
      }
    }
    const tail = s.slice(start).trim();
    if (tail) out.push(tail);
    return out;
  }

  // Exact standalone model tag parser (linear time, fail closed on prose/orchestrator/neon).
  function parseGroupingModelChip(raw) {
    let s = String(raw || '').replace(/[.!]+$/, '').replace(/\s+/g, ' ').trim();
    if (!s || s.length > 64 || !/^[A-Za-z0-9.\s()[\]·:-]+$/.test(s)) return null;
    s = s.replace(/^(?:model\s*[:=-]\s*|(?:(?:run|build|open)\s+)?on\s+)/i, '').trim();
    s = s.replace(/(?:\(\s*1m\s*\)|\[\s*1m\s*\])/gi, ' ').trim();
    if (!s) return null;
    let bal = 0;
    for (const ch of s) {
      if (ch === '(') bal += 1;
      else if (ch === ')') {
        bal -= 1;
        if (bal < 0) return null;
      }
    }
    if (bal !== 0) return null;
    if (/\b(?:orchestrator|neon)\b/i.test(s)) return null;
    s = s.replace(/\b(\d)-(\d)\b/g, '$1.$2').replace(/[()[\]·:-]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!s) return null;
    const tokens = s.split(' ').filter(Boolean);
    if (tokens.length && tokens[tokens.length - 1] === 'effort') tokens.pop();
    let eff = '';
    const lastTok = tokens[tokens.length - 1] || '';
    const prevTok = tokens[tokens.length - 2] || '';
    if (prevTok === 'extra' && lastTok === 'high') {
      eff = 'xhigh';
      tokens.splice(-2, 2);
    } else if (lastTok === 'xhigh') {
      eff = 'xhigh';
      tokens.pop();
    } else if (lastTok === 'high') {
      eff = 'high';
      tokens.pop();
    } else if (lastTok === 'medium' || lastTok === 'med') {
      eff = 'medium';
      tokens.pop();
    } else if (lastTok === 'low') {
      eff = 'low';
      tokens.pop();
    }
    if (!tokens.length) return null;
    let leadProv = '';
    if (/*parity:model_picker_catalog*/ /*codex:none*/ tokens[0] === 'antigravity' || tokens[0] === 'claude') {
      leadProv = tokens.shift();
    }
    const core = tokens.join(' ');
    let spec = null;
    if (/^(?:carbon|carbon 4|gemini carbon|gemini 4 carbon|gemini carbon 4)$/.test(core)) {
      const finEff = eff === 'xhigh' ? 'high' : eff || 'high';
      spec = { provider: 'antigravity', family: 'carbon', modelId: 'gemini-4-carbon', customModel: 'Gemini 4 Carbon', effort: finEff, famName: 'Carbon' };
    } else if (/^(?:argon|argon 4|gemini argon|gemini 4 argon|gemini argon 4)$/.test(core)) {
      const finEff = eff === 'xhigh' ? 'high' : eff || 'high';
      spec = { provider: 'antigravity', family: 'argon', modelId: 'gemini-4-argon', customModel: 'Gemini 4 Argon', effort: finEff, famName: 'Argon' };
    } else if (/^(?:hydrogen|hydrogen 4|gemini hydrogen|gemini 4 hydrogen|gemini hydrogen 4)$/.test(core)) {
      spec = { provider: 'antigravity', family: 'hydrogen', modelId: 'gemini-4-hydrogen', customModel: 'Gemini 4 Hydrogen', effort: eff || 'high', famName: 'Hydrogen' };
    } else if (/^(?:flash|3\.8 flash|flash 3\.8|gemini flash|gemini 3\.8 flash|gemini flash 3\.8)$/.test(core)) {
      const finEff = eff === 'xhigh' ? 'high' : eff || 'high';
      spec = { provider: 'antigravity', family: 'flash', modelId: 'gemini-3.8-flash', customModel: 'Gemini 3.8 Flash', effort: finEff, famName: 'Gemini 3.8 Flash', badgeName: '3.8 Flash' };
    } else if (/^(?:opus|opus 5\.5)$/.test(core)) {
      spec = { provider: 'claude', family: 'opus-5-5', modelId: 'claude-opus-5-5', customModel: 'Claude Opus 5.5', effort: eff || 'xhigh', famName: 'Opus 5.5' };
    } else if (core === 'opus 4.7') {
      spec = { provider: 'claude', family: 'opus-4-7', modelId: 'claude-opus-4-7', customModel: 'Claude Opus 4.7', effort: eff || 'high', famName: 'Opus 4.7' };
    } else if (/^(?:fable|fable 5\.2)$/.test(core)) {
      spec = { provider: 'claude', family: 'fable-5-2', modelId: 'claude-fable-5-2', customModel: 'Fable 5.2', effort: eff || 'high', famName: 'Fable 5.2' };
    } else if (/^(?:sonnet|sonnet 5\.5)$/.test(core)) {
      const finEff = eff === 'xhigh' ? 'high' : eff || 'high';
      spec = { provider: 'claude', family: 'sonnet-5-5', modelId: 'claude-sonnet-5-5', customModel: 'Claude Sonnet 5.5', effort: finEff, famName: 'Sonnet 5.5' };
    } else if (core === 'sonnet 4.6') {
      const finEff = eff === 'xhigh' ? 'high' : eff || 'high';
      spec = { provider: 'claude', family: 'sonnet-4-6', modelId: 'claude-sonnet-4-6', customModel: 'Claude Sonnet 4.6', effort: finEff, famName: 'Sonnet 4.6' };
    }
    if (!spec || (leadProv && leadProv !== spec.provider)) return null;
    const effLabel =
      spec.effort === 'xhigh'
        ? /*parity:model_picker_catalog*/ /*codex:none*/ spec.provider === 'claude'
          ? 'Extra High'
          : 'XHigh'
        : spec.effort === 'medium'
          ? 'Medium'
          : spec.effort === 'low'
            ? 'Low'
            : 'High';
    return {
      provider: spec.provider,
      family: spec.family,
      modelId: spec.modelId,
      customModel: spec.customModel,
      effort: spec.effort,
      shortLabel: spec.badgeName || spec.famName,
      label: `${spec.famName} ${effLabel}`
    };
  }

  function groupingExtractSessionModel(keptNotes, tailTexts) {
    const specs = [];
    for (const note of Array.isArray(keptNotes) ? keptNotes : []) {
      for (const chip of splitTopLevelNoteChips(note)) {
        if (GROUPING_MODEL_COND_RE.test(chip) && GROUPING_MODEL_HINT_RE.test(chip)) return null;
        const parsed = parseGroupingModelChip(chip);
        if (parsed) specs.push(parsed);
      }
    }
    for (const tail of Array.isArray(tailTexts) ? tailTexts : []) {
      const m = String(tail || '').match(/\bon\s+(.+)$/i);
      if (!m) continue;
      let rest = m[1].replace(/[.!?]+$/, '').trim();
      for (let i = 0; i < 4; i += 1) {
        const next = rest.replace(GROUPING_MODEL_TAIL_TRIM_RE, '').trim();
        if (next === rest) break;
        rest = next;
      }
      if (!rest) continue;
      const parsed = parseGroupingModelChip(rest);
      if (parsed) specs.push(parsed);
      else if (GROUPING_MODEL_HINT_RE.test(rest)) return null;
    }
    if (!specs.length) return null;
    const first = specs[0];
    for (let i = 1; i < specs.length; i += 1) {
      const s = specs[i];
      if (s.provider !== first.provider || s.family !== first.family || s.effort !== first.effort) {
        return null;
      }
    }
    return first;
  }

  // The parts of a session's text with their offsets and the separator before each: split at ",", ";", spaced dashes
  // and "but" / "then" / "while" / "whereas". Two separators in a row (", then") count as the stronger one.
  function groupingParts(s, from, to) {
    const sepRe = /^(?:[,;]| [–—-] | (?:but|then|while|whereas) )/i;
    const out = [];
    let start = from;
    let sep = 'start';
    for (let i = from; i < to; i += 1) {
      const m = sepRe.exec(s.slice(i, i + 10));
      if (!m) continue;
      const text = s.slice(start, i).trim();
      const kind = m[0].trim().toLowerCase();
      if (text) {
        out.push({ start, end: i, text, sep });
        sep = kind;
      } else if (sep === ',' || sep === 'start' || sep === 'and') {
        sep = kind;
      }
      start = i + m[0].length;
      i = start - 1;
    }
    const text = s.slice(start, to).trim();
    if (text) out.push({ start, end: to, text, sep });
    return out;
  }

  // A part that holds nothing but idea names and joining words ("#3", "#3 and #4", "build #1"): it continues a list.
  function groupingIsBare(text) {
    return !String(text || '').replace(GROUPING_BARE_RE, ' ').trim();
  }

  // The same, also allowing words that only close a list ("#3 and #4 together"); never one naming another session.
  function groupingIsListTail(text) {
    const t = String(text || '');
    return !GROUPING_LABEL_MENTION_RE.test(t) && !t.replace(GROUPING_BARE_RE, ' ').replace(GROUPING_LIST_TAIL_RE, ' ').trim();
  }

  // A part naming ideas that holds nothing outside the allow-list.
  function groupingIsAllowed(text) {
    return !String(text || '').replace(GROUPING_BARE_RE, ' ').replace(GROUPING_ALLOWED_RE, ' ').trim();
  }

  // The ideas a text names, in the order it names them, with their offsets: "#2", "Idea 3", "Phase 0" / "Phases 1
  // and 2", or a bare run after a build verb. `hashOnly` reads bracketed notes, where only "#N" names an idea.
  function groupingRefs(s, hashOnly = false) {
    const text = String(s || '');
    const found = [];
    const seen = new Set();
    const add = (kind, label, id, at) => {
      const key = `${kind}:${label.toLowerCase()}:${id}`;
      if (seen.has(key) || (kind === 'item' && Number(id) < 1)) return;
      seen.add(key);
      found.push({ kind, label, id, at });
    };
    for (const m of text.matchAll(GROUPING_HASH_RE)) add('item', '#', String(Number(m[1])), m.index + m[0].indexOf('#'));
    if (!hashOnly) {
      for (const m of text.matchAll(GROUPING_UNIT_RE)) {
        const label = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
        const base = m.index + m[0].indexOf(m[2]);
        for (const idm of m[2].matchAll(GROUPING_UNIT_ID_RE)) add('unit', label, idm[0], base + idm.index);
      }
      for (const m of text.matchAll(GROUPING_RUN_RE)) {
        const base = m.index + m[0].indexOf(m[1]);
        for (const d of m[1].matchAll(/\d{1,2}/g)) add('item', '#', String(Number(d[0])), base + d.index);
      }
    }
    return found.sort((a, b) => a.at - b.at);
  }

  // The ideas one labelled session holds, or null when it must get no button. Read by an allow-list: the first part
  // after the label holds the session's ideas, with joining words and allowed words only ("#2 + #3 together", "#1
  // alone", "Phase 0 alone"); its brackets are notes. A later part may close a plain list ("#2, #3 and #4 together"),
  // park or defer ideas ("park #4", "#1 can wait": they stay out), name another session ("#1 in Session B": that
  // session's business) or name no idea ("now"). A later part naming no idea that parks or defers ("otherwise park")
  // keeps the session out, and any other later part naming ideas ("then #1", "#1 after they ship") makes it unclear.
  // A note that parks one of the session's own ideas or makes it conditional ("park #4 if the fix slips") does too.
  // "Session A (#2 + #3)" reads its ideas from the brackets.
  function groupingReadSession(seg) {
    const { outside, notes, noteEntries } = groupingSplitParens(seg);
    if (GROUPING_RANGE_RE.test(outside) || GROUPING_HANDOFF_RE.test(outside)) return null;
    const refs = groupingRefs(outside);
    const doubts = (list) =>
      notes.some((note) => {
        if (!GROUPING_NEG_RE.test(note) && !/\b(?:if|unless|when|once|in case)\b/i.test(note)) return false;
        const named = new Set(groupingRefs(note, true).map((r) => `${r.kind}:${r.id}`));
        return list.some((r) => named.has(`${r.kind}:${r.id}`));
      });
    if (!refs.length) {
      const noteText = notes.join(' ');
      if (!noteText || GROUPING_NEG_RE.test(noteText) || GROUPING_RANGE_RE.test(noteText)) return null;
      if (/\b(?:if|unless|when|once|in case)\b/i.test(noteText) || !groupingIsAllowed(outside)) return null;
      const inNotes = groupingRefs(noteText, true);
      if (!inNotes.length) return null;
      return {
        refs: inNotes,
        notes: notes.slice(),
        model: groupingExtractSessionModel(notes, outside ? [outside] : [])
      };
    }
    const splitMajorHeadTail = (major, inMajor) => {
      const last = inMajor[inMajor.length - 1];
      const lastLen = (outside.slice(last.at).match(/^#?(?:\d{1,2}(?:\.\d{1,2})?[a-z]?|[A-H])/) || [''])[0].length;
      const headEnd = last.at + Math.max(1, lastLen);
      return {
        headText: outside.slice(major.start, headEnd),
        tailText: outside.slice(headEnd, major.end)
      };
    };
    let group = null;
    let groupText = '';
    const keptParts = [];
    const keptTails = [];
    for (const major of groupingParts(outside, 0, outside.length, false)) {
      const inMajor = refs.filter((r) => r.at >= major.start && r.at < major.end);
      const neg = GROUPING_NEG_RE.test(major.text);
      const other = GROUPING_LABEL_MENTION_RE.test(major.text);
      if (!group) {
        if (!inMajor.length || neg || other) return null;
        // Up to its last idea the part holds idea names and joining words only; the allowed words come after it, so a
        // word can never set one idea of the list apart ("#2 + #3 together and #1 alone"). "Alone" fits one idea.
        const { headText, tailText } = splitMajorHeadTail(major, inMajor);
        if (!groupingIsBare(headText) || !groupingIsAllowed(tailText)) return null;
        if (inMajor.length > 1 && /\balone\b/i.test(major.text)) return null;
        group = inMajor.slice();
        groupText = major.text;
        keptParts.push(major);
        if (tailText.trim()) keptTails.push(tailText);
        continue;
      }
      if (!inMajor.length) {
        if (neg) return null;
        continue;
      }
      if (neg || other) continue;
      if (major.sep === ',' && groupingIsBare(groupText)) {
        const { headText, tailText } = splitMajorHeadTail(major, inMajor);
        if (groupingIsBare(headText) && groupingIsListTail(tailText) && !/\balone\b/i.test(major.text)) {
          group.push(...inMajor);
          groupText = `${groupText}, ${major.text}`;
          keptParts.push(major);
          if (tailText.trim()) keptTails.push(tailText);
          continue;
        }
      }
      return null;
    }
    if (!group || doubts(group)) return null;
    const keptNotes = noteEntries
      .filter((ne) => keptParts.some((mp) => ne.at >= mp.start && ne.at <= mp.end))
      .map((ne) => ne.text);
    return {
      refs: group,
      notes: keptNotes,
      model: groupingExtractSessionModel(keptNotes, keptTails)
    };
  }

  // The sessions a grouping line asks for: only labelled ones ("Session A = #2 + #3 (note). Session B = #1 alone.
  // Park #4."), as Hard Rule 18 writes them. Text outside a labelled session ("Park #4.") starts nothing, and a line
  // written as free prose gets no buttons: every way of reading prose that was tried let excluded or later ideas
  // into a build.
  function groupingSessionsFromBody(body) {
    const plain = String(body || '').replace(/\*\*|__|`/g, '');
    const labels = Array.from(plain.matchAll(GROUPING_LABEL_RE));
    const kept = [];
    const seenLabels = new Set();
    const seenRefs = new Set();
    labels.forEach((m, k) => {
      if (kept.length >= GROUPING_MAX_SESSIONS) return;
      const label = (m[1] || m[2]).toUpperCase();
      const start = m.index + m[0].length;
      const nextAt = k + 1 < labels.length ? labels[k + 1].index : plain.length;
      const seg = plain.slice(start, Math.min(nextAt, groupingClauseEnd(plain, start)));
      const found = groupingReadSession(seg);
      if (!found || seenLabels.has(label)) return;
      const refs = [];
      const ids = new Set();
      for (const r of found.refs) {
        const id = `${r.kind}:${r.label}:${r.id}`;
        if (!ids.has(id)) refs.push(r);
        ids.add(id);
      }
      const sig = refs.map((r) => `${r.kind}:${r.label}:${r.id}`).join('|');
      if (!refs.length || refs.length > GROUPING_MAX_REFS || seenRefs.has(sig)) return;
      seenLabels.add(label);
      seenRefs.add(sig);
      kept.push({ label, explicit: true, refs, note: found.notes.join('; '), model: found.model || null });
    });
    return kept;
  }

  // Every place above the grouping line that numbers ideas, each as a block of idea number -> line: numbered lists,
  // labelled entries ("**#2 Title.**", "Idea 3:") and idea tables. A list counts only when its numbers run in order
  // as written: THEO shows list numbers as typed, so "1. 1. 1." names nothing for sure.
  function groupingItemBlocks(lines, before) {
    const blocks = [];
    const from = Math.max(0, before - GROUPING_SCAN_BACK);
    const open = [];
    const closeAll = (minIndent = -1) => {
      while (open.length && open[open.length - 1].indent >= minIndent) {
        const b = open.pop();
        if (b.ok) blocks.push(b);
      }
    };
    let prevBlank = false;
    for (let i = from; i < before; i += 1) {
      const ln = lines[i];
      if (ln.code) {
        closeAll();
        prevBlank = false;
        continue;
      }
      if (!ln.text) {
        prevBlank = true;
        continue;
      }
      const m = ln.text.match(GROUPING_ITEM_RE);
      if (m) {
        const num = Number(m[2]);
        while (open.length && open[open.length - 1].indent > ln.indent + 1) {
          const b = open.pop();
          if (b.ok) blocks.push(b);
        }
        const top = open[open.length - 1];
        if (top && Math.abs(top.indent - ln.indent) <= 1) {
          if (num === top.expect) top.items.set(num, i);
          else top.ok = false;
          top.expect = num + 1;
          top.end = i;
        } else {
          // A list opened inside an open numbered list is part of that list's item (its sub-steps).
          const child = open.length > 0;
          open.push({ kind: 'list', indent: ln.indent, items: new Map([[num, i]]), expect: num + 1, ok: true, start: i, end: i, child });
        }
      } else if (
        GROUPING_HEADING_RE.test(ln.text) ||
        GROUPING_TITLE_RE.test(ln.text) ||
        groupingHeadBody(ln.text) !== null ||
        // A bullet as deep as a numbered list starts another list.
        /^[-*+] /.test(ln.text)
      ) {
        closeAll(ln.indent - 1);
      } else if (prevBlank) {
        closeAll(ln.indent - 1);
      }
      prevBlank = false;
    }
    closeAll();
    const labelled = { kind: 'labelled', items: new Map(), start: -1, end: -1 };
    for (let i = from; i < before; i += 1) {
      const ln = lines[i];
      if (ln.code || !ln.text) continue;
      const m = ln.text.match(GROUPING_LABELLED_RE);
      if (!m || (!m[4] && !m[1])) continue;
      labelled.items.set(Number(m[2]), i);
      if (labelled.start < 0) labelled.start = i;
      labelled.end = i;
    }
    if (labelled.items.size) blocks.push(labelled);
    for (let i = from; i < before; i += 1) {
      const ln = lines[i];
      if (ln.code || !ln.text.startsWith('|') || (i > 0 && !lines[i - 1].code && lines[i - 1].text.startsWith('|'))) continue;
      if (!GROUPING_IDEA_TABLE_RE.test(ln.text)) continue;
      const table = { kind: 'table', items: new Map(), start: i, end: i };
      for (let j = i + 1; j < before && !lines[j].code && lines[j].text.startsWith('|'); j += 1) {
        const first = (lines[j].text.replace(/^\|/, '').split('|')[0] || '').replace(/\*\*|__|`/g, '').trim();
        const nm = first.match(/^#?(\d{1,2})$/);
        if (nm) table.items.set(Number(nm[1]), j);
        table.end = j;
      }
      if (table.items.size) blocks.push(table);
    }
    return blocks;
  }

  // The block the grouping line means: the one block (sub-steps of another list's item aside) that holds every idea
  // the line names, else every idea it builds. When several hold them, the nearest must be introduced as suggestions
  // or ideas; when an introduced block lies nearer than the one found, the line is unclear. Either way it gets no
  // buttons. With no block holding them, the nearest introduced block, else the nearest block, and a session whose
  // ideas it lacks gets no button: ideas never come from two places.
  function groupingPickBlock(lines, blocks, named, built) {
    // Introduced = a title or lead-in line just above it names ideas; the items of a list above never count.
    const intro = (b) => {
      let seen = 0;
      for (let i = b.start - 1; i >= 0 && seen < 3; i -= 1) {
        const t = lines[i].text;
        if (!t) continue;
        if (GROUPING_ITEM_RE.test(t)) return false;
        if (GROUPING_IDEA_INTRO_RE.test(t)) return true;
        seen += 1;
      }
      return false;
    };
    const ordered = blocks.slice().sort((a, b) => Number(Boolean(a.child)) - Number(Boolean(b.child)) || b.end - a.end);
    const top = ordered.filter((b) => !b.child);
    const holds = (nums) => (b) => nums.every((n) => b.items.has(n));
    const nearestIntro = top.find(intro) || null;
    for (const nums of [named, built]) {
      if (!nums.length) continue;
      const all = top.filter(holds(nums));
      if (all.length > 1) return intro(all[0]) ? all[0] : null;
      if (all.length === 1) {
        const b = all[0];
        return nearestIntro && nearestIntro !== b && nearestIntro.end > b.end ? null : b;
      }
    }
    return nearestIntro || top[0] || ordered[0] || null;
  }

  // Cuts an entry to size and says so; a Build tag that fell outside the cut is kept, since it names the files.
  function groupingFinish(parts, cutLines, droppedBuild) {
    const full = parts.join('\n').trim();
    let text = full;
    let build = droppedBuild;
    let cut = cutLines;
    if (text.length > GROUPING_ITEM_MAX_CHARS) {
      text = text.slice(0, GROUPING_ITEM_MAX_CHARS).trimEnd();
      if (!build) {
        const bm = full.slice(text.length).match(GROUPING_BUILD_TAG_RE);
        if (bm) build = bm[0];
      }
      cut = true;
    }
    if (cut) text += ' …';
    if (build && !text.includes(build)) text += `\n${build}`;
    return text;
  }

  // A list-style entry's own text plus the lines that continue it: deeper lines, and lines that follow it directly.
  // A blank line followed by a line no deeper than the entry, the next entry, a heading, a title or `stopAt` ends it.
  function groupingCollect(lines, at, first, baseIndent, stopAt) {
    const parts = first ? [first] : [];
    let cutLines = false;
    let droppedBuild = '';
    let blank = false;
    const last = Math.min(stopAt, at + GROUPING_ITEM_SCAN_LINES);
    for (let i = at + 1; i < last; i += 1) {
      const ln = lines[i];
      if (ln.code) break;
      if (!ln.text) {
        blank = true;
        continue;
      }
      if (GROUPING_HEADING_RE.test(ln.text) || groupingHeadBody(ln.text) !== null) break;
      if (ln.indent <= baseIndent + 1 && (GROUPING_ITEM_RE.test(ln.text) || GROUPING_LABELLED_RE.test(ln.text) || GROUPING_TITLE_RE.test(ln.text))) break;
      if (blank && ln.indent <= baseIndent + 1) break;
      blank = false;
      if (parts.length >= GROUPING_ITEM_MAX_LINES) {
        cutLines = true;
        if (!droppedBuild) droppedBuild = (ln.text.match(GROUPING_BUILD_TAG_RE) || [''])[0] && ln.text;
        continue;
      }
      parts.push(ln.text);
    }
    return groupingFinish(parts, cutLines, droppedBuild);
  }

  // A heading's own title plus its section, up to the next heading of the same or a higher level, a title line or
  // the next unit's own line.
  function groupingSection(lines, at, first, level, stopAt) {
    const parts = first ? [first] : [];
    let cutLines = false;
    let droppedBuild = '';
    let blank = false;
    const last = Math.min(stopAt, at + GROUPING_ITEM_SCAN_LINES);
    for (let i = at + 1; i < last; i += 1) {
      const ln = lines[i];
      if (ln.code) continue;
      if (!ln.text) {
        blank = parts.length > 0;
        continue;
      }
      const hm = ln.text.match(GROUPING_HEADING_RE);
      if ((hm && hm[1].length <= level) || groupingHeadBody(ln.text) !== null) break;
      if (GROUPING_TITLE_RE.test(ln.text) || /^(?:[-*+] |\d{1,2}[.)] )?(?:\*\*|__)?(?:phase|wave|stage|milestone|sprint) [\w.]{1,6}\b/i.test(ln.text)) break;
      if (parts.length >= GROUPING_ITEM_MAX_LINES) {
        cutLines = true;
        if (!droppedBuild) droppedBuild = (ln.text.match(GROUPING_BUILD_TAG_RE) || [''])[0] && ln.text;
        continue;
      }
      parts.push(blank ? `\n${ln.text}` : ln.text);
      blank = false;
    }
    return groupingFinish(parts, cutLines, droppedBuild);
  }

  // A numbered idea's text from the block the line means.
  function groupingItemText(lines, at, block, n) {
    const i = block.items.get(n);
    if (i === undefined) return '';
    const ln = lines[i];
    if (block.kind === 'table') {
      const cells = ln.text.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).slice(1).filter((c) => c && !/^:?-{2,}:?$/.test(c));
      return cells.length ? groupingFinish([cells.join(' · ')], false, '') : '';
    }
    const m = ln.text.match(block.kind === 'list' ? GROUPING_ITEM_RE : GROUPING_LABELLED_RE);
    if (!m) return '';
    const open = m[1] || '';
    const rest = block.kind === 'list' ? m[4] : m[5];
    // A bold opened before the number and closed after the title ("**4. Title** text") keeps its opening mark.
    const first = `${open && !m[3] && String(rest || '').includes(open) ? open : ''}${rest || ''}`;
    return groupingCollect(lines, i, first, block.kind === 'list' ? block.indent : ln.indent, at);
  }

  // A phase or other unit's text: its heading section first, then a list line ("- **Phase 2:** ..."), then a plan
  // table row ("| 2 | Billing | Opus |" under a header naming the unit), then a plain "Phase 2: ..." line. A line
  // that only mentions the unit ("Phase 1 shipped as v150") is never its text.
  function groupingUnitText(lines, before, ref) {
    const id = ref.id.replace(/\./g, '\\.');
    const re = new RegExp(
      `^(#{1,6} )?(?:[-*+] |\\d{1,2}[.)] )?(?:\\*\\*|__)?${ref.label} ${id}(?![\\w.])(\\*\\*|__)? ?([:)–—-]|\\.(?= ))? ?(?:\\*\\*|__)? ?(.*)$`,
      'i'
    );
    const from = Math.max(0, before - GROUPING_SCAN_BACK);
    let heading = -1;
    let listLine = -1;
    let plain = -1;
    let tableRow = -1;
    for (let i = before - 1; i >= from; i -= 1) {
      const ln = lines[i];
      if (ln.code || !ln.text) continue;
      if (ln.text.startsWith('|')) {
        if (tableRow >= 0) continue;
        const first = (ln.text.replace(/^\|/, '').split('|')[0] || '').replace(/\*\*|__|`/g, '').trim();
        const named = first.toLowerCase() === `${ref.label} ${ref.id}`.toLowerCase();
        if (first !== ref.id && !named) continue;
        let top = i;
        while (top > from && !lines[top - 1].code && lines[top - 1].text.startsWith('|')) top -= 1;
        if (top < i && (named || new RegExp(`\\b${ref.label}s?\\b`, 'i').test(lines[top].text))) tableRow = i;
        continue;
      }
      const m = ln.text.match(re);
      if (!m || (!m[1] && !m[2] && !m[3])) continue;
      if (m[1]) {
        if (heading < 0) heading = i;
      } else if (/^(?:[-*+] |\d{1,2}[.)] )/.test(ln.text)) {
        if (listLine < 0) listLine = i;
      } else if (plain < 0) {
        plain = i;
      }
    }
    const fromLine = (i) => {
      const m = lines[i].text.match(re);
      return m[1]
        ? groupingSection(lines, i, m[4] || '', m[1].trim().length, before)
        : groupingCollect(lines, i, m[4] || '', lines[i].indent, before);
    };
    if (heading >= 0) return fromLine(heading);
    if (listLine >= 0) return fromLine(listLine);
    if (tableRow >= 0) {
      const cells = lines[tableRow].text.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).slice(1).filter((c) => c && !/^:?-{2,}:?$/.test(c));
      if (cells.length) return groupingFinish([cells.join(' · ')], false, '');
    }
    return plain >= 0 ? fromLine(plain) : '';
  }

  function parseRecommendedGroupingUncached(src) {
    const lines = groupingLines(src);
    let at = -1;
    let body = null;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const ln = lines[i];
      // An indented code block (4 spaces) is an example too.
      if (ln.code || ln.quoted || !ln.text || ln.indent >= 4) continue;
      const b = groupingHeadBody(ln.text);
      if (b !== null) {
        at = i;
        body = b;
        break;
      }
    }
    if (at < 0) return null;
    if (!body) {
      const more = [];
      for (let i = at + 1; i < lines.length && more.length < 8; i += 1) {
        const ln = lines[i];
        if (ln.code || GROUPING_HEADING_RE.test(ln.text)) break;
        if (!ln.text) {
          if (more.length) break;
          continue;
        }
        more.push(ln.text.replace(/^(?:[-*+] |\d{1,2}[.)] )/, ''));
      }
      body = more.join('\n');
    }
    const cleanBody = String(body || '').slice(0, GROUPING_BODY_MAX);
    const plan = groupingSessionsFromBody(cleanBody);
    if (!plan.length) return null;
    // The ideas the line names anywhere (parked ones too) pick the list it means; failing that, the ideas it builds.
    const itemNums = (refs) => Array.from(new Set(refs.filter((r) => r.kind === 'item').map((r) => Number(r.id))));
    const blocks = groupingItemBlocks(lines, at);
    const allNamed = itemNums(groupingRefs(cleanBody.replace(/\*\*|__|`/g, '')));
    const built = itemNums(plan.flatMap((s) => s.refs));
    const block = groupingPickBlock(lines, blocks, allNamed, built);
    const sessions = [];
    for (const sess of plan) {
      const items = [];
      for (const ref of sess.refs) {
        const text = ref.kind === 'unit' ? groupingUnitText(lines, at, ref) : block ? groupingItemText(lines, at, block, Number(ref.id)) : '';
        if (!text) break;
        items.push({ kind: ref.kind, name: ref.kind === 'unit' ? `${ref.label} ${ref.id}` : `#${ref.id}`, text });
      }
      if (items.length && items.length === sess.refs.length) {
        sessions.push({ label: sess.label, explicit: sess.explicit, note: sess.note, model: sess.model || null, items });
      }
    }
    return sessions.length ? { at, sessions } : null;
  }

  function parseRecommendedGrouping(text) {
    const src = String(text || '');
    if (!src || !/recommended grouping/i.test(src)) return null;
    if (groupingParseCache.has(src)) {
      const hit = groupingParseCache.get(src);
      groupingParseCache.delete(src);
      groupingParseCache.set(src, hit);
      return hit;
    }
    const result = parseRecommendedGroupingUncached(src);
    groupingParseCache.set(src, result);
    while (groupingParseCache.size > GROUPING_PARSE_CACHE_MAX) {
      groupingParseCache.delete(groupingParseCache.keys().next().value);
    }
    return result;
  }

  function groupingJoinNames(names) {
    if (names.length <= 1) return names[0] || '';
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  }

  // The draft a button writes. Each idea's own words, where they came from, and THEO's Context line. The first line
  // becomes the new session's name, so it quotes the family's short title when the caller gives one (2026-12-12: a
  // reply in a session that was itself started from a grouping quoted that session's whole title, and names piled up:
  // "Build #1 from "Build #3 and #4 from …""); the Context line still names and links the session the reply is in.
  function buildGroupingPrompt({ label, explicit, note, items, sourceTitle, sourceId, familyTitle }) {
    const list = Array.isArray(items) ? items : [];
    const names = list.map((it) => it.name);
    const allUnits = list.length > 0 && list.every((it) => it.kind === 'unit');
    const title = String(sourceTitle || 'Session').replace(/["[\]]/g, '').replace(/\s+/g, ' ').trim() || 'Session';
    const headTitle = String(familyTitle || '').replace(/["[\]]/g, '').replace(/\s+/g, ' ').trim() || title;
    const cleanNote = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const where = explicit
      ? `Session ${label} of its recommended grouping${cleanNote ? `: ${cleanNote}` : ''}`
      : `from its recommended grouping${cleanNote ? `: ${cleanNote}` : ''}`;
    const head = `${allUnits ? 'Run' : 'Build'} ${groupingJoinNames(names)} from "${headTitle}" (${where}).`;
    const together =
      list.length > 1 && !allUnits
        ? `\n${list.length === 2 ? 'Build both' : 'Build them'} in this session and release them together.`
        : '';
    const body = list.map((it) => `${it.name}: ${it.text}`).join('\n\n');
    const ctx = sourceId ? `\n\nContext: [${title}](conversation://${sourceId})` : '';
    return `${head}${together}\n\n${body}${ctx}`;
  }

  // The repo the source session ran in, as the composer's repo picker names it (its folder label is the last part of
  // its working folder; a workspace on the same PC first). No repo found = the default workspace, never whatever the
  // picker held from earlier work. The PC is left to the picker (Auto by default): every PC holds the same repos, and
  // a saved PC choice would also steer later, unrelated sessions.
  function groupingRouteForRow(row) {
    const folder = String(row?.folder || '').trim();
    const list = (Array.isArray(S.appState?.workspaces) ? S.appState.workspaces : []).filter(Boolean);
    let repo = '';
    if (folder && !/^(?:workspace|no workspace|claude desktop)$/i.test(folder)) {
      const want = folder.toLowerCase();
      const matches = (w) => {
        const base = String(w.path || '').split(/[\\/]/).filter(Boolean).pop() || '';
        return [w.name, w.id, base].some((v) => String(v || '').trim().toLowerCase() === want);
      };
      const hit =
        list.find((w) => row?.deviceId && w.deviceId === row.deviceId && matches(w)) || list.find((w) => matches(w));
      repo = hit ? String(hit.name || hit.id || '').trim() : '';
    }
    return { repo };
  }

  function readGroupingFills() {
    try {
      const v = JSON.parse(sessionStorage.getItem(GROUPING_FILLS_KEY) || '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-GROUPING_RECENT_FILLS_MAX) : [];
    } catch {
      return [];
    }
  }

  function noteGroupingFill(text) {
    const h = hashSuggestText(String(text || '').trim());
    const next = readGroupingFills().filter((x) => x !== h);
    next.push(h);
    try {
      sessionStorage.setItem(GROUPING_FILLS_KEY, JSON.stringify(next.slice(-GROUPING_RECENT_FILLS_MAX)));
    } catch {}
  }

  // Grouping buttons remember what they started (v155.19.0). The draft a button typed in, once sent as a new session
  // and given its real id, is recorded against that session's ideas: from then on the button reads "Session A ·
  // started" and opens that session instead of a second draft, on every device (THEO Store doc `grouping_starts`, the
  // newest start wins). Only a send records it, and only a send that carries the button's own first line; a tap alone
  // records nothing, a failed or stopped send records nothing, and a session that no longer exists frees the button.
  // The real id must be certain: the send's own answer, its command's result in the cloud queue, or a stream update
  // that names the draft. A guessed bind (the first new row, any stream of that provider) records nothing.
  const GROUPING_STARTS_KEY = 'theo_grouping_starts_v1';
  const GROUPING_PENDING_KEY = 'theo_grouping_pending_v1';
  const GROUPING_HELD_KEY = 'theo_grouping_held_v1';
  const GROUPING_STARTS_MAX = 160;
  const GROUPING_STARTS_PER_SYNC = 24;
  const GROUPING_PENDING_MAX = 24;
  const GROUPING_PENDING_TTL_MS = 14 * 86400000;
  const GROUPING_HELD_MAX = 12;
  // A send queued in the cloud (no PC reachable) is resolved from its command's result for up to 3 days; for the
  // first 12 hours its button reads "sent" and cannot start the same ideas again.
  const GROUPING_HELD_TTL_MS = 3 * 86400000;
  const GROUPING_SENT_SHOW_MS = 12 * 3600000;
  // A send to a reachable PC whose id never came back (the page closed, a guessed bind) is dropped after this.
  const GROUPING_HELD_LIVE_MS = 3 * 60000;
  // A start whose session row has not reached this page yet (made on another device a moment ago) still counts.
  const GROUPING_START_GRACE_MS = 15 * 60000;
  const GROUPING_STARTS_REFRESH_MS = 45000;
  // The store's own rules (theo-hub cloudflare-relay/src/store.js).
  const GROUPING_START_KEY_RE = /^[A-Za-z0-9._:-]{1,160}\|[a-z0-9]{6,32}$/;
  const GROUPING_START_THREAD_RE = /^(?!draft-|cmd-|__)[A-Za-z0-9._:-]{1,160}$/;
  const GROUPING_PROVIDERS = new Set(['claude', 'antigravity']);
  // key -> { threadId, provider, at, unsent? } (unsent: made here, not yet in the store).
  let groupingStarts = null;
  // Draft id -> { draftId, cmdId, mode, keys: [{ key, provider }], at }: sent from this page, its real session id
  // not known yet (kept across a reload).
  let groupingHeld = null;
  let groupingStartsSyncAt = 0;
  let groupingStartsInFlight = false;
  let groupingStartsSyncAgain = false;

  // 64 bits from two FNV-1a style passes with different seeds and multipliers: one start key must never stand for
  // another reply's ideas.
  function groupingHash64(str) {
    let a = 2166136261;
    let b = 3735928559;
    const s = String(str || '');
    for (let i = 0; i < s.length; i += 1) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619) >>> 0;
      b = Math.imul(b ^ c, 1540483477) >>> 0;
    }
    return a.toString(36).padStart(7, '0') + b.toString(36).padStart(7, '0');
  }

  const groupingLineSig = (line) => String(line || '').replace(/\s+/g, ' ').trim().slice(0, 600);

  // The ideas a session builds, as one key: the reply's own session, then each idea's name and first line. The same
  // ideas under another label are the same work; the reply's notes are not part of it.
  function groupingSessionStartKey(sourceId, sess) {
    const sig = (Array.isArray(sess?.items) ? sess.items : [])
      .map((it) => `${it.kind}:${it.name}\u0001${groupingLineSig(String(it.text || '').split('\n')[0]).slice(0, 160)}`)
      .join('\u0002');
    return `${String(sourceId || '').trim()}|${groupingHash64(sig)}`;
  }

  function cleanGroupingStart(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const threadId = String(raw.threadId || '').trim();
    const at = Number(raw.at || 0);
    if (!GROUPING_START_THREAD_RE.test(threadId) || !Number.isFinite(at) || at <= 0) return null;
    return { threadId, provider: GROUPING_PROVIDERS.has(raw.provider) ? raw.provider : '', at: Math.floor(at) };
  }

  function loadGroupingHeld() {
    if (groupingHeld) return groupingHeld;
    groupingHeld = new Map();
    try {
      const v = JSON.parse(localStorage.getItem(GROUPING_HELD_KEY) || '[]');
      const now = Date.now();
      for (const h of Array.isArray(v) ? v : []) {
        if (!h || typeof h.draftId !== 'string' || !h.draftId.startsWith('draft-new-') || !Array.isArray(h.keys)) continue;
        const at = Number(h.at || 0);
        if (!Number.isFinite(at) || now - at > GROUPING_HELD_TTL_MS) continue;
        const keys = h.keys
          .filter((k) => k && typeof k.key === 'string' && k.key.includes('|'))
          .map((k) => ({ key: k.key, provider: GROUPING_PROVIDERS.has(k.provider) ? k.provider : '' }));
        if (!keys.length) continue;
        const dispatchedAt = Number(h.dispatchedAt || 0);
        groupingHeld.set(h.draftId, {
          draftId: h.draftId,
          cmdId: typeof h.cmdId === 'string' ? h.cmdId.slice(0, 120) : '',
          mode: typeof h.mode === 'string' ? h.mode.slice(0, 20) : '',
          keys,
          at,
          dispatchedAt: Number.isFinite(dispatchedAt) && dispatchedAt > 0 ? dispatchedAt : 0
        });
      }
    } catch {}
    return groupingHeld;
  }

  function saveGroupingHeld() {
    const held = loadGroupingHeld();
    while (held.size > GROUPING_HELD_MAX) held.delete(held.keys().next().value);
    try {
      if (held.size) localStorage.setItem(GROUPING_HELD_KEY, JSON.stringify(Array.from(held.values())));
      else localStorage.removeItem(GROUPING_HELD_KEY);
    } catch {}
  }

  // A send that waits for a PC: queued in the cloud, or in this page's outbox while offline (flushed with the same id).
  const isWaitingGroupingMode = (mode) => mode === 'cloud' || mode === 'queued';

  // Whether a held send can still show on its button, and how: 'live' while its draft waits for an id on this page
  // (the send still in flight, or the draft the page is waiting on), 'sent' while its command waits for a PC, else ''
  // (it can only still be resolved).
  function groupingHeldState(h) {
    if (!h) return '';
    const inFlight = !h.mode && Date.now() - h.at < GROUPING_HELD_LIVE_MS;
    if (S.threadsCache?.[h.draftId] && (inFlight || pendingBindOf(h.draftId))) return 'live';
    // Bound early by the PC's run list (js/sidebar.js reconcilePendingNewSessionBind) while the send still waits for
    // its answer: the draft's cache has moved to the real id, and the start is still this page's live one.
    if (inFlight && S.realIdBoundFromDraft?.(h.draftId)) return 'live';
    if (isWaitingGroupingMode(h.mode) && h.cmdId && Date.now() - h.at < GROUPING_SENT_SHOW_MS) return 'sent';
    return '';
  }

  // Held sends that can never resolve: sent to a reachable PC (the answer or the stream names the id at once) and no
  // longer waiting.
  function pruneGroupingHeld() {
    const held = loadGroupingHeld();
    let changed = false;
    const now = Date.now();
    for (const [did, h] of Array.from(held)) {
      // A send that left for a reachable PC gets its live window from when it left (an offline send may have waited
      // in the outbox far longer).
      const dead =
        now - h.at > GROUPING_HELD_TTL_MS ||
        (!isWaitingGroupingMode(h.mode) &&
          now - (h.dispatchedAt || h.at) > GROUPING_HELD_LIVE_MS &&
          groupingHeldState(h) !== 'live');
      if (dead) {
        held.delete(did);
        changed = true;
      }
    }
    if (changed) saveGroupingHeld();
    return changed;
  }

  function loadGroupingStarts() {
    if (groupingStarts) return groupingStarts;
    groupingStarts = new Map();
    try {
      const raw = JSON.parse(localStorage.getItem(GROUPING_STARTS_KEY) || 'null');
      const items = raw && typeof raw === 'object' && raw.items && typeof raw.items === 'object' ? raw.items : {};
      for (const [k, v] of Object.entries(items)) {
        const e = cleanGroupingStart(v);
        if (!e || !k.includes('|') || k.length > 400) continue;
        if (v.unsent === true && GROUPING_START_KEY_RE.test(k) && GROUPING_START_THREAD_RE.test(e.threadId)) {
          e.unsent = true;
        }
        groupingStarts.set(k, e);
      }
    } catch {}
    return groupingStarts;
  }

  function saveGroupingStarts() {
    const map = loadGroupingStarts();
    if (map.size > GROUPING_STARTS_MAX) {
      const keep = Array.from(map.entries())
        .sort((x, y) => y[1].at - x[1].at)
        .slice(0, GROUPING_STARTS_MAX);
      map.clear();
      for (const [k, v] of keep) map.set(k, v);
    }
    try {
      localStorage.setItem(GROUPING_STARTS_KEY, JSON.stringify({ v: 1, items: Object.fromEntries(map) }));
    } catch {}
  }

  function readGroupingPending() {
    try {
      const v = JSON.parse(localStorage.getItem(GROUPING_PENDING_KEY) || '[]');
      const now = Date.now();
      return Array.isArray(v)
        ? v
            .filter(
              (p) =>
                p &&
                typeof p.key === 'string' &&
                typeof p.head === 'string' &&
                p.head &&
                now - Number(p.at || 0) < GROUPING_PENDING_TTL_MS
            )
            .slice(-GROUPING_PENDING_MAX)
        : [];
    } catch {
      return [];
    }
  }

  // One line of a draft as the pending record keeps it: a 64-bit hash of the line with its spaces collapsed (the
  // record holds no text of its own, and stays small next to the app's cache).
  const groupingLineHash = (line) => {
    const sig = groupingLineSig(line);
    return sig ? groupingHash64(sig) : '';
  };

  // A tap notes what its draft says (its first line, the ideas' first lines and its Context line, as line hashes), so
  // the send that carries it, now or after a reload, can be told apart from any other new session.
  function noteGroupingPendingFill(key, prompt, items, provider) {
    const lines = String(prompt || '').split('\n');
    const head = groupingLineHash(lines[0]);
    if (!key || !head) return;
    const ideaHeads = (Array.isArray(items) ? items : [])
      .map((it) => groupingLineHash(`${it.name}: ${String(it.text || '').split('\n')[0]}`))
      .filter(Boolean);
    const ctx = groupingLineHash(lines.filter((ln) => ln.startsWith('Context: [')).pop() || '');
    const next = readGroupingPending().filter((p) => p.key !== key);
    next.push({ key, head, ideaHeads, ctx, provider, at: Date.now() });
    try {
      localStorage.setItem(GROUPING_PENDING_KEY, JSON.stringify(next.slice(-GROUPING_PENDING_MAX)));
    } catch {}
  }

  // A new session is being sent with this text: the grouping fills it carries (a line equal to a fill's first line)
  // are held against the draft until its real id arrives. Two fills can share a first line (two replies with the
  // same title, label and note): the one whose Context line and ideas are all in the text wins, else the one tapped
  // last.
  function noteGroupingSessionSend(sentText, draftId, provider) {
    const did = String(draftId || '');
    if (!did.startsWith('draft-new-')) return [];
    const lines = new Set(String(sentText || '').split('\n').map(groupingLineHash).filter(Boolean));
    const hits = readGroupingPending().filter((p) => lines.has(p.head));
    if (!hits.length) return [];
    const byHead = new Map();
    for (const p of hits) {
      if (!byHead.has(p.head)) byHead.set(p.head, []);
      byHead.get(p.head).push(p);
    }
    const score = (p) =>
      (p.ctx && lines.has(p.ctx) ? 2 : 0) +
      (Array.isArray(p.ideaHeads) && p.ideaHeads.length && p.ideaHeads.every((h) => lines.has(h)) ? 1 : 0);
    const chosen = [];
    for (const list of byHead.values()) {
      const full = list.filter((p) => score(p) === 3);
      if (full.length) {
        chosen.push(...full);
        continue;
      }
      chosen.push(
        list.reduce((best, p) =>
          score(p) > score(best) || (score(p) === score(best) && Number(p.at || 0) > Number(best.at || 0)) ? p : best
        )
      );
    }
    // The provider the send went to, not the one the tap suggested (the owner may switch before sending).
    const sentProv = GROUPING_PROVIDERS.has(provider) ? provider : '';
    const picked = Array.from(new Map(chosen.map((p) => [p.key, p])).values()).map((p) => ({
      key: p.key,
      provider: sentProv || (GROUPING_PROVIDERS.has(p.provider) ? p.provider : '')
    }));
    const held = loadGroupingHeld();
    held.delete(did);
    held.set(did, { draftId: did, cmdId: '', mode: '', keys: picked, at: Date.now(), dispatchedAt: 0 });
    saveGroupingHeld();
    return picked.map((p) => p.key);
  }

  // The send went out: its command id and how (`cloud` = queued for a PC to pick up), so a queued send can still be
  // resolved from its result after this page stops waiting.
  function noteGroupingSendDispatched(draftId, cmdId, mode) {
    const held = loadGroupingHeld();
    const h = held.get(String(draftId || ''));
    if (!h) return;
    h.cmdId = String(cmdId || '').slice(0, 120);
    h.mode = String(mode || '').slice(0, 20);
    h.dispatchedAt = Date.now();
    saveGroupingHeld();
  }

  // An offline send left the outbox (transport.js flushOutbox, same command id): queued again (still offline) changes
  // nothing; a refusal drops the hold; otherwise the hold takes the new route, and an answer naming the session
  // records the start.
  function noteGroupingSendFlushed(draftId, res, provider) {
    const did = String(draftId || '');
    const h = loadGroupingHeld().get(did);
    if (!h || !res || res.mode === 'queued') return;
    if (res.ok === false || res.out?.ok === false || res.out?.started === false) {
      forgetGroupingDraftStart(did);
      return;
    }
    noteGroupingSendDispatched(did, res.id || h.cmdId, res.mode || 'cloud');
    const rid = String(S.cleanTargetThreadId?.(res.out?.id || res.out?.result?.id || res.out?.result?.sessionId || '') || '');
    if (rid) noteGroupingDraftBound(did, rid, provider, { certain: true });
    else refreshGroupingBars();
  }

  // The send failed, the run failed before it had an id, or the owner stopped it: nothing was started.
  function forgetGroupingDraftStart(draftId) {
    const held = loadGroupingHeld();
    const h = held.get(String(draftId || ''));
    if (held.delete(String(draftId || ''))) {
      saveGroupingHeld();
      refreshGroupingBars();
      noteTierYesStartsChanged((h?.keys || []).map((k) => k.key));
    }
  }

  // Starts against a real session id: recorded here, then sent to the store.
  function recordGroupingStarts(keys, realId, provider) {
    const rid = String(realId || '').trim();
    if (!GROUPING_START_THREAD_RE.test(rid) || !Array.isArray(keys) || !keys.length) return false;
    const map = loadGroupingStarts();
    const at = Date.now();
    let toSync = 0;
    for (const s of keys) {
      const prov = GROUPING_PROVIDERS.has(provider) ? provider : s.provider || '';
      const entry = { threadId: rid, provider: prov, at };
      if (GROUPING_START_KEY_RE.test(s.key)) {
        entry.unsent = true;
        toSync += 1;
      }
      map.set(s.key, entry);
    }
    saveGroupingStarts();
    refreshGroupingBars();
    noteTierYesStartsChanged(keys.map((s) => s.key));
    if (toSync) syncGroupingStarts(true);
    return true;
  }

  // The draft got its real session id (sidebar.js bindDraftThreadToRealSession). Only a certain id records the start
  // (the send's answer, the command's queue result, a stream naming the draft); a guessed one leaves the send held,
  // to be resolved from its command's result if it was queued, else dropped.
  function noteGroupingDraftBound(draftId, realId, provider, opts = {}) {
    const did = String(draftId || '');
    const held = loadGroupingHeld();
    const h = did ? held.get(did) : null;
    if (!h) return false;
    if (!opts.certain) {
      refreshGroupingBars();
      return false;
    }
    held.delete(did);
    saveGroupingHeld();
    const recorded = recordGroupingStarts(h.keys, realId, provider);
    if (!recorded) refreshGroupingBars();
    return recorded;
  }

  // A cloud queue arrived (get_theo): a held send whose command has a result is settled. A result naming the new
  // session records the start; a failure or refusal drops the hold. A success that names no session (the queued copy
  // of a command a PC already ran directly, on an older host; a slow engine start) keeps the hold: a stream naming
  // the draft may still resolve it, and it reads "sent" until it runs out.
  function resolveGroupingHeldStarts(queue) {
    const results = queue && typeof queue === 'object' && queue.results && typeof queue.results === 'object' ? queue.results : null;
    const held = loadGroupingHeld();
    let changed = pruneGroupingHeld();
    if (results) {
      for (const [did, h] of Array.from(held)) {
        if (!h.cmdId || !Object.prototype.hasOwnProperty.call(results, h.cmdId)) continue;
        const r = results[h.cmdId] && typeof results[h.cmdId] === 'object' ? results[h.cmdId] : {};
        // A host that stopped waiting ("timed out") does not know the outcome: the run may still start the session.
        const timedOut = /timed out/i.test(String(r.error || r.result?.error || ''));
        const failed =
          !timedOut && (r.ok === false || r.result?.ok === false || r.result?.started === false || r.status === 'error');
        // Each place a result may name the session, cleaned on its own (a command id there is not a session).
        const rid = failed
          ? ''
          : [r.id, r.result?.id, r.result?.sessionId, r.result?.opened?.id]
              .map((c) => String(S.cleanTargetThreadId?.(c || '') || ''))
              .find(Boolean) || '';
        if (!failed && !rid) continue;
        held.delete(did);
        changed = true;
        if (rid) recordGroupingStarts(h.keys, rid, h.keys[0]?.provider || '');
        else noteTierYesStartsChanged(h.keys.map((k) => k.key));
      }
    }
    if (changed) {
      saveGroupingHeld();
      refreshGroupingBars();
    }
    return changed;
  }

  // Starts from the store (a `get_docs` / patch answer, or the `get_theo` sync): the newest start of each key wins,
  // a tie going to the larger session id, as in the store.
  function ingestGroupingStartsDoc(doc) {
    const items =
      doc && typeof doc === 'object' && doc.items && typeof doc.items === 'object' && !Array.isArray(doc.items)
        ? doc.items
        : null;
    if (!items) return false;
    const map = loadGroupingStarts();
    let changed = false;
    const newKeys = [];
    for (const [k, raw] of Object.entries(items)) {
      if (!GROUPING_START_KEY_RE.test(k)) continue;
      const e = cleanGroupingStart(raw);
      if (!e) continue;
      const cur = map.get(k);
      if (!cur || e.at > cur.at || (e.at === cur.at && e.threadId > cur.threadId)) {
        map.set(k, e);
        changed = true;
        newKeys.push(k);
      } else if (cur.unsent && cur.threadId === e.threadId && cur.at === e.at) {
        delete cur.unsent;
        changed = true;
      }
    }
    if (changed) {
      saveGroupingStarts();
      refreshGroupingBars();
      noteTierYesStartsChanged(newKeys);
    }
    return changed;
  }

  // Sends the starts the store does not have yet and reads back the merged doc; with none to send, reads it (at most
  // every 45 s, while a grouping bar is on screen). Never from an automated browser unless a check allows it.
  function syncGroupingStarts(force = false) {
    if (typeof S.callGroupingStartsStore !== 'function') return;
    if (groupingStartsInFlight) {
      if (force) groupingStartsSyncAgain = true;
      return;
    }
    if (!force && Date.now() - groupingStartsSyncAt < GROUPING_STARTS_REFRESH_MS) return;
    groupingStartsSyncAt = Date.now();
    const map = loadGroupingStarts();
    const out = {};
    for (const [k, e] of map) {
      if (!e.unsent) continue;
      out[k] = { threadId: e.threadId, ...(e.provider ? { provider: e.provider } : {}), at: e.at };
      if (Object.keys(out).length >= GROUPING_STARTS_PER_SYNC) break;
    }
    const sending = Object.keys(out).length ? out : null;
    groupingStartsInFlight = true;
    Promise.resolve()
      .then(() => S.callGroupingStartsStore(sending))
      .then((res) => {
        if (!res) return;
        const settle = (k, sent) => {
          const e = map.get(k);
          if (e && e.unsent && e.threadId === sent.threadId && e.at === sent.at) delete e.unsent;
        };
        // Settled only when the store answers with the merged doc (a store that does not know the doc yet would have
        // replaced it whole), or refuses the shape for good (a 400 is never retried in a loop).
        if (sending && ((res.ok && res.doc) || res.status === 400)) {
          for (const [k, sent] of Object.entries(sending)) settle(k, sent);
          saveGroupingStarts();
        }
        if (res.ok && res.doc) ingestGroupingStartsDoc(res.doc);
      })
      .catch(() => {})
      .finally(() => {
        groupingStartsInFlight = false;
        if (groupingStartsSyncAgain) {
          groupingStartsSyncAgain = false;
          syncGroupingStarts(true);
        }
      });
  }

  // What these ideas started, or null: { state: 'started', threadId, provider } for a session that still exists, or
  // { state: 'sent' } for a send queued in the cloud whose session is not known yet (nothing to open). A draft waiting
  // for its id on this page counts as started (it opens the draft); a recorded start counts while its session row is
  // listed (archived too), within its grace time, or before any row has loaded. The newer of a held send and a
  // recorded start wins.
  function groupingStartFor(startKey) {
    if (!startKey) return null;
    let heldHit = null;
    for (const h of loadGroupingHeld().values()) {
      const k = h.keys.find((x) => x.key === startKey);
      if (k && groupingHeldState(h) && (!heldHit || h.at > heldHit.h.at)) heldHit = { h, provider: k.provider };
    }
    const e = loadGroupingStarts().get(startKey) || null;
    if (heldHit && (!e || heldHit.h.at > e.at)) {
      return groupingHeldState(heldHit.h) === 'live'
        ? { state: 'started', threadId: S.realIdBoundFromDraft?.(heldHit.h.draftId) || heldHit.h.draftId, provider: heldHit.provider || '' }
        : { state: 'sent' };
    }
    if (!e) return null;
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const row = rows.find((r) => r && r.id === e.threadId) || null;
    if (row || rows.length === 0 || Date.now() - e.at < GROUPING_START_GRACE_MS) {
      const rowProv = row ? (S.providerOfFeature(row.provider, 'provider_ui_label')) : '';
      return { state: 'started', threadId: e.threadId, provider: rowProv || e.provider || '' };
    }
    return null;
  }

  // "Yes sent" on the release tiers card (js/views.js, owner 2026-12-12 "#2"): a tier's Say yes request is a start like
  // a grouping button's. The tap notes the request's first line (noteGroupingPendingFill, no ideas); the new-session
  // send that carries it binds it to its real session the same certain way; THEO Store `grouping_starts` carries it to
  // every device. Keyed `isabi-tier-yes:<tier>|<hash of the setting that yes writes>`. A recorded yes counts for 3 days,
  // so a session that stopped short never holds the tier's Say yes for good.
  const TIER_YES_START_PREFIX = 'isabi-tier-yes:';
  const TIER_YES_START_MAX_MS = 3 * 86400000;
  let tierYesRenderTimer = null;

  function tierYesStartKey(tierKey, setting) {
    const k = String(tierKey || '');
    if (!/^[a-z][a-z0-9_-]{0,23}$/.test(k)) return '';
    return `${TIER_YES_START_PREFIX}${k}|${groupingHash64(`isabi-tier-yes-v1\u0001${k}\u0001${String(setting || '')}`)}`;
  }

  function noteTierYesPending(startKey, text) {
    const k = String(startKey || '');
    if (!k.startsWith(TIER_YES_START_PREFIX) || !GROUPING_START_KEY_RE.test(k)) return false;
    noteGroupingPendingFill(k, text, [], '');
    return true;
  }

  // What a tier's yes started (groupingStartFor), or null once its recorded session is past 3 days.
  function tierYesStartFor(startKey) {
    const k = String(startKey || '');
    if (!k.startsWith(TIER_YES_START_PREFIX)) return null;
    const s = groupingStartFor(k);
    if (!s || s.state !== 'started') return s;
    const e = loadGroupingStarts().get(k);
    if (e && e.threadId === s.threadId && Date.now() - e.at > TIER_YES_START_MAX_MS) return null;
    return s;
  }

  // A yes recorded, learned from the store or dropped redraws the tiers card and popover (once per turn).
  function noteTierYesStartsChanged(keys) {
    if (tierYesRenderTimer || !(Array.isArray(keys) ? keys : []).some((k) => String(k || '').startsWith(TIER_YES_START_PREFIX))) return;
    tierYesRenderTimer = setTimeout(() => {
      tierYesRenderTimer = null;
      S.renderAll?.();
    }, 0);
  }

  // Grouping bars on screen follow a start the moment it is known, patched in place (a press on the button waits).
  function refreshGroupingBars() {
    const streams = [S.$?.('chat-stream'), isSplitViewLayoutActive() ? S.$?.('chat-split-stream') : null].filter(Boolean);
    for (const stream of streams) {
      const side = paneSideForTarget(stream);
      const paneMap = getSplitPaneState(side).groupingStarts;
      for (const btn of Array.from(stream.querySelectorAll('.turn-grouping-btn[data-grouping-key]'))) {
        const key = btn.getAttribute('data-grouping-key') || '';
        const entry = paneMap.get(key) || groupingStartByKey.get(key);
        if (!entry) continue;
        const html = renderGroupingButtonHtml(key, entry);
        const apply = () => {
          if (btn.isConnected) S.domPatch?.setOuterHtml(btn, html);
        };
        if (S.domPatch?.runWhenPointerFree) S.domPatch.runWhenPointerFree(btn, `grouping:${key}`, apply);
        else apply();
      }
    }
  }

  if (typeof window !== 'undefined' && !window.__theoGroupingStartsStorageHook) {
    window.__theoGroupingStartsStorageHook = true;
    // Another tab of this app recorded or learned a start.
    window.addEventListener('storage', (ev) => {
      if (ev.key === GROUPING_STARTS_KEY) groupingStarts = null;
      else if (ev.key === GROUPING_HELD_KEY) groupingHeld = null;
      else return;
      refreshGroupingBars();
    });
  }

  const GROUPING_PLUS_SVG =
    '<svg class="turn-grouping-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>';

  const GROUPING_CHECK_SVG =
    '<svg class="turn-grouping-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>';

  const GROUPING_SENT_SVG =
    '<svg class="turn-grouping-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5"/><path d="M8 5v3.2l2 1.3"/></svg>';

  // The model a grouping button shows and starts: a retired Argon / 3.8 Flash the catalog no longer lists is Carbon at
  // that tier (isRetiredUnlistedAgyPick); the parsed line itself keeps what the reply named.
  function groupingModelShown(sessModel) {
    if (!sessModel || typeof sessModel !== 'object' || !isRetiredUnlistedAgyPick(sessModel.modelId)) return sessModel;
    const effWord = PHASE_PLAN_EFFORT_WORD[sessModel.effort] || 'High';
    return {
      ...sessModel,
      family: 'carbon',
      modelId: 'gemini-4-carbon',
      customModel: 'Gemini 4 Carbon',
      shortLabel: 'Carbon',
      label: `Carbon ${effWord}`
    };
  }

  function resolveGroupingModelTarget(sessModel) {
    if (!sessModel || typeof sessModel !== 'object') return null;
    const prov = S.liveProviderOf(sessModel.provider);
    const catalog = typeof S.getEffectiveModelCatalog === 'function' ? S.getEffectiveModelCatalog(prov) : [];
    const usable = (Array.isArray(catalog) ? catalog : []).filter((m) => m && !m.isOrchestrator && !m.isNeon);
    let hit = usable.find((m) => m.id === sessModel.modelId) || null;
    if (!hit) {
      const fam = String(sessModel.family || '').toLowerCase();
      const matchRe =
        fam === 'carbon'
          ? /carbon/i
          : fam === 'argon'
            ? /argon/i
            : fam === 'hydrogen'
              ? /hydrogen/i
              : fam === 'flash'
                ? /3\.8|flash/i
                : fam === 'opus-5-5'
                  ? /opus[-.\s]*5[-.\s]*5/i
                  : fam === 'opus-4-7'
                    ? /opus[-.\s]*4[-.\s]*7/i
                    : fam === 'fable-5-2'
                      ? /fable/i
                      : fam === 'sonnet-5-5'
                        ? /sonnet[-.\s]*5[-.\s]*5/i
                        : fam === 'sonnet-4-6'
                          ? /sonnet[-.\s]*4[-.\s]*6/i
                          : null;
      if (matchRe) {
        hit = usable.find((m) => matchRe.test(`${m.id || ''} ${m.label || ''} ${m.shortLabel || ''}`)) || null;
      }
      if (!hit && (fam === 'opus-5-5' || fam === 'opus-4-7')) {
        hit = usable.find((m) => /opus/i.test(`${m.id || ''} ${m.label || ''}`)) || null;
      } else if (!hit && (fam === 'sonnet-5-5' || fam === 'sonnet-4-6')) {
        hit = usable.find((m) => /sonnet/i.test(`${m.id || ''} ${m.label || ''}`)) || null;
      }
    }
    const scoped =
      hit ||
      (typeof S.resolveScopedModelEntry === 'function'
        ? S.resolveScopedModelEntry(prov, sessModel.modelId, usable)
        : null);
    return {
      provider: prov,
      modelId: scoped?.id || sessModel.modelId,
      customModel: scoped ? '' : String(sessModel.customModel || '').trim(),
      effort: sessModel.effort,
      label: sessModel.label
    };
  }

  // One button: "New session" for ideas not started yet; "Session A · started" for ideas a sent draft started, which
  // opens that session through the app's own session opener (data-ide-open-session) instead of a second draft; and
  // "Session A · sent" for a send queued in the cloud whose session is not known yet (it does nothing when tapped).
  function renderGroupingButtonHtml(key, entry) {
    const sess = entry.session;
    const names = sess.items.map((it) => it.name);
    const refs = names.join(' + ');
    const started = groupingStartFor(entry.startKey);
    if (started && started.state === 'sent') {
      const lbl = sess.explicit ? `Session ${sess.label} · sent` : `${refs} · sent`;
      const aria = `${groupingJoinNames(names)} sent; waiting for a PC to start the session`;
      return `<button type="button" class="turn-grouping-btn is-started is-sent" data-grouping-key="${S.esc(key)}" data-grouping-state="sent" aria-disabled="true" data-micro-tip="Sent: waits for a PC to start it" aria-label="${S.esc(aria)}">${GROUPING_SENT_SVG}<span class="turn-grouping-lbl">${S.esc(lbl)}</span></button>`;
    }
    if (started) {
      const lbl = sess.explicit ? `Session ${sess.label} · started` : `${refs} · started`;
      const aria = `Open the session already started for ${groupingJoinNames(names)}`;
      return `<button type="button" class="turn-grouping-btn is-started" data-grouping-key="${S.esc(key)}" data-grouping-state="started" data-ide-open-session="${S.esc(started.threadId)}" data-session-prov="${S.esc(started.provider)}" data-micro-tip="Already started: open that session" aria-label="${S.esc(aria)}">${GROUPING_CHECK_SVG}<span class="turn-grouping-lbl">${S.esc(lbl)}</span></button>`;
    }
    const lbl = sess.explicit ? `Session ${sess.label} · ${refs}` : refs;
    const shownModel = groupingModelShown(sess.model);
    const modBadge = shownModel?.shortLabel || '';
    const modHtml = modBadge ? ` <span class="turn-grouping-model" aria-hidden="true">${S.esc(modBadge)}</span>` : '';
    const modClause = shownModel?.label ? ` on ${shownModel.label}` : '';
    const tip = shownModel?.label
      ? `New linked session on ${shownModel.label} with this text typed in`
      : 'New linked session with this text typed in';
    const aria = `Open a new linked session${modClause} to ${sess.items.every((it) => it.kind === 'unit') ? 'run' : 'build'} ${groupingJoinNames(names)}, with the text typed in`;
    return `<button type="button" class="turn-grouping-btn" data-grouping-key="${S.esc(key)}" data-grouping-state="new" data-grouping-start="${S.esc(key)}" data-micro-tip="${S.esc(tip)}" aria-label="${S.esc(aria)}">${GROUPING_PLUS_SVG}<span class="turn-grouping-lbl">${S.esc(lbl)}</span>${modHtml}</button>`;
  }

  // The row of buttons under a finished reply that ends with a grouping line, or ''.
  function renderGroupingBarHtml(text, turnKey, sourceId, provider, targetMap = groupingStartByKey) {
    const sid = String(sourceId || '').trim();
    if (!sid || sid === '__new__' || sid === '__home__' || sid.startsWith('draft-new-')) return '';
    const parsed = parseRecommendedGrouping(text);
    if (!parsed) return '';
    const mapToWrite = targetMap || groupingStartByKey;
    const btns = parsed.sessions.map((sess) => {
      const key = `${turnKey}|${sess.label}`;
      const entry = { sourceId: sid, provider, session: sess, startKey: groupingSessionStartKey(sid, sess) };
      mapToWrite.set(key, entry);
      if (mapToWrite !== groupingStartByKey) groupingStartByKey.set(key, entry);
      return renderGroupingButtonHtml(key, entry);
    });
    // Starts made on another device show up here within the refresh time (never during the render itself); sends that
    // can no longer resolve are let go.
    setTimeout(() => {
      if (pruneGroupingHeld()) refreshGroupingBars();
      syncGroupingStarts(false);
    }, 0);
    return `<div class="turn-grouping-bar" data-grouping-turn="${S.esc(turnKey)}"><span class="turn-grouping-kicker">New session</span>${btns.join('')}</div>`;
  }

  // Returns 'started' when the ideas turned out to be started already (the bar is redrawn; the caller opens that
  // session with a fresh click), true when a new draft was filled, false otherwise.
  function startGroupingSession(key, paneSide = 'left') {
    const paneMap = getSplitPaneState(paneSide).groupingStarts;
    const entry = paneMap.get(String(key || '')) || groupingStartByKey.get(String(key || ''));
    if (!entry || S.isPinLocked?.() || typeof S.enterNewSessionMode !== 'function') return false;
    // Ideas this page already knows were started (or sent) never get a second draft: the bar may not have been
    // redrawn since the start was learned.
    if (groupingStartFor(entry.startKey)) {
      refreshGroupingBars();
      return 'started';
    }
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const srcRow = rows.find((r) => r && r.id === entry.sourceId) || null;
    const title = srcRow?.title || S.threadsCache?.[entry.sourceId]?.title || 'Session';
    // Linked to the family the reply belongs to; the group follows that family (enterNewSessionMode).
    const rootId = S.getEffectiveParentIdOrSelf?.(entry.sourceId, rows) || entry.sourceId;
    const rootRow = rows.find((r) => r && r.id === rootId) || srcRow;
    // The new session's name quotes the family root's short title, never the source's whole one (sidebar.js
    // familyShortTitle); the Context line keeps the source's own words without its links, and still points at it.
    const shortTitle = typeof S.familyShortTitle === 'function' ? S.familyShortTitle : null;
    const familyTitle = shortTitle ? shortTitle(rootRow?.title || title) : '';
    const sourceTitle = (shortTitle ? shortTitle(title, { peel: false, max: 120 }) : '') || title;
    const prompt = buildGroupingPrompt({ ...entry.session, sourceTitle, sourceId: entry.sourceId, familyTitle });
    const srcProv = S.sessionProviderOf(srcRow?.provider || entry.provider);
    let targetModel = entry.session.model ? resolveGroupingModelTarget(groupingModelShown(entry.session.model)) : null;
    if (
      targetModel &&
      typeof S.hasSignedInProviderRemote === 'function' &&
      !S.hasSignedInProviderRemote(targetModel.provider) &&
      S.hasSignedInProviderRemote(srcProv)
    ) {
      const needName = /*parity:provider_ui_label*/ targetModel.provider === 'claude' ? 'Claude Code' : targetModel.provider === 'codex' ? 'Codex' : 'Antigravity';
      const srcName = /*parity:provider_ui_label*/ srcProv === 'claude' ? 'Claude Code' : srcProv === 'codex' ? 'Codex' : 'Antigravity';
      S.showToast?.(`${targetModel.label} needs a signed-in ${needName} account; opened on ${srcName}`);
      targetModel = null;
    }
    const prov = targetModel ? targetModel.provider : srcProv;
    const route = groupingRouteForRow(srcRow);
    // A provider that cannot start a session now (Codex with no PC for it) is refused here, before the kept
    // new-session draft loses the model picked for it.
    if (!S.LIVE_PROVIDERS.includes(prov) && S.canStartProviderSession && !S.canStartProviderSession(prov)) {
      S.showToast?.(S.codexStartBlockedNote?.() || 'No PC can start that session right now.');
      return false;
    }
    clearSavedNewDraftModelOverride();
    S.enterNewSessionMode(prov, { parentId: rootId, repoPrefix: route.repo });
    // The view did not open (a Codex session with no PC to start it now: said in a toast): nothing is filled in,
    // or the ideas would land in the open session's own reply box and go to it.
    if (!S.isNewSessionMode?.() || S.newSessionProviderOfMode(S.prefs.composerMode) !== prov) return false;
    if (targetModel && typeof S.setSessionModelConfig === 'function') {
      S.setSessionModelConfig({
        provider: prov,
        modelId: targetModel.modelId,
        customModel: targetModel.customModel || '',
        effort: targetModel.effort,
        persistProviderDefault: false
      });
    }
    const inp = S.$('composer-input');
    if (!inp) return false;
    // The new-session box may hold a draft. One a grouping button filled (and still exactly as filled, with no files
    // added) is replaced: a second tap means the owner chose another session. Anything else is kept, and the ideas go
    // below it.
    const cur = String(inp.value || '').trim();
    if (cur && !composerAttachments.length && readGroupingFills().includes(hashSuggestText(cur))) inp.value = '';
    const filled = insertComposerPrefill(prompt);
    noteGroupingFill(prompt);
    // Remembered so the send that carries this text (and only that send) records the start.
    noteGroupingPendingFill(entry.startKey, prompt, entry.session.items, prov);
    filled?.dispatchEvent(new Event('input', { bubbles: true }));
    // Saved under the new-session key at once, so an app switch right after the tap keeps the draft.
    flushComposerDraftSave();
    S.renderIdeSidebar?.();
    S.renderSessionsView?.();
    return true;
  }

  // Phase handoff (v156). A linked phase session cannot open the conversation:// link its draft carries (no host
  // expands it, and Claude Code cannot follow it), so "+ Phase N" also writes into the draft, as plain text, the
  // plan's own words for that phase and what was left open. Both come from thread text this page loads anyway (the
  // last 80 turns of the plan's session and of the source session) by fixed line rules, with no model call (Hard
  // Rule 15). The host still owns plan detection (v152): the phone only looks up the text of a unit row.phasePlan
  // names, and when the plan message is out of reach the draft keeps its title line alone.
  // The source of open items is the linked session the button was pressed in; pressed in the plan's own session or
  // in a fresh draft, it is the family member (plan session included) worked in last, since a phase usually ran in
  // a linked session. Its final reply gives marked items only: unticked boxes, "Open:" / "Blocked:" / "Not
  // verified:" / "Failed:" style leads, the items under such a heading, and ❌ / ⚠️ lines.
  // Ideas never travel (Hard Rule 18: an idea the owner has not approved must not reach a build prompt): nothing
  // under a suggestions, ideas or follow-ups title at any depth, and no item or plan line that itself proposes
  // something. The draft is never sent by itself, each block names where it came from, and the fill lands only in
  // the draft it was started for, above THEO's own Context line, with the owner's text kept.
  const PHASE_HANDOFF_FETCH_MS = 4000;
  const PHASE_HANDOFF_SCAN_MESSAGES = 120;
  const PHASE_HANDOFF_TEXT_MAX = 60000;
  const PHASE_HANDOFF_LINE_MAX = 1200;
  const PHASE_HANDOFF_EXCERPT_MAX_LINES = 24;
  const PHASE_HANDOFF_EXCERPT_MAX_CHARS = 1400;
  const PHASE_HANDOFF_OPEN_MAX = 8;
  const PHASE_HANDOFF_ITEM_MAX = 280;
  const PH_UNIT_LABEL_RE = /^(phase|wave|stage|milestone|sprint)\s+/i;
  // The host's unit ids ("2", "2a", "4.5", capital "A".."H"); a lowercase letter alone is prose ("phase a").
  const PH_UNIT_ID_RE = /^(\d{1,2}(?:\.\d{1,2})?[a-zA-Z]?|[A-H])(?![A-Za-z0-9]|\.\w)/;
  const PH_BOLD_PROSE_RE =
    /^\s*(?:is|was|are|were|has|have|had|will|would|shipped|done|now|next|starts?|started|landed|went|goes|complete[ds]?|finished|ready|needs?|can|should|must|and|or|of|in|to|for|first|then)\b/i;
  const PH_LEAD_EMOJI_RE = /^[✅✔☑⏳\u{1F7E2}\u{1F7E1}\u{1F534}○●☐⬜]️?\s*/u;
  const PH_STATUS_ONLY_RE =
    /^(?:status\s*[:=]\s*)?(?:done|ready|pending|in progress|not started|next|up next|planned|queued|tbd|shipped|complete|completed|skipped|deferred|parked|open|todo|to do|v\d{1,4}(?:\.\d{1,4}){0,3})[.!]?$/i;
  // "Up next: Phase 2." after the last unit speaks about the plan, not about that unit.
  const PH_NEXT_HINT_LINE_RE = /^(?:up next|next up|coming up|next)\s?[:\-–—]/i;
  const PH_TITLE_CUT_RE = /\s[–—]\s|\s-\s|:\s|\s·\s|\s\|\s/;
  const PH_LIST_LEAD_RE = /^(?:[-*+•]|\d{1,2}[.)]) /;
  const PH_OPEN_WORDS =
    'open questions?|open items?|open issues?|open points?|open risks?|open|still open|unresolved|outstanding|blocked|blockers?|not done|not yet verified|not verified|unverified|pending|to ?do|left to do|remaining|failed|failures?|skipped|known issues?|known gaps?|known limitations?|caveats?|needs? (?:the )?owner|owner actions?|actions? needed|needs you';
  // Whitespace runs are collapsed to one space before these run, so no two optional spaces can trade characters.
  const PH_OPEN_LEAD_RE = new RegExp(
    `^(?:\\*\\*|__)?(${PH_OPEN_WORDS})(?:\\*\\*|__)? ?[:\\u2013\\u2014](?:\\*\\*|__)? ?(\\S.*)$`,
    'i'
  );
  // A title is an open section only when it is nothing but such words ("Still open", "Open questions for you",
  // "Failed checks"): "Open in Safari" or "Pending deploy steps" is a how-to, not a list of what is left.
  const PH_OPEN_SECTION_RE = new RegExp(
    `^(?:${PH_OPEN_WORDS}|open (?:work|tasks?))(?: (?:items?|questions?|issues?|points?|risks?|work|tasks?|checks?|gates?|steps?|actions?))?(?: for [A-Za-z ]{1,24})?(?: ?\\([^()]{0,60}\\))?$`,
    'i'
  );
  // "could" only as "could do" / "could add": "What I could not verify" is a list of what is left, not of ideas.
  // A list of options is a choice put to the owner, not an idea to build, and is not marked open anyway.
  const PH_SKIP_SECTION_RE =
    /\b(?:suggest\w*|ideas?|improvements?|propos\w*|recommend\w*|lateral|next steps?|backlog|enhancements?|optional|nice[- ]to[- ]have|future|later|parked|follow[- ]?ups?|stretch|could (?:also )?(?:do|add)|consider\w*)\b/i;
  // An item or plan line that itself proposes something is dropped wherever it stands. "Performance improvements"
  // as a phase's subject, or a backlog merely named, is plan text.
  const PH_IDEA_ITEM_RE =
    /\b(?:suggest\w*|ideas?|suggested improvements?|improvement ideas?|propos\w*|recommend\w*|lateral|(?:added|logged|parked) (?:to|in) (?:the )?backlog|backlog ideas?|enhancements?|nice[- ]to[- ]have|stretch goals?|not built|could (?:also )?add|consider adding|follow[- ]?up ideas?)\b|\boptional ?:/i;
  // A title that reports what was not checked ("What I could not verify", "Not tested on a phone").
  const PH_OPEN_TITLE_EXTRA_RE =
    /\b(?:could not|couldn['’]t|did not|didn['’]t|was unable to|wasn['’]t able to|unable to) (?:verify|check|test|run|confirm|reproduce)\b|\bnot (?:yet )?(?:verified|tested)\b/i;
  const PH_PLAN_WORD_RE = /\b(?:phases?|waves?|stages?|milestones?|sprints?)\b/i;
  const PH_NONE_VALUE_RE = /^(?:0|none|nothing|n\/a|no|zero|nil)\b/i;

  function phaseHandoffIndentOf(line) {
    const m = String(line || '').match(/^[ \t]*/);
    return m ? m[0].replace(/\t/g, '    ').length : 0;
  }

  function phaseHandoffCanonId(raw) {
    const s = String(raw || '').trim();
    return /^[A-H]$/.test(s) ? s : s.toLowerCase();
  }

  function phaseHandoffPlain(s) {
    return String(s || '')
      .replace(/^(?:[-*+•]|\d{1,2}[.)])\s+/, '')
      .replace(/[*_`]+/g, '')
      .trim();
  }

  // A line that opens a section: a heading (level 1 to 6), or a bold line on its own ("**Open items:**") or a short
  // line ending in a colon ("Suggested improvements (Hard Rule 18):", "💡 Ideas, not built:"), both level 7.
  // `t` has its whitespace runs collapsed and is trimmed.
  function phaseHandoffSectionTitle(t) {
    let m = t.match(/^(#{1,6}) (.*)$/);
    if (m) return { title: m[2], level: m[1].length };
    if (t.length > 120 || PH_LIST_LEAD_RE.test(t)) return null;
    m = t.match(/^(?:\*\*|__)([^*_]{2,80})(?:\*\*|__):?$/);
    if (m) return { title: m[1], level: 7 };
    if (t.endsWith(':')) return { title: t.slice(0, -1), level: 7 };
    return null;
  }

  // A line that proposes something ("I suggest...", "Optional: ..."), or one led by a suggestions word ("Later: lag
  // chart", "Future: weekly rotation", "Stretch: ...").
  function phaseHandoffIsIdeaLine(s) {
    const t = String(s || '');
    if (PH_IDEA_ITEM_RE.test(t)) return true;
    const lead = t.match(/^([^:]{1,40}):/);
    return Boolean(lead && PH_SKIP_SECTION_RE.test(lead[1]));
  }

  function phaseHandoffTitleKind(title) {
    const h = String(title || '')
      .replace(/[*_`#]+/g, '')
      .replace(/^[^A-Za-z]+/, '')
      .replace(/:$/, '')
      .trim();
    if (PH_SKIP_SECTION_RE.test(h)) return 'skip';
    if (PH_PLAN_WORD_RE.test(h)) return 'none';
    return PH_OPEN_SECTION_RE.test(h) || PH_OPEN_TITLE_EXTRA_RE.test(h) ? 'open' : 'none';
  }

  // One line of a message read as a unit line of `labelLower` ("## Phase 2: Title", "- **Phase 2** Title",
  // "| Phase 2 | Title |"), as the host's parseStructuredLine reads it: a bare "Phase 2 is live" or a bold
  // "**Phase 2 is live.**" is prose. Every pattern is anchored, and lines over 600 characters are not read.
  function phaseHandoffUnitLead(rawLine, labelLower) {
    const line = String(rawLine || '');
    if (!line.trim() || line.length > 600) return null;
    const indent = phaseHandoffIndentOf(line);
    let s = line.trim();
    if (s.startsWith('|')) {
      if (/^\|?\s*:?-{2,}/.test(s)) return null;
      const cells = s.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
      const first = cells[0].replace(/^(?:\*\*|__)/, '').replace(PH_LEAD_EMOJI_RE, '');
      const lab = first.match(PH_UNIT_LABEL_RE);
      if (!lab || lab[1].toLowerCase() !== labelLower) return null;
      const im = first.slice(lab[0].length).match(PH_UNIT_ID_RE);
      if (!im) return null;
      const titleInFirst = phaseHandoffPlain(first.slice(lab[0].length + im[0].length)).replace(/^[\s:.)\]\-–—|]+/, '');
      return { id: phaseHandoffCanonId(im[1]), kind: 'table', level: 0, indent, rest: '', cells: cells.slice(titleInFirst ? 1 : 2) };
    }
    let kind = 'para';
    let level = 0;
    s = s.replace(/^>\s*/, '');
    const hm = s.match(/^(#{1,6})\s+/);
    if (hm) {
      kind = 'heading';
      level = hm[1].length;
      s = s.slice(hm[0].length);
    } else {
      const lm = s.match(/^(?:[-*+•]|\d{1,2}[.)])\s+/);
      if (lm) {
        kind = 'list';
        s = s.slice(lm[0].length);
      }
    }
    const cb = s.match(/^\[[ xX]\]\s+/);
    if (cb) s = s.slice(cb[0].length);
    s = s.replace(PH_LEAD_EMOJI_RE, '');
    const bm = s.match(/^(\*\*|__)\s*/);
    const openBold = bm ? bm[1] : '';
    if (bm) s = s.slice(bm[0].length);
    const lab = s.match(PH_UNIT_LABEL_RE);
    if (!lab || lab[1].toLowerCase() !== labelLower) return null;
    s = s.slice(lab[0].length);
    const im = s.match(PH_UNIT_ID_RE);
    if (!im) return null;
    const rest = s.slice(im[0].length);
    if (kind !== 'heading' && !cb) {
      const sepM = rest.match(/^ ?(\*\*|__)? ?([:.)\]\-–—|])?/);
      const closeBold = sepM ? sepM[1] : '';
      const sep = sepM ? sepM[2] : '';
      if (!sep && !(openBold && closeBold)) {
        if (!openBold) return null;
        const close = rest.indexOf(openBold);
        if (close <= 0 || close > 90 || PH_BOLD_PROSE_RE.test(rest.slice(0, close))) return null;
      }
    }
    return { id: phaseHandoffCanonId(im[1]), kind, level, indent, rest, cells: null };
  }

  // What a unit line says beyond its title: "- **Phase 2: Migration** - move the ledger tables" gives
  // "move the ledger tables"; a table row gives its other cells. A status, a version or an idea is not detail.
  function phaseHandoffLeadDetail(lead) {
    if (!lead) return '';
    let detail = '';
    if (lead.kind === 'table') {
      detail = (lead.cells || [])
        .map((c) => c.trim())
        .filter((c) => c && !PH_STATUS_ONLY_RE.test(phaseHandoffPlain(c)))
        .join(' · ');
    } else {
      const t = String(lead.rest || '')
        .replace(/\*\*|__/g, '')
        .replace(/^[\s:.)\]\-–—|]+/, '')
        .trim();
      const cut = t.search(PH_TITLE_CUT_RE);
      if (cut >= 3) detail = t.slice(cut).replace(/^[\s:.)\]\-–—|·]+/, '').trim();
    }
    if (!detail || PH_STATUS_ONLY_RE.test(phaseHandoffPlain(detail)) || PH_IDEA_ITEM_RE.test(detail)) return '';
    return detail;
  }

  // The words under one unit line `at`. The section runs to the next unit line, or: under a heading, to a heading of
  // the same or higher level; for a list item, to the next line indented no deeper; for a paragraph, to a blank
  // line. It stops at any title that opens suggestions or ideas, and drops any line that proposes something (with
  // the lines nested under it), code blocks, status-only lines and lines over 1,200 characters. At most 24 lines and
  // 1,400 characters.
  function phaseHandoffExcerptAt(lines, leads, at) {
    const lead = leads[at];
    const body = [];
    if (lead.kind !== 'table') {
      let blankRun = 0;
      let dropDeeperThan = -1;
      for (let i = at + 1; i < lines.length && body.length <= PHASE_HANDOFF_EXCERPT_MAX_LINES; i += 1) {
        const ln = lines[i];
        if (ln === null) continue;
        if (leads[i]) break;
        if (ln.length > PHASE_HANDOFF_LINE_MAX) continue;
        const t = ln.replace(/[ \t]+/g, ' ').trim();
        if (!t) {
          if (lead.kind === 'para') break;
          blankRun += 1;
          if (lead.kind === 'list' && blankRun >= 2) break;
          continue;
        }
        const indent = phaseHandoffIndentOf(ln);
        const hm = t.match(/^(#{1,6})\s/);
        if (hm && (lead.kind !== 'heading' || hm[1].length <= lead.level)) break;
        if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(t)) break;
        if (lead.kind === 'list' && indent <= lead.indent) break;
        const title = phaseHandoffSectionTitle(t);
        if (title && phaseHandoffTitleKind(title.title) === 'skip') break;
        if (dropDeeperThan >= 0) {
          if (indent > dropDeeperThan) continue;
          dropDeeperThan = -1;
        }
        const plainLine = phaseHandoffPlain(t);
        if (phaseHandoffIsIdeaLine(plainLine)) {
          dropDeeperThan = indent;
          continue;
        }
        if (PH_STATUS_ONLY_RE.test(plainLine) || PH_NEXT_HINT_LINE_RE.test(plainLine)) {
          blankRun = 0;
          continue;
        }
        if (blankRun && body.length) body.push('');
        blankRun = 0;
        body.push(ln.replace(/^\t+/, (m) => '    '.repeat(m.length)).trimEnd());
      }
    }
    const dedent = body.filter(Boolean).reduce((n, b) => Math.min(n, phaseHandoffIndentOf(b)), Infinity);
    const out = [];
    const detail = phaseHandoffLeadDetail(lead);
    if (detail) out.push(detail);
    let chars = detail.length;
    let truncated = body.length > PHASE_HANDOFF_EXCERPT_MAX_LINES;
    for (const b of body.slice(0, PHASE_HANDOFF_EXCERPT_MAX_LINES)) {
      const line = b && Number.isFinite(dedent) ? b.slice(dedent) : b;
      if (chars + line.length + 1 > PHASE_HANDOFF_EXCERPT_MAX_CHARS) {
        const room = PHASE_HANDOFF_EXCERPT_MAX_CHARS - chars - 2;
        if (room > 80) {
          const part = line.slice(0, room);
          const sp = part.lastIndexOf(' ');
          out.push(`${sp > 40 ? part.slice(0, sp) : part} …`);
        } else {
          truncated = true;
        }
        chars = PHASE_HANDOFF_EXCERPT_MAX_CHARS;
        break;
      }
      out.push(line);
      chars += line.length + 1;
    }
    while (out.length && !out[out.length - 1].trim()) out.pop();
    if (truncated && out.length && !out[out.length - 1].endsWith('…')) out.push('…');
    return out.join('\n').trim();
  }

  // The plan's own words for one unit, from one message that lays out a plan of that label (two or more unit lines,
  // the host's own test). Every line naming the unit is tried in order (an overview table before the detailed
  // sections gives nothing, so its section below is used).
  function extractPhasePlanExcerpt(rawText, label, unitId) {
    const labelLower = String(label || '').trim().toLowerCase();
    const want = phaseHandoffCanonId(unitId);
    if (!labelLower || !want) return '';
    const src = String(rawText || '').slice(0, PHASE_HANDOFF_TEXT_MAX).replace(/\r\n?/g, '\n');
    if (src.toLowerCase().indexOf(labelLower) < 0) return '';
    const lines = [];
    let inFence = false;
    for (const ln of src.split('\n')) {
      if (/^\s{0,3}(?:```|~~~)/.test(ln)) {
        inFence = !inFence;
        lines.push(null);
        continue;
      }
      lines.push(inFence ? null : ln);
    }
    const leads = lines.map((ln) => (ln === null ? null : phaseHandoffUnitLead(ln, labelLower)));
    const ids = new Set();
    for (const l of leads) if (l) ids.add(l.id);
    if (ids.size < 2 || !ids.has(want)) return '';
    for (let i = 0; i < leads.length; i += 1) {
      if (!leads[i] || leads[i].id !== want) continue;
      const ex = phaseHandoffExcerptAt(lines, leads, i);
      if (ex) return ex;
    }
    return '';
  }

  // The newest message in a thread whose plan has words for this unit. A later restatement with titles only (a
  // status table) gives nothing, so the search goes on to the fuller plan before it.
  function findPhasePlanExcerpt(messages, label, unitId) {
    const list = Array.isArray(messages) ? messages : [];
    let seen = 0;
    for (let i = list.length - 1; i >= 0 && seen < PHASE_HANDOFF_SCAN_MESSAGES; i -= 1) {
      const m = list[i];
      if (!m || (m.role !== 'assistant' && m.role !== 'user') || typeof m.text !== 'string' || !m.text) continue;
      seen += 1;
      const ex = extractPhasePlanExcerpt(m.text, label, unitId);
      if (ex) return ex;
    }
    return '';
  }

  // What a reply left open, as marked items, at most 8 of 280 characters each. Sections nest: a heading closes the
  // sections of its own level and deeper; a level-7 title (bold line, "Label:" line) closes only level-7 ones, and
  // ends at the first plain paragraph after its list. A section is skipped when any section around it is a
  // suggestions or ideas one, and is open when one around it is an open one.
  function extractPhaseOpenItems(rawText) {
    const src = String(rawText || '').slice(0, PHASE_HANDOFF_TEXT_MAX).replace(/\r\n?/g, '\n');
    const out = [];
    const seen = new Set();
    const push = (raw) => {
      let s = String(raw || '')
        .replace(/\[([^\]\n]{0,200})\]\([^)\s]{0,800}\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
      if (s.length < 3 || phaseHandoffIsIdeaLine(s)) return;
      if (s.length > PHASE_HANDOFF_ITEM_MAX) {
        const cut = s.lastIndexOf(' ', PHASE_HANDOFF_ITEM_MAX - 1);
        s = `${s.slice(0, cut > 120 ? cut : PHASE_HANDOFF_ITEM_MAX - 1).replace(/[.,;: ]{1,8}$/, '')}…`;
      }
      const k = s.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(s);
    };
    const stack = []; // { level, kind, listed, itemIndent }
    const sectionKind = () => {
      let kind = 'none';
      for (const e of stack) {
        if (e.kind === 'skip') return 'skip';
        if (e.kind === 'open') kind = 'open';
      }
      return kind;
    };
    let inFence = false;
    for (const raw of src.split('\n')) {
      if (out.length >= PHASE_HANDOFF_OPEN_MAX) break;
      if (/^\s{0,3}(?:```|~~~)/.test(raw)) {
        inFence = !inFence;
        continue;
      }
      if (inFence || raw.length > PHASE_HANDOFF_LINE_MAX) continue;
      const t = raw.replace(/[ \t]+/g, ' ').trim();
      if (!t || t.startsWith('|')) continue;
      const head = phaseHandoffSectionTitle(t);
      if (head) {
        // Only a heading ends a suggestions block: a bold or "Label:" line inside one ("Effort:", "**Lag
        // dashboard**") stacks above it.
        while (stack.length) {
          const e = stack[stack.length - 1];
          if (e.level < head.level || (head.level === 7 && e.kind === 'skip')) break;
          stack.pop();
        }
        stack.push({ level: head.level, kind: phaseHandoffTitleKind(head.title), listed: false, itemIndent: -1 });
        continue;
      }
      const indent = phaseHandoffIndentOf(raw);
      const bm = t.match(PH_LIST_LEAD_RE);
      const top = stack[stack.length - 1];
      // A plain paragraph after its list ends a level-7 section, but never a suggestions one ("Why it helps: ...").
      if (!bm && indent === 0 && top && top.level === 7 && top.listed && top.kind !== 'skip') stack.pop();
      const kind = sectionKind();
      const cur = stack[stack.length - 1];
      if (bm && cur) cur.listed = true;
      if (kind === 'skip') continue;
      const body = bm ? t.slice(bm[0].length) : t;
      const cb = body.match(/^\[([ xX])\] (\S.*)$/);
      if (cb) {
        if (cb[1] === ' ') push(`[ ] ${cb[2]}`);
        continue;
      }
      const lead = body.match(PH_OPEN_LEAD_RE);
      if (lead) {
        if (!PH_NONE_VALUE_RE.test(lead[2].replace(/^[*_`]+/, ''))) push(`${lead[1]}: ${lead[2]}`);
        continue;
      }
      if (/^(?:❌|⚠️?|\u{1F534}) ?\S/u.test(body)) {
        push(body);
        continue;
      }
      if (kind === 'open' && bm && cur) {
        if (cur.itemIndent < 0) cur.itemIndent = indent;
        if (indent <= cur.itemIndent) push(body);
      }
    }
    return out;
  }

  function phaseHandoffQuoteTitle(t) {
    return (
      String(t || '')
        .replace(/["“”\r\n]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80) || 'Untitled session'
    );
  }

  function buildPhaseHandoffBlock({ unitName = '', planTitle = '', excerpt = '', sourceTitle = '', openItems = [] } = {}) {
    const parts = [];
    if (excerpt) parts.push(`Plan for ${unitName} (from "${phaseHandoffQuoteTitle(planTitle)}"):\n${excerpt}`);
    const items = Array.isArray(openItems) ? openItems.filter(Boolean) : [];
    if (items.length) {
      parts.push(`Still open in "${phaseHandoffQuoteTitle(sourceTitle)}":\n${items.map((x) => `- ${x}`).join('\n')}`);
    }
    return parts.join('\n\n');
  }

  // Whose last reply holds what is still open: the linked session the button was pressed in, else the plan family
  // member (plan session included) worked in last.
  function pickPhaseHandoffSourceId(rootId, fromSessionId, rows) {
    const list = Array.isArray(rows) ? rows : [];
    const rootRow = list.find((r) => r && r.id === rootId && !r.archived) || null;
    const kids = S.getLinkedChildrenForParent?.(rootId, list) || [];
    const from = String(fromSessionId || '').trim();
    if (from && from !== rootId && kids.some((k) => k && k.id === from)) return from;
    const workedMs = (r) =>
      typeof S.getRowLastWorkedMs === 'function' ? S.getRowLastWorkedMs(r) : Math.max(Number(r?.at || 0), Number(r?.lastWorkedAt || 0));
    let best = rootRow;
    let bestAt = rootRow ? workedMs(rootRow) : -1;
    for (const k of kids) {
      if (!k || k.archived) continue;
      const at = workedMs(k);
      if (at > bestAt) {
        best = k;
        bestAt = at;
      }
    }
    return best ? best.id : rootId;
  }

  function phaseHandoffWithin(promise, ms) {
    let timer = 0;
    return Promise.race([
      Promise.resolve(promise).catch(() => null),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      })
    ]).finally(() => clearTimeout(timer));
  }

  function phaseHandoffMsgMs(m) {
    const v = m ? m.createdAt ?? m.at ?? m.ts : 0;
    if (typeof v === 'number' && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
    const n = Date.parse(String(v || ''));
    return Number.isFinite(n) ? n : 0;
  }

  // A thread's turns: from this page's cache, fetched from its host when there is none, when `fresh` is asked, or
  // when the cached turns all predate `notBefore`. `freshOk` says the host answered (a failed fetch leaves the
  // cached copy, whose _fetchedAt does not move).
  async function loadPhaseHandoffMessages(sessionId, { fresh = false, notBefore = 0 } = {}) {
    const sid = String(sessionId || '').trim();
    if (!sid) return { msgs: [], fetched: false, freshOk: false };
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    let raw = Array.isArray(S.threadsCache?.[sid]?.messages) ? S.threadsCache[sid].messages : [];
    let stale = false;
    if (!fresh && notBefore > 0 && raw.length) {
      const newest = raw.reduce((n, m) => Math.max(n, phaseHandoffMsgMs(m)), 0);
      stale = newest > 0 && newest + 60000 < notBefore;
    }
    let fetched = false;
    let freshOk = false;
    if ((fresh || stale || !raw.length) && typeof S.fetchThreadDetail === 'function') {
      const askedAt = Date.now();
      const t = await phaseHandoffWithin(S.fetchThreadDetail(sid, row?.provider || ''), PHASE_HANDOFF_FETCH_MS);
      fetched = true;
      const fetchedAt = Number(t?._fetchedAt || S.threadsCache?.[sid]?._fetchedAt || 0);
      if (t && Array.isArray(t.messages) && t.messages.length && !t.isHistoricalWindow && fetchedAt >= askedAt) {
        raw = t.messages;
        freshOk = true;
      }
    }
    return { msgs: coalesceThreadMessages(raw), fetched, freshOk };
  }

  async function fillPhaseHandoff({ gen, rootId, planOwnerId, planAt, label, unitId, planTitle, contextLine, commenceLine, fromSessionId }) {
    const rows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const sourceId = pickPhaseHandoffSourceId(rootId, fromSessionId, rows);
    // The session the button was pressed in is live in this page; any other one may have replied since it was cached.
    const sourceFresh = sourceId !== fromSessionId;
    const sourceP = loadPhaseHandoffMessages(sourceId, { fresh: sourceFresh });
    const ownerP = sourceId === planOwnerId ? sourceP : loadPhaseHandoffMessages(planOwnerId, { notBefore: planAt });
    const [source, owner] = await Promise.all([sourceP, ownerP]);
    if (gen !== phaseHandoffGen) return false;
    let excerpt = findPhasePlanExcerpt(owner.msgs, label, unitId);
    if (!excerpt && !owner.fetched) {
      const fresh = await loadPhaseHandoffMessages(planOwnerId, { fresh: true });
      if (gen !== phaseHandoffGen) return false;
      excerpt = findPhasePlanExcerpt(fresh.msgs, label, unitId);
    }
    // A reply known only from an old copy is not shown as still open: when its host did not answer, none is carried.
    const lastReply =
      !sourceFresh || source.freshOk
        ? [...source.msgs]
            .reverse()
            .find((m) => m && m.role === 'assistant' && String(m.finalReplyText || m.text || '').trim())
        : null;
    // The turn's final reply, not its running commentary: a failure fixed mid-turn is not still open.
    const openItems = lastReply ? extractPhaseOpenItems(String(lastReply.finalReplyText || lastReply.text || '')) : [];
    const sourceRow = (S.appState?.rows || []).find((r) => r && r.id === sourceId) || null;
    const block = buildPhaseHandoffBlock({
      unitName: `${label} ${unitId}`,
      planTitle,
      excerpt,
      sourceTitle: sourceRow?.title || planTitle,
      openItems
    });
    if (!block) return false;
    for (let i = 0; i < 20 && composerImeComposing; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    if (composerImeComposing || gen !== phaseHandoffGen || S.isPinLocked?.() || !S.isNewSessionMode?.()) return false;
    const curRows = Array.isArray(S.appState?.rows) ? S.appState.rows : [];
    const curParent =
      S.getEffectiveParentIdOrSelf?.(S.prefs.newSessionParentId, curRows) || String(S.prefs.newSessionParentId || '').trim();
    if (curParent !== rootId) return false;
    return insertIntoComposerDraftBefore(COMPOSER_DRAFT_NEW_KEY, contextLine, `${block}\n\n`, { requireText: commenceLine });
  }

  // One dismissal covers the strip and the Pulse row of that session, for this plan position only.
  function isPhasePlanDismissed(sessionId, plan) {
    const sid = String(sessionId || '').trim();
    return Boolean(sid && plan && loadPhasePlanDismissed().has(phasePlanDismissKey(sid, plan)));
  }

  function dismissPhasePlanForSession(sessionId) {
    const sid = String(sessionId || '').trim();
    const plan = getSessionPhasePlan(sid);
    if (!plan) return false;
    const set = loadPhasePlanDismissed();
    const key = phasePlanDismissKey(sid, plan);
    set.delete(key);
    set.add(key);
    while (set.size > PHASE_PLAN_DISMISS_MAX) set.delete(set.values().next().value);
    savePhasePlanDismissed();
    if (sid === String(S.prefs.selectedThreadId || '').trim()) {
      planStripOpen = false;
      syncComposerPlanStrip();
    }
    return true;
  }

  function dismissPlanStrip() {
    const ctx = getEffectivePlanContext(S.prefs.selectedThreadId);
    if (ctx?.ownerId) {
      dismissPhasePlanForSession(ctx.ownerId);
      if (ctx.inherited) syncComposerPlanStrip();
      return;
    }
    dismissPhasePlanForSession(S.prefs.selectedThreadId);
  }

  // Steer beside Queue Next (owner 2026-12-11: "why is it only queue why not steer? there should be both options"). A
  // running Claude turn or Antigravity hub cascade the PC can write into takes a message now (theo-hub direct-runner.js
  // steerRun / remote.js steerRunningSession). The PC marks such a run `steerable` on its row and on each live frame;
  // any other running session (e.g. a legacy CLI fallback or a chat in a VS Code tab) only queues. The freshest word
  // wins: a live frame from the last 45 s, else the row.
  function canSteerSession(sessionId) {
    const sid = String(sessionId || '').trim();
    if (!sid || sid === '__new__' || sid === '__home__' || sid.startsWith('draft-')) return false;
    if (!(isSessionActivelyRunning(sid) || isSessionHeldForAnswer(sid))) return false;
    const live = S.liveStreamsByThreadId?.get?.(sid) || null;
    if (live && Date.now() - Number(live.receivedAt || 0) < 45000 && typeof live.steerable === 'boolean') {
      return live.steerable && live.status === 'working';
    }
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    return Boolean(row && row.steerable === true && !S.isRowHostOffline?.(row));
  }

  function updateComposerActionButton(opts = {}) {
    const running =
      isSessionActivelyRunning(S.prefs.selectedThreadId) || isSessionHeldForAnswer(S.prefs.selectedThreadId);
    const inp = S.$('composer-input');
    const hasDraft = Boolean((inp && inp.value.trim().length > 0) || composerAttachments.length > 0);
    const isReplyMode = !S.prefs.composerMode || S.prefs.composerMode === 'reply';
    const sending = S.threadsCache[S.prefs.selectedThreadId]?.cloudSend;
    // On a phone the action slot is only ever Send or voice: Stop stays on the top bar, never where Send is pressed.
    const phoneBox = Boolean(S.isPhoneHome?.());
    const wantsStop = isReplyMode && !hasDraft && (running || ['sending', 'waiting', 'checking'].includes(sending?.state));
    const shouldShowStop = wantsStop && !phoneBox;
    const curSelId = String(S.prefs.selectedThreadId || '').trim();
    const canQueueSession = Boolean(curSelId && curSelId !== '__new__' && curSelId !== '__home__' && !curSelId.startsWith('draft-'));
    const shouldShowQueue = isReplyMode && canQueueSession && hasDraft && running;
    const routeExpanded = Boolean(S.prefs.composerRouteExpanded);

    const compBox = S.$('composer-box');
    const routeToggleBtn = S.$('btn-toggle-composer-route');
    const routingRow = S.$('composer-routing-row');
    const plusRouteBtn = S.$('btn-composer-plus-route');
    if (compBox) {
      compBox.classList.toggle('is-reply-compact', isReplyMode && !S.isNewSessionMode());
      compBox.classList.toggle('is-route-open', routeExpanded);
    }
    syncPhoneComposerLayout();
    if (routingRow) {
      routingRow.hidden = !routeExpanded;
    }
    if (routeToggleBtn) {
      const isCustomRoute =
        routeToggleBtn.dataset.routeCustom === '1' ||
        Boolean(String(S.prefs.composerTargetDevice || 'auto').trim() !== 'auto') ||
        (S.isNewSessionMode() && Boolean(String(S.prefs.composerRepoPrefix || '').trim()));
      routeToggleBtn.hidden = !(routeExpanded || isCustomRoute);
      routeToggleBtn.classList.toggle('active', routeExpanded || isCustomRoute);
      routeToggleBtn.setAttribute('aria-expanded', routeExpanded ? 'true' : 'false');
    }
    if (plusRouteBtn) {
      plusRouteBtn.classList.toggle('active', routeExpanded);
    }

    const stopHdrBtn = S.$('btn-chat-stop');
    if (stopHdrBtn) {
      stopHdrBtn.hidden = !((running && !shouldShowStop) || (phoneBox && wantsStop));
    }
    const voiceBtn = S.$('btn-composer-voice');
    const voiceActive = Boolean(
      voiceBtn && (voiceBtn.classList.contains('is-recording') || voiceBtn.classList.contains('is-transcribing'))
    );
    const showSendBtn = Boolean(hasDraft || shouldShowStop || shouldShowQueue);
    const showVoiceBtn = Boolean(voiceActive || !hasDraft);
    if (voiceBtn) {
      voiceBtn.hidden = !showVoiceBtn;
    }
    const btn = S.$('composer-send-btn');
    if (btn) {
      const shouldBrighten = !shouldShowStop && !shouldShowQueue && hasDraft;
      btn.hidden = !showSendBtn;
      btn.classList.toggle('is-stop', shouldShowStop);
      btn.classList.toggle('is-queue', shouldShowQueue);
      btn.classList.toggle('is-ready', shouldBrighten);
      btn.removeAttribute('title');
      btn.setAttribute(
        'aria-label',
        shouldShowStop ? 'Stop running session' : shouldShowQueue ? 'Queue Next follow-up prompt' : 'Dispatch Prompt'
      );
    }
    // Both ways for a running turn: Steer (into it now) beside the send button's Queue (after it ends).
    const steerBtn = S.$('composer-steer-btn');
    const showSteer = Boolean(shouldShowQueue && canSteerSession(curSelId));
    if (steerBtn) steerBtn.hidden = !showSteer;
    if (btn) {
      if (showSteer) btn.setAttribute('data-micro-tip', 'Queue: send when this turn ends (Enter)');
      else btn.removeAttribute('data-micro-tip');
    }
    syncComposerQueuedStrip();
    syncComposerPlanStrip();
    syncComposerPromptSuggestions();
    if (!opts?.skipRecSync) {
      syncComposerRecommendationUi();
    }
  }

  async function stopActiveSession(explicitId = '') {
    const tid = String(explicitId || S.prefs.selectedThreadId || '').trim();
    if (!tid) return;
    const isDraftNew = tid.startsWith('draft-new-');
    // A session THEO cannot send to (a Codex turn running in a terminal) is not stopped from here: said in words,
    // before the row is drawn as stopped.
    const stopRefused = isDraftNew ? null : readOnlySessionCommandRefusal({ type: 'sessionAction', action: 'interrupt', subAction: 'interrupt', id: tid, threadId: tid });
    if (stopRefused) {
      S.showToast?.(`Not stopped. ${stopRefused.error}`);
      return;
    }
    // This draft's own entry: another draft waiting for its id keeps its place.
    const stoppedBind = isDraftNew ? pendingBindOf(tid) : null;
    const boundTargetDev = stoppedBind ? stoppedBind.targetDeviceId || '' : '';
    if (stoppedBind) {
      dropPendingBind(tid);
      // Stopped before it had an id: no session was started for any grouping it carried.
      forgetGroupingDraftStart(tid);
    }
    const row = (S.appState?.rows || []).find((r) => r.id === tid);
    const detail = S.threadsCache[tid] || null;
    const saved = detail?.cloudSend;
    if (saved?.cmdId) {
      // Stay cancelled even if the user restores or dismisses the saved
      // draft while a connection probe or file upload is still pending.
      S.cancelledSendIds ??= new Set();
      S.cancelledSendIds.add(saved.cmdId);
      if (S.cancelledSendIds.size > 256) S.cancelledSendIds.delete(S.cancelledSendIds.values().next().value);
    }
    if (saved && S.outbox.some(c => c.id === saved.cmdId)) {
      S.outbox = S.outbox.filter(c => c.id !== saved.cmdId);
      S.saveJson(S.STORAGE_KEYS.OUTBOX, S.outbox);
      S.renderOutboxBadge();
      settleDelivery(tid, saved.cmdId, { ok: false, error: 'Queued send cancelled. Your prompt is saved.' });
      return;
    }
    if (saved) {
      clearTimeout(deliveryTimers.get(saved.cmdId));
      deliveryTimers.delete(saved.cmdId);
      // Still being saved: it never left this device (the send checks this list before it transmits).
      saveDelivery(tid, { ...saved, state: 'cancelled', text: saved.stage === 'saving'
        ? 'Cancelled before it was sent. Your prompt is saved.'
        : 'Stop requested. Check the session before resending this saved prompt.' });
      // The PC that holds the prompt, or may, is asked to cancel that one command; its answer says what happened.
      requestDeliveryCancel(saved);
    }
    if (detail && Array.isArray(detail.messages)) {
      detail.messages = detail.messages.filter((m) => !m.optimistic);
    }
    const msgs = coalesceThreadMessages(detail?.messages || []);
    const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
    // Stop goes to the session's own provider (a Codex turn is stopped through Codex since Codex Phase 5).
    const provider = S.providerOfFeature(detail?.provider || row?.provider, 'user_stop_recorded');

    // A session paused on a usage limit: the Stop ends its wait on the PC, so THEO never resumes it (the pill goes
    // now; applyStoppedSessionOverrides keeps that wait hidden while a peer's copy catches up). Read before the stop
    // record below, which makes the session read as not running.
    const wasLimitPaused = Boolean(row && row.limitWait && !S.isSessionActivelyRunning(tid));
    // What a refused Stop puts back on a paused row (only while this Stop's own record still stands).
    const prevPausedRow = wasLimitPaused
      ? { limitWait: row.limitWait, status: row.status, statusLabel: row.statusLabel, dot: row.dot, category: row.category }
      : null;
    const stopRecord = {
      at: Date.now(),
      msgCount: msgs.length,
      lastMsgId: lastMsg?.id || ''
    };
    S.stoppedSessionsById.set(tid, stopRecord);
    S.liveStreamsByThreadId.delete(tid);

    if (row) {
      if (row.limitWait) row.limitWait = null;
      row.status = 'completed';
      row.statusLabel = 'Stopped';
      row.dot = row.open ? 'idle' : null;
      row.category = 'completed';
      row.unread = false;
      row.elsewhere = false;
      row.reason = null;
      row.bgTask = null;
      row.bgRunningCount = 0;
      if (Array.isArray(row.bgTasks)) {
        row.bgTasks = row.bgTasks.map((t) => (t && t.state === 'running' ? { ...t, state: 'cancelled' } : t));
      }
    }

    S.haptic(20);
    S.persistCache();
    updateComposerActionButton();
    S.renderAll();
    if (!wasLimitPaused) S.showToast('■ Stopped session');

    const stopRes = await S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'interrupt',
      subAction: 'interrupt',
      id: isDraftNew ? '' : tid,
      threadId: isDraftNew ? '' : tid,
      draftThreadId: isDraftNew ? tid : undefined,
      targetDeviceId: boundTargetDev || row?.deviceId || S.sessionStartDeviceOf(tid) || undefined,
      provider
    }).catch(() => null);
    // A paused session's Stop says what it did: only a PC that got it ends the wait now. One that has not picked it
    // up yet gets it from the queue (the pill may show again on this screen until then); a Stop that never left, or
    // that the PC refused, puts the paused row back, unless a newer send or Stop replaced this one meanwhile.
    if (wasLimitPaused) {
      const info = S.readDirectPcReply(stopRes);
      const pcName = String(row?.deviceName || '').trim() || 'The PC holding it';
      if (!stopRes || stopRes.ok === false || info.reply?.ok === false) {
        if (S.stoppedSessionsById.get(tid) === stopRecord) {
          S.stoppedSessionsById.delete(tid);
          const cur = (S.appState?.rows || []).find((r) => r && r.id === tid);
          if (cur && !cur.limitWait && prevPausedRow) Object.assign(cur, prevPausedRow);
          S.persistCache();
          S.renderAll();
          // The PC's own state replaces the put-back row as soon as it comes (it may have moved on meanwhile).
          S.syncData?.()?.catch?.(() => {});
        }
        S.showToast(String(info.reply?.error || stopRes?.error || 'Could not reach the PC holding that session to stop it'));
      } else if (info.mode === 'queued') {
        S.showToast('■ Stop saved: this device is offline and sends it once it is back online');
      } else if (info.queuedOnAnotherPc) {
        S.showToast(`■ Stop queued: ${pcName} is offline and ends the wait when it is back`);
      } else if (info.mode === 'cloud') {
        S.showToast(`■ Stop queued: ${pcName} ends the wait when it picks it up`);
      } else {
        S.showToast('■ Stopped: THEO will not resume it');
      }
    }
  }

  function updateComposerModePills() {
    S.syncProviderNewSessionButtons();
    document.querySelectorAll('[data-comp-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.compMode === S.prefs.composerMode);
    });
    updateComposerActionButton();
  }

  // A queued message that carried the account the owner picked for its chat and was cleared, not sent: the pick
  // goes back on the chat so its next message still names that account.
  function restorePickFromQueuedEntry(sid, q) {
    const acct = String(q?.accountId || '').trim();
    const cfg = sid && S.prefs.threadModelConfig ? S.prefs.threadModelConfig[sid] : null;
    if (!acct || !cfg || String(cfg.accountId || '') !== acct) return;
    cfg.accountPickedAt = Date.now();
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
  }

  async function clearQueuedFollowUpSlot(sessionId) {
    const sid = String(sessionId || S.prefs.selectedThreadId || '').trim();
    if (!sid) return { ok: false };
    const clearedQueued = getQueuedFollowUpForSession(sid);
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    if (row) delete row.queuedFollowUp;
    if (S.threadsCache[sid]) delete S.threadsCache[sid].queuedFollowUp;
    localQueuedFollowUpsBySession.set(sid, { cancelledAt: Date.now(), cancelledUntil: Date.now() + 6000 });
    S.persistCache?.();
    updateComposerActionButton();
    // Put the pick back before the round trip, so a message sent meanwhile (Edit puts the text back in the box)
    // still names the account. If the clear fails the queued copy names the same account: no harm.
    restorePickFromQueuedEntry(sid, clearedQueued);
    const res = await S.cancelQueuedFollowUpPrompt({ id: sid, threadId: sid });
    if (res && res.ok === false) {
      S.showToast?.(res.error || 'Failed to clear queued follow-up');
      return res;
    }
    S.showToast?.('Queued follow-up cleared');
    return res;
  }

  // The pending bubble for a steer: shown at the end until the transcript has it where the turn took it.
  function pushOptimisticSteerMessage(sid, text) {
    if (!sid || !text) return;
    if (!S.threadsCache[sid]) S.threadsCache[sid] = { id: sid, messages: [] };
    const msgs = Array.isArray(S.threadsCache[sid].messages) ? S.threadsCache[sid].messages : [];
    msgs.push({
      id: `local-steer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      kind: 'steer',
      createdAt: new Date().toISOString(),
      text,
      toolCalls: [],
      optimistic: true,
      baseMsgCount: msgs.filter((m) => !m?.optimistic).length,
      optimisticAt: Date.now()
    });
    S.threadsCache[sid].messages = msgs;
  }

  // Steer the message waiting in Queue Next: it goes into the running turn now. One command (`steerQueued`): the PC
  // checks that its slot still holds this message and takes it out in the same step (theo-hub remote.js
  // steerRunningSession), so a message the PC has just sent as the next turn is never steered in as well (red-team R1).
  async function steerQueuedFollowUpNow(sessionId) {
    const sid = String(sessionId || S.prefs.selectedThreadId || '').trim();
    const q = getQueuedFollowUpForSession(sid);
    if (!sid || !q || !q.prompt || q.paused) return;
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const provider = q.provider || row?.provider || S.threadsCache[sid]?.provider || 'claude';
    const modelCfg = S.getEffectiveSessionModelConfig(row, provider, false);
    const promptText = String(q.prompt || '');
    const promptAttachments = (Array.isArray(q.attachments) && q.attachments.length ? q.attachments : q.clientAttachments || [])
      .filter((a) => a && a.kind !== 'repo')
      .map((a) => ({
        name: a.name,
        mime: a.mime || '',
        size: Number(a.size || 0),
        dataUrl: a.dataUrl || '',
        textContent: a.textContent || '',
        ...(a.stagedFile ? { stagedFile: a.stagedFile } : {})
      }));
    const sendFields = {
      provider,
      ...(q.mode ? { mode: q.mode } : {}),
      model: q.cliModel || q.model || modelCfg.cliModel,
      effort: q.effort || modelCfg.effort,
      displayModel: q.displayModel || q.model || modelCfg.displayLabel,
      ...(String(q.accountId || '').trim() ? { accountId: String(q.accountId).trim().slice(0, 120) } : {}),
      prompt: promptText,
      attachments: promptAttachments
    };
    const prevRowQueue = row ? row.queuedFollowUp : undefined;
    const prevDetailQueue = S.threadsCache[sid] ? S.threadsCache[sid].queuedFollowUp : undefined;
    const prevLocalQueue = localQueuedFollowUpsBySession.get(sid);
    const dropBubble = () => {
      if (S.threadsCache[sid]) {
        S.threadsCache[sid].messages = (S.threadsCache[sid].messages || []).filter(
          (m) => !(m && m.optimistic && m.kind === 'steer' && m.text === promptText)
        );
      }
    };
    if (row) delete row.queuedFollowUp;
    if (S.threadsCache[sid]) delete S.threadsCache[sid].queuedFollowUp;
    localQueuedFollowUpsBySession.set(sid, { cancelledAt: Date.now(), cancelledUntil: Date.now() + 6000 });
    pushOptimisticSteerMessage(sid, promptText);
    S.persistCache?.();
    updateComposerActionButton();
    renderChatView(true);
    const res = await S.dispatchRemoteCommand({
      type: 'send',
      id: sid,
      threadId: sid,
      steer: true,
      steerQueued: true,
      ...sendFields,
      newSession: false
    });
    const out = res?.out || {};
    if (!res || res.ok === false || out.ok === false) {
      // Nothing was sent: the PC kept the message in its slot (or put it back paused when the next-turn send it tried
      // did not go), so the strip comes back and the next sync shows the PC's own copy.
      dropBubble();
      if (prevLocalQueue !== undefined) localQueuedFollowUpsBySession.set(sid, prevLocalQueue);
      else localQueuedFollowUpsBySession.delete(sid);
      if (row && prevRowQueue !== undefined) row.queuedFollowUp = prevRowQueue;
      if (S.threadsCache[sid] && prevDetailQueue !== undefined) S.threadsCache[sid].queuedFollowUp = prevDetailQueue;
      S.persistCache?.();
      S.syncData?.({ toast: false })?.catch?.(() => {});
      updateComposerActionButton();
      renderChatView(true);
      S.showToast?.(res?.error || out.error || 'Could not steer it; it is still queued');
      return;
    }
    if (out.alreadyGone) {
      // The PC had already sent it as the next turn (or it was changed meanwhile): nothing more was sent.
      dropBubble();
      S.persistCache?.();
      S.syncData?.({ toast: false })?.catch?.(() => {});
      updateComposerActionButton();
      renderChatView(true);
      S.showToast?.('That message had already gone to the session');
      return;
    }
    // Steered into the running turn: no turn ran on the account picked with it, so the pick waits for the next one.
    if (out.steered) restorePickFromQueuedEntry(sid, q);
    applySteerOutcome(sid, out, promptText, q.clientAttachments || []);
    if (res?.mode === 'cloud') setTimeout(() => S.syncData(), 1800);
  }

  // What the PC did with a steer: took it into the turn, queued it (the run could not take it), or sent it as a new
  // turn (the turn had ended). A queued outcome drops the pending bubble and shows the queued strip instead.
  function applySteerOutcome(sid, out, promptText, clientAttachments) {
    if (out && out.queued && out.queuedFollowUp && out.queuedFollowUp.prompt) {
      if (S.threadsCache[sid]) {
        S.threadsCache[sid].messages = (S.threadsCache[sid].messages || []).filter(
          (m) => !(m && m.optimistic && m.kind === 'steer' && m.text === promptText)
        );
      }
      const savedQ = {
        ...out.queuedFollowUp,
        clientAttachments: Array.isArray(clientAttachments) ? clientAttachments : [],
        optimisticAt: Date.now()
      };
      localQueuedFollowUpsBySession.set(sid, savedQ);
      const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
      if (row) row.queuedFollowUp = { ...savedQ };
      if (S.threadsCache[sid]) S.threadsCache[sid].queuedFollowUp = { ...savedQ };
      S.persistCache?.();
      updateComposerActionButton();
      renderChatView(true);
      S.showToast?.('This run cannot take a message mid-turn, so it is queued for when the turn ends');
      return;
    }
    const wentAsNewTurn = Boolean(out && !out.steered && out.ok !== false && out.executionMode);
    if (wentAsNewTurn && S.threadsCache[sid]) {
      // It started a turn of its own: an ordinary message, not a Steered one.
      for (const m of S.threadsCache[sid].messages || []) {
        if (m && m.optimistic && m.kind === 'steer' && m.text === promptText) delete m.kind;
      }
      renderChatView(true);
    }
    updateComposerActionButton();
    S.showToast?.(
      out && out.steered
        ? 'Steered into the running turn'
        : wentAsNewTurn
          ? 'The turn had already ended, so it went as the next message'
          : 'Steer sent'
    );
  }

  async function sendQueuedFollowUpNow(sessionId) {
    const sid = String(sessionId || S.prefs.selectedThreadId || '').trim();
    const q = getQueuedFollowUpForSession(sid);
    if (!sid || !q || !q.prompt) return;
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const provider = q.provider || row?.provider || S.threadsCache[sid]?.provider || 'antigravity';
    const modelCfg = S.getEffectiveSessionModelConfig(row, provider, false);
    const promptText = String(q.prompt || '');
    const promptAttachments = (Array.isArray(q.attachments) && q.attachments.length ? q.attachments : q.clientAttachments || [])
      .filter((a) => a && a.kind !== 'repo')
      .map((a) => ({
        name: a.name,
        mime: a.mime || '',
        size: Number(a.size || 0),
        dataUrl: a.dataUrl || '',
        textContent: a.textContent || '',
        ...(a.stagedFile ? { stagedFile: a.stagedFile } : {})
      }));
    const agyMode = q.mode || (/*parity:composer_mode_pill*/ /*codex:none*/ provider === 'antigravity' ? S.prefs.agyComposerMode || 'orchestrator' : undefined);

    const res = await S.dispatchRemoteCommand({
      type: 'send',
      id: sid,
      threadId: sid,
      provider,
      forceInterrupt: true,
      ...(agyMode ? { mode: agyMode } : {}),
      model: q.cliModel || q.model || modelCfg.cliModel,
      effort: q.effort || modelCfg.effort,
      displayModel: q.displayModel || q.model || modelCfg.displayLabel,
      // The account the owner picked for this chat when the message was queued goes with it.
      ...(String(q.accountId || '').trim() ? { accountId: String(q.accountId).trim().slice(0, 120) } : {}),
      prompt: promptText,
      attachments: promptAttachments,
      newSession: false
    });
    if (res && res.ok === false) {
      updateComposerActionButton();
      S.showToast?.(res.error || 'Failed to send queued follow-up');
      return;
    }
    if (row) delete row.queuedFollowUp;
    if (S.threadsCache[sid]) delete S.threadsCache[sid].queuedFollowUp;
    localQueuedFollowUpsBySession.set(sid, { cancelledAt: Date.now(), cancelledUntil: Date.now() + 6000 });
    S.persistCache?.();
    S.cancelQueuedFollowUpPrompt({ id: sid, threadId: sid }).catch(() => {});
    updateComposerActionButton();
    S.showToast?.('Queued follow-up sent');
    if (res?.mode === 'cloud') setTimeout(() => S.syncData(), 1800);
  }

  // A queued acknowledgement is not proof of execution. Keep the prompt separately from the
  // evictable transcript. File bodies are kept in memory and in the durable outbox below.
  const deliveryKey = 'theo_delivery_v1:';
  const deliveryFiles = new Map();
  const deliveryTimers = new Map();
  // Sends whose own request still waits for its answer: submitComposerPrompt settles those.
  const deliveryInFlight = new Set();
  // Commands whose watcher is looking right now (its next look is set when this one ends).
  const deliveryChecks = new Set();
  // What the PC says it holds (delivery protocol v1 receipts), and the states that end a delivery.
  const DELIVERY_PC_STAGES = ['received', 'queued', 'starting'];
  const DELIVERY_TERMINAL = ['done', 'failed', 'cancelled', 'uncertain'];
  const DELIVERY_STAGE_LABELS = {
    saving: 'Saving', saved: 'Saved on this device', transit: 'In transit', received: 'Received by PC',
    queued: 'Queued', starting: 'Starting', attention: 'Needs attention'
  };

  // The durable outbox: one IndexedDB record per command, committed before anything is transmitted. It holds what
  // cannot be rebuilt (the prompt, its request and the file bodies). Nothing is ever sent again from it: an offline
  // send is handed to the existing outbox (transport.js flushOutbox, same command id), the only source of replay.
  const DELIVERY_DB = 'theo_delivery_outbox_v1';
  const DELIVERY_STORE = 'outbox';
  let deliveryDbOpen = null;
  let deliveryOutboxReady = Promise.resolve();

  function deliveryDb() {
    if (typeof indexedDB === 'undefined' || !indexedDB) return Promise.reject(new Error('no_idb'));
    if (!deliveryDbOpen) {
      const opening = new Promise((resolve, reject) => {
        const req = indexedDB.open(DELIVERY_DB, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(DELIVERY_STORE)) {
            req.result.createObjectStore(DELIVERY_STORE, { keyPath: 'cmdId' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try { db.close(); } catch {}
            if (deliveryDbOpen === opening) deliveryDbOpen = null;
          };
          resolve(db);
        };
        req.onerror = () => reject(req.error || new Error('idb_open'));
        req.onblocked = () => reject(new Error('idb_blocked'));
      });
      deliveryDbOpen = opening;
      opening.catch(() => { if (deliveryDbOpen === opening) deliveryDbOpen = null; });
    }
    return deliveryDbOpen;
  }

  // Resolves only once the transaction has committed.
  async function deliveryStore(mode, work) {
    const db = await deliveryDb();
    return new Promise((resolve, reject) => {
      let out;
      const tx = db.transaction(DELIVERY_STORE, mode);
      tx.oncomplete = () => resolve(out);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('idb_tx'));
      const req = work(tx.objectStore(DELIVERY_STORE));
      if (req) req.onsuccess = () => { out = req.result; };
    });
  }

  function dropOutbox(cmdId) {
    deliveryStore('readwrite', store => store.delete(cmdId)).catch(() => {});
  }

  // What the PC told us (its id, the revision, the stage) goes into the durable record too, so it outlives a full
  // localStorage. Read and write share one transaction.
  function patchOutbox(cmdId, fields) {
    deliveryStore('readwrite', store => {
      const req = store.get(cmdId);
      req.onsuccess = () => {
        if (req.result?.record) store.put({ ...req.result, record: { ...req.result.record, ...fields } });
      };
    }).catch(() => {});
  }

  // File data by reference, small nested values copied: what the page holds must be storable as it is.
  function plainDeliveryValue(item) {
    const out = {};
    for (const [key, value] of Object.entries(item || {})) {
      if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) out[key] = value;
      else if (typeof value === 'object') {
        try { out[key] = JSON.parse(JSON.stringify(value)); } catch {}
      }
    }
    return out;
  }

  // Before anything is transmitted: the prompt, its request and its files are committed on this device. False when
  // neither store took it (the caller then sends nothing and gives the draft back). A store that fails or takes too
  // long reads as failed; the lighter localStorage copy (the prompt, no file data) then stands alone, as it did before.
  async function storeDeliveryBeforeSend(tid, cmdId, request, attachments, waitMs = 1500) {
    const first = S.threadsCache[tid]?.cloudSend;
    if (!first || first.cmdId !== cmdId) return false;
    let inLocal = false;
    try { inLocal = localStorage.getItem(deliveryKey + cmdId) !== null; } catch {}
    const entry = {
      cmdId, tid, provider: S.threadsCache[tid].provider, createdAt: first.started, primary: !inLocal,
      record: { ...first },
      request: { ...plainDeliveryValue({ ...request, attachments: undefined }),
        attachments: (request.attachments || []).map(({ name, mime, size, stagedFile }) =>
          plainDeliveryValue({ name, mime, size, stagedFile })) },
      attachments: (attachments || []).map(plainDeliveryValue)
    };
    const committed = await new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), waitMs);
      deliveryStore('readwrite', store => store.put(entry)).then(() => true, () => false).then(ok => {
        clearTimeout(timer);
        resolve(ok);
      });
    });
    deliveryTimings.mark(cmdId, 'saved');
    S.sendTimings?.mark(cmdId, 'saved');
    if (!committed && (!inLocal || request.attachments?.length)) {
      dropOutbox(cmdId);
      return false;
    }
    const now = S.threadsCache[tid]?.cloudSend;
    if (now?.cmdId === cmdId && now.state === 'sending' && now.stage === 'saving') {
      saveDelivery(tid, { ...now, stage: 'transit', durable: committed, text: 'Sending to the computer.' });
      renderChatView();
      renderDeliverySurfaces();
    }
    return true;
  }

  // Local elapsed times per command since the tap: numbers only, never text, ids or file names.
  const deliveryTimings = (() => {
    const records = new Map();
    const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
    return {
      begin(cmdId, start) {
        records.set(cmdId, { start: Number(start) || clock(), times: {} });
        if (records.size > 128) records.delete(records.keys().next().value);
      },
      mark(cmdId, field) {
        const r = records.get(cmdId);
        if (r && ['rendered', 'saved', 'transit', 'received', 'queued', 'starting', 'settled'].includes(field)) {
          r.times[field] ??= Math.max(0, Math.round(clock() - r.start));
        }
      },
      snapshot: () => Array.from(records.values(), r => ({ ...r.times }))
    };
  })();

  // New-session drafts wait for their ids one by one (js/sidebar.js pendingNewSessionBinds, keyed by draft).
  function pendingBindOf(draftId) {
    if (S.pendingNewSessionBinds) return S.pendingNewSessionBinds.get(draftId) || null;
    return S.pendingNewSessionBind?.draftThreadId === draftId ? S.pendingNewSessionBind : null;
  }

  function dropPendingBind(draftId) {
    if (S.pendingNewSessionBinds) S.pendingNewSessionBinds.delete(draftId);
    else if (S.pendingNewSessionBind?.draftThreadId === draftId) S.pendingNewSessionBind = null;
  }

  function deliveryThreadOf(cmdId) {
    for (const [tid, thread] of Object.entries(S.threadsCache || {})) {
      if (thread?.cloudSend?.cmdId === cmdId) return tid;
    }
    return '';
  }

  function pcHoldsDelivery(d) {
    return Boolean(d && DELIVERY_PC_STAGES.includes(d.stage) &&
      !['failed', 'cancelled', 'uncertain', 'checking'].includes(d.state));
  }

  // Where one prompt is, from evidence only: the PC's own receipt, this device's outbox, or nothing yet.
  function deliveryStage(d) {
    if (!d) return '';
    if (['failed', 'cancelled', 'uncertain'].includes(d.state)) return 'attention';
    if (S.outbox?.some(c => c.id === d.cmdId)) return 'saved';
    if (d.stage === 'saving') return 'saving';
    return pcHoldsDelivery(d) ? d.stage : 'transit';
  }

  // The session list's one-word answer for a session's waiting prompt (js/sidebar.js), or null.
  function deliverySummary(tid) {
    const stage = deliveryStage(S.threadsCache?.[tid]?.cloudSend);
    return stage ? { stage, label: DELIVERY_STAGE_LABELS[stage] } : null;
  }

  function deliveryPcName(deviceId) {
    const id = String(deviceId || '');
    const row = id && (S.appState?.rows || []).find(r => r && r.deviceId === id && r.deviceName);
    return String(row?.deviceName || '').trim().slice(0, 60) || 'the computer';
  }

  function saveDelivery(tid, record) {
    const thread = S.threadsCache[tid];
    if (!thread) return;
    thread.cloudSend = record;
    if (record.message) {
      try {
        localStorage.setItem(deliveryKey + record.cmdId, JSON.stringify({ ...record, tid, provider: thread.provider }));
      } catch {
        // Said only when the durable outbox does not hold the prompt either (while it is being written, the send
        // itself answers for a failure: storeDeliveryBeforeSend).
        if (!record.durable && record.stage !== 'saving') {
          S.showToast?.('Storage full. Keep this tab open until the computer confirms your prompt.');
        }
      }
    }
    S.persistCache();
  }

  function clearDelivery(tid, cmdId) {
    if (!cmdId) return;
    clearTimeout(deliveryTimers.get(cmdId));
    deliveryTimers.delete(cmdId);
    deliveryFiles.delete(cmdId);
    deliveryTimings.mark(cmdId, 'settled');
    try { localStorage.removeItem(deliveryKey + cmdId); } catch {}
    dropOutbox(cmdId);
    const thread = S.threadsCache[tid];
    if (thread?.cloudSend?.cmdId === cmdId) {
      delete thread.cloudSend;
      S.persistCache();
      renderDeliverySurfaces();
    }
  }

  // The session list and the tab strip say where a waiting prompt is: both follow a change of stage. After the
  // current step, once: a delivery can be cleared in the middle of a draft's bind (js/sidebar.js), and a burst of
  // receipts is one redraw.
  let deliverySurfacesQueued = false;
  function renderDeliverySurfaces() {
    if (deliverySurfacesQueued) return;
    deliverySurfacesQueued = true;
    Promise.resolve().then(() => {
      deliverySurfacesQueued = false;
      S.renderIdeSidebar?.();
      S.syncAndRenderEditorTabs?.();
    });
  }

  // Cancel for one prompt the PC holds and has not started: that command only. A turn the session is already running
  // is not touched (Stop does that). The PC's answer says whether it was in time.
  function cancelHeldDelivery(tid) {
    const saved = S.threadsCache[tid]?.cloudSend;
    if (!saved?.cmdId || saved.state === 'cancelled') return;
    S.cancelledSendIds ??= new Set();
    S.cancelledSendIds.add(saved.cmdId);
    if (S.cancelledSendIds.size > 256) S.cancelledSendIds.delete(S.cancelledSendIds.values().next().value);
    clearTimeout(deliveryTimers.get(saved.cmdId));
    deliveryTimers.delete(saved.cmdId);
    if (tid.startsWith('draft-new-')) {
      dropPendingBind(tid);
      forgetGroupingDraftStart(tid);
    }
    saveDelivery(tid, { ...saved, state: 'cancelled', text: 'Cancel requested. Waiting for the computer to confirm.' });
    requestDeliveryCancel(saved);
    renderChatView();
    renderDeliverySurfaces();
  }

  // A v1 receipt from the PC: transport.js calls this on the first receipt and on every update, the watcher with a
  // status lookup, Stop with the cancel's answer. Revisions only go up, and a receipt for another command or from
  // another PC changes nothing. A receipt alone never reads as Running (that comes from the verified start result or
  // the session's own stream), and a late one never revives a prompt the owner cancelled.
  function noteDeliveryProgress(cmdId, receipt) {
    const id = String(cmdId || '');
    const tid = id ? deliveryThreadOf(id) : '';
    const saved = tid ? S.threadsCache[tid].cloudSend : null;
    const state = String(receipt?.state || '');
    if (!saved || Number(receipt?.deliveryVersion) !== 1) return false;
    if (!DELIVERY_PC_STAGES.includes(state) && !DELIVERY_TERMINAL.includes(state)) return false;
    if (receipt.cmdId && receipt.cmdId !== id) return false;
    const deviceId = String(receipt.deviceId || '').trim().slice(0, 160);
    if (saved.deviceId && deviceId && deviceId !== saved.deviceId) return false;
    const revision = Number(receipt.revision) || 0;
    if (revision <= Number(saved.revision || 0)) return false;
    deliveryTimings.mark(id, state);
    const known = { revision, receiptState: state, ...(deviceId ? { deviceId } : {}) };
    patchOutbox(id, known);
    const next = { ...saved, ...known };
    if (['cancelled', 'failed'].includes(saved.state)) {
      if (saved.state === 'cancelled') {
        next.text = state === 'cancelled' ? 'Cancelled before it started. Your prompt is saved.'
          : state === 'done' ? 'Stop came too late: the computer had already started this prompt. Check the session.'
          : state === 'failed' ? 'Cancelled. The prompt did not start. Your prompt is saved.'
          : saved.text;
      }
      saveDelivery(tid, next);
      renderChatView();
      return true;
    }
    if (DELIVERY_PC_STAGES.includes(state)) {
      const pc = deliveryPcName(deviceId || saved.deviceId);
      const why = String(receipt.reason || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      next.stage = state;
      // The PC holds it: nothing about it is unconfirmed any more.
      if (['checking', 'uncertain', 'delayed'].includes(saved.state)) next.state = 'waiting';
      next.text = state === 'received' ? `Received by ${pc}. Waiting to start.`
        : state === 'queued' ? `Queued on ${pc}${why ? ': ' + why : '.'}`
        : `Starting on ${pc}.`;
      saveDelivery(tid, next);
      renderChatView();
      renderDeliverySurfaces();
      if (!deliveryInFlight.has(id) && !deliveryChecks.has(id)) watchCloudDraft(tid, id, saved.started);
      return true;
    }
    saveDelivery(tid, next);
    // Its own request is still open: that answer (the original final shape) settles it.
    if (!deliveryInFlight.has(id)) settleDeliveryReceipt(tid, id, receipt);
    return true;
  }

  // A terminal receipt read outside the send's own request (after a reload, a lost reply, a Stop). `done` carries
  // the verified start result; `uncertain` is never a reason to send again.
  function settleDeliveryReceipt(tid, cmdId, receipt) {
    const outcome = receipt.outcome && typeof receipt.outcome === 'object' ? receipt.outcome : null;
    if (receipt.state === 'cancelled') {
      const saved = S.threadsCache[tid]?.cloudSend;
      if (!saved || saved.cmdId !== cmdId) return true;
      clearTimeout(deliveryTimers.get(cmdId));
      deliveryTimers.delete(cmdId);
      saveDelivery(tid, { ...saved, state: 'cancelled', text: 'Cancelled before it started. Your prompt is saved.' });
      renderChatView();
      renderDeliverySurfaces();
      return true;
    }
    const result = receipt.state === 'done' ? { ok: true, ...(outcome || {}) }
      : receipt.state === 'failed'
        ? { ...(outcome || {}), ok: false,
            error: outcome?.error || receipt.error || 'The computer could not start this prompt.' }
        : { ok: false, blocked: 'delivery_unknown' };
    return settleDelivery(tid, cmdId, result);
  }

  // Stop for a prompt the PC may hold: the same PC is asked to cancel that one command. Its answer is a receipt.
  function requestDeliveryCancel(saved) {
    const pc = saved?.deviceId || saved?.targetDeviceId;
    if (!pc || saved.v !== 1 || saved.stage === 'saving' || typeof S.cancelDelivery !== 'function') return;
    Promise.resolve().then(() => S.cancelDelivery(pc, saved.cmdId)).then(receipt => {
      if (receipt) noteDeliveryProgress(saved.cmdId, receipt);
    }, () => {});
  }

  function movePendingDelivery(from, to, certain) {
    const saved = S.threadsCache[from]?.cloudSend;
    if (!saved || from === to) return;
    if (certain) {
      clearDelivery(from, saved.cmdId);
      return;
    }
    // An early run can still fail before it accepts the prompt. Follow its real ID
    // while keeping the draft's recovery details and the same receipt.
    clearTimeout(deliveryTimers.get(saved.cmdId));
    deliveryTimers.delete(saved.cmdId);
    delete S.threadsCache[from].cloudSend;
    saveDelivery(to, { ...saved, originalDraftId: from });
    watchCloudDraft(to, saved.cmdId, saved.started);
  }

  function receiptFailed(r) {
    return [r, r?.result].some(v => v?.ok === false || v?.started === false || v?.status === 'error');
  }

  function deliveryUncertain(r) {
    return [r, r?.result].some(v => v?.reason === 'steer_unconfirmed' ||
      /command execution timed out/i.test(v?.error || '') ||
      ['dispatch_uncertain', 'duplicate_or_uncertain', 'delivery_unknown', 'start_uncertain'].includes(v?.blocked));
  }

  function receiptSessionId(receipt) {
    return [receipt?.threadId, receipt?.id, receipt?.sessionId, receipt?.result?.threadId, receipt?.result?.id,
      receipt?.result?.sessionId, receipt?.result?.opened?.id]
      .map(id => S.cleanTargetThreadId(id || '')).find(Boolean) || '';
  }

  function restoreHistoryAfterSend(tid, receipt) {
    if ([receipt, receipt?.result].some(r => r?.skipped || r?.queued || r?.accepted === false || r?.duplicate)) return;
    if (receipt?.historyRestoreFailed) {
      S.showToast('Message sent. Use Move to recent to bring the session back.');
      return;
    }
    const resumed = S.appState?.rows?.find(r => r.id === tid);
    if (!resumed || !(resumed.archived || S.prefs.historyTabs?.includes(tid))) return;
    resumed.archived = false;
    resumed.lastWorkedAt = Date.now();
    S.noteRowOverride(tid, { archived:false, lastWorkedAt:resumed.lastWorkedAt });
    S.prefs.historyTabs = (S.prefs.historyTabs || []).filter(id => id !== tid);
    if (S.prefs.sidebarFilter === 'archived') S.prefs.sidebarFilter = 'all';
    if (S.prefs.sessStatus === 'archived') S.prefs.sessStatus = 'all';
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.persistCache();
    S.renderIdeSidebar();
    S.renderSessionsView?.();
  }

  // A file send is stored with a workstation path after the original prompt.
  // Compare the prompt and the complete list of file names, never a substring
  // of the prompt or a matching name in arbitrary text.
  function matchesSentPrompt(saved, message) {
    if (message?.role !== 'user' || message.optimistic ||
        !(Date.parse(message.createdAt) >= saved.started)) return false;
    const prompt = saved.sentPrompt ?? saved.rawText;
    if (!prompt) return false;
    const text = String(message.text || '').trim().replace(/\r\n/g, '\n');
    const expected = prompt.replace(/\r\n/g, '\n');
    const names = saved.sentFileNames ?? [
      ...(saved.refs || []).filter(f => f.stagedFile).map(f => f.name),
      ...(saved.reattach || [])
    ];
    if (!names.length) return text === expected;
    const prefix = expected + '\n\n[Attached Files saved on workstation]:\n';
    if (!text.startsWith(prefix)) return false;
    const files = Array.from(text.slice(prefix.length).matchAll(/^- (.+?): `[^`\n]+`$/gm), m => m[1]);
    return files.length === names.length && files.every((name, i) => name === names[i]);
  }

  function settleDelivery(tid, cmdId, receipt) {
    const thread = S.threadsCache[tid];
    const saved = thread?.cloudSend;
    if (!saved || saved.cmdId !== cmdId || saved.state === 'cancelled') return true;
    const isNew = tid.startsWith('draft-new-');
    const run = isNew && S.appState?.activeDirectRuns?.find(r => r?.draftId === tid && r.provider === thread.provider);
    const failed = receiptFailed(receipt);
    const uncertain = deliveryUncertain(receipt);
    const real = isNew && !failed && !uncertain && receiptSessionId(receipt);
    if (real) {
      if (receipt && !failed) S.showRenewalDecision?.(receipt);
      // A result that names another draft, command or PC is not this prompt's (js/sidebar.js refuses the bind): the
      // prompt keeps its saved copy and its place.
      const mine = [receipt, receipt?.result].every(r => !r ||
        ((!r.draftId || r.draftId === (saved.originalDraftId || tid)) && (!r.cmdId || r.cmdId === cmdId) &&
          (!r.deviceId || !saved.deviceId || r.deviceId === saved.deviceId)));
      if (mine && S.bindDraftThreadToRealSession(tid, real, thread.provider, { certain: true, cmdId }) !== false) {
        clearDelivery(tid, cmdId);
        clearDelivery(real, cmdId);
        return true;
      }
    }
    if (run && !failed && !uncertain && S.cleanTargetThreadId(run.threadId || '')) {
      // The PC's run list names this draft: exact, though the run can still die before its first message.
      S.bindDraftThreadToRealSession(tid, run.threadId, thread.provider, { certain: false, exact: true, cmdId });
      return true;
    }
    // The host can write the turn before the socket carrying its reply drops.
    // Only a new, non-optimistic prompt in this exact thread counts.
    const logged = !isNew && (!failed || uncertain) && !S.outbox?.some(c => c.id === cmdId) &&
      thread.messages?.some(m => matchesSentPrompt(saved, m));
    if (logged || (!failed && !isNew && !uncertain && !receipt?.skipped && !receipt?.result?.skipped &&
        (receipt?.ok === true || receipt?.started === true))) {
      clearDelivery(tid, cmdId);
      restoreHistoryAfterSend(tid, receipt);
      renderChatView();
      return true;
    }
    // The socket can time out before the host posts its receipt. Give that
    // receipt and the transcript time to arrive before offering a resend.
    if (uncertain && !['checking', 'uncertain'].includes(saved.state)) {
      saveDelivery(tid, { ...saved, state: 'checking', checkUntil: Date.now() + 30000,
        text: 'Checking whether the computer received your prompt...' });
      renderChatView();
      if (!isNew) S.fetchThreadDetail?.(tid, thread.provider, { backgroundRefresh: true })?.catch(() => {});
      return false;
    }
    const unconfirmed = uncertain || (saved.state === 'checking' && !failed);
    if (unconfirmed && Date.now() < saved.checkUntil) return false;
    if (failed || unconfirmed) {
      if ((isNew || saved.originalDraftId) && !unconfirmed) {
        dropPendingBind(saved.originalDraftId || tid);
        forgetGroupingDraftStart(saved.originalDraftId || tid);
      }
      const reason = receipt?.blocked === 'missing_provider'
        ? 'The computer could not load the available accounts. Check Accounts & Usage and try again.'
        : receipt?.error || receipt?.result?.error || 'The computer declined the request.';
      const text = unconfirmed ? 'Delivery unconfirmed. Check the session before resending.' :
        (isNew ? 'Session could not start. ' : 'Message did not start. ') + reason;
      if (saved.state !== 'uncertain' || !unconfirmed) {
        saveDelivery(tid, { ...saved, state: unconfirmed ? 'uncertain' : 'failed', text });
        renderChatView();
        S.showToast?.(text);
      }
      return !unconfirmed;
    }
    return false;
  }

  function watchCloudDraft(tid, cmdId, resumeAt = 0) {
    const thread = S.threadsCache[tid];
    if (!thread || !cmdId || deliveryTimers.has(cmdId) || thread.cloudSend?.state === 'cancelled') return;
    const started = resumeAt || Date.now();
    if (!resumeAt) {
      saveDelivery(tid, { cmdId, started, state: 'waiting', text: 'Queued. Waiting for the computer to confirm this session.' });
      renderChatView();
    }
    const current = () => S.threadsCache[tid]?.cloudSend?.cmdId === cmdId;
    const check = async () => {
      deliveryTimers.delete(cmdId);
      deliveryChecks.add(cmdId);
      try {
        await look();
      } finally {
        deliveryChecks.delete(cmdId);
      }
    };
    const look = async () => {
      if (!current()) return;
      const waitingHere = S.outbox?.some(c => c.id === cmdId);
      // The same PC is asked first (delivery protocol v1): a lookup, never another send. The cloud result stays the
      // answer for a send that went through the cloud queue or to an older PC.
      const before = S.threadsCache[tid].cloudSend;
      const pc = before.v === 1 ? before.deviceId || before.targetDeviceId : '';
      if (!waitingHere && pc && typeof S.readDeliveryStatus === 'function') {
        const status = await Promise.resolve().then(() => S.readDeliveryStatus(pc, cmdId)).catch(() => null);
        if (!current()) return;
        if (status) noteDeliveryProgress(cmdId, status);
        if (!current()) return;
      }
      const held = pcHoldsDelivery(S.threadsCache[tid].cloudSend);
      const receipt = waitingHere || held ? null : await S.readCloudSendResult(cmdId);
      if (!current() || S.threadsCache[tid].cloudSend.state === 'failed') return;
      if (settleDelivery(tid, cmdId, receipt)) return;
      const age = Date.now() - started;
      const saved = S.threadsCache[tid].cloudSend;
      if (age >= 30000 && !pcHoldsDelivery(saved) && !['failed', 'delayed', 'uncertain', 'checking'].includes(saved.state)) {
        const offline = S.outbox?.some(c => c.id === cmdId);
        const text = offline ? 'Offline. This prompt is queued on this device.' :
          'Still waiting for confirmation. Check the session before resending.';
        saveDelivery(tid, { ...saved, state: 'delayed', text });
        renderChatView();
      }
      // A prompt the PC holds (queued behind a turn or an account limit) is followed for a day, slowly.
      if (age < 15 * 60000 || (pcHoldsDelivery(saved) && age < 24 * 3600000)) {
        deliveryTimers.set(cmdId, setTimeout(check, saved.state === 'checking' || age < 30000 ? 5000 : age < 90000 ? 15000 : 60000));
      }
    };
    deliveryTimers.set(cmdId, setTimeout(check, 3000));
  }

  function noteSendFlushed(item, res) {
    const tid = (item.draftThreadId && S.realIdBoundFromDraft?.(item.draftThreadId)) || item.draftThreadId || item.threadId;
    const saved = S.threadsCache[tid]?.cloudSend;
    if (!saved || saved.cmdId !== item.id || saved.state === 'cancelled') return;
    if (res.mode === 'queued' || res.mode === 'cloud') {
      const text = res.mode === 'queued' ? 'Saved on this device. It sends when the connection is back.'
        : 'Queued. Waiting for the computer to confirm.';
      saveDelivery(tid, { ...saved, state: 'waiting', stage: 'transit', text });
      watchCloudDraft(tid, item.id, saved.started);
      renderChatView();
    } else {
      if (!settleDelivery(tid, item.id, res.out || res)) watchCloudDraft(tid, item.id, saved.started);
    }
  }

  function deliveryStatus(tid) {
    const d = S.threadsCache[tid]?.cloudSend;
    if (!d) return [];
    const offline = S.outbox?.some(c => c.id === d.cmdId);
    const recover = d.message && ['failed', 'delayed', 'uncertain', 'cancelled'].includes(d.state);
    const button = (action, label) => '<button type="button" class="btn" data-delivery-action="' + action +
      '" data-delivery-id="' + S.esc(d.cmdId) + '" data-delivery-thread="' + S.esc(tid) + '">' + label + '</button>';
    // A prompt the PC holds but has not started can be cancelled there (Stop does the same).
    const actions = offline ? button('cancel', 'Cancel queued send') : recover
      ? button('restore', 'Restore draft') + ' ' + button('dismiss', 'Dismiss')
      : pcHoldsDelivery(d) ? button('cancel', 'Cancel') : '';
    const preview = recover ? '<details><summary>Saved prompt</summary><div class="turn-text">' +
      S.esc(d.message.text) + '</div></details>' : '';
    // One status per prompt: it names its command and the message it belongs to, whatever else the session shows.
    const html = '<div class="turn-bubble" role="status" data-cloud-send="' + S.esc(d.state) +
      '" data-delivery-stage="' + S.esc(deliveryStage(d)) + '" data-delivery-cmd="' + S.esc(d.cmdId) +
      '" data-delivery-message="' + S.esc(d.message?.id || '') + '">' +
      S.esc(d.text) + preview + (actions ? '<div>' + actions + '</div>' : '') + '</div>';
    return [{ key: 'cloud-send:' + tid, sig: html, html, stepSpecs: null }];
  }

  async function handleDeliveryAction(ev) {
    const btn = ev.target?.closest?.('[data-delivery-action]');
    if (!btn || S.isPinLocked?.()) return;
    const { deliveryThread: tid, deliveryId: cmdId, deliveryAction: action } = btn.dataset;
    // After a reload the file bodies come back from the durable outbox: a restore waits for them.
    if (action === 'restore' && !deliveryFiles.has(cmdId)) await deliveryOutboxReady;
    const thread = S.threadsCache[tid];
    const saved = thread?.cloudSend;
    if (!saved || saved.cmdId !== cmdId) return;
    if (action === 'cancel') {
      if (S.outbox.some(c => c.id === cmdId)) stopActiveSession(tid);
      else if (pcHoldsDelivery(saved)) cancelHeldDelivery(tid);
      return;
    }
    if (action === 'restore') {
      const newDraft = tid.startsWith('draft-new-') || saved.originalDraftId;
      if (newDraft) {
        flushComposerDraftSave();
        if (getSavedNewDraftLinkMeta().hasContent) {
          S.showToast('Finish or clear the current new draft before restoring this prompt.');
          return;
        }
        if (!S.canStartProviderSession(thread.provider)) {
          S.showToast('This provider is unavailable. Your prompt is saved.');
          return;
        }
        S.enterNewSessionMode(thread.provider, { parentId: saved.parentId || '', groupId: saved.groupId || '',
          repoPrefix: sanitizeSavedDraftRepoPrefix(saved.repoPrefix) });
        S.newDraftModelOverride = sanitizeSavedDraftModelOverride(saved.modelOverride);
      } else if (saved.pickedExistingAccountId) {
        const cfg = S.prefs.threadModelConfig?.[tid];
        if (cfg?.accountId === saved.pickedExistingAccountId && !cfg.accountPickedAt) {
          cfg.accountPickedAt = saved.accountPickedAt || Date.now();
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      }
      const atts = deliveryFiles.get(cmdId) || saved.refs || [];
      const missing = deliveryFiles.has(cmdId) ? [] : saved.reattach || [];
      mergeIntoComposerDraft(newDraft ? COMPOSER_DRAFT_NEW_KEY : tid,
        saved.rawText, atts);
      if (missing.length) S.showToast('Reattach these files before sending: ' + missing.join(', '));
    }
    clearDelivery(tid, cmdId);
    thread.messages = (thread.messages || []).filter(m => !m.optimistic || m.id !== saved.message?.id);
    S.persistCache();
    renderChatView(true);
    updateComposerActionButton();
  }

  function resumeDeliveries() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(deliveryKey)) continue;
        const d = S.loadJson(key, null);
        if (!d?.tid || !d.message || !d.cmdId || key !== deliveryKey + d.cmdId) continue;
        const thread = S.threadsCache[d.tid] ||= { id: d.tid, provider: d.provider, messages: [d.message] };
        if (!thread.cloudSend || thread.cloudSend.started <= d.started) thread.cloudSend = d;
      }
    } catch {}
    for (const [id, thread] of Object.entries(S.threadsCache)) resumeDelivery(id, thread);
    deliveryOutboxReady = resumeOutbox().catch(() => {});
  }

  function resumeDelivery(id, thread) {
    const saved = thread?.cloudSend;
    if (!saved?.started || ['failed', 'cancelled'].includes(saved.state)) return;
    // The page went away while the prompt was still being saved: it was never transmitted (that only happens after
    // the save), so this is a known outcome, not an uncertain one. A younger record can be another window's send.
    if (saved.stage === 'saving' && Date.now() - saved.started > 10000 && !S.outbox?.some(c => c.id === saved.cmdId)) {
      saveDelivery(id, { ...saved, state: 'failed', text: 'This prompt was saved on this device but never sent. Restore it to send it.' });
      return;
    }
    // A draft still waiting for its session is known again by its own command and draft ids.
    const draftId = saved.originalDraftId || (id.startsWith('draft-new-') ? id : '');
    if (draftId === id && S.pendingNewSessionBinds && !S.pendingNewSessionBinds.has(id)) {
      S.pendingNewSessionBinds.set(id, {
        draftThreadId: id, provider: thread.provider, targetDeviceId: saved.deviceId || saved.targetDeviceId || '',
        cmdId: saved.cmdId, groupId: saved.groupId || '', parentId: saved.parentId || '', knownIds: new Set(),
        accountChoice: S.accountStartChoice?.(thread.provider, saved.modelOverride?.accountId || '',
          saved.modelOverride, saved.rawText, saved.parentId),
        createdAt: saved.started
      });
    }
    watchCloudDraft(id, saved.cmdId, saved.started);
  }

  // After a reload: file bodies come back from the durable outbox, a prompt localStorage had no room for comes back
  // whole (as unconfirmed: the watcher asks the PC, nothing is sent), and a record left by a finished delivery goes.
  async function resumeOutbox() {
    const entries = (await deliveryStore('readonly', store => store.getAll())) || [];
    for (const e of entries) {
      if (!e?.cmdId) continue;
      let live = false;
      try { live = localStorage.getItem(deliveryKey + e.cmdId) !== null; } catch {}
      if (!live) live = Boolean(deliveryThreadOf(e.cmdId));
      if (!live && e.primary && e.record?.message && e.tid) {
        const thread = S.threadsCache[e.tid] ||= { id: e.tid, provider: e.provider, messages: [e.record.message] };
        if (!thread.cloudSend) {
          thread.cloudSend = { ...e.record, durable: true, ...(e.record.stage === 'saving' ? { stage: 'transit', state: 'waiting',
            text: 'Checking whether the computer received your prompt...' } : {}) };
          resumeDelivery(e.tid, thread);
          renderChatView();
          live = true;
        }
      }
      if (!live) {
        dropOutbox(e.cmdId);
        continue;
      }
      if (Array.isArray(e.attachments) && e.attachments.length && !deliveryFiles.has(e.cmdId)) {
        deliveryFiles.set(e.cmdId, e.attachments);
      }
    }
  }

  // The connection or the page is back: every waiting prompt is looked up now, not at its next slow tick.
  function recheckDeliveries() {
    for (const [id, thread] of Object.entries(S.threadsCache || {})) {
      const saved = thread?.cloudSend;
      if (!saved?.cmdId || ['failed', 'cancelled'].includes(saved.state) || deliveryInFlight.has(saved.cmdId) ||
          deliveryChecks.has(saved.cmdId) || Date.now() - Number(saved.started || 0) > 24 * 3600000) continue;
      clearTimeout(deliveryTimers.get(saved.cmdId));
      deliveryTimers.delete(saved.cmdId);
      watchCloudDraft(id, saved.cmdId, saved.started);
    }
  }

  // Paint the message before rebuilding account cards, session rows and tabs.
  // Several quick sends need only one refresh of those shared views.
  let pendingSendRefresh = false;
  function refreshAfterSend() {
    if (pendingSendRefresh) return;
    pendingSendRefresh = true;
    const flush = () => {
      if (!pendingSendRefresh) return;
      pendingSendRefresh = false;
      if (S.isPinLocked?.()) return;
      S.syncAndRenderEditorTabs?.();
      S.renderSessionsView?.();
      S.renderIdeSidebar?.();
      S.updateAppBadgeCount?.(false);
    };
    if (typeof requestAnimationFrame !== 'function' || document.hidden) setTimeout(flush, 0);
    else requestAnimationFrame(() => setTimeout(flush, 0));
  }

  async function submitComposerPrompt(submitOpts = {}) {
    const tappedAt = performance.now();
    closeSlashPopover();
    closeComposerPlusMenu();
    stopVoiceDictation({ abortImmediately: true });
    const inp = S.$('composer-input');
    if (!inp) return;
    // The selected session changed since the box was last bound (no render in between): the box holds text
    // typed for another session. Put it back with that session and show this one instead of sending.
    const raced = syncComposerDraftBinding();
    if (raced) {
      renderChatView();
      if (raced === 'moved') S.showToast('Unsent text kept with the session it was typed in');
      return;
    }
    // A session listed read-only (Codex since Codex Phase 4) is never sent to; the text stays in the box.
    if (!S.isNewSessionMode?.() && isReadOnlySession(S.prefs.selectedThreadId)) {
      S.showToast(readOnlySessionNote(S.prefs.selectedThreadId));
      return;
    }
    // A Codex pill tapped just before Send: its command reaches the PC first, so this message's turn runs at the
    // level the pill shows. When the PC did not take the choice the message is not sent (it would run at the level
    // the owner had just moved away from); the text stays in the box.
    const pillSid = S.isNewSessionMode?.() ? '' : String(S.prefs.selectedThreadId || '');
    if (pillSid && codexAccessPending.has(pillSid)) {
      let pillTook = false;
      try {
        pillTook = (await codexAccessPending.get(pillSid)) === true;
      } catch {}
      if (String(S.prefs.selectedThreadId || '') !== pillSid || S.isNewSessionMode?.()) return;
      if (!pillTook) {
        S.showToast('How much this session asks did not change, so your message was not sent. It is still in the box.');
        return;
      }
    }
    const draftOwnerKey = composerDraftBoundKey !== null ? composerDraftBoundKey : currentComposerDraftKey();
    const sendBtn = S.$('composer-send-btn');
    const rawText = inp.value.trim();
    if (!rawText && composerAttachments.length === 0) {
      // Stop is a separate phone action, including while a double tap is settling.
      if (S.isPhoneHome()) return;
      if (
        sendBtn?.classList.contains('is-stop') ||
        isSessionActivelyRunning(S.prefs.selectedThreadId) ||
        isSessionHeldForAnswer(S.prefs.selectedThreadId)
      ) {
        await stopActiveSession();
      }
      return;
    }

    const activeRowPre = (S.appState?.rows || []).find((r) => r.id === S.prefs.selectedThreadId) || null;
    const isNewPre = Boolean(
      S.isNewSessionComposerMode(S.prefs.composerMode) ||
        !S.prefs.selectedThreadId ||
        S.prefs.selectedThreadId === '__new__' ||
        S.prefs.selectedThreadId === '__home__'
    );

    if (!isNewPre && S.threadsCache[S.prefs.selectedThreadId]?.cloudSend?.message) {
      S.showToast('A previous prompt still needs confirmation. Check its delivery status first.');
      return;
    }

    // Phase 2: intercept /recommend [prompt] and meta recommendation questions locally (0 tokens burned)
    if (!submitOpts?.bypassMetaRecommend) {
      const recSlashMatch = rawText.match(/^\/recommend(?:\s+([\s\S]*))?$/i);
      if (recSlashMatch) {
        const restPrompt = String(recSlashMatch[1] || '').trim();
        inp.value = restPrompt;
        resizeComposerInput(inp);
        updateComposerActionButton();
        scheduleComposerDraftSave();
        openComposerRecommendCard({ source: 'slash', fromMetaPrompt: false });
        return;
      }
      if (composerAttachments.length === 0 && typeof S.classifyPromptIntent === 'function') {
        const preIntent = S.classifyPromptIntent(rawText, {
          activeRow: activeRowPre,
          isNewDraft: isNewPre,
          attachments: composerAttachments
        });
        if (preIntent?.isMetaRecommendationQuery) {
          openComposerRecommendCard({ source: 'meta-prompt', fromMetaPrompt: true });
          return;
        }
      }
    }

    // Intercept standalone local IDE action slash commands so they execute directly
    if (composerAttachments.length === 0 && /^\/[a-z-]+$/i.test(rawText)) {
      const cmdMatch = SLASH_COMMAND_CATALOG.find(
        (c) => c.kind === 'action' && c.id.toLowerCase() === rawText.toLowerCase()
      );
      if (cmdMatch) {
        slashPopoverItems = [cmdMatch];
        slashPopoverTrigger = { mode: 'slash', query: cmdMatch.id.slice(1), startIdx: 0, endIdx: inp.value.length };
        await applySlashPopoverSelection(0);
        return;
      }
    }

    // A new session for a provider that starts only where a PC runs it (Codex): with none that can start it now (the
    // PC went away, another PC was chosen, the account signed out) nothing is sent, as that provider or any other; the
    // text stays in the box.
    const phoneTarget = isNewPre && S.isPhoneHome() && S.isNewSessionMode() ? phoneDraftDestination() : null;
    if (phoneTarget?.problem) {
      blockPhoneSend(phoneTarget.problem);
      if (!isPhoneSettingsSheetOpen()) openPhoneSettingsSheet('route');
      return;
    }
    let choice = phoneTarget && phoneDraftChoice(phoneTarget, rawText);
    // An online PC can check fresh capacity when it accepts the command. Never use this
    // path to bypass an explicit account, an unavailable host or incompatible files.
    if (choice?.code === 'stale' && choice.fallback && !choice.fallback.pinned && phoneTarget.host?.online === true) {
      refreshPhoneAvailability();
      choice = choice.fallback;
    }
    if (choice?.problem) {
      blockPhoneSend(choice.problem, choice.stale);
      if (!isPhoneSettingsSheetOpen()) openPhoneSettingsSheet('auto');
      return;
    }
    const newProvPre = choice?.provider || S.newSessionProviderOfMode(S.prefs.composerMode);
    if (newProvPre && !S.LIVE_PROVIDERS.includes(newProvPre) && S.canStartProviderSession && !S.canStartProviderSession(newProvPre)) {
      S.showToast?.(`${S.codexStartBlockedNote?.() || 'No PC can start this session right now.'} Your draft is kept.`);
      return;
    }

    hideComposerRecommendCard();

    const repoRefs = composerAttachments.filter((a) => a.kind === 'repo');
    const fileRefs = composerAttachments.filter((a) => a.kind !== 'repo');
    const targetDevPre = phoneTarget ? phoneTarget.deviceId : isNewPre
      ? S.prefs.composerTargetDevice && S.prefs.composerTargetDevice !== 'auto'
        ? S.prefs.composerTargetDevice
        : ''
      : activeRowPre?.deviceId || '';
    const liveWsPre = S.hasLiveAttachmentTransport(targetDevPre);
    let preparedFileAttachments = fileRefs.map((f) => ({
      name: f.name,
      mime: f.mime,
      size: f.size,
      dataUrl: f.dataUrl || '',
      textContent: f.textContent || '',
      ...(f.stagedFile ? { stagedFile: f.stagedFile } : {})
    }));
    if (fileRefs.length > 0 && (!liveWsPre && (!S.isHeadlessBrowser || window.__THEO_TEST_FORCE_TRANSPORT_MODE === 'cloud'))) {
      preparedFileAttachments = S.compactAttachmentsForCloudFallback(preparedFileAttachments);
      if (S.calcAttachmentsPayloadChars(preparedFileAttachments) > S.MAX_CLOUD_FALLBACK_CHARS) {
        renderComposerAttachments();
        S.showToast('Attachment exceeds 250 KB Cloud Store fallback limit (connect live Edge WS for up to 8 MB)');
        return;
      }
    }

    // Home's box is the shared new-session draft, and Home sends as Antigravity with no link. A draft typed for Claude,
    // or linked under a session or into a group, is not sent from here: its own new-session view opens, as its kept tab
    // opens it (provider, link and model back), with the text, and the owner sends from there (red-team rounds 3 and 4
    // on the last-tab fix: closing every tab leaves such a draft on Home, which sent it to Antigravity, unlinked; sending
    // it in place lost its link or model on the way). Nothing has changed yet at this point.
    if (S.prefs.selectedThreadId === '__home__' && !S.isNewSessionMode?.() && draftOwnerKey === COMPOSER_DRAFT_NEW_KEY) {
      // Saved first, so text just started on Home is classed as Home's (writeComposerDraftEntry).
      flushComposerDraftSave();
      const homeDraftProv = sharedNewDraftProvider();
      const homeDraftLink = homeDraftProv ? getSavedNewDraftLinkMeta() : null;
      if (
        homeDraftProv &&
        (/*parity:open_session_and_draft*/ /*codex:as-claude*/ homeDraftProv !== 'antigravity' ||
          homeDraftLink?.parentId ||
          homeDraftLink?.groupId ||
          homeDraftLink?.repoPrefix)
      ) {
        S.enterNewSessionMode?.(homeDraftProv);
        // A provider that cannot start a session right now (Codex with no PC that runs it) says so itself and opens
        // no view: the text stays in the box, unsent.
        if (S.isNewSessionMode?.() && S.newSessionProviderOfMode(S.prefs.composerMode) === homeDraftProv) {
          S.showToast?.('This draft is a new session of its own: check it here, then send.');
        }
        return;
      }
    }

    const sentAttachments = [...composerAttachments];
    // The PC a new session of this send starts on, when one is chosen or needed (set where the draft is made).
    let newSessionStartDev = '';
    const prevSelectedThreadId = S.prefs.selectedThreadId;
    const prevComposerMode = S.prefs.composerMode;
    const prevNewSessionGroupId = S.prefs.newSessionGroupId;
    const prevNewSessionParentId = S.prefs.newSessionParentId;
    const prevComposerRepoPrefix = String(S.prefs.composerRepoPrefix || '').trim();
    const prevOpenEditorTabs = Array.isArray(S.prefs.openEditorTabs) ? [...S.prefs.openEditorTabs] : [];
    const prevNewDraftModelOverride = S.newDraftModelOverride ? { ...S.newDraftModelOverride } : null;
    const prevActiveOpusRouteWorkload = S.activeOpusRouteWorkload || '';
    const optMsgId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    composerAttachments = [];
    renderComposerAttachments();

    inp.value = '';
    inp.style.height = 'auto';
    clearComposerDraft(draftOwnerKey);
    S.haptic(15);
    S.playChime('send');

    // One marked line per @workspace / @file chip above the typed words ("[Repo: theo (bhfirms/theo)]",
    // "[File: js/chat.js]"), so the PC's name cleaner (theo-hub data.js cleanSessionTitleText) and this page's
    // (sidebar.js sessionTitleFromPrompt) drop it as a whole line and the session is named by the typed words alone,
    // never "theo (bhfirms/theo) commence phase 8". Brackets and line breaks inside a name are taken out so the line
    // stays one line the cleaners can match; they read up to 2,000 characters of it (its leading space included).
    const contextHeader = repoRefs
      .map((r) => {
        const relMatch = String(r.repoPath || '').replace(/\\/g, '/').match(/\/bhfirms\/([^\n]+)$/i);
        const words = String(relMatch ? `${r.name} (bhfirms/${relMatch[1]})` : r.name || '')
          .replace(/\[/g, '(')
          .replace(/\]/g, ')')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 1990)
          .trim();
        return words ? `[${r.sizeLabel === 'file ref' ? 'File' : 'Repo'}: ${words}]\n` : '';
      })
      .join('');
    const attachDisplayLine = sentAttachments.length
      ? `\n\nAttached: ${sentAttachments.map((a) => a.name).join(', ')}`
      : '';
    const text = `${contextHeader}${rawText || (fileRefs.length ? `Please inspect the attached file(s): ${fileRefs.map((f) => f.name).join(', ')}` : '')}`.trim();

    const activeRow = (S.appState?.rows || []).find((r) => r.id === S.prefs.selectedThreadId);
    // A new session goes to the provider its mode names ('new-claude', 'new-codex'; any other mode, or Home's box,
    // is a new Antigravity session, as always); a reply goes to its session's own provider.
    const newModeProv = S.newSessionProviderOfMode(S.prefs.composerMode);
    const isNew = Boolean(
      newModeProv || !S.prefs.selectedThreadId || S.prefs.selectedThreadId === '__new__' || S.prefs.selectedThreadId === '__home__'
    );
    const provider = isNew
      ? choice?.provider || newModeProv || 'antigravity'
      : activeRow?.provider || S.threadsCache[S.prefs.selectedThreadId]?.provider || 'antigravity';
    const targetId = isNew ? '' : S.prefs.selectedThreadId;
    const modelCfg = choice?.modelCfg || S.getEffectiveSessionModelConfig(activeRow, provider, isNew);
    // An existing Claude chat whose account the owner picked in its own model picker since its last message sends
    // that account once (owner 2026-12-09, "build ideas #1 and #2"): the PC then runs it there instead of on the
    // account the chat was started on. One message only; after it the chat follows where that message ran.
    const existingModelCfg =
      !isNew && targetId && S.prefs.threadModelConfig && typeof S.prefs.threadModelConfig === 'object'
        ? S.prefs.threadModelConfig[targetId]
        : null;
    const accountMove = !isNew && /*parity:session_account_pill*/ provider === 'codex' && S.pendingCodexMove?.(targetId);
    if (accountMove && (submitOpts?.forceSend || submitOpts?.steer || isSessionActivelyRunning(targetId) ||
        isSessionHeldForAnswer(targetId) || activeRow?.queuedFollowUp || activeRow?.accountMark?.accountId !== accountMove.from)) {
      S.showToast('Check the session account and finish the current turn before switching. Your message is still here.');
      return;
    }
    const pickedExistingAccountId =
      /*parity:start_on_chosen_account*/ /*codex:none*/ provider === 'claude' &&
      existingModelCfg &&
      existingModelCfg.provider === provider &&
      Number(existingModelCfg.accountPickedAt || 0) > 0
        ? String(existingModelCfg.accountId || '').trim().slice(0, 120)
        : '';
    // A new Codex session names the Codex account picked on its draft's pills only while that account is still
    // signed in (else none: it starts on the PC's active one, as the pills then show).
    const stagedAccountId =
      isNew && /*parity:start_on_chosen_account*/ provider === 'codex'
        ? String(S.codexDraftAccountId?.(prevNewDraftModelOverride) || '').slice(0, 160)
        : isNew && prevNewDraftModelOverride && prevNewDraftModelOverride.provider === provider
          ? String(prevNewDraftModelOverride.accountId || '').trim()
          : pickedExistingAccountId;
    // A new Codex session starts at the level its draft's pill shows (none where its PC takes no level: it then asks
    // each time, as before the pill). A message to a session that exists never names one: its PC keeps the choice.
    const codexAccessAtSend = isNew && /*parity:composer_mode_pill*/ provider === 'codex' ? composerCodexAccessContext(provider) : null;
    const newCodexAccess = codexAccessAtSend && codexAccessAtSend.kind === 'draft' ? codexAccessAtSend.level : '';
    // A new chat staged on a standby the PC says can take it in its own folder was promised "the active account stays":
    // the PC refuses rather than switch if that folder turns out not to be ready.
    const expectOwnFolder = Boolean(
      isNew &&
        stagedAccountId &&
        ((prevNewDraftModelOverride?.ownFolder === true && prevNewDraftModelOverride.accountId === stagedAccountId) ||
          S.canStartOnChosenAccount?.(
            provider,
            (S.getSignedInProviderAccounts?.(provider) || []).find((a) => a && a.id === stagedAccountId),
            true
          ))
    );
    const isRunningReply = Boolean(
      !submitOpts?.forceSend &&
        !isNew &&
        targetId &&
        !targetId.startsWith('draft-') &&
        (isSessionActivelyRunning(targetId) || isSessionHeldForAnswer(targetId))
    );
    // Steer (the Steer button or Ctrl+Enter): into the running turn now, on the run it already has. Nothing about the
    // session's next turn changes (its account pick, model, queued message), and the PC queues it instead when the run
    // cannot take it any more (theo-hub remote.js steerRunningSession).
    const wantsSteer = Boolean(
      submitOpts?.steer && isRunningReply && !targetId.startsWith('draft-') && canSteerSession(targetId)
    );
    if (wantsSteer) {
      const steerShownText = `${rawText || text}${attachDisplayLine}`;
      pushOptimisticSteerMessage(targetId, steerShownText);
      S.persistCache();
      renderChatView(true);
      const steerRes = await S.dispatchRemoteCommand({
        type: 'send',
        id: targetId,
        threadId: targetId,
        provider,
        steer: true,
        ...(/*parity:composer_mode_pill*/ /*codex:none*/ provider === 'antigravity' ? { mode: S.prefs.agyComposerMode || 'orchestrator' } : {}),
        model: modelCfg.cliModel,
        effort: modelCfg.effort,
        displayModel: modelCfg.displayLabel,
        // Used only if the PC has to queue it instead: the queued message then names the picked account, as Queue does.
        ...(pickedExistingAccountId ? { accountId: pickedExistingAccountId } : {}),
        prompt: text,
        attachments: preparedFileAttachments,
        newSession: false
      });
      const steerOut = steerRes?.out || {};
      if (!steerRes || steerRes.ok === false || steerOut.ok === false) {
        if (S.threadsCache[targetId]) {
          S.threadsCache[targetId].messages = (S.threadsCache[targetId].messages || []).filter(
            (m) => !(m && m.optimistic && m.kind === 'steer' && m.text === steerShownText)
          );
        }
        mergeIntoComposerDraft(resolveComposerDraftKey(draftOwnerKey), rawText, sentAttachments);
        S.persistCache();
        renderComposerAttachments();
        updateComposerActionButton();
        renderChatView(true);
        S.showToast(steerRes?.error || steerOut.error || 'Failed to steer the running turn');
        return;
      }
      applySteerOutcome(targetId, steerOut, steerShownText, sentAttachments);
      if (steerRes?.mode === 'cloud') setTimeout(() => S.syncData(), 1800);
      return;
    }
    if (isRunningReply) {
      const queuedNowMs = Date.now();
      const targetRow = activeRow;
      const targetDetail = S.threadsCache[targetId] || null;
      const prevRowQueue = targetRow ? targetRow.queuedFollowUp : undefined;
      const prevDetailQueue = targetDetail ? targetDetail.queuedFollowUp : undefined;
      const qEntry = {
        prompt: text,
        attachments: preparedFileAttachments,
        clientAttachments: sentAttachments,
        provider,
        ...(/*parity:composer_mode_pill*/ /*codex:none*/ provider === 'antigravity' ? { mode: S.prefs.agyComposerMode || 'orchestrator' } : {}),
        cliModel: modelCfg.cliModel,
        model: modelCfg.cliModel,
        effort: modelCfg.effort,
        displayModel: modelCfg.displayLabel,
        ...(pickedExistingAccountId ? { accountId: pickedExistingAccountId } : {}),
        paused: false,
        pauseReason: '',
        updatedAt: queuedNowMs,
        optimisticAt: queuedNowMs
      };
      localQueuedFollowUpsBySession.set(targetId, qEntry);
      if (targetRow) targetRow.queuedFollowUp = { ...qEntry };
      if (targetDetail) targetDetail.queuedFollowUp = { ...qEntry };
      S.persistCache();
      updateComposerActionButton();
      S.renderIdeSidebar();

      const qRes = await S.queueFollowUpPrompt({
        id: targetId,
        threadId: targetId,
        provider,
        ...(/*parity:composer_mode_pill*/ /*codex:none*/ provider === 'antigravity' ? { mode: S.prefs.agyComposerMode || 'orchestrator' } : {}),
        model: modelCfg.cliModel,
        effort: modelCfg.effort,
        displayModel: modelCfg.displayLabel,
        // The account picked for this chat goes with the queued message (theo-hub sends it when the turn ends).
        ...(pickedExistingAccountId ? { accountId: pickedExistingAccountId } : {}),
        prompt: text,
        attachments: preparedFileAttachments
      });
      if (pickedExistingAccountId && existingModelCfg && !(qRes && qRes.ok === false)) {
        delete existingModelCfg.accountPickedAt;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
      if (qRes && qRes.ok === false) {
        localQueuedFollowUpsBySession.delete(targetId);
        if (targetRow) {
          if (prevRowQueue !== undefined) targetRow.queuedFollowUp = prevRowQueue;
          else delete targetRow.queuedFollowUp;
        }
        if (targetDetail) {
          if (prevDetailQueue !== undefined) targetDetail.queuedFollowUp = prevDetailQueue;
          else delete targetDetail.queuedFollowUp;
        }
        const draftOwnerNow = resolveComposerDraftKey(draftOwnerKey);
        mergeIntoComposerDraft(draftOwnerNow, rawText, sentAttachments);
        S.persistCache();
        renderComposerAttachments();
        updateComposerModePills();
        renderChatView(true);
        S.renderIdeSidebar();
        S.showToast(qRes.error || 'Failed to queue follow-up');
        return;
      }
      const savedQ = qRes?.out?.queuedFollowUp || qRes?.queuedFollowUp || qEntry;
      const savedWithClientAtts = {
        ...savedQ,
        clientAttachments: sentAttachments.map((a, idx) => ({
          ...a,
          ...(savedQ?.attachments?.[idx]?.stagedFile && !a.stagedFile
            ? { stagedFile: savedQ.attachments[idx].stagedFile }
            : {})
        })),
        optimisticAt: Date.now()
      };
      localQueuedFollowUpsBySession.set(targetId, savedWithClientAtts);
      if (targetRow) targetRow.queuedFollowUp = { ...savedWithClientAtts };
      if (targetDetail) targetDetail.queuedFollowUp = { ...savedWithClientAtts };
      S.persistCache();
      updateComposerActionButton();
      S.showToast('Queued follow-up for next turn');
      if (qRes?.mode === 'cloud') {
        setTimeout(() => S.syncData(), 1800);
      }
      return;
    }
    const targetParentId =
      isNew && S.prefs.newSessionParentId
        ? S.getEffectiveParentIdOrSelf?.(S.prefs.newSessionParentId) || String(S.prefs.newSessionParentId || '').trim()
        : '';
    const targetParentRow = targetParentId
      ? (S.appState?.rows || []).find((r) => r && r.id === targetParentId && !r.archived) || null
      : null;
    const resolvedGroupPrefId = S.prefs.newSessionGroupId || targetParentRow?.group || '';
    const targetGroupObj =
      isNew && resolvedGroupPrefId
        ? Array.isArray(S.appState?.groups)
          ? S.appState.groups.find((g) => g && g.id === resolvedGroupPrefId) || null
          : { id: resolvedGroupPrefId, name: '' }
        : null;
    const targetGroupId = targetGroupObj ? targetGroupObj.id : '';
    const targetGroupName = targetGroupObj?.name || '';

    const prevRowSnapshot = activeRow
      ? {
          pendingQuestion: activeRow.pendingQuestion,
          status: activeRow.status,
          statusLabel: activeRow.statusLabel,
          dot: activeRow.dot,
          at: activeRow.at,
          lastWorkedAt: activeRow.lastWorkedAt,
          model: activeRow.model,
          hostModel: activeRow.hostModel,
          hostOrchestratorModel: activeRow.hostOrchestratorModel,
          orchestratorModel: activeRow.orchestratorModel,
          neonWarning: activeRow.neonWarning,
          effort: activeRow.effort
        }
      : null;
    const hadPrevThreadModelCfg = Boolean(targetId && S.prefs.threadModelConfig && Object.prototype.hasOwnProperty.call(S.prefs.threadModelConfig, targetId));
    const prevThreadModelCfg = hadPrevThreadModelCfg && S.prefs.threadModelConfig[targetId]
      ? { ...S.prefs.threadModelConfig[targetId] }
      : null;
    const hadCacheBefore = Boolean(targetId && S.threadsCache[targetId]);
    const prevCacheModel = targetId ? S.threadsCache[targetId]?.model : undefined;
    const hadPrevOverride = Boolean(targetId && S.pendingRowOverrides.has(targetId));
    const prevOverrideVal = hadPrevOverride ? { ...S.pendingRowOverrides.get(targetId) } : null;
    const prevApprovals = Array.isArray(S.appState?.approvals) ? [...S.appState.approvals] : null;
    const prevCollapsedGroups =
      S.prefs.collapsedSessionGroups && typeof S.prefs.collapsedSessionGroups === 'object'
        ? { ...S.prefs.collapsedSessionGroups }
        : null;

    const explicitNewAgyNeonPick = Boolean(
      isNew &&
        /*parity:neon_default_model_guard*/ provider === 'antigravity' &&
        /neon|model_placeholder_m53[23457]/i.test(`${modelCfg.cliModel || ''} ${modelCfg.displayLabel || ''}`) &&
        ((/*parity:neon_default_model_guard*/ prevNewDraftModelOverride?.provider === 'antigravity' &&
          Boolean(prevNewDraftModelOverride.modelId || prevNewDraftModelOverride.customModel)) ||
          (Boolean(S.prefs.modelSelectionExplicit?.antigravity) &&
            String(S.prefs.selectedModelByProvider?.antigravity || '').trim() ===
              String(modelCfg.modelId || '').trim()))
    );
    const createdAt = Date.now();
    const cmdId = 'cmd-' + createdAt + '-' + Math.random().toString(16).slice(2, 10);
    const recovery = {
      cmdId, started: createdAt, state: 'sending', stage: 'saving', v: 1, text: 'Saving on this device.',
      // The PC a message to an existing session goes to (a new session's is set where its draft is made).
      ...(!isNew && (activeRow?.deviceId || S.sessionStartDeviceOf?.(targetId))
        ? { targetDeviceId: String(activeRow?.deviceId || S.sessionStartDeviceOf(targetId)) } : {}),
      rawText, ...(text !== rawText ? { sentPrompt: text } : {}), sentFileNames: fileRefs.map(f => f.name),
      parentId: targetParentId, groupId: targetGroupId, repoPrefix: prevComposerRepoPrefix,
      pickedExistingAccountId, accountPickedAt: Number(existingModelCfg?.accountPickedAt || 0),
      modelOverride: sanitizeSavedDraftModelOverride(prevNewDraftModelOverride), refs: [...lightComposerAttachmentRefs(sentAttachments),
        ...fileRefs.filter(f => f.stagedFile).map(({ id, name, mime, size, kind, stagedFile }) =>
          ({ id, name, mime, size, kind, stagedFile }))],
      reattach: fileRefs.filter(f => !f.stagedFile).map(f => f.name)
    };
    if (sentAttachments.length) deliveryFiles.set(cmdId, sentAttachments);
    let draftId = '';
    if (isNew) {
      draftId = `draft-new-${cmdId.slice(4)}`;
      if (!S.prefs.threadModelConfig || typeof S.prefs.threadModelConfig !== 'object') {
        S.prefs.threadModelConfig = {};
      }
      const inActiveCat = S.getEffectiveModelCatalog?.(provider)?.some((m) => m.id === modelCfg.modelId);
      const isNewOrchLaunch = Boolean(
        /*parity:neon_default_model_guard*/ provider === 'antigravity' &&
          (modelCfg.modelEntry?.isOrchestrator || S.isOrchestratorModelRaw?.(modelCfg.displayLabel || modelCfg.cliModel))
      );
      S.prefs.threadModelConfig[draftId] = {
        modelId: modelCfg.modelId,
        ...(modelCfg.customModel
          ? { customModel: modelCfg.customModel }
          : !inActiveCat && modelCfg.displayLabel
            ? { customModel: modelCfg.displayLabel }
            : {}),
        effort: modelCfg.effort,
        provider,
        ...(stagedAccountId ? { accountId: stagedAccountId } : {}),
        ...(prevNewDraftModelOverride?.provider === provider && prevNewDraftModelOverride?.fromPhasePlanModel
          ? { fromPhasePlanModel: true }
          : {}),
        ...(isNewOrchLaunch ? { orchestratorLaunched: true } : {}),
        updatedAt: Date.now()
      };
      const knownIds = new Set((S.appState?.rows || []).map((r) => r && r.id).filter(Boolean));
      // The name the PC will give it (sidebar.js sessionTitleFromPrompt, its rules), from the very text the PC is sent
      // (a repo line or the files-only line included), so the row keeps one name from the draft to the real session:
      // never "Context: [Plan: …](conversa" first.
      const cleanTitle =
        (typeof S.sessionTitleFromPrompt === 'function'
          ? S.sessionTitleFromPrompt(text)
          : (rawText || text).replace(/\s+/g, ' ').trim().slice(0, 56)) || 'New Session';
      S.threadsCache[draftId] = {
        id: draftId,
        provider,
        // A session this page just started takes messages (a Codex one reads so until its PC's own row says it).
        readOnly: false,
        // (A Codex one shows the level it was sent with until its PC's row says its own.)
        ...(newCodexAccess ? { codexAccess: newCodexAccess } : {}),
        title: cleanTitle,
        model: modelCfg.displayLabel,
        effort: modelCfg.effort,
        folder: S.prefs.composerRepoPrefix
          ? `Scope: ${S.prefs.composerRepoPrefix}`
          : 'BHFIRMS Workspace',
        contextWindow: {
          usedTokens: Math.max(120, Math.round(text.length / 4)),
          limitTokens: S.inferDefaultContextLimit(provider, modelCfg.displayLabel),
          modelLabel: modelCfg.displayLabel
        },
        messages: [
          {
            id: optMsgId,
            role: 'user',
            createdAt: new Date().toISOString(),
            text: `${rawText || text}${attachDisplayLine}`,
            toolCalls: [],
            optimistic: true,
            optimisticAt: Date.now()
          }
        ]
      };
      saveDelivery(draftId, { ...recovery, message: S.threadsCache[draftId].messages[0] });
      const chosenDev = phoneTarget ? phoneTarget.deviceId :
        S.prefs.composerTargetDevice && S.prefs.composerTargetDevice !== 'auto'
          ? String(S.prefs.composerTargetDevice).trim()
          : S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
            ? String(S.prefs.selectedDeviceFilter).trim()
            : '';
      // A provider only some PCs run (Codex) starts on a PC that runs it, decided here once: the message, a Stop
      // before the session has its id, and everything sent to it before its PC's row arrives go to that same PC
      // (red-team 2026-12-13: Stop went to the linked PC and the screen said stopped while the turn ran on).
      newSessionStartDev = chosenDev || (S.LIVE_PROVIDERS.includes(provider) ? '' : S.stateStartDeviceFor(S.appState, provider, '').deviceId);
      const boundDev = newSessionStartDev;
      if (newSessionStartDev && !S.LIVE_PROVIDERS.includes(provider)) S.noteSessionStartDevice(draftId, newSessionStartDev);
      // A grouping button's text sent as this new session: its start is held against the draft until the real id.
      noteGroupingSessionSend(rawText || text, draftId, provider);
      if (boundDev) saveDelivery(draftId, { ...S.threadsCache[draftId].cloudSend, targetDeviceId: boundDev });
      // One entry per draft (js/sidebar.js pendingNewSessionBinds): a second new session sent while this one still
      // waits for its id keeps its own, and each is bound by its own command and draft ids only.
      S.pendingNewSessionBind = {
        draftThreadId: draftId,
        cmdId,
        provider,
        targetDeviceId: boundDev,
        promptText: rawText || text,
        accountChoice: S.accountStartChoice?.(provider, stagedAccountId, prevNewDraftModelOverride, rawText || text, targetParentId),
        groupId: targetGroupId,
        parentId: targetParentId,
        knownIds,
        createdAt: Date.now()
      };
      if (targetGroupId || targetParentId) {
        const parentNowMs = Date.now();
        S.noteRowOverride(draftId, {
          ...(targetGroupId ? { group: targetGroupId } : {}),
          ...(targetParentId ? { parentId: targetParentId, parentUpdatedAt: parentNowMs } : {})
        });
        if (targetGroupId) {
          if (!S.prefs.collapsedSessionGroups || typeof S.prefs.collapsedSessionGroups !== 'object') {
            S.prefs.collapsedSessionGroups = {};
          }
          S.prefs.collapsedSessionGroups[targetGroupId] = false;
        }
        if (targetParentId) {
          if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
            S.prefs.collapsedParentSessions = {};
          }
          S.prefs.collapsedParentSessions[targetParentId] = false;
        }
      }
      S.ensureEditorTabOpen(draftId);
      replaceSplitPaneThreadId('__new__', draftId);
      S.prefs.selectedThreadId = draftId;
      S.prefs.composerMode = 'reply';
      S.prefs.newSessionGroupId = '';
      S.prefs.newSessionParentId = '';
      S.activeOpusRouteWorkload = '';
      S.newDraftModelOverride = null;
      splitNewPaneMeta = { parentId: '', groupId: '', repoPrefix: '', repoKnown: false, modelOverride: null };
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.persistCache();
      updateComposerModePills();
      renderChatView(true);
      S.renderIdeSidebar();
      S.renderSessionsView?.();
    } else if (targetId) {
      S.stoppedSessionsById.delete(targetId);
      const hadPendingQ = Boolean(
        activeRow?.pendingQuestion ||
          (Array.isArray(S.appState?.approvals) && S.appState.approvals.some((a) => a && a.sessionId === targetId))
      );
      const existingMsgs = coalesceThreadMessages(S.threadsCache[targetId]?.messages || []);
      const lastExistingMsg = existingMsgs.length > 0 ? existingMsgs[existingMsgs.length - 1] : null;
      // A typed message answers the session's own waiting question (a reply's, or one the PC holds no request for),
      // never a request of its own: a held request keeps waiting for its card on the PC, so it stays on the list and
      // its cards stay open. The PC dresses the last reply (and the row) in a held request's question: that copy is the
      // request's, not the session's (red-team R1), named on the reply by a current PC, matched by words for an older one.
      const sessApprovalsNow = (Array.isArray(S.appState?.approvals) ? S.appState.approvals : []).filter(
        (a) => a && a.sessionId === targetId
      );
      const isHeldRequestCopy = (qs) => {
        const sig = requestQuestionsSignature(normalizeFrontendQuestions(qs));
        return Boolean(
          sig && sessApprovalsNow.some((a) => approvalRequestId(a) && requestQuestionsSignature(questionsForRequest(a)) === sig)
        );
      };
      const lastTurnQsAll =
        lastExistingMsg && lastExistingMsg.role === 'assistant'
          ? resolveQuestionsForTurn(lastExistingMsg, null).questions
          : [];
      // A copy the PC names a request for is that request's, whether or not this device lists it.
      const lastTurnQs =
        turnNamedRequestId(lastExistingMsg) || isHeldRequestCopy(lastTurnQsAll) ? [] : lastTurnQsAll;
      const sessionLevelPq =
        !requestIdOf(activeRow?.pendingQuestion?.approvalId, targetId) &&
        !isHeldRequestCopy(activeRow?.pendingQuestion?.questions);
      const sessionLevelApps = sessApprovalsNow.filter((a) => !approvalRequestId(a));
      const hasSessionQuestion = Boolean(
        lastTurnQs.length > 0 || (activeRow?.pendingQuestion && sessionLevelPq) || sessionLevelApps.length > 0
      );
      if (hasSessionQuestion) {
        const matchedApp = (S.appState?.approvals || []).find(
          (a) => a && a.sessionId === targetId && !approvalRequestId(a)
        );
        recordQuestionAnswered({
          sessionId: targetId,
          approvalId: matchedApp?.approvalId || (sessionLevelPq ? activeRow?.pendingQuestion?.approvalId : '') || '',
          turnId: String(lastExistingMsg?.id || ''),
          stepIndex: activeRow?.pendingQuestion?.stepIndex ?? activeRow?.stepCount ?? null,
          questions:
            lastTurnQs.length > 0
              ? lastTurnQs
              : sessionLevelPq && activeRow?.pendingQuestion
                ? normalizeFrontendQuestions(activeRow.pendingQuestion.questions)
                : sessionLevelApps[0]
                  ? questionsForRequest(sessionLevelApps[0], existingMsgs)
                  : [],
          summary: `${rawText || text}`,
          skipped: false
        });
        if (Array.isArray(S.appState?.approvals)) {
          S.appState.approvals = S.appState.approvals.filter(
            (a) => a && (a.sessionId !== targetId || approvalRequestId(a))
          );
        }
        S.markNotificationsCheckedForSession(targetId);
      }
      const workedNowMs = Date.now();
      const isReplyOrchLaunch = Boolean(
        /*parity:neon_default_model_guard*/ provider === 'antigravity' &&
          (modelCfg.modelEntry?.isOrchestrator || S.isOrchestratorModelRaw?.(modelCfg.displayLabel || modelCfg.cliModel))
      );
      if (/*parity:neon_default_model_guard*/ provider === 'antigravity') {
        if (!S.prefs.threadModelConfig || typeof S.prefs.threadModelConfig !== 'object') {
          S.prefs.threadModelConfig = {};
        }
        if (isReplyOrchLaunch) {
          const inCatReply = S.getEffectiveModelCatalog?.(provider)?.some((m) => m.id === modelCfg.modelId);
          S.prefs.threadModelConfig[targetId] = {
            ...(S.prefs.threadModelConfig[targetId] || {}),
            modelId: modelCfg.modelId,
            ...(modelCfg.customModel
              ? { customModel: modelCfg.customModel }
              : !inCatReply && modelCfg.displayLabel
                ? { customModel: modelCfg.displayLabel }
                : {}),
            effort: modelCfg.effort,
            provider,
            orchestratorLaunched: true,
            updatedAt: workedNowMs
          };
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        } else if (S.prefs.threadModelConfig[targetId]?.orchestratorLaunched) {
          delete S.prefs.threadModelConfig[targetId].orchestratorLaunched;
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      }
      const nextNonOrchNeonWarn = Boolean(
        !activeRow?.archived &&
          !isReplyOrchLaunch &&
          /neon/i.test(modelCfg.displayLabel || '')
      );
      const fromHistory = activeRow?.archived || S.prefs.historyTabs?.includes(targetId);
      S.noteRowOverride(targetId, {
        ...(!fromHistory ? { lastWorkedAt: workedNowMs } : {}),
        model: modelCfg.displayLabel,
        effort: modelCfg.effort,
        ...(/*parity:neon_default_model_guard*/ provider === 'antigravity'
          ? isReplyOrchLaunch
            ? { orchestratorModel: modelCfg.displayLabel, neonWarning: false }
            : { orchestratorModel: '', neonWarning: nextNonOrchNeonWarn }
          : {})
      });
      if (activeRow) {
        if (sessionLevelPq) activeRow.pendingQuestion = null;
        delete activeRow.promptSuggestion;
        if (!fromHistory) {
          activeRow.at = workedNowMs;
          activeRow.lastWorkedAt = workedNowMs;
        }
        // The PC's word stays for the card until its list names the model this message runs on (models.js rowRanModel).
        if (!activeRow.hostModel) activeRow.hostModel = activeRow.model;
        activeRow.model = modelCfg.displayLabel;
        activeRow.effort = modelCfg.effort;
        if (/*parity:neon_default_model_guard*/ provider === 'antigravity') {
          if (!Object.prototype.hasOwnProperty.call(activeRow, 'hostOrchestratorModel')) {
            activeRow.hostOrchestratorModel = activeRow.orchestratorModel || '';
          }
          if (isReplyOrchLaunch) {
            activeRow.orchestratorModel = modelCfg.displayLabel;
            activeRow.neonWarning = false;
          } else {
            delete activeRow.orchestratorModel;
            activeRow.neonWarning = nextNonOrchNeonWarn;
          }
        }
        if (Array.isArray(S.appState?.rows)) {
          S.appState.rows.sort(S.compareRowsPinnedFirst);
        }
      }
      if (!S.threadsCache[targetId]) {
        S.threadsCache[targetId] = { id: targetId, provider, model: modelCfg.displayLabel, messages: [] };
      } else {
        S.threadsCache[targetId].model = modelCfg.displayLabel;
        delete S.threadsCache[targetId].promptSuggestion;
      }
      const baseCountBeforePush = (S.threadsCache[targetId].messages || []).filter((m) => !m?.optimistic).length;
      S.threadsCache[targetId].messages.push({
        id: optMsgId,
        role: 'user',
        createdAt: new Date().toISOString(),
        text: `${rawText || text}${attachDisplayLine}`,
        toolCalls: [],
        optimistic: true,
        optimisticQuestionAnswer: hadPendingQ,
        baseMsgCount: baseCountBeforePush,
        optimisticAt: Date.now()
      });
      saveDelivery(targetId, { ...recovery, message: S.threadsCache[targetId].messages.at(-1) });
      renderChatView();
      refreshAfterSend();
    }

    if (targetId && !isNew) {
      localQueuedFollowUpsBySession.set(targetId, { cancelledUntil: Date.now() + 6000 });
      if (activeRow) delete activeRow.queuedFollowUp;
      if (S.threadsCache[targetId]) delete S.threadsCache[targetId].queuedFollowUp;
    }

    // The pick goes with this message only; a failed send puts it back below.
    const pickedAtSent = pickedExistingAccountId ? Number(existingModelCfg?.accountPickedAt || 0) : 0;
    if (pickedExistingAccountId && existingModelCfg) {
      delete existingModelCfg.accountPickedAt;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    }
    S.sendTimings?.begin(cmdId, draftId || targetId, tappedAt);
    deliveryTimings.begin(cmdId, tappedAt);
    // The message is on screen by now (the frame it paints in: S.sendTimings paintBy).
    deliveryTimings.mark(cmdId, 'rendered');
    const sendRequest = {
      type: 'send',
      id: targetId,
      cmdId,
      // Delivery protocol v1: the PC answers with a receipt once it has committed the prompt (an older PC ignores
      // this and answers as before). js/transport.js offers it only to one named PC.
      deliveryVersion: 1,
      createdAt,
      threadId: targetId,
      draftThreadId: draftId || undefined,
      provider,
      ...(phoneTarget ? {targetDeviceId: phoneTarget.deviceId, workspace: phoneTarget.workspace}
        : isNew && newSessionStartDev && !S.LIVE_PROVIDERS.includes(provider) ? { targetDeviceId: newSessionStartDev } : {}),
      ...(submitOpts?.forceSend ? { forceInterrupt: true } : {}),
      ...(/*parity:composer_mode_pill*/ /*codex:own*/ provider === 'antigravity' ? { mode: S.prefs.agyComposerMode || 'orchestrator' } : {}),
      model: modelCfg.cliModel,
      effort: modelCfg.effort,
      displayModel: modelCfg.displayLabel,
      ...(explicitNewAgyNeonPick ? { allowNeon: true } : {}),
      ...(isNew && stagedAccountId && !prevNewDraftModelOverride?.autoPrestaged ? { pinSessionAccount: true } : {}),
      ...(stagedAccountId ? { accountId: stagedAccountId } : {}),
      ...(accountMove ? { accountId: accountMove.to, switchFromAccountId: accountMove.from } : {}),
      ...(expectOwnFolder ? { expectOwnFolder: true } : {}),
      ...(newCodexAccess ? { codexAccess: newCodexAccess } : {}),
      prompt: text,
      group: targetGroupId || undefined,
      groupName: targetGroupName || undefined,
      parentId: targetParentId || undefined,
      attachments: preparedFileAttachments,
      newSession: isNew
    };
    let deliveryId = draftId || targetId;
    const slowSend = setTimeout(() => {
      const d = S.threadsCache[deliveryId]?.cloudSend;
      // (A prompt the PC has confirmed it holds keeps the PC's own word.)
      if (d?.cmdId === cmdId && d.state === 'sending' && !pcHoldsDelivery(d)) {
        saveDelivery(deliveryId, { ...d, text: 'Still sending. Waiting for the computer to confirm.' });
        renderChatView();
      }
    }, 15000);
    // Committed on this device first; the composer and every other tab stay free meanwhile. A prompt this device
    // could not save is not sent: it goes back in the box below, as a refused send does.
    deliveryInFlight.add(cmdId);
    const storedHere = await storeDeliveryBeforeSend(deliveryId, cmdId, sendRequest, sentAttachments).catch(() => false);
    // Stopped while it was being saved: it never leaves (its saved copy says so).
    if (storedHere && S.cancelledSendIds?.has(cmdId)) {
      clearTimeout(slowSend);
      deliveryInFlight.delete(cmdId);
      return;
    }
    S.sendTimings?.mark(cmdId, 'dispatch');
    deliveryTimings.mark(cmdId, 'transit');
    const res = await (storedHere
      ? S.dispatchRemoteCommand(sendRequest).catch(() => ({
          ok: false, blocked: 'delivery_unknown', error: 'Delivery unconfirmed.'
        }))
      : Promise.resolve({
          ok: false, noRetry: true, blocked: 'local_save_failed',
          error: 'This device could not save your prompt, so it was not sent. It is back in the box.'
        })
    ).finally(() => {
      clearTimeout(slowSend);
      deliveryInFlight.delete(cmdId);
    });
    S.sendTimings?.mark(cmdId, 'response');
    if (draftId) deliveryId = S.realIdBoundFromDraft?.(draftId) || draftId;
    if (S.threadsCache[deliveryId]?.cloudSend?.state === 'cancelled') return;
    if (deliveryUncertain(res) || deliveryUncertain(res.out)) {
      // The PC already confirmed it holds this prompt: only the wait for its start ran out, nothing is unconfirmed.
      if (!pcHoldsDelivery(S.threadsCache[deliveryId]?.cloudSend)) {
        settleDelivery(deliveryId, cmdId, deliveryUncertain(res.out) ? res.out : res);
      }
      watchCloudDraft(deliveryId, cmdId, createdAt);
      return;
    }
    const sendFailed = receiptFailed(res) || receiptFailed(res.out);
    if (sendFailed) {
      clearDelivery(deliveryId, cmdId);
      // Give the text back to the session it was written for, even if another session is open by now.
      // A draft session that got its real id while this send was in flight answers to that id now.
      const draftOwnerNow = resolveComposerDraftKey(draftOwnerKey);
      if (isNew && draftId && !composerDraftAliases.has(draftId)) migrateComposerDraftKey(draftId, draftOwnerNow);
      if (draftOwnerNow === COMPOSER_DRAFT_NEW_KEY && (prevNewSessionParentId || prevNewSessionGroupId || prevComposerRepoPrefix)) {
        setSavedNewDraftLinkMeta(prevNewSessionParentId, prevNewSessionGroupId, prevComposerRepoPrefix);
      }
      mergeIntoComposerDraft(draftOwnerNow, rawText, sentAttachments);
      // The account picked for this chat goes with the resend: the message never ran.
      if (pickedExistingAccountId && targetId) {
        const cfgNow = S.prefs.threadModelConfig?.[targetId];
        if (cfgNow && cfgNow.provider === provider && String(cfgNow.accountId || '') === pickedExistingAccountId) {
          cfgNow.accountPickedAt = pickedAtSent || Date.now();
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      }
      updateComposerActionButton();
      if (isNew && draftId) {
        dropPendingBind(draftId);
        forgetGroupingDraftStart(draftId);
        S.liveStreamsByThreadId?.delete?.(draftId);
        delete S.threadsCache[draftId];
        if (S.prefs.threadModelConfig) delete S.prefs.threadModelConfig[draftId];
        S.pendingRowOverrides.delete(draftId);
        S.prefs.selectedThreadId = prevSelectedThreadId;
        S.prefs.composerMode = prevComposerMode;
        S.prefs.newSessionGroupId = prevNewSessionGroupId;
        S.prefs.newSessionParentId = prevNewSessionParentId;
        S.prefs.composerRepoPrefix = prevComposerRepoPrefix;
        replaceSplitPaneThreadId(draftId, prevSelectedThreadId || '__new__');
        // Bound early to a run that then died before its first message: that id goes too (js/sidebar.js undoDraftBind).
        const earlyRealId = S.undoDraftBind?.(draftId) || '';
        if (earlyRealId) replaceSplitPaneThreadId(earlyRealId, prevSelectedThreadId || '__new__');
        S.prefs.openEditorTabs = prevOpenEditorTabs;
        if (prevCollapsedGroups) S.prefs.collapsedSessionGroups = prevCollapsedGroups;
        S.newDraftModelOverride = prevNewDraftModelOverride;
        if (draftOwnerNow === COMPOSER_DRAFT_NEW_KEY) {
          syncSavedNewDraftModelOverride();
          syncSavedNewDraftRepoPrefix();
        }
        S.activeOpusRouteWorkload = prevActiveOpusRouteWorkload;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        if (prevNewDraftModelOverride?.autoPrestaged) {
          const blockedCode = res?.out?.blocked || res?.blocked || '';
          if (blockedCode === 'account_home_unavailable') {
            S.undoNewDraftStandbyPrestage?.({ silent: true });
          } else if (res?.busy || res?.out?.busy || blockedCode === 'antigravity_busy') {
            S.undoNewDraftStandbyPrestage?.({ silent: true, transientMs: 20000 });
          }
        }
      } else if (targetId) {
        if (S.prefs.threadModelConfig) {
          if (hadPrevThreadModelCfg && prevThreadModelCfg) {
            S.prefs.threadModelConfig[targetId] = {
              ...prevThreadModelCfg,
              ...(pickedExistingAccountId && String(prevThreadModelCfg.accountId || '') === pickedExistingAccountId
                ? { accountPickedAt: pickedAtSent || Date.now() }
                : {})
            };
          } else {
            delete S.prefs.threadModelConfig[targetId];
          }
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
        if (!hadCacheBefore) {
          delete S.threadsCache[targetId];
        } else if (S.threadsCache[targetId]) {
          if (prevCacheModel !== undefined) S.threadsCache[targetId].model = prevCacheModel;
          S.threadsCache[targetId].messages = (S.threadsCache[targetId].messages || []).filter(
            (m) => m && m.id !== optMsgId
          );
        }
        if (activeRow && prevRowSnapshot) {
          Object.assign(activeRow, prevRowSnapshot);
          if (prevRowSnapshot.hostModel === undefined) delete activeRow.hostModel;
          if (prevRowSnapshot.hostOrchestratorModel === undefined) delete activeRow.hostOrchestratorModel;
          if (prevRowSnapshot.orchestratorModel === undefined) delete activeRow.orchestratorModel;
          if (Array.isArray(S.appState?.rows)) {
            S.appState.rows.sort(S.compareRowsPinnedFirst);
          }
        }
        if (hadPrevOverride && prevOverrideVal) S.pendingRowOverrides.set(targetId, prevOverrideVal);
        else S.pendingRowOverrides.delete(targetId);
        if (prevApprovals && Array.isArray(S.appState?.approvals)) {
          S.appState.approvals = prevApprovals;
        }
      }
      S.persistCache();
      renderComposerAttachments();
      updateComposerModePills();
      renderChatView(true);
      S.renderIdeSidebar();
      S.renderSessionsView?.();
      if ((res?.busy || res?.out?.busy) && !S.isHeadlessBrowser) {
        S.syncData?.({ toast: false })?.catch?.(() => {});
      }
      S.showToast(res.error || res.out?.error || 'Failed to send message');
      return;
    }

    const queued = res.mode === 'cloud' || res.mode === 'queued';
    if (queued) {
      noteSendFlushed({ draftThreadId: draftId, threadId: targetId, id: cmdId }, res);
    } else if (isNew && !receiptSessionId(res.out) &&
               res.mode !== 'quarantined') {
      watchCloudDraft(deliveryId, cmdId, createdAt);
    } else {
      clearDelivery(deliveryId, cmdId);
      if (!isNew && res.ok && !res.queued && res.accepted !== false) restoreHistoryAfterSend(targetId, res.out || res);
      if (!isNew && activeRow && !S.stoppedSessionsById.has(targetId)) {
        activeRow.status = 'working';
        activeRow.statusLabel = 'Running';
        activeRow.dot = 'running';
      }
      renderChatView();
    }
    S.recentResumeUntil = 0;
    if (isNew) {
      S.clearStandbyPrestageUndo?.(provider);
      const ownBind = pendingBindOf(draftId);
      if (ownBind && res?.id) ownBind.cmdId = res.id;
      noteGroupingSendDispatched(draftId, res?.id || '', res?.mode || '');
      const returnedRealId = receiptSessionId(res.out);
      if (returnedRealId) {
        S.showRenewalDecision?.(res.out);
        // The send's own answer names the session: a certain bind.
        S.bindDraftThreadToRealSession(draftId, returnedRealId, provider, { certain: true });
      }
    }

    if (res.mode === 'cloud') {
      setTimeout(() => S.syncData(), 1800);
      setTimeout(() => S.syncData(), 4000);
      setTimeout(() => S.syncData(), 7500);
      setTimeout(() => S.syncData(), 12000);
    }

    // A Codex turn the PC runs at another level than the one chosen says why (Work in folder in a folder too wide
    // for it runs as Ask each time).
    const codexAccessNote = isNew ? String(res?.out?.codexAccessNote || '').trim() : '';
    if (codexAccessNote) {
      S.showToast(codexAccessNote);
      return;
    }
    // A live stream needs no notice (the reply starts in the pane at once); the slower routes say where the prompt went.
    if (res.mode !== 'local_ws' && res.mode !== 'edge_ws') {
      S.showToast(
        res.mode === 'cloud'
          ? `Queued. Waiting for confirmation.`
          : res.mode === 'local'
            ? `Sent to ${/*parity:provider_ui_label*/ provider === 'claude' ? 'Claude Code' : provider === 'codex' ? 'Codex' : 'Antigravity'} (Direct Host)`
            : `Queued in Outbox (will send when online)`
      );
    }
  }

  function unwrapChatSearchMarks(rootEl) {
    if (!rootEl) return;
    const marks = Array.from(rootEl.querySelectorAll('mark.chat-search-mark'));
    for (const mark of marks) {
      const parent = mark.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    }
    // Code blocks put back to plain text for the marks are coloured again (js/highlight.js idle pass).
    if (marks.length && rootEl.querySelector('code[data-hl]')) S.highlight?.scheduleIdle?.();
  }

  function clearChatSearchHighlight() {
    activeChatSearchJump = null;
    unwrapChatSearchMarks(S.$('chat-stream'));
    unwrapChatSearchMarks(S.$('chat-split-stream'));
    const navBar = S.$('chat-search-nav-bar');
    if (navBar) {
      navBar.hidden = true;
      navBar.innerHTML = '';
    }
    S.reconcileIdeMicroTip?.();
  }

  function openChatFindBar(initialQuery = '') {
    const sid = S.cleanTargetThreadId?.(S.prefs.selectedThreadId || '');
    if (!sid || S.isNewSessionMode?.()) {
      S.showToast?.('Open a session thread to search inside it');
      return false;
    }
    const q = String(initialQuery || activeChatSearchJump?.query || '').trim();
    activeChatSearchJump = {
      sessionId: sid,
      query: q,
      includeOutput: false,
      hits: [],
      activeHitIdx: 0,
      domMarkCount: 0,
      scrollPending: Boolean(q),
      isFindBar: true
    };
    applyActiveChatSearchHighlight();
    const inp = S.$('chat-find-input');
    if (inp) {
      try {
        inp.focus({ preventScroll: true });
        inp.select?.();
      } catch {
        inp.focus?.();
      }
    }
    return true;
  }

  function renderChatSearchNavBar() {
    const navBar = S.$('chat-search-nav-bar');
    if (!navBar) return;
    if (!activeChatSearchJump || activeChatSearchJump.sessionId !== S.prefs.selectedThreadId) {
      navBar.hidden = true;
      navBar.innerHTML = '';
      delete navBar.dataset.findMode;
      delete navBar.dataset.histWin;
      return;
    }
    const sid = activeChatSearchJump.sessionId;
    const totalHits = Array.isArray(activeChatSearchJump.hits) && activeChatSearchJump.hits.length
      ? activeChatSearchJump.hits.length
      : Number(activeChatSearchJump.domMarkCount || 0);
    const curIdx = totalHits > 0
      ? Math.max(0, Math.min(totalHits - 1, Number(activeChatSearchJump.activeHitIdx || 0))) + 1
      : 0;
    const isHistWin = Boolean(S.historicalThreadWindowById?.has?.(sid));
    const qStr = String(activeChatSearchJump.query || '');
    const countLabel = qStr
      ? (totalHits > 0 ? `${curIdx} / ${totalHits}` : '0 / 0')
      : 'Find';
    navBar.hidden = false;
    const existingInput = navBar.querySelector('#chat-find-input');
    if (
      existingInput &&
      navBar.dataset.findMode === '1' &&
      (navBar.dataset.histWin === '1') === isHistWin
    ) {
      if (document.activeElement !== existingInput && existingInput.value !== qStr) {
        existingInput.value = qStr;
      }
      const lbl = navBar.querySelector('.chat-search-nav-label');
      if (lbl) lbl.textContent = countLabel;
      const prevBtn = navBar.querySelector('[data-chat-search-nav="prev"]');
      const nextBtn = navBar.querySelector('[data-chat-search-nav="next"]');
      if (prevBtn) prevBtn.disabled = totalHits <= 1;
      if (nextBtn) nextBtn.disabled = totalHits <= 1;
      S.reconcileIdeMicroTip?.();
      return;
    }
    navBar.dataset.findMode = '1';
    navBar.dataset.histWin = isHistWin ? '1' : '0';
    navBar.innerHTML =
      `<div class="chat-find-input-wrap">` +
        `<input type="search" id="chat-find-input" class="chat-find-input" placeholder="Find in thread" autocomplete="off" value="${S.esc(qStr)}" aria-label="Find in thread">` +
        `<span class="chat-search-nav-label tabular">${S.esc(countLabel)}</span>` +
      `</div>` +
      `<div class="chat-search-nav-actions">` +
        `<button type="button" class="chat-search-nav-btn" data-chat-search-nav="prev" ${totalHits <= 1 ? 'disabled' : ''} data-micro-tip="Previous match" aria-label="Previous match">${CHAT_FIND_PREV_SVG}</button>` +
        `<button type="button" class="chat-search-nav-btn" data-chat-search-nav="next" ${totalHits <= 1 ? 'disabled' : ''} data-micro-tip="Next match" aria-label="Next match">${CHAT_FIND_NEXT_SVG}</button>` +
        (isHistWin
          ? `<button type="button" class="chat-search-jump-latest" data-chat-search-nav="latest">Jump to latest</button>`
          : '') +
        `<button type="button" class="chat-search-nav-btn" data-chat-search-nav="close" data-micro-tip="Close search bar" aria-label="Close search bar">${CHAT_FIND_CLOSE_SVG}</button>` +
      `</div>`;
    const findInp = navBar.querySelector('#chat-find-input');
    if (findInp && !findInp.dataset.boundFind) {
      findInp.dataset.boundFind = '1';
      findInp.addEventListener('input', (ev) => {
        if (!activeChatSearchJump) return;
        activeChatSearchJump.query = String(ev.target.value || '');
        activeChatSearchJump.hits = [];
        activeChatSearchJump.activeHitIdx = 0;
        activeChatSearchJump.scrollPending = true;
        applyActiveChatSearchHighlight();
      });
      findInp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          clearChatSearchHighlight();
        } else if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          handleChatSearchNavAction(ev.shiftKey ? 'prev' : 'next');
        }
      });
    }
    S.reconcileIdeMicroTip?.();
  }

  function applyActiveChatSearchHighlight() {
    const streamEl = getFocusedChatStreamEl();
    if (!streamEl) return;
    unwrapChatSearchMarks(S.$('chat-stream'));
    unwrapChatSearchMarks(S.$('chat-split-stream'));
    if (!activeChatSearchJump || activeChatSearchJump.sessionId !== S.prefs.selectedThreadId) {
      renderChatSearchNavBar();
      return;
    }
    const q = String(activeChatSearchJump.query || '').trim();
    const escRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokens = Array.from(new Set(q.toLowerCase().split(/\s+/).filter((t) => t.length >= 2)));
    const terms = q.length >= 2 ? [escRe(q), ...tokens.filter((t) => t !== q.toLowerCase()).map(escRe)] : tokens.map(escRe);
    if (terms.length > 0) {
      const rx = new RegExp(`(${terms.join('|')})`, 'gi');
      // Syntax colours split code into many text nodes; a coloured block that holds a match goes back to plain
      // text (one node) so the match can be marked. It is coloured again once the marks are gone.
      if (S.highlight && typeof S.highlight.unpaint === 'function') {
        for (const codeEl of streamEl.querySelectorAll('code.is-hl[data-hl-fam]')) {
          rx.lastIndex = 0;
          if (rx.test(codeEl.textContent || '')) S.highlight.unpaint(codeEl);
        }
      }
      const walker = document.createTreeWalker(streamEl, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (p.closest('script, style, textarea, button, .md-code-head, .md-mermaid-stage, .code-copy-btn, .turn-foot, .vs-thought-chev')) {
            return NodeFilter.FILTER_REJECT;
          }
          rx.lastIndex = 0;
          return rx.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      const matchingNodes = [];
      let curNode;
      while ((curNode = walker.nextNode())) {
        matchingNodes.push(curNode);
      }
      for (const textNode of matchingNodes.slice(0, 200)) {
        const val = textNode.nodeValue || '';
        rx.lastIndex = 0;
        let lastIdx = 0;
        let m;
        const frag = document.createDocumentFragment();
        while ((m = rx.exec(val)) !== null) {
          if (m.index > lastIdx) {
            frag.appendChild(document.createTextNode(val.slice(lastIdx, m.index)));
          }
          const mk = document.createElement('mark');
          mk.className = 'chat-search-mark';
          mk.textContent = m[0];
          frag.appendChild(mk);
          lastIdx = m.index + m[0].length;
          if (m[0].length === 0) break;
        }
        if (lastIdx > 0) {
          if (lastIdx < val.length) {
            frag.appendChild(document.createTextNode(val.slice(lastIdx)));
          }
          textNode.parentNode?.replaceChild(frag, textNode);
        }
      }
    }

    const allMarks = Array.from(streamEl.querySelectorAll('mark.chat-search-mark'));
    activeChatSearchJump.domMarkCount = allMarks.length;
    const hits = Array.isArray(activeChatSearchJump.hits) ? activeChatSearchJump.hits : [];
    const curHitIdx = hits.length
      ? Math.max(0, Math.min(hits.length - 1, Number(activeChatSearchJump.activeHitIdx || 0)))
      : Math.max(0, Math.min(allMarks.length - 1, Number(activeChatSearchJump.activeHitIdx || 0)));
    const targetHit = hits[curHitIdx] || null;
    let targetTurnEl = null;
    if (targetHit?.messageId) {
      const msgId = String(targetHit.messageId);
      targetTurnEl = Array.from(streamEl.querySelectorAll('[data-turn-anchor]')).find((el) => {
        if (el.dataset.turnAnchor === msgId) return true;
        const merged = String(el.dataset.turnMergedIds || '').split(/\s+/).filter(Boolean);
        return merged.includes(msgId);
      }) || null;
    }

    let chosenMark = null;
    if (targetTurnEl) {
      if (targetHit?.inOutput) {
        for (const d of targetTurnEl.querySelectorAll('details.code-step-card, details')) {
          const innerMark = d.querySelector('mark.chat-search-mark');
          if (innerMark) {
            d.open = true;
            if (!chosenMark) chosenMark = innerMark;
          }
        }
      }
      if (!chosenMark) {
        chosenMark = targetTurnEl.querySelector('mark.chat-search-mark') || null;
      }
    }
    if (!chosenMark && allMarks.length > 0) {
      chosenMark = allMarks[Math.max(0, Math.min(allMarks.length - 1, curHitIdx))] || allMarks[0];
    }
    if (chosenMark) {
      chosenMark.classList.add('is-current');
      let det = chosenMark.closest('details');
      while (det) {
        det.open = true;
        det = det.parentElement?.closest('details') || null;
      }
    }
    if (activeChatSearchJump.scrollPending) {
      activeChatSearchJump.scrollPending = false;
      const scrollTarget = chosenMark || targetTurnEl;
      if (scrollTarget && typeof scrollTarget.scrollIntoView === 'function') {
        try {
          scrollTarget.scrollIntoView({ block: 'center', behavior: 'instant' });
        } catch {
          scrollTarget.scrollIntoView();
        }
      }
    }
    renderChatSearchNavBar();
  }

  function threadContainsHitMessageId(threadObj, messageId) {
    const id = String(messageId || '').trim();
    if (!id || !threadObj || !Array.isArray(threadObj.messages)) return false;
    return threadObj.messages.some(
      (m) =>
        m &&
        (String(m.id || '') === id ||
          (Array.isArray(m.mergedIds) && m.mergedIds.map(String).includes(id)))
    );
  }

  async function openSessionAtSearchHit(sessionId, hitGroup) {
    const sid = String(sessionId || '').trim();
    if (!sid) return null;
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const provider = hitGroup?.provider || row?.provider || '';
    const deviceId = String(hitGroup?.deviceId || row?.deviceId || '').trim();
    const hits = Array.isArray(hitGroup?.hits) && hitGroup.hits.length
      ? hitGroup.hits.slice()
      : hitGroup?.bestHit
        ? [hitGroup.bestHit]
        : [];
    const targetHit = hits[0] || null;
    const tsQuery = String(S.transcriptSearchState?.query || '').trim();
    activeChatSearchJump = {
      sessionId: sid,
      query: tsQuery,
      includeOutput: Boolean(S.transcriptSearchState?.includeOutput),
      provider,
      deviceId,
      hits,
      activeHitIdx: 0,
      domMarkCount: 0,
      scrollPending: true
    };
    flushComposerDraftSave();
    S.ensureEditorTabOpen?.(sid);
    S.setPinnedNav?.({ threadId: sid, provider, durationMs: 45000 });
    S.prefs.selectedThreadId = sid;
    S.prefs.lastReplyThreadId = sid;
    S.prefs.composerMode = 'reply';
    S.prefs.newSessionGroupId = '';
    S.prefs.newSessionParentId = '';
    S.noteSplitActiveThreadSelected?.(sid);
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    S.switchTab?.('chat');
    S.renderIdeSidebar?.();

    const cachedThread = S.threadsCache[sid];
    const hasHitInTail = !targetHit?.messageId || threadContainsHitMessageId(cachedThread, targetHit.messageId);
    if (hasHitInTail && cachedThread?.messages?.length) {
      S.clearHistoricalThreadWindow?.(sid);
      renderChatView(false);
      return cachedThread;
    }

    renderChatView(false);
    const loaded = await S.fetchThreadDetail(sid, provider, {
      aroundByteOffset: Number(targetHit?.byteOffset || 0) || 0,
      aroundMessageId: String(targetHit?.messageId || ''),
      deviceId
    });
    if (activeChatSearchJump && activeChatSearchJump.sessionId === sid) {
      activeChatSearchJump.scrollPending = true;
    }
    renderChatView(false);
    return loaded;
  }

  async function handleChatSearchNavAction(act) {
    if (!activeChatSearchJump) return;
    const sid = activeChatSearchJump.sessionId;
    if (act === 'close') {
      clearChatSearchHighlight();
      return;
    }
    if (act === 'latest') {
      const prov = activeChatSearchJump.provider || '';
      const devId = activeChatSearchJump.deviceId || '';
      clearChatSearchHighlight();
      S.clearHistoricalThreadWindow?.(sid);
      await S.fetchThreadDetail(sid, prov, { deviceId: devId });
      renderChatView(true);
      return;
    }
    if (act === 'prev' || act === 'next') {
      const hits = Array.isArray(activeChatSearchJump.hits) ? activeChatSearchJump.hits : [];
      const total = hits.length > 0 ? hits.length : Number(activeChatSearchJump.domMarkCount || 0);
      if (total <= 1) return;
      const delta = act === 'prev' ? -1 : 1;
      const nextIdx = (Number(activeChatSearchJump.activeHitIdx || 0) + delta + total) % total;
      activeChatSearchJump.activeHitIdx = nextIdx;
      activeChatSearchJump.scrollPending = true;
      const nextHit = hits[nextIdx] || null;
      const curThread = S.historicalThreadWindowById?.get?.(sid) || S.threadsCache[sid] || null;
      if (nextHit?.messageId && !threadContainsHitMessageId(curThread, nextHit.messageId)) {
        await S.fetchThreadDetail(sid, activeChatSearchJump.provider || '', {
          aroundByteOffset: Number(nextHit.byteOffset || 0) || 0,
          aroundMessageId: String(nextHit.messageId || ''),
          deviceId: activeChatSearchJump.deviceId || ''
        });
        renderChatView(false);
        return;
      }
      applyActiveChatSearchHighlight();
    }
  }

  function handleChatMoreClick(e) {
    if (e.target.closest('#btn-chat-more')) {
      e.preventDefault();
      e.stopPropagation();
      const menu = S.$('chat-more-menu');
      if (menu) {
        const nextOpen = menu.hidden;
        if (nextOpen) S.closeFloatingUiMenus?.();
        S.syncPalettePickerUi?.();
        menu.hidden = !nextOpen;
        S.$('btn-chat-more')?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      }
      return true;
    }
    if (e.target.closest('#btn-chat-plan-family')) {
      e.preventDefault();
      e.stopPropagation();
      const menu = S.$('chat-plan-family-menu');
      const btn = S.$('btn-chat-plan-family');
      if (menu) {
        const nextOpen = menu.hidden;
        if (nextOpen) S.closeFloatingUiMenus?.();
        if (nextOpen && btn) {
          const rect = btn.getBoundingClientRect();
          const vw = window.innerWidth || 1280;
          if (rect.left + 260 > vw - 12) {
            menu.style.left = 'auto';
            menu.style.right = '0';
          } else {
            menu.style.left = '0';
            menu.style.right = 'auto';
          }
        }
        menu.hidden = !nextOpen;
        btn?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      }
      return true;
    }
    const famOpenBtn = e.target.closest('[data-family-open]');
    if (famOpenBtn && famOpenBtn.dataset.familyOpen) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      const sid = famOpenBtn.dataset.familyOpen;
      const prov = famOpenBtn.dataset.prov || '';
      const effPid = S.getEffectiveParentId?.(sid);
      if (effPid) {
        if (!S.prefs.collapsedParentSessions || typeof S.prefs.collapsedParentSessions !== 'object') {
          S.prefs.collapsedParentSessions = {};
        }
        S.prefs.collapsedParentSessions[effPid] = false;
      }
      S.recentResumeUntil = 0;
      S.clearChatSearchHighlight?.();
      S.clearHistoricalThreadWindow?.(sid);
      flushComposerDraftSave();
      S.ensureEditorTabOpen?.(sid);
      S.recordFreqUsage?.('threads', sid);
      S.setPinnedNav?.({ threadId: sid, provider: prov, durationMs: 45000 });
      S.prefs.selectedThreadId = sid;
      S.prefs.lastReplyThreadId = sid;
      S.prefs.composerMode = 'reply';
      S.prefs.newSessionGroupId = '';
      S.prefs.newSessionParentId = '';
      S.noteSplitActiveThreadSelected?.(sid);
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      S.markNotificationsCheckedForSession?.(sid);
      S.switchTab?.('chat');
      S.renderIdeSidebar?.();
      S.fetchThreadDetail(sid, prov);
      return true;
    }
    const famNewBtn = e.target.closest('[data-family-new-linked]');
    if (famNewBtn && famNewBtn.dataset.familyNewLinked) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      S.openNewLinkedSession?.(famNewBtn.dataset.familyNewLinked, famNewBtn.dataset.prov || '');
      return true;
    }
    const famUnlinkBtn = e.target.closest('[data-family-unlink]');
    if (famUnlinkBtn && famUnlinkBtn.dataset.familyUnlink) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      const rawTid = famUnlinkBtn.dataset.familyUnlink;
      if (rawTid === '__new__') {
        S.prefs.newSessionParentId = '';
        clearSavedNewDraftLinkMeta({ keepGroup: true });
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        renderChatView(true);
        S.renderIdeSidebar?.();
        S.renderSessionsView?.();
        S.showToast?.('Detached new draft from parent plan');
      } else {
        S.setSessionParent?.(rawTid, '')?.catch?.(() => {});
      }
      return true;
    }
    if (e.target.closest('#btn-chat-more-search')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      S.openCommandPalette?.();
      return true;
    }
    if (e.target.closest('#btn-chat-more-find')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      openChatFindBar('');
      return true;
    }
    if (e.target.closest('#btn-chat-more-rename')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      if (!S.isPinLocked?.() && !S.isNewSessionMode?.() && S.cleanTargetThreadId?.(S.prefs.selectedThreadId)) {
        if (!S.beginIdeInlineRename?.('chat-session', S.prefs.selectedThreadId)) {
          S.beginIdeInlineRename?.('session', S.prefs.selectedThreadId);
        }
      }
      return true;
    }
    if (e.target.closest('#btn-chat-more-alerts')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      S.openNotifModal?.();
      return true;
    }
    if (e.target.closest('#btn-chat-more-link')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      if (!S.isPinLocked?.()) {
        if (S.isNewSessionMode?.()) {
          S.openLinkParentModal?.('__new__');
        } else if (S.cleanTargetThreadId?.(S.prefs.selectedThreadId)) {
          S.openLinkParentModal?.(S.prefs.selectedThreadId);
        }
      }
      return true;
    }
    if (e.target.closest('#btn-chat-more-sync')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      S.syncData?.({ toast: true })?.catch?.(() => {});
      return true;
    }
    if (e.target.closest('#btn-chat-more-theme')) {
      e.preventDefault();
      e.stopPropagation();
      S.closeFloatingUiMenus?.();
      const palPop = S.$('theme-palette-popover');
      if (palPop) {
        S.syncPalettePickerUi?.();
        palPop.hidden = false;
        S.positionPalettePopover?.(S.$('btn-chat-more'));
      }
      return true;
    }
    if (e.target.closest('#btn-chat-more-vault')) {
      if (S.isPinLocked?.()) e.preventDefault();
      S.closeFloatingUiMenus?.();
      return true;
    }
    if (e.target.closest('#btn-chat-more-compact')) {
      e.preventDefault();
      e.stopPropagation();
      triggerActiveSessionCompact().catch(() => {});
      return true;
    }
    if (e.target.closest('#btn-more-split-view')) {
      const menu = S.$('chat-more-menu');
      if (menu) menu.hidden = true;
      S.$('btn-chat-more')?.setAttribute('aria-expanded', 'false');
      toggleSplitViewFromHeader();
      return true;
    }
    if (e.target.closest('#btn-split-watch')) {
      S.prefs.splitWatchOpen = !S.prefs.splitWatchOpen;
      if (S.prefs.splitWatchOpen) S.prefs.splitViewOpen = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      const menu = S.$('chat-more-menu');
      if (menu) menu.hidden = true;
      S.$('btn-chat-more')?.setAttribute('aria-expanded', 'false');
      renderChatView(false);
      return true;
    }
    if (e.target.closest('[data-split-watch-close]')) {
      S.prefs.splitWatchOpen = false;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      renderChatView(false);
      return true;
    }
    const splitSwapBtn = e.target.closest('[data-split-watch-swap]');
    if (splitSwapBtn) {
      const targetId = String(splitSwapBtn.dataset.splitWatchSwap || '').trim();
      if (targetId && targetId !== S.prefs.selectedThreadId) {
        const prevPrimary = S.prefs.selectedThreadId;
        S.prefs.splitWatchThreadId = prevPrimary;
        S.prefs.selectedThreadId = targetId;
        S.prefs.lastReplyThreadId = targetId;
        S.prefs.composerMode = 'reply';
        S.ensureEditorTabOpen?.(targetId);
        S.recordFreqUsage?.('threads', targetId);
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        S.emitPrewarmHint?.(targetId, { source: 'split-watch-swap' });
        renderChatView(true);
        S.renderIdeSidebar?.();
        S.fetchThreadDetail?.(targetId).catch(() => {});
      }
      return true;
    }
    return false;
  }

  function bindEditorTabTouchRename(tabsEl) {
    if (!tabsEl || tabsEl.dataset.touchRenameBound) return;
    tabsEl.dataset.touchRenameBound = '1';
    let tabHoldTimer = null;
    let tabHoldStartX = 0;
    let tabHoldStartY = 0;
    let touchRenameArmedAt = 0;
    const cancelTabHold = () => {
      if (tabHoldTimer) {
        clearTimeout(tabHoldTimer);
        tabHoldTimer = null;
      }
    };
    tabsEl.addEventListener(
      'click',
      (e) => {
        if (touchRenameArmedAt && Date.now() - touchRenameArmedAt < 1200) {
          touchRenameArmedAt = 0;
          e.preventDefault();
          e.stopPropagation();
          if (S.activeIdeRename?.kind === 'chat-session' && S.activeIdeRename.el) {
            requestAnimationFrame(() => S.activeIdeRename?.el?.focus?.());
          }
        }
      },
      true
    );
    tabsEl.addEventListener('contextmenu', (e) => {
      if (tabHoldTimer || (touchRenameArmedAt && Date.now() - touchRenameArmedAt < 1200)) {
        e.preventDefault();
        return;
      }
      if (S.isPinLocked?.()) return;
      const tab = e.target.closest('.ide-editor-tab:not(.is-draft)[data-editor-tab-id]');
      const tid = tab?.dataset.editorTabId || '';
      if (!tid || tid === '__new__') return;
      e.preventDefault();
      e.stopPropagation();
      S.openEditorTabContextMenu?.(tid, e.clientX, e.clientY);
    });
    tabsEl.addEventListener('pointerdown', (e) => {
      cancelTabHold();
      if (S.isPinLocked?.() || e.pointerType !== 'touch') return;
      if (e.target.closest('[data-close-editor-tab]')) return;
      const anyTab = e.target.closest('.ide-editor-tab:not(.is-draft)[data-editor-tab-id]');
      const phone = tabsEl.id === 'phone-thread';
      const tid = phone ? tabsEl.dataset.thread : anyTab?.dataset.editorTabId;
      if (!tid || tid === '__new__' || tid === '__home__') return;
      const isActiveTab = phone || anyTab.classList.contains('active');
      tabHoldStartX = e.clientX;
      tabHoldStartY = e.clientY;
      tabHoldTimer = setTimeout(() => {
        tabHoldTimer = null;
        if (S.isPinLocked?.()) return;
        touchRenameArmedAt = Date.now();
        S.haptic?.(12);
        if (isActiveTab) {
          if (!S.beginIdeInlineRename?.('chat-session', tid)) {
            S.beginIdeInlineRename?.('session', tid);
          }
        } else {
          S.openEditorTabContextMenu?.(tid, tabHoldStartX, tabHoldStartY);
        }
      }, 500);
    });
    tabsEl.addEventListener('pointermove', (e) => {
      if (!tabHoldTimer) return;
      if (Math.hypot(e.clientX - tabHoldStartX, e.clientY - tabHoldStartY) > 8) {
        cancelTabHold();
      }
    });
    tabsEl.addEventListener('pointerup', cancelTabHold);
    tabsEl.addEventListener('pointercancel', cancelTabHold);
    tabsEl.addEventListener('scroll', cancelTabHold, { passive: true });
  }

  function openUserTurnEdit(explicitTurnKey = '', explicitPaneSide = '') {
    if (S.isPinLocked?.()) return false;
    if (
      activeUserTurnEdit &&
      (activeUserTurnEdit.submitting || inFlightEditThreadIds.has(activeUserTurnEdit.threadId))
    ) {
      return false;
    }
    if (S.prefs.selectedThreadId && inFlightEditThreadIds.has(S.prefs.selectedThreadId)) {
      return false;
    }
    const splitOn = isSplitViewLayoutActive();
    const targetSide =
      splitOn && (explicitPaneSide === 'left' || explicitPaneSide === 'right')
        ? explicitPaneSide
        : splitOn
          ? getFocusedSplitPaneSide()
          : 'left';
    const editMap = splitOn ? getSplitPaneState(targetSide).editTurns : editableUserTurnByKey;
    if (
      !explicitTurnKey &&
      activeUserTurnEdit &&
      activeUserTurnEdit.threadId === (S.prefs.selectedThreadId || '')
    ) {
      activeUserTurnEdit.shouldFocus = true;
      renderChatView(false);
      return true;
    }
    let meta = null;
    if (explicitTurnKey) {
      meta = editMap.get(explicitTurnKey) || (!splitOn ? editableUserTurnByKey.get(explicitTurnKey) : null) || null;
    } else {
      for (const entry of editMap.values()) {
        if (entry) meta = entry;
      }
    }
    if (!meta) return false;
    if (splitOn && explicitTurnKey && targetSide !== getFocusedSplitPaneSide()) {
      focusSplitPane(targetSide, { skipRender: true });
    }
    const targetTid = meta.threadId || S.prefs.selectedThreadId;
    if (targetTid && inFlightEditThreadIds.has(targetTid)) return false;
    if (
      activeUserTurnEdit &&
      activeUserTurnEdit.threadId === targetTid &&
      activeUserTurnEdit.turnKey === meta.turnKey
    ) {
      activeUserTurnEdit.shouldFocus = true;
      renderChatView(false);
      return true;
    }
    activeUserTurnEdit = {
      threadId: targetTid,
      turnKey: meta.turnKey,
      messageId: meta.messageId || '',
      turnOrdinal: meta.turnOrdinal,
      originalCleanText: meta.cleanText,
      draftText: meta.cleanText,
      rawAttachBlock: meta.rawAttachBlock || '',
      attachedFiles: Array.isArray(meta.attachedFiles) ? [...meta.attachedFiles] : [],
      hasLaterActivity: Boolean(meta.hasLaterActivity),
      revertCode: false,
      submitting: false,
      shouldFocus: true
    };
    renderChatView(true);
    return true;
  }

  function cancelUserTurnEdit() {
    if (
      !activeUserTurnEdit ||
      activeUserTurnEdit.submitting ||
      inFlightEditThreadIds.has(activeUserTurnEdit.threadId)
    ) {
      return false;
    }
    activeUserTurnEdit = null;
    renderChatView(true);
    return true;
  }

  async function submitEditedUserTurn() {
    if (!activeUserTurnEdit || activeUserTurnEdit.submitting) return false;
    const streamEl = getFocusedChatStreamEl() || S.$('chat-stream');
    const ta = streamEl?.querySelector('.user-edit-textarea') || document.querySelector('#view-chat .user-edit-textarea') || null;
    const nextText = String(ta ? ta.value : activeUserTurnEdit.draftText || '').trim();
    if (!nextText) {
      S.showToast?.('Message cannot be empty');
      try {
        ta?.focus({ preventScroll: true });
      } catch {}
      return false;
    }

    activeUserTurnEdit.draftText = nextText;
    let tid = String(activeUserTurnEdit.threadId || S.prefs.selectedThreadId || '').trim();
    if (tid && inFlightEditThreadIds.has(tid)) {
      S.showToast?.('Edit already in progress for this session');
      return false;
    }
    if (tid.startsWith('draft-new-') && pendingBindOf(tid)) {
      inFlightEditThreadIds.add(tid);
      activeUserTurnEdit.submitting = true;
      const oldTid = tid;
      try {
        const waitDeadline = Date.now() + 2000;
        while (Date.now() < waitDeadline) {
          const curSel = String(S.prefs.selectedThreadId || '').trim();
          if (curSel && !curSel.startsWith('draft-new-') && curSel !== '__new__' && curSel !== '__home__') {
            tid = curSel;
            activeUserTurnEdit.threadId = tid;
            break;
          }
          await new Promise((r) => setTimeout(r, 100));
        }
      } finally {
        inFlightEditThreadIds.delete(oldTid);
        if (activeUserTurnEdit) activeUserTurnEdit.submitting = false;
      }
    }
    if (!tid || tid === '__new__' || tid === '__home__' || tid.startsWith('draft-new-')) {
      S.showToast?.('Session is still starting on the PC; try again in a second');
      return false;
    }
    if (inFlightEditThreadIds.has(tid)) {
      S.showToast?.('Edit already in progress for this session');
      return false;
    }
    inFlightEditThreadIds.add(tid);

    try {
      const activeRow = (S.appState?.rows || []).find((r) => r && r.id === tid) || null;
      const threadObj = S.threadsCache[tid] || null;
      const provKey = S.liveProviderOf((threadObj?.provider || activeRow?.provider));
      const modelCfg = S.getEffectiveSessionModelConfig(activeRow, provKey, false);

      let resolvedMsgId = String(activeUserTurnEdit.messageId || '').trim();
      if (!resolvedMsgId || resolvedMsgId.startsWith('local-')) {
        const cachedMsgs = Array.isArray(threadObj?.messages) ? threadObj.messages : [];
        const nonOptUsers = cachedMsgs.filter((m) => m && m.role === 'user' && !m.optimistic && m.kind !== 'task-notification');
        const byOrd =
          activeUserTurnEdit.turnOrdinal >= 0 ? nonOptUsers[activeUserTurnEdit.turnOrdinal] : null;
        const byText =
          nonOptUsers.find(
            (m) => buildUserTurnParts(m.text || '', String(m.id || ''), '').cleanPromptText === activeUserTurnEdit.originalCleanText
          ) || null;
        const upgraded =
          (byOrd && buildUserTurnParts(byOrd.text || '', String(byOrd.id || ''), '').cleanPromptText === activeUserTurnEdit.originalCleanText
            ? byOrd
            : byText) || null;
        if (upgraded?.id) {
          resolvedMsgId = String(upgraded.id);
        }
      }

      const prevMessages = Array.isArray(threadObj?.messages) ? [...threadObj.messages] : [];
      const prevRowSnapshot = activeRow
        ? {
            pendingQuestion: activeRow.pendingQuestion,
            status: activeRow.status,
            statusLabel: activeRow.statusLabel,
            dot: activeRow.dot,
            at: activeRow.at,
            lastWorkedAt: activeRow.lastWorkedAt
          }
        : null;
      const hadPrevOverride = S.pendingRowOverrides.has(tid);
      const prevOverrideVal = hadPrevOverride ? { ...S.pendingRowOverrides.get(tid) } : null;

      const savedEditState = {
        ...activeUserTurnEdit,
        threadId: tid,
        messageId: resolvedMsgId || activeUserTurnEdit.messageId,
        draftText: nextText,
        submitting: false,
        shouldFocus: true
      };

      // Optimistically truncate messages from the edited turn onward and append the edited prompt
      let cutIdx = -1;
      if (threadObj && Array.isArray(threadObj.messages)) {
        for (let i = 0; i < threadObj.messages.length; i += 1) {
          const cm = threadObj.messages[i];
          if (!cm || cm.role !== 'user') continue;
          if (
            (resolvedMsgId && cm.id === resolvedMsgId) ||
            (activeUserTurnEdit.messageId && cm.id === activeUserTurnEdit.messageId) ||
            (activeUserTurnEdit.turnKey && cm.id === activeUserTurnEdit.turnKey)
          ) {
            cutIdx = i;
            break;
          }
        }
        if (cutIdx < 0) {
          let ordSeen = 0;
          for (let i = 0; i < threadObj.messages.length; i += 1) {
            const cm = threadObj.messages[i];
            if (!cm || cm.role !== 'user' || cm.kind === 'task-notification') continue;
            const cp = buildUserTurnParts(cm.text || '', String(cm.id || ''), '');
            if (!cp.cleanPromptText || cp.isCompactCmd || cm.optimisticQuestionAnswer || String(cm.id || '').startsWith('agy-q-')) {
              continue;
            }
            if (ordSeen === activeUserTurnEdit.turnOrdinal || cp.cleanPromptText === activeUserTurnEdit.originalCleanText) {
              cutIdx = i;
              break;
            }
            ordSeen += 1;
          }
        }
        const kept = cutIdx >= 0 ? threadObj.messages.slice(0, cutIdx) : [];
        const hasWorkstationAttach = /\[Attached Files saved on workstation\]:/i.test(
          savedEditState.rawAttachBlock || ''
        );
        const optSuffix = hasWorkstationAttach ? `\n\n${savedEditState.rawAttachBlock}` : '';
        kept.push({
          id: `local-edit-${Date.now()}`,
          role: 'user',
          createdAt: new Date().toISOString(),
          text: `${nextText}${optSuffix}`,
          toolCalls: [],
          optimistic: true,
          optimisticEdit: true,
          editCutIdx: cutIdx >= 0 ? cutIdx : 0,
          optimisticAt: Date.now(),
          editable: true,
          turnOrdinal: savedEditState.turnOrdinal
        });
        threadObj.messages = kept;
      }

      S.stoppedSessionsById?.delete?.(tid);
      S.liveStreamsByThreadId?.delete?.(tid);
      const workedNowMs = Date.now();
      const fromHistory = activeRow?.archived || S.prefs.historyTabs?.includes(tid);
      if (!fromHistory) S.noteRowOverride?.(tid, { lastWorkedAt: workedNowMs });
      if (activeRow) {
        activeRow.pendingQuestion = null;
        delete activeRow.promptSuggestion;
        activeRow.status = 'working';
        activeRow.statusLabel = 'Running';
        activeRow.dot = 'running';
        if (!fromHistory) {
          activeRow.at = workedNowMs;
          activeRow.lastWorkedAt = workedNowMs;
        }
      }
      if (threadObj) delete threadObj.promptSuggestion;

      activeUserTurnEdit = null;
      S.haptic?.(15);
      S.playChime?.('send');
      renderChatView(true);

      let res = null;
      try {
        res = await S.dispatchRemoteCommand({
          type: 'sessionAction',
          action: 'editUserMessage',
          subAction: 'editUserMessage',
          liveOnly: true,
          id: tid,
          threadId: tid,
          provider: provKey,
          messageId: resolvedMsgId,
          turnOrdinal: savedEditState.turnOrdinal,
          expectedText: savedEditState.originalCleanText,
          prompt: nextText,
          preservedAttachmentBlock: savedEditState.rawAttachBlock || '',
          revertCode: Boolean(savedEditState.revertCode),
          model: modelCfg.cliModel,
          displayModel: modelCfg.displayLabel,
          effort: modelCfg.effort,
          cwd: activeRow?.cwd || ''
        });
      } catch (err) {
        res = { ok: false, error: String(err?.message || err) };
      }

      // 1) Engine reverted the conversation, but the follow-up Send failed: keep truncated state & stage prompt in composer.
      if (res?.out?.edited === true && res?.out?.started === false) {
        const latestThreadObj = S.threadsCache[tid];
        if (latestThreadObj && Array.isArray(latestThreadObj.messages)) {
          latestThreadObj.messages = latestThreadObj.messages.filter((m) => !m?.optimisticEdit);
        }
        mergeIntoComposerDraft(resolveComposerDraftKey(composerDraftKeyFor(tid)), nextText, [], { onlyIfEmpty: true });
        updateComposerActionButton();
        if (activeRow && prevRowSnapshot) {
          Object.assign(activeRow, prevRowSnapshot);
        }
        S.pendingRowOverrides.delete(tid);
        renderChatView(true);
        S.showToast?.(res?.out?.error || 'Reverted to this point; tap Send to resend');
        setTimeout(() => S.syncData?.(), 400);
        return false;
      }

      // 2) Transport timed out after WS RPC was already transmitted: let live sync settle PC truth instead of stale rollback.
      if (res?.mode === 'ws_timeout' || res?.timedOut) {
        S.showToast?.(res?.error || 'Edit timed out; syncing state from PC');
        S.syncData?.();
        setTimeout(() => S.syncData?.(), 1500);
        return false;
      }

      const failed =
        !res ||
        res.ok === false ||
        res.out?.ok === false ||
        res.out?.edited === false ||
        res.out?.started === false;

      if (failed) {
        const latestThreadObj = S.threadsCache[tid];
        if (latestThreadObj) {
          latestThreadObj.messages = prevMessages;
        }
        if (activeRow && prevRowSnapshot) {
          Object.assign(activeRow, prevRowSnapshot);
        }
        if (hadPrevOverride && prevOverrideVal) {
          S.pendingRowOverrides.set(tid, prevOverrideVal);
        } else {
          S.pendingRowOverrides.delete(tid);
        }
        activeUserTurnEdit = savedEditState;
        renderChatView(true);
        S.showToast?.(res?.out?.error || res?.error || 'Connect live to the PC to edit a sent message');
        return false;
      }

      if (fromHistory && res.out?.edited === true && res.out.started === true) {
        restoreHistoryAfterSend(tid, res.out.sendResult || res.out);
      }
      S.persistCache?.();
      setTimeout(() => S.syncData?.(), 500);
      setTimeout(() => S.syncData?.(), 2000);
      return true;
    } finally {
      inFlightEditThreadIds.delete(tid);
    }
  }

  if (typeof document !== 'undefined' && !window.__theoUserEditListenersInstalled) {
    window.__theoUserEditListenersInstalled = true;
    document.addEventListener('click', (ev) => {
      if (S.isPinLocked?.()) return;
      const editBtn = ev.target?.closest?.('[data-edit-user-turn]');
      if (editBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        openUserTurnEdit(editBtn.getAttribute('data-edit-user-turn') || '', paneSideForTarget(editBtn));
        return;
      }
      const continueBtn = ev.target?.closest?.('[data-readonly-continue]');
      if (continueBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        continueReadOnlyInClaude(continueBtn.getAttribute('data-readonly-continue') || '');
        return;
      }
      const groupingBtn = ev.target?.closest?.('[data-grouping-start]');
      if (groupingBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        if (startGroupingSession(groupingBtn.getAttribute('data-grouping-start') || '', paneSideForTarget(groupingBtn)) === 'started') {
          // Already started: the button was redrawn in place. This click must not also reach the app's session
          // opener (it would open twice); one fresh click on the redrawn button opens that session once.
          ev.stopImmediatePropagation();
          if (groupingBtn.isConnected && groupingBtn.hasAttribute('data-ide-open-session')) groupingBtn.click();
        }
        return;
      }
      if (ev.target?.closest?.('[data-user-edit-cancel]')) {
        ev.preventDefault();
        ev.stopPropagation();
        cancelUserTurnEdit();
        return;
      }
      if (ev.target?.closest?.('[data-user-edit-submit]')) {
        ev.preventDefault();
        ev.stopPropagation();
        submitEditedUserTurn();
      }
    });
    document.addEventListener('click', (ev) => {
      const queuedBtn = ev.target?.closest?.('[data-queued-act]');
      if (queuedBtn && !S.isPinLocked?.()) {
        const act = queuedBtn.getAttribute('data-queued-act') || '';
        const sid = String(S.prefs.selectedThreadId || '').trim();
        ev.preventDefault();
        if (act === 'cancel') {
          clearQueuedFollowUpSlot(sid);
        } else if (act === 'send-now') {
          sendQueuedFollowUpNow(sid);
        } else if (act === 'steer') {
          steerQueuedFollowUpNow(sid);
        } else if (act === 'edit') {
          const q = getQueuedFollowUpForSession(sid);
          if (q && q.prompt) {
            const draftKey = resolveComposerDraftKey(currentComposerDraftKey());
            const editAtts = Array.isArray(q.clientAttachments) && q.clientAttachments.length
              ? q.clientAttachments
              : Array.isArray(q.attachments)
                ? q.attachments
                : [];
            mergeIntoComposerDraft(draftKey, q.prompt, editAtts);
          }
          clearQueuedFollowUpSlot(sid);
          const inp = S.$('composer-input');
          if (inp) inp.focus();
        }
        return;
      }
      const planStrip = ev.target?.closest?.('#composer-plan-strip');
      if (planStrip) {
        if (S.isPinLocked?.()) return;
        if (ev.target.closest('[data-plan-toggle]')) {
          ev.preventDefault();
          planStripOpen = !planStripOpen;
          syncComposerPlanStrip();
          return;
        }
        const startLinkedBtn = ev.target.closest('[data-plan-start-linked]');
        if (startLinkedBtn) {
          ev.preventDefault();
          startPhaseInLinkedSession(
            startLinkedBtn.getAttribute('data-plan-start-linked') || '',
            startLinkedBtn.getAttribute('data-plan-owner') || '',
            startLinkedBtn.getAttribute('data-plan-unit') || ''
          );
          return;
        }
        const startSplitBtn = ev.target.closest('[data-plan-start-split]');
        if (startSplitBtn) {
          ev.preventDefault();
          startPhaseInSplitView(
            startSplitBtn.getAttribute('data-plan-start-split') || '',
            startSplitBtn.getAttribute('data-plan-owner') || '',
            startSplitBtn.getAttribute('data-plan-unit') || ''
          );
          return;
        }
        const openSplitChildBtn = ev.target.closest('[data-plan-open-split-child]');
        if (openSplitChildBtn) {
          ev.preventDefault();
          openSessionToSide(
            openSplitChildBtn.getAttribute('data-plan-open-split-child') || '',
            { leftThreadId: openSplitChildBtn.getAttribute('data-plan-owner') || '' }
          );
          return;
        }
        const startBtn = ev.target.closest('[data-plan-start]');
        if (startBtn) {
          ev.preventDefault();
          startPhaseFromPlanStrip(
            startBtn.getAttribute('data-plan-start') || '',
            startBtn.getAttribute('data-plan-owner') || '',
            startBtn.getAttribute('data-plan-unit') || ''
          );
          return;
        }
        if (ev.target.closest('[data-plan-dismiss]')) {
          ev.preventDefault();
          dismissPlanStrip();
        }
        return;
      }
      const recCard = ev.target?.closest?.('#composer-recommend-card');
      if (recCard) {
        if (S.isPinLocked?.()) return;
        if (ev.target.closest('[data-rec-card-dismiss]')) {
          ev.preventDefault();
          hideComposerRecommendCard();
          syncComposerRecommendationUi();
          return;
        }
        if (ev.target.closest('[data-rec-card-send-anyway]')) {
          ev.preventDefault();
          hideComposerRecommendCard();
          void submitComposerPrompt({ bypassMetaRecommend: true });
          return;
        }
        const applyBtn = ev.target.closest('[data-rec-card-apply]');
        if (applyBtn) {
          ev.preventDefault();
          const mode = applyBtn.getAttribute('data-rec-card-apply') || 'primary';
          const inpNow = S.$('composer-input');
          const recNow =
            lastComposerRecResult ||
            S.recommendAccountAndModel?.({
              promptText: String(inpNow?.value || ''),
              attachments: composerAttachments
            });
          if (!recNow) return;
          const targetObj =
            mode === 'inplace' && recNow.inPlaceRecommendation ? recNow.inPlaceRecommendation : recNow;
          const applied = S.applyModelRecommendation?.(targetObj, {
            preferNewSession: mode === 'primary' && Boolean(recNow.suggestNewSession),
            carryDraft: true
          });
          if (applied?.applied) {
            hideComposerRecommendCard();
            syncComposerRecommendationUi();
          }
          const toastMsg = S.formatModelApplyToast?.(applied, recNow, { forceInPlace: mode === 'inplace' });
          if (toastMsg) S.showToast?.(toastMsg);
          return;
        }
        const probeBtn = ev.target.closest('[data-probe-standby-account]');
        if (probeBtn) {
          ev.preventDefault();
          ev.stopPropagation();
          void S.probeStandbyAccountQuota?.(
            probeBtn.getAttribute('data-probe-standby-account') || '',
            probeBtn.getAttribute('data-probe-acct-prov') || ''
          );
          return;
        }
        const pickAcctBtn = ev.target.closest('[data-rec-card-pick-acct]');
        if (pickAcctBtn) {
          ev.preventDefault();
          const acctId = pickAcctBtn.getAttribute('data-rec-card-pick-acct') || '';
          const recNow = lastComposerRecResult;
          const fmtNow = recNow ? S.formatModelRecommendationText?.(recNow) : null;
          const matchedComp = (fmtNow?.accountComparisons || []).find((a) => a.accountId === acctId) || null;
          const pickTarget = matchedComp?.candidate || {
            accountId: acctId,
            provider: pickAcctBtn.getAttribute('data-rec-acct-prov') || 'antigravity',
            modelId: pickAcctBtn.getAttribute('data-rec-acct-model') || '',
            effort: pickAcctBtn.getAttribute('data-rec-acct-effort') || ''
          };
          const applied = S.applyModelRecommendation?.(pickTarget, {
            carryDraft: true,
            requireAccountSwitch: true
          });
          if (applied?.applied) {
            hideComposerRecommendCard();
            syncComposerRecommendationUi();
          }
          const toastMsg = S.formatModelApplyToast?.(applied, null, {
            targetLabel: `${matchedComp?.targetLabel || 'account'} · ${applied?.config?.displayLabel || pickTarget?.modelLabel || ''}`
          });
          if (toastMsg) S.showToast?.(toastMsg);
          return;
        }
        return;
      }
      const standbyStrip = ev.target?.closest?.('#composer-standby-strip');
      if (standbyStrip) {
        if (S.isPinLocked?.()) return;
        if (ev.target.closest('[data-standby-prestage-undo]')) {
          ev.preventDefault();
          S.haptic?.(8);
          S.undoNewDraftStandbyPrestage?.();
        }
        return;
      }
      const mismatchStrip = ev.target?.closest?.('#composer-mismatch-strip');
      if (mismatchStrip) {
        if (S.isPinLocked?.()) return;
        if (ev.target.closest('[data-mismatch-dismiss]')) {
          ev.preventDefault();
          if (activeMismatchDismissSig) {
            dismissedMismatchSigs.add(activeMismatchDismissSig);
            while (dismissedMismatchSigs.size > 200) {
              const first = dismissedMismatchSigs.values().next().value;
              if (!first) break;
              dismissedMismatchSigs.delete(first);
            }
          }
          syncComposerRecommendationUi();
          return;
        }
        if (ev.target.closest('[data-mismatch-apply]')) {
          ev.preventDefault();
          const inpNow = S.$('composer-input');
          const recNow =
            lastComposerRecResult ||
            S.recommendAccountAndModel?.({
              promptText: String(inpNow?.value || ''),
              attachments: composerAttachments
            });
          if (!recNow) return;
          const applied = S.applyModelRecommendation?.(recNow, {
            preferNewSession: Boolean(recNow.suggestNewSession),
            carryDraft: true
          });
          if (applied?.applied) {
            syncComposerRecommendationUi();
          }
          const toastMsg = S.formatModelApplyToast?.(applied, recNow);
          if (toastMsg) S.showToast?.(toastMsg);
          return;
        }
        return;
      }
      const strip = ev.target?.closest?.('#composer-suggest-strip');
      if (!strip || S.isPinLocked?.()) return;
      const dismissBtn = ev.target?.closest?.('[data-suggest-dismiss]');
      if (dismissBtn) {
        ev.preventDefault();
        dismissComposerSuggestion();
        return;
      }
      const fillBtn = ev.target?.closest?.('[data-suggest-fill]');
      if (fillBtn) {
        ev.preventDefault();
        acceptComposerSuggestion(fillBtn.getAttribute('data-suggest-fill') || '');
      }
    });
    document.addEventListener('input', (ev) => {
      const ta = ev.target?.closest?.('.user-edit-textarea');
      if (!ta || !activeUserTurnEdit) return;
      activeUserTurnEdit.draftText = ta.value;
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(240, Math.max(64, ta.scrollHeight + 2))}px`;
    });
    document.addEventListener('change', (ev) => {
      const cb = ev.target?.closest?.('[data-user-edit-revert]');
      if (!cb || !activeUserTurnEdit) return;
      activeUserTurnEdit.revertCode = Boolean(cb.checked);
    });
    document.addEventListener('keydown', (ev) => {
      if (
        ev.target?.id === 'composer-input' &&
        ev.key === 'ArrowUp' &&
        !ev.shiftKey &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        !String(ev.target.value || '') &&
        !S.isPinLocked?.()
      ) {
        const slashPop = S.$('composer-slash-popover');
        if (!slashPop || slashPop.hidden !== false) {
          const opened = openUserTurnEdit('');
          if (opened) {
            ev.preventDefault();
            ev.stopPropagation();
          }
        }
        return;
      }
      const ta = ev.target?.closest?.('.user-edit-textarea');
      if (!ta || !activeUserTurnEdit) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        cancelUserTurnEdit();
        return;
      }
      const isCoarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
      if (((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') || (!isCoarse && ev.key === 'Enter' && !ev.shiftKey)) {
        ev.preventDefault();
        ev.stopPropagation();
        submitEditedUserTurn();
      }
    });
  }

  function bindComposerControls() {
    if (typeof document === 'undefined' || window.__theoComposerControlsBound) return;
    window.__theoComposerControlsBound = true;
    resumeDeliveries();
    document.addEventListener('click', handleDeliveryAction);
    window.addEventListener('online', recheckDeliveries);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) recheckDeliveries();
    });
    bindComposerKeyboard();

    const insertComposerTriggerChar = (ch) => {
      if (S.isPinLocked?.()) return;
      closeComposerPlusMenu();
      if (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder) {
        stopVoiceDictation({ abortImmediately: true });
      }
      const inp = S.$('composer-input');
      if (!inp) return;
      const val = String(inp.value || '');
      if (ch === '/') {
        if (!val.startsWith('/')) {
          inp.value = val ? `/ ${val}` : '/';
          inp.focus();
          inp.setSelectionRange(1, 1);
        } else {
          inp.focus();
          const slashEnd = inp.value.indexOf(' ') === -1 ? inp.value.length : inp.value.indexOf(' ');
          inp.setSelectionRange(slashEnd, slashEnd);
        }
      } else {
        const caret = typeof inp.selectionStart === 'number' ? inp.selectionStart : val.length;
        const before = val.slice(0, caret);
        const after = val.slice(caret);
        const spacer = before && !/\s$/.test(before) ? ' ' : '';
        const inserted = `${spacer}@`;
        inp.value = `${before}${inserted}${after}`;
        const nextPos = before.length + inserted.length;
        inp.focus();
        inp.setSelectionRange(nextPos, nextPos);
      }
      slashPopoverActiveIdx = 0;
      updateComposerActionButton({ skipRecSync: true });
      updateComposerSlashPopover();
      scheduleComposerDraftSave();
    };

    S.$('btn-composer-attach')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleComposerPlusMenu();
    });
    S.$('btn-composer-plus-file')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (S.isPinLocked?.()) return;
      closeComposerPlusMenu();
      S.$('composer-file-input')?.click();
    });
    S.$('btn-composer-slash')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      insertComposerTriggerChar('/');
    });
    S.$('btn-composer-mention')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      insertComposerTriggerChar('@');
    });
    S.$('btn-composer-plus-route')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (S.isPinLocked?.()) return;
      closeComposerPlusMenu();
      S.prefs.composerRouteExpanded = !S.prefs.composerRouteExpanded;
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      updateComposerActionButton();
      if (S.prefs.composerRouteExpanded && !window.matchMedia?.('(pointer: coarse)')?.matches) {
        S.$('composer-repo-select')?.focus?.({ preventScroll: true });
      }
    });
    // Send and the microphone share a position. Ignore the second touch of a double tap
    // after the first touch clears the field, without delaying keyboard or AT activation.
    let lastPhoneSendTap = -Infinity;
    S.$('composer-send-btn')?.addEventListener('click', e => {
      if (S.isPhoneHome() && e.detail > 0) lastPhoneSendTap = performance.now();
    }, true);
    S.$('btn-composer-voice')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.detail > 0 && performance.now() - lastPhoneSendTap < 450) return;
      toggleVoiceDictation();
    });

    const compBox = S.$('composer-box');
    if (compBox) {
      compBox.addEventListener('dragover', (e) => {
        if (S.isPinLocked?.()) return;
        e.preventDefault();
        compBox.classList.add('is-dragover');
      });
      compBox.addEventListener('dragleave', (e) => {
        if (!compBox.contains(e.relatedTarget)) {
          compBox.classList.remove('is-dragover');
        }
      });
      compBox.addEventListener('drop', async (e) => {
        e.preventDefault();
        compBox.classList.remove('is-dragover');
        if (S.isPinLocked?.()) return;
        const files = e.dataTransfer?.files;
        if (files && files.length) {
          await handleComposerFiles(files);
        }
      });
    }

    S.$('composer-device-select')?.addEventListener('change', (e) => {
      if (S.isPinLocked?.()) return;
      const val = e.target.value || 'auto';
      S.prefs.composerTargetDevice = val;
      S.prefs.phoneDraftDeviceId = '';
      if (val !== 'auto') S.recordFreqUsage('devices', val);
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      const dev = S.fleetDevicesMap.get(val);
      S.showToast(
        val === 'auto'
          ? (S.isPhoneHome() ? 'Automatic destination' : 'Target host set to Auto (Active Host)')
          : `Target host set to ${dev?.name || val}`
      );
      syncComposerRoutingSelectors(
        (S.appState?.rows || []).find((r) => r.id === S.prefs.selectedThreadId) || null,
        S.isNewSessionMode?.()
      );
      if (S.isNewSessionMode?.()) {
        if (S.isPhoneHome()) showPhoneChoice();
        S.syncNewDraftStandbyPrestage?.();
        renderComposerStandbyStrip();
      }
    });
    S.$('composer-repo-select')?.addEventListener('change', (e) => {
      if (S.isPinLocked?.()) return;
      const val = e.target.value || '';
      S.prefs.composerRepoPrefix = val;
      if (S.isNewSessionMode?.()) syncSavedNewDraftRepoPrefix();
      if (val) S.recordFreqUsage('repos', val);
      S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      if (S.isNewSessionMode?.()) renderChatView();
      else {
        syncComposerRoutingSelectors(
          (S.appState?.rows || []).find((r) => r.id === S.prefs.selectedThreadId) || null,
          false
        );
      }
    });

    S.$('chip-attach-file')?.addEventListener('click', () => {
      if (S.isPinLocked?.()) return;
      S.$('composer-file-input')?.click();
    });
    S.$('chip-pick-repo-file')?.addEventListener('click', () => {
      openRepoFilePicker();
    });
    S.$('composer-file-input')?.addEventListener('change', async (e) => {
      if (S.isPinLocked?.()) return;
      const files = e.target.files;
      if (files && files.length) {
        await handleComposerFiles(files);
        e.target.value = '';
      }
    });

    S.$('composer-input')?.addEventListener('paste', async (e) => {
      if (S.isPinLocked?.()) return;
      const cd = e.clipboardData;
      if (!cd) return;
      const itemFiles = Array.from(cd.items || [])
        .filter((it) => it && it.kind === 'file')
        .map((it) => (typeof it.getAsFile === 'function' ? it.getAsFile() : null))
        .filter(Boolean);
      const files = itemFiles.length > 0 ? itemFiles : Array.from(cd.files || []).filter(Boolean);
      if (!files.length) return;
      const plain = String(typeof cd.getData === 'function' ? cd.getData('text/plain') || '' : '');
      const plainTrim = plain.trim();
      const hasNonImage = files.some((f) => !String(f.type || '').startsWith('image/'));
      const matchesFileName = files.some((f) => f.name && plainTrim === String(f.name).trim());
      const singleImageFilename =
        !/[\t\r\n]/.test(plainTrim) && /\.(png|jpe?g|webp|gif|bmp|heic|heif|tiff?)$/i.test(plainTrim);
      const genericPlain =
        !plainTrim ||
        /^(image|screenshot|blob)(\.[a-z0-9]+)?$/i.test(plainTrim) ||
        matchesFileName ||
        singleImageFilename;
      if (!genericPlain && !hasNonImage) return;
      e.preventDefault();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const normalized = files.map((f, idx) => {
        const mime = String(f.type || '');
        const rawName = String(f.name || '').trim();
        if (!rawName || /^(image|blob)(\.[a-z0-9]+)?$/i.test(rawName)) {
          const ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'png';
          const nextName = `pasted-image-${stamp}${idx > 0 ? `-${idx + 1}` : ''}.${ext}`;
          try {
            return new File([f], nextName, { type: mime || 'image/png' });
          } catch {
            return f;
          }
        }
        return f;
      });
      await handleComposerFiles(normalized);
    });

    S.$('composer-input')?.addEventListener('input', (e) => {
      if (!voiceProgrammaticInput && (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder)) {
        stopVoiceDictation({ abortImmediately: true });
      }
      const el = e.target;
      el.style.height = 'auto';
      el.style.height = `${Math.min(132, el.scrollHeight)}px`;
      slashPopoverActiveIdx = 0;
      updateComposerActionButton({ skipRecSync: true });
      updateComposerSlashPopover();
      scheduleComposerDraftSave();
      if (!String(el.value || '').trim()) {
        clearTimeout(recUiSyncTimer);
        recUiSyncTimer = 0;
        syncComposerRecommendationUi();
      } else {
        const modPopOpen = Boolean(S.$('model-picker-popover') && !S.$('model-picker-popover').hidden);
        if (activeRecommendCardState.open || modPopOpen) {
          syncComposerRecommendationUi({ onlyOpenPanels: true });
        }
        scheduleComposerRecommendationSync(250);
      }
    });
    S.$('composer-input')?.addEventListener('click', () => {
      updateComposerSlashPopover();
    });
    S.$('composer-input')?.addEventListener('blur', () => flushComposerDraftSave());

    S.$('chat-composer-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (S.isPinLocked?.()) return;
      await submitComposerPrompt();
    });
    S.$('composer-steer-btn')?.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (S.isPinLocked?.()) return;
      await submitComposerPrompt({ steer: true });
    });

    S.$('composer-input')?.addEventListener('keydown', async (e) => {
      if (S.isPinLocked?.()) return;
      const pop = S.$('composer-slash-popover');
      const popOpen = Boolean(pop && !pop.hidden && slashPopoverItems.length > 0);
      if (popOpen) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const len = slashPopoverItems.length;
          slashPopoverActiveIdx =
            e.key === 'ArrowDown'
              ? (slashPopoverActiveIdx + 1) % len
              : (slashPopoverActiveIdx - 1 + len) % len;
          pop.querySelectorAll('.slash-pop-item').forEach((btn, idx) => {
            const isAct = idx === slashPopoverActiveIdx;
            btn.classList.toggle('active', isAct);
            btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
            if (isAct) btn.scrollIntoView({ block: 'nearest' });
          });
          return;
        }
        if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          await applySlashPopoverSelection(slashPopoverActiveIdx);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeSlashPopover();
          return;
        }
      }
      if (e.key === 'Escape' && (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder)) {
        e.preventDefault();
        e.stopPropagation();
        stopVoiceDictation({ abortImmediately: true });
        return;
      }
      if (handleComposerSuggestKeydown(e)) return;
      // An Enter that ends a composition (multilingual input) belongs to the keyboard, on every screen
      if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) return;
      // On a phone Return is a new line and Send is the button; Ctrl/Cmd+Enter on a paired keyboard still sends
      if (
        e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey &&
        S.isPhoneHome?.() && window.matchMedia?.('(pointer: coarse)')?.matches
      ) {
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        // Ctrl/Cmd+Enter steers a running turn that can take it; plain Enter queues, as before.
        const steerBtnNow = S.$('composer-steer-btn');
        const steerNow = Boolean((e.ctrlKey || e.metaKey) && steerBtnNow && !steerBtnNow.hidden);
        await submitComposerPrompt(steerNow ? { steer: true } : {});
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder)) {
        stopVoiceDictation({ abortImmediately: true });
      }
      if (document.visibilityState === 'hidden') flushComposerDraftSave();
    });
    window.addEventListener('pagehide', () => {
      if (voiceRecInstance || voiceDrainingRec || voiceMediaRecorder) stopVoiceDictation({ abortImmediately: true });
      flushComposerDraftSave();
    });
    let lastSplitWide = isSplitViewportWideEnough();
    window.addEventListener(
      'resize',
      () => {
        syncComposerPlaceholder(S.isNewSessionMode?.());
        const nowWide = isSplitViewportWideEnough();
        if (nowWide !== lastSplitWide) {
          lastSplitWide = nowWide;
          if (S.prefs?.splitViewOpen && S.prefs.activeTab === 'chat') {
            renderChatView(false);
          } else {
            syncSplitViewLayoutDom(null, null);
          }
          if (S.prefs?.splitViewOpen) S.syncAndRenderEditorTabs?.();
        }
      },
      { passive: true }
    );
    syncComposerPlaceholder(S.isNewSessionMode?.());
    bindSplitViewHostListeners();
  }

  function handleChatStreamDelegatedClick(e) {
    const t = e?.target;
    if (!t || typeof t.closest !== 'function') return false;
    const prefs = S.prefs;

    const previewFileEl = t.closest('[data-preview-file]');
    if (previewFileEl) {
      e.preventDefault();
      e.stopPropagation();
      const fileTarget = previewFileEl.dataset.previewFile || '';
      const parsedClicked = S.parsePreviewTargetClient(fileTarget);
      const dlvKind = S.getDeliverableKindClient(parsedClicked.filePath);
      const lineJumpAllowed =
        parsedClicked.startLine > 0 &&
        (!dlvKind || dlvKind === 'html' || dlvKind === 'markdown' || dlvKind === 'spreadsheet' || dlvKind === 'image');
      const viewMode =
        previewFileEl.dataset.previewMode === 'diff'
          ? 'diff'
          : lineJumpAllowed
            ? 'source'
            : dlvKind
              ? 'preview'
              : 'source';
      if (fileTarget) {
        if (prefs.activeTab !== 'chat') S.switchTab('chat');
        S.setInspectorOpen(true, 'files', { fileTarget, viewMode });
      }
      return true;
    }

    const openAgentBtn = t.closest('[data-insp-open-agent]');
    if (openAgentBtn) {
      e.preventDefault();
      e.stopPropagation();
      const agentId = openAgentBtn.dataset.inspOpenAgent || '';
      const sid = openAgentBtn.dataset.sessId || prefs.selectedThreadId || '';
      const prov = openAgentBtn.dataset.sessionProv || '';
      if (sid && sid !== prefs.selectedThreadId) {
        S.flushComposerDraftSave?.();
        S.recentResumeUntil = 0;
        S.ensureEditorTabOpen(sid);
        S.setPinnedNav({ threadId: sid, provider: prov, durationMs: 45000 });
        prefs.selectedThreadId = sid;
        prefs.lastReplyThreadId = sid;
        prefs.composerMode = 'reply';
        S.noteSplitActiveThreadSelected?.(sid);
        S.saveJson(S.STORAGE_KEYS.PREFS, prefs);
        S.fetchThreadDetail(sid, prov).catch(() => {});
      }
      if (prefs.activeTab !== 'chat') S.switchTab('chat');
      S.setInspectorOpen(true, 'tasks', { agentId });
      if (sid && agentId) {
        S.fetchBgTaskLiveLog(sid, agentId, prov).catch(() => {});
      }
      S.renderIdeSidebar();
      return true;
    }

    const openConvEl = t.closest('[data-open-conv]');
    if (openConvEl) {
      e.preventDefault();
      e.stopPropagation();
      const convId = String(openConvEl.dataset.openConv || '').trim();
      if (convId) {
        S.recentResumeUntil = 0;
        S.ensureEditorTabOpen(convId);
        S.setPinnedNav({ threadId: convId, durationMs: 45000 });
        S.assignSelectedThreadPrefs(convId);
        S.saveJson(S.STORAGE_KEYS.PREFS, prefs);
        if (prefs.activeTab !== 'chat') S.switchTab('chat');
        S.renderChatView(true);
        S.renderIdeSidebar();
        S.fetchThreadDetail(convId).catch(() => {});
      }
      return true;
    }

    const outlineJumpBtn = t.closest('[data-outline-jump]');
    if (outlineJumpBtn) {
      e.preventDefault();
      e.stopPropagation();
      const anchor = outlineJumpBtn.dataset.outlineJump || '';
      const detailKey = outlineJumpBtn.dataset.outlineDetail || '';
      const streamEl = getFocusedChatStreamEl();
      if (streamEl && anchor) {
        const candidates = Array.from(streamEl.querySelectorAll('[data-turn-anchor]'));
        const targetEl = candidates.find((el) => el.dataset.turnAnchor === anchor);
        if (detailKey) {
          const detCandidates = Array.from(streamEl.querySelectorAll('details[data-chat-detail-key]'));
          const detEl = detCandidates.find((d) => d.dataset.chatDetailKey === detailKey);
          if (detEl) {
            detEl.open = true;
            detEl.dataset.renderedOpen = '1';
            const openMap = S.getThreadOpenDetailsMap(prefs.selectedThreadId, true);
            if (openMap) openMap.set(detailKey, true);
          }
        }
        if (window.innerWidth <= 1024) {
          S.setInspectorOpen(false);
        }
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
      return true;
    }

    const qFocusDockBtn = t.closest('[data-q-focus-dock]');
    if (qFocusDockBtn) {
      // The chat's waiting line hands focus to the question panel above the message box: its main button once the open
      // question has an answer (Enter then moves on or sends), else the first choice (Enter on a picked choice would
      // clear it).
      const dockEl = S.$('chat-question-dock');
      if (dockEl && !dockEl.hidden) {
        const hasAnswer = Boolean(
          dockEl.querySelector('.q-dock-opt.selected') ||
            String(dockEl.querySelector('[data-q-writein-input]')?.value || '').trim()
        );
        const primaryBtn = dockEl.querySelector('.q-dock-btn.primary');
        const target =
          (hasAnswer && primaryBtn) ||
          dockEl.querySelector('[data-q-opt-toggle]') ||
          dockEl.querySelector('[data-q-writein-input]') ||
          primaryBtn;
        dockEl.scrollIntoView?.({ block: 'nearest' });
        target?.focus?.({ preventScroll: true });
        const card = dockEl.querySelector('.q-dock-card');
        if (card) {
          card.classList.remove('is-flash');
          void card.offsetWidth;
          card.classList.add('is-flash');
        }
      }
      return true;
    }

    const qDockStepBtn = t.closest('[data-q-dock-step]');
    if (qDockStepBtn) {
      const cardKey = qDockStepBtn.dataset.cardKey || '';
      const nextStep = Number(qDockStepBtn.dataset.qDockStep || 0);
      if (cardKey && Number.isFinite(nextStep)) {
        S.activeDockStepByCardKey.set(cardKey, nextStep);
        S.renderChatView(false);
      }
      return true;
    }

    const qPasteBtn = t.closest('[data-q-paste-totp]');
    if (qPasteBtn) {
      handleQuestionTotpPaste(qPasteBtn).catch(() => {});
      return true;
    }

    const qOptBtn = t.closest('[data-q-opt-toggle]');
    if (qOptBtn) {
      handleQuestionOptToggle(qOptBtn);
      return true;
    }

    const qSubmitBtn = t.closest('[data-q-submit]');
    if (qSubmitBtn) {
      const cardKey = qSubmitBtn.dataset.cardKey || '';
      if (cardKey) {
        submitInteractiveQuestionCard(cardKey, false).catch(() => {});
      }
      return true;
    }

    const qSkipBtn = t.closest('[data-q-skip]');
    if (qSkipBtn) {
      const cardKey = qSkipBtn.dataset.cardKey || '';
      if (cardKey) {
        submitInteractiveQuestionCard(cardKey, true).catch(() => {});
      }
      return true;
    }

    const toggleStepsBtn = t.closest('[data-toggle-all-steps]');
    if (toggleStepsBtn) {
      e.preventDefault();
      e.stopPropagation();
      const stack = toggleStepsBtn.closest('.code-steps-stack');
      if (stack) {
        const detailsList = Array.from(stack.querySelectorAll('details.code-step-card'));
        const anyClosed = detailsList.some((d) => !d.open);
        const paneTid = getSplitPaneThreadId(paneSideForTarget(t)) || prefs.selectedThreadId;
        const openMap = S.getThreadOpenDetailsMap(paneTid, true);
        detailsList.forEach((d) => {
          const key = d.dataset.chatDetailKey || '';
          d.dataset.renderedOpen = anyClosed ? '1' : '0';
          if (openMap && key) openMap.set(key, anyClosed);
          d.open = anyClosed;
        });
        const parentTools = stack.closest('details.tools-details[data-chat-detail-key]');
        if (parentTools) {
          if (anyClosed && !parentTools.open) {
            parentTools.open = true;
          }
          if (openMap && parentTools.dataset.chatDetailKey) {
            parentTools.dataset.renderedOpen = parentTools.open ? '1' : '0';
            openMap.set(parentTools.dataset.chatDetailKey, parentTools.open);
          }
        }
        toggleStepsBtn.textContent = anyClosed ? 'Collapse all' : 'Expand all';
      }
      return true;
    }

    const stepFilterBtn = t.closest('[data-step-kind-filter]');
    if (stepFilterBtn) {
      e.preventDefault();
      e.stopPropagation();
      const kind = stepFilterBtn.dataset.stepKindFilter || 'all';
      const turnKey = stepFilterBtn.dataset.stepTurnKey || '';
      if (turnKey) {
        S.setBoundedMap(stepKindFilterByTurnKey, turnKey, kind);
      }
      const stack = stepFilterBtn.closest('.code-steps-stack');
      if (stack) {
        stack.querySelectorAll('[data-step-kind-filter]').forEach((btn) => {
          btn.classList.toggle('is-active', btn.dataset.stepKindFilter === kind);
        });
        stack.querySelectorAll('.code-step-card[data-step-kind]').forEach((card) => {
          const cardKind = card.dataset.stepKind || 'other';
          card.hidden = kind !== 'all' && cardKind !== kind;
        });
        const parentTools = stack.closest('details.tools-details[data-chat-detail-key]');
        if (parentTools && !parentTools.open) {
          parentTools.open = true;
          const paneTid = getSplitPaneThreadId(paneSideForTarget(t)) || prefs.selectedThreadId;
          const openMap = S.getThreadOpenDetailsMap(paneTid, true);
          if (openMap && parentTools.dataset.chatDetailKey) {
            parentTools.dataset.renderedOpen = '1';
            openMap.set(parentTools.dataset.chatDetailKey, true);
          }
        }
      }
      return true;
    }

    const liveTraceBtn = t.closest('[data-toggle-live-trace]');
    if (liveTraceBtn && !t.closest('[data-preview-file]')) {
      e.preventDefault();
      e.stopPropagation();
      const turnBubble = liveTraceBtn.closest('.turn-bubble.assistant');
      if (turnBubble) {
        // The live status line opens what sits above it: every step of the log (it shows the latest three at rest),
        // or, before the first step, the thought it is quoting.
        const thinkEl = turnBubble.querySelector(':scope > details.vs-thought-card');
        const toolsEl = turnBubble.querySelector(':scope > details.tools-details');
        // Nothing above the line yet (the run's first frame, before any thought or step): nothing to open.
        if (!thinkEl && !toolsEl) return true;
        const expand = !liveTraceBtn.classList.contains('is-expanded');
        const paneTid = getSplitPaneThreadId(paneSideForTarget(t)) || prefs.selectedThreadId;
        const openMap = S.getThreadOpenDetailsMap(paneTid, true);
        if (toolsEl) {
          if (openMap && toolsEl.dataset.chatDetailKey) openMap.set(toolsEl.dataset.chatDetailKey, expand);
          toolsEl.dataset.renderedOpen = '1';
          toolsEl.classList.toggle('is-tail', !expand);
          if (!toolsEl.open) toolsEl.open = true;
        } else if (thinkEl) {
          if (openMap && thinkEl.dataset.chatDetailKey) openMap.set(thinkEl.dataset.chatDetailKey, expand);
          thinkEl.dataset.renderedOpen = expand ? '1' : '0';
          thinkEl.open = expand;
        }
        liveTraceBtn.classList.toggle('is-expanded', expand);
        liveTraceBtn.setAttribute('aria-expanded', expand ? 'true' : 'false');
      }
      return true;
    }

    const stepMentionBtn = t.closest('[data-step-mention-file]');
    if (stepMentionBtn) {
      e.preventDefault();
      e.stopPropagation();
      const fp = stepMentionBtn.dataset.stepMentionFile || '';
      if (fp) {
        S.recordFreqUsage('repos', fp);
        attachMentionItemToComposer({ name: fp, repoPath: fp, kind: 'repo', sizeLabel: 'file ref' });
        S.showToast(`Mentioned ${fp}`);
        S.$('composer-input')?.focus();
      }
      return true;
    }

    const slashPickBtn = t.closest('[data-slash-pick]');
    if (slashPickBtn) {
      e.preventDefault();
      e.stopPropagation();
      applySlashPopoverSelection(Number(slashPickBtn.dataset.slashPick || 0)).catch(() => {});
      return true;
    }

    return false;
  }

  Object.assign(S, {
    ACTIVE_DOCK_STEP_RESET_MS: 0,
    handleChatStreamDelegatedClick,
    applyAnsweredQuestionOverrides,
    applySlashPopoverSelection,
    attachMentionItemToComposer,
    bgTaskLogsCache,
    bindComposerControls,
    bindChatTitleRename,
    resyncSessionsKeyboard,
    bindEditorTabTouchRename,
    cancelUserTurnEdit,
    cleanCheckpointPreview,
    cleanUserPromptPreview,
    clearChatSearchHighlight,
    closeComposerPlusMenu,
    closeInlineImageLightbox,
    closeMermaidLightbox,
    closeSlashPopover,
    coalesceThreadMessages,
    codexAccessMenuModel,
    countDraftSelections,
    cycleAntigravityComposerMode,
    extractQuestionsStepIndex,
    flushComposerDraftSave,
    formatMarkdownExcerpt,
    formatTurnMarkdown,
    getOutlinePromptTextMap,
    formatUserTurnMarkdown,
    getActiveChatSearchJump: () => activeChatSearchJump,
    getQuestionDraft,
    handleChatMoreClick,
    handleChatSearchNavAction,
    handleComposerFiles,
    hydrateChatInlineImages,
    insertComposerPrefill,
    isPhasePlanDismissed,
    dismissPhasePlanForSession,
    enterNewSessionCarryingDraft,
    hideComposerRecommendCard,
    isSplitViewLayoutActive,
    isThreadVisibleInChat,
    getChatStreamContainersForThread,
    getSplitPaneThreadId,
    prepareComposerForOrchestration,
    openSessionToSide,
    focusSplitPane,
    focusSplitPaneForThread,
    swapSplitPanes,
    closeSplitPane,
    toggleSplitViewFromHeader,
    noteSplitActiveThreadSelected,
    noteSplitEnteredNewSessionMode,
    noteSplitExitedNewSessionMode,
    replaceSplitPaneThreadId,
    handleSplitMemberRemoved,
    startPhaseInSplitView,
    isNonSubstantiveUserTurn,
    isSessionActivelyRunning,
    isVoiceDictationActive,
    jumpChatStreamToBottom,
    locallyCancelledBgTasks,
    lookupAnsweredQuestionState,
    markOffscreenStreamActivity,
    migrateComposerDraftKey,
    normalizeFrontendQuestions,
    onChatStreamScroll,
    openBgTaskDetails,
    openChatFindBar,
    openComposerRecommendCard,
    openMermaidLightbox,
    openRepoFilePicker,
    openSessionAtSearchHit,
    openUserTurnEdit,
    refreshVisibleTurnTimestamps,
    renderChatView,
    renderNewSessionLaunchpadHtml,
    renderComposerAttachments,
    renderInteractiveQuestionCardHtml,
    renderLiveFocusBannerHtml,
    renderStepsChecklistCardHtml,
    renderedQuestionsByCardKey,
    resolveQuestionsForApproval,
    questionsForRequest,
    approvalRequestId,
    turnNamedRequestId,
    resolveQuestionsForTurn,
    scheduleComposerDraftSave,
    scheduleComposerRecommendationSync,
    sessionHasComposerDraft,
    setComposerCodexAccess,
    stepKindFilterByTurnKey,
    stopActiveSession,
    stopVoiceDictation,
    submitComposerPrompt,
    submitEditedUserTurn,
    submitInteractiveQuestionCard,
    isDialogQuestionList,
    isAnswerOnPcQuestionList,
    isColdGateTotpQuestion,
    formatTotpDisplayValue,
    extractCleanTotpDigits,
    draftHasColdGateTotpCode,
    formatBrowserToolFallbackClient,
    fastHashStr,
    renderToolCallCardHtml,
    renderUnifiedDiffHtml,
    renderCommandOutputHtml,
    tryFormatStructuredJsonHtml,
    patchLiveTurnAgentWorkDom,
    questionSubmitLabel,
    handleQuestionWriteInInput,
    handleQuestionTotpPaste,
    handleQuestionOptToggle,
    forgetQuestionAnswered,
    syncChatJumpToBottomUi,
    syncComposerDraftBinding,
    syncComposerPlaceholder,
    syncComposerQueuedStrip,
    flushComposerDraftSave,
    setSavedNewDraftLinkMeta,
    syncSavedNewDraftRepoPrefix,
    syncSavedNewDraftModelOverride,
    clearSavedNewDraftModelOverride,
    clearSavedNewDraftLinkMeta,
    getSavedNewDraftLinkMeta,
    parkLinkedDraft,
    resumeLinkedDraft,
    peekNewSessionDraft,
    renderComposerStandbyStrip,
    syncComposerRecommendationUi,
    syncComposerRoutingSelectors,
    toggleVoiceDictation,
    syncComposerPromptSuggestions,
    acceptComposerSuggestion,
    dismissComposerSuggestion,
    getEffectivePlanContext,
    getPrimaryComposerSuggestion,
    handleComposerSuggestKeydown,
    hasVisibleComposerSuggestion,
    hasComposerAttachments,
    startPhaseFromPlanStrip,
    startPhaseInLinkedSession,
    extractPhasePlanExcerpt,
    extractPhaseOpenItems,
    buildPhaseHandoffBlock,
    pickPhaseHandoffSourceId,
    notePhaseHandoffDraftReplaced: () => {
      phaseHandoffGen += 1;
    },
    ingestGroupingStartsDoc,
    noteGroupingDraftBound,
    forgetGroupingDraftStart,
    resolveGroupingHeldStarts,
    noteGroupingSendFlushed,
    watchCloudDraft,
    noteSendFlushed,
    movePendingDelivery,
    deliveryUncertain,
    noteDeliveryProgress,
    deliverySummary,
    recheckDeliveries,
    deliveryTimings,
    tierYesStartKey,
    noteTierYesPending,
    tierYesStartFor,
    syncTierYesStarts: () => syncGroupingStarts(false),
    triggerActiveSessionCompact,
    unwrapSingleCodeCopyText,
    updateComposerActionButton,
    updateComposerModePills,
    updateComposerSlashPopover,
    uwExpandedPcs
  });
  Object.defineProperties(S, {
    composerAttachments: { get: () => composerAttachments, set: (v) => { composerAttachments = v; }, enumerable: true, configurable: true },
    slashPopoverActiveIdx: { get: () => slashPopoverActiveIdx, set: (v) => { slashPopoverActiveIdx = v; }, enumerable: true, configurable: true },
    slashPopoverItems: { get: () => slashPopoverItems, set: (v) => { slashPopoverItems = v; }, enumerable: true, configurable: true }
  });
  // The automated browser check reads which session the box belongs to and changes the selection without a render.
  if (S.isHeadlessBrowser) {
    try {
      window.__theoComposerDrafts = {
        boundKey: () => composerDraftBoundKey,
        selectWithoutRender: (id) => {
          S.prefs.selectedThreadId = String(id || '');
          S.prefs.composerMode = 'reply';
        },
        migrate: migrateComposerDraftKey,
        hasDraft: (id) => sessionHasComposerDraft(id),
        draftMarks: () => ({
          keys: Array.from(collectComposerDraftMarkKeys()),
          cached: composerDraftMarkKeys ? Array.from(composerDraftMarkKeys) : null,
          shownSig: composerDraftMarkShownSig,
          timerPending: Boolean(composerDraftMarkTimer)
        }),
        // (Names its draft, as a listed run does: not a guess.)
        bindDraftToReal: (draftId, realId) => S.bindDraftThreadToRealSession?.(draftId, realId, 'antigravity', { exact: true })
      };
      // Phase handoff (v156): the line rules, and whether a fill is still on its way.
      window.__theoPhaseHandoff = {
        excerpt: extractPhasePlanExcerpt,
        openItems: extractPhaseOpenItems,
        block: buildPhaseHandoffBlock,
        pickSource: (rootId, fromId) => pickPhaseHandoffSourceId(rootId, fromId, S.appState?.rows || []),
        insertBefore: insertIntoComposerDraftBefore,
        gen: () => phaseHandoffGen
      };
      // Delivery: a PC's receipt as transport.js hands it over, and what each waiting prompt reads as.
      window.__theoDelivery = {
        note: (cmdId, receipt) => noteDeliveryProgress(cmdId, receipt),
        summary: (tid) => deliverySummary(tid),
        of: (tid) => (S.threadsCache[tid]?.cloudSend ? { ...S.threadsCache[tid].cloudSend } : null),
        threadOf: (cmdId) => deliveryThreadOf(cmdId),
        pending: () => Array.from(S.pendingNewSessionBinds?.values?.() || [], (b) => ({ draftThreadId: b.draftThreadId, cmdId: b.cmdId })),
        timings: () => deliveryTimings.snapshot(),
        recheck: () => recheckDeliveries()
      };
      // Grouping buttons: the line rules, the draft text, model resolution and the repo lookup.
      window.__theoGrouping = {
        parse: (text) => parseRecommendedGroupingUncached(String(text || '')),
        parseModel: parseGroupingModelChip,
        resolveModel: resolveGroupingModelTarget,
        prompt: buildGroupingPrompt,
        // 2026-12-12: the family root's short title a new linked session's draft names (sidebar.js).
        familyTitle: (t, o) => (typeof S.familyShortTitle === 'function' ? S.familyShortTitle(t, o) : null),
        // The name a new session's draft gets from its prompt, by the PC's rules (sidebar.js sessionTitleFromPrompt).
        promptTitle: (t) => (typeof S.sessionTitleFromPrompt === 'function' ? S.sessionTitleFromPrompt(t) : null),
        route: groupingRouteForRow,
        keys: () => Array.from(groupingStartByKey.keys()),
        // v155.19.0: what a button started.
        startKeyOf: (btnKey) => groupingStartByKey.get(String(btnKey || ''))?.startKey || '',
        sessionStartKey: groupingSessionStartKey,
        starts: () => Object.fromEntries(loadGroupingStarts()),
        draftStarts: () => Object.fromEntries(Array.from(loadGroupingHeld()).map(([did, h]) => [did, h.keys])),
        held: () => Array.from(loadGroupingHeld().values()),
        resolveQueue: (queue) => resolveGroupingHeldStarts(queue),
        flushed: (draftId, res, provider) => noteGroupingSendFlushed(draftId, res, provider),
        // As when the page stops waiting for a new session's id (90 s) or reloads.
        clearPendingBind: () => {
          if (S.pendingNewSessionBinds) S.pendingNewSessionBinds.clear();
          else S.pendingNewSessionBind = null;
        },
        pending: readGroupingPending,
        lineHash: groupingLineHash,
        // The keys a new-session send of `text` would record (nothing is kept).
        matchSend: (text) => {
          const did = `draft-new-match-${Date.now()}`;
          const keys = noteGroupingSessionSend(String(text || ''), did, 'claude');
          forgetGroupingDraftStart(did);
          return keys;
        },
        sync: (force) => syncGroupingStarts(Boolean(force)),
        reload: () => {
          groupingStarts = null;
          groupingHeld = null;
          groupingStartsSyncAt = 0;
          refreshGroupingBars();
        }
      };
    } catch {}
  }

  if (!answeredQuestionsLedger || typeof answeredQuestionsLedger !== 'object') {
    answeredQuestionsLedger = {};
  }
  for (const [k, v] of Object.entries(answeredQuestionsLedger)) {
    if (k.startsWith('sess:') && v && Date.now() - Number(v.at || 0) < 240000) {
      // `sess:<session>` for an answer for the session itself, `sess:<session>\u0001<request>` for one request's.
      const recKey = k.slice(5);
      if (recKey) pendingAnsweredSessions.set(recKey, v);
    }
  }
  });
})();
