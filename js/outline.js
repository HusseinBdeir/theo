(() => {
  'use strict';

  // Outline rail (Upgrade Plan Phase 7 Unit 2). A thin right-edge rail in each reading pane lists the thread's
  // user prompts, H1/H2 headings and phase markers (any H1..H4 that opens with "Phase N") as ticks; hovering the
  // rail, or reaching it with the keyboard, opens the same list with labels. A click lands the target at the top
  // of the pane (instant, then re-aligned for two frames while layout settles), and the tick for the passage being
  // read is marked as the reader scrolls.
  //
  // The rail reads the rendered stream, never the transcript text: what it lists is exactly what can be jumped
  // to. It is rebuilt off the render path (noteDirty, debounced) and drawn through js/dom-patch.js, so a pushed
  // frame patches only the ticks and rows that changed and never redraws under a held press. Scroll only moves the
  // marked tick (two class flips, a binary search over item tops).
  window.__theoRegisterModule('outline', (S) => {
    const MAX_ITEMS = 160;
    const SYNC_DEBOUNCE_MS = 140;
    const MIN_DESKTOP_PX = 769;
    // Below this pane width the 760 px reading column reaches the rail, so the stream keeps a right gutter.
    const NARROW_STAGE_PX = 840;
    const MIN_OVERFLOW_PX = 24;
    const LABEL_MAX = 120;
    // Every pattern below is linear: anchored or a bounded single character class, no nested quantifiers.
    const PHASE_HEAD_RE = /^phase\s+(\d{1,3})\b\s*[:.\-–—]?\s*/i;
    const PHASE_MENTION_RE = /\bphase\s+(\d{1,3})\b/i;
    const LEAD_MARK_RE = /^\s*(?:#{1,6}|>|[-+•]|\d{1,4}[.)])\s+/;
    const INLINE_MARK_RE = /`+|\*+|~~/g;
    const SPACE_RE = /\s+/g;
    const ITEM_SELECTOR = [
      '.user-turn-row[data-turn-anchor]',
      '.turn-bubble.assistant[data-turn-anchor] h1',
      '.turn-bubble.assistant[data-turn-anchor] h2',
      '.turn-bubble.assistant[data-turn-anchor] h3',
      '.turn-bubble.assistant[data-turn-anchor] h4'
    ].join(', ');

    const IDS = {
      left: { stream: 'chat-stream', stage: 'chat-stream-stage', rail: 'chat-outline-rail' },
      right: { stream: 'chat-split-stream', stage: 'chat-split-stream-stage', rail: 'chat-split-outline-rail' }
    };

    function newPaneState(side) {
      return {
        side,
        items: [],
        tickByKey: new Map(),
        rowByKey: new Map(),
        activeKey: '',
        jumpKey: '',
        jumpTop: -1,
        syncTimer: 0,
        scrollRaf: 0,
        shown: false,
        threadToken: ''
      };
    }
    const panes = { left: newPaneState('left'), right: newPaneState('right') };
    let listenersBound = false;

    const sideOf = (pane) => (pane === 'right' ? 'right' : 'left');
    const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

    function prefersReducedMotion() {
      return Boolean(
        typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    }

    function esc(v) {
      return typeof S.esc === 'function'
        ? S.esc(v)
        : String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function plainLabel(raw, max = LABEL_MAX) {
      let s = String(raw || '');
      if (s.length > 4000) s = s.slice(0, 4000);
      const lines = s.split('\n');
      let first = '';
      for (const ln of lines) {
        if (ln.trim()) {
          first = ln;
          break;
        }
      }
      let t = first.replace(LEAD_MARK_RE, '').replace(INLINE_MARK_RE, '').replace(SPACE_RE, ' ').trim();
      if (t.length > max) t = `${t.slice(0, max - 1).trimEnd()}…`;
      return t;
    }

    function getRail(side) {
      return $(IDS[side].rail);
    }

    // The right pane exists only while split view is drawn; the left pane only while the chat view is.
    function isPaneLive(side) {
      if (typeof window !== 'undefined' && window.innerWidth < MIN_DESKTOP_PX) return false;
      if (S.prefs?.activeTab && S.prefs.activeTab !== 'chat') return false;
      if (side === 'right') {
        return Boolean($('chat-split-panes-host')?.classList.contains('is-split-active'));
      }
      return true;
    }

    function collectItems(side, streamEl) {
      const promptMap = typeof S.getOutlinePromptTextMap === 'function' ? S.getOutlinePromptTextMap(side) : null;
      const raw = [];
      const headingIdxByAnchor = new Map();
      let promptNo = 0;
      const nodes = streamEl.querySelectorAll(ITEM_SELECTOR);
      for (const node of nodes) {
        if (node.classList.contains('user-turn-row')) {
          if (node.classList.contains('is-compact-cmd')) continue;
          const anchor = node.getAttribute('data-turn-anchor') || '';
          if (!anchor) continue;
          const textEl = node.querySelector('.turn-bubble.user > .turn-text');
          const label = plainLabel((promptMap && promptMap.get(anchor)) || textEl?.textContent || '');
          if (!label) continue;
          const target = node.querySelector('.turn-bubble.user') || node;
          if (!target.getClientRects().length) continue;
          promptNo += 1;
          const mention = PHASE_MENTION_RE.exec(label);
          raw.push({
            key: `p:${anchor}`,
            kind: 'prompt',
            label,
            badge: '',
            phase: mention ? mention[1] : '',
            aria: `Prompt ${promptNo}: ${label}`,
            target
          });
          continue;
        }
        if (node.closest('details')) continue;
        const turnEl = node.closest('[data-turn-anchor]');
        const anchor = turnEl?.getAttribute('data-turn-anchor') || '';
        if (!anchor) continue;
        const text = plainLabel(node.textContent || '', 240);
        if (!text) continue;
        const level = Number(String(node.tagName || '').slice(1)) || 2;
        const phaseMatch = PHASE_HEAD_RE.exec(text);
        if (!phaseMatch && level > 2) continue;
        if (!node.getClientRects().length) continue;
        const hIdx = (headingIdxByAnchor.get(anchor) || 0) + 1;
        headingIdxByAnchor.set(anchor, hIdx);
        if (phaseMatch) {
          const rest = plainLabel(text.slice(phaseMatch[0].length)) || `Phase ${phaseMatch[1]}`;
          raw.push({
            key: `h:${anchor}:${hIdx}`,
            kind: 'phase',
            label: rest,
            badge: `Phase ${phaseMatch[1]}`,
            phase: phaseMatch[1],
            aria: `Phase ${phaseMatch[1]}: ${rest}`,
            target: node
          });
        } else {
          const label = plainLabel(text);
          raw.push({
            key: `h:${anchor}:${hIdx}`,
            kind: 'heading',
            label,
            badge: '',
            phase: '',
            aria: `Heading: ${label}`,
            target: node
          });
        }
      }
      if (raw.length <= MAX_ITEMS) return raw;
      // Over the cap, prompts and phase markers stay and section headings fill what is left, in reading order.
      const fixed = raw.filter((it) => it.kind !== 'heading').length;
      let headingBudget = Math.max(0, MAX_ITEMS - fixed);
      const out = [];
      for (const it of raw) {
        if (it.kind === 'heading') {
          if (headingBudget <= 0) continue;
          headingBudget -= 1;
        }
        out.push(it);
        if (out.length >= MAX_ITEMS) break;
      }
      return out;
    }

    function tickHtml(it) {
      const cls = `outline-tick kind-${it.kind}${it.phase ? ' is-phase' : ''}`;
      return `<button type="button" class="${cls}" data-outline-key="${esc(it.key)}" tabindex="-1" aria-label="${esc(it.aria)}"><span class="outline-tick-bar" aria-hidden="true"></span></button>`;
    }

    function rowHtml(it) {
      const lead =
        it.kind === 'prompt'
          ? '<span class="outline-row-dot" aria-hidden="true"></span>'
          : it.badge
            ? `<span class="outline-row-badge tabular">${esc(it.badge)}</span>`
            : '';
      const cls = `outline-row kind-${it.kind}${it.phase ? ' is-phase' : ''}`;
      return `<button type="button" class="${cls}" data-outline-key="${esc(it.key)}" tabindex="-1">${lead}<span class="outline-row-label">${esc(it.label)}</span></button>`;
    }

    function patchList(container, items, htmlOf) {
      if (!container || !S.domPatch?.patchKeyed) return [];
      return S.domPatch.patchKeyed(container, items, {
        key: (it) => it.key,
        create: (it) => {
          const html = htmlOf(it);
          const el = S.domPatch.elementFromHtml(html);
          el.__outlineSig = html;
          return el;
        },
        update: (el, it) => {
          const html = htmlOf(it);
          if (el.__outlineSig === html) return el;
          const next = S.domPatch.setOuterHtml(el, html);
          next.__outlineSig = html;
          return next;
        }
      }) || [];
    }

    function streamPadTop(streamEl) {
      return parseFloat(getComputedStyle(streamEl).paddingTop) || 0;
    }

    function computeActiveKey(st, streamEl) {
      const items = st.items;
      if (!items.length) return '';
      if (st.jumpKey) {
        if (Math.abs(streamEl.scrollTop - st.jumpTop) <= 2 && items.some((it) => it.key === st.jumpKey)) return st.jumpKey;
        st.jumpKey = '';
        st.jumpTop = -1;
      }
      // At the very top the first item is the one being read, whatever sits just below it.
      if (streamEl.scrollTop <= 1) return items[0].key;
      const sr = streamEl.getBoundingClientRect();
      const line = sr.top + streamPadTop(streamEl) + Math.min(64, streamEl.clientHeight * 0.15);
      const topOf = (it) => (it.target.isConnected ? it.target.getBoundingClientRect().top : Infinity);
      let lo = 0;
      let hi = items.length - 1;
      let ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (topOf(items[mid]) <= line) {
          ans = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      const atBottom = streamEl.scrollTop > 0 && streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight <= 2;
      if (atBottom) {
        for (let i = items.length - 1; i > ans; i--) {
          if (topOf(items[i]) < sr.bottom - 8) {
            ans = i;
            break;
          }
        }
      }
      return items[Math.max(0, ans)].key;
    }

    function applyActive(side, key) {
      const st = panes[side];
      const prevKey = st.activeKey;
      st.activeKey = key;
      const focused = typeof document !== 'undefined' ? document.activeElement : null;
      const rail = getRail(side);
      const focusInRail = Boolean(rail && focused && rail.contains(focused) && focused.matches('.outline-tick'));
      if (prevKey && prevKey !== key) {
        const pt = st.tickByKey.get(prevKey);
        const pr = st.rowByKey.get(prevKey);
        if (pt) {
          pt.classList.remove('is-active');
          pt.removeAttribute('aria-current');
          if (!focusInRail) pt.tabIndex = -1;
        }
        if (pr) pr.classList.remove('is-active');
      }
      const t = st.tickByKey.get(key);
      const r = st.rowByKey.get(key);
      if (t) {
        t.classList.add('is-active');
        t.setAttribute('aria-current', 'location');
      }
      if (r) r.classList.add('is-active');
      // Roving tab stop: one tick is reachable with Tab, the active one (the first when none is marked), unless a
      // tick holds focus, which keeps the stop the arrows moved it to.
      if (!focusInRail) {
        const stop = t || (st.items.length ? st.tickByKey.get(st.items[0].key) : null);
        for (const other of st.tickByKey.values()) {
          const want = other === stop ? 0 : -1;
          if (other.tabIndex !== want) other.tabIndex = want;
        }
      }
    }

    function updateActive(side) {
      const st = panes[side];
      if (!st.shown) return;
      const streamEl = $(IDS[side].stream);
      if (!streamEl) return;
      if (st.items.some((it) => !it.target.isConnected)) {
        scheduleSync(side, true);
        return;
      }
      const key = computeActiveKey(st, streamEl);
      if (key && key !== st.activeKey) applyActive(side, key);
    }

    function setShown(side, show, stage, rail) {
      const st = panes[side];
      st.shown = show;
      if (rail && rail.hidden === show) rail.hidden = !show;
      if (stage) {
        stage.classList.toggle('has-outline-rail', show);
        const needGutter = show && stage.clientWidth > 0 && stage.clientWidth < NARROW_STAGE_PX;
        if (stage.classList.contains('outline-needs-gutter') !== needGutter) {
          // The gutter rewraps the text; a pane following the end of its thread keeps following it.
          const streamEl = $(IDS[side].stream);
          const wasAtEnd = Boolean(streamEl && streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight <= 2);
          stage.classList.toggle('outline-needs-gutter', needGutter);
          if (wasAtEnd) streamEl.scrollTop = streamEl.scrollHeight;
        }
      }
      if (!show && rail) rail.classList.remove('is-kbd-open');
    }

    function syncNow(side) {
      const st = panes[side];
      if (st.syncTimer) {
        clearTimeout(st.syncTimer);
        st.syncTimer = 0;
      }
      const ids = IDS[side];
      const rail = getRail(side);
      const stage = $(ids.stage);
      const streamEl = $(ids.stream);
      if (!rail || !stage || !streamEl) return;
      const drawKey = `outline-rail-${side}`;
      const hide = () => {
        st.items = [];
        // A draw held back by a press must not bring the rail back after this frame hid it.
        S.domPatch?.cancelDeferred?.(drawKey);
        setShown(side, false, stage, rail);
      };
      if (!isPaneLive(side)) {
        hide();
        return;
      }
      const items = collectItems(side, streamEl);
      const overflow = streamEl.scrollHeight - streamEl.clientHeight > MIN_OVERFLOW_PX;
      if (items.length < 2 || !overflow) {
        hide();
        return;
      }
      st.items = items;
      const draw = () => {
        // Only the newest frame's list is drawn (a held draw is replaced by the next one for this pane).
        if (st.items !== items) return;
        const ticksEl = rail.querySelector('.outline-rail-ticks');
        const listEl = rail.querySelector('.outline-rail-list');
        const tickEls = patchList(ticksEl, st.items, tickHtml);
        const rowEls = patchList(listEl, st.items, rowHtml);
        st.tickByKey = new Map();
        st.rowByKey = new Map();
        st.items.forEach((it, i) => {
          if (tickEls[i]) st.tickByKey.set(it.key, tickEls[i]);
          if (rowEls[i]) st.rowByKey.set(it.key, rowEls[i]);
        });
        const countEl = rail.querySelector('.outline-rail-count');
        const countTxt = String(st.items.length);
        if (countEl && countEl.textContent !== countTxt) countEl.textContent = countTxt;
        const stageH = stage.clientHeight || streamEl.clientHeight || 0;
        const pitch = Math.max(3, Math.min(8, Math.floor((stageH - 64) / Math.max(1, st.items.length))));
        rail.style.setProperty('--outline-tick-pitch', `${pitch}px`);
        rail.style.setProperty('--outline-panel-max', `${Math.max(140, stageH - 32)}px`);
        setShown(side, true, stage, rail);
        const nextKey = computeActiveKey(st, streamEl);
        const focused = document.activeElement;
        const focusInRail = Boolean(focused && rail.contains(focused) && focused.matches('.outline-tick'));
        for (const [k, t] of st.tickByKey) {
          if (k === nextKey) continue;
          t.classList.remove('is-active');
          t.removeAttribute('aria-current');
          if (!focusInRail || t !== focused) t.tabIndex = -1;
        }
        for (const [k, r] of st.rowByKey) {
          if (k !== nextKey) r.classList.remove('is-active');
        }
        st.activeKey = '';
        applyActive(side, nextKey);
      };
      if (S.domPatch?.runWhenPointerFree) {
        S.domPatch.runWhenPointerFree(rail, drawKey, draw);
      } else {
        draw();
      }
    }

    // Called after every stream render and live delta. At most one rebuild is pending per pane: a render asks for
    // one within SYNC_DEBOUNCE_MS, a live delta within delayMs (a streaming reply only grows at its end).
    function scheduleSync(pane, immediate = false, delayMs = SYNC_DEBOUNCE_MS) {
      const side = sideOf(pane);
      const st = panes[side];
      bindListeners();
      if (immediate) {
        syncNow(side);
        return;
      }
      if (st.syncTimer) return;
      st.syncTimer = setTimeout(() => {
        st.syncTimer = 0;
        syncNow(side);
      }, Math.max(0, Number(delayMs) || 0));
    }

    function noteDirty(pane, opts = {}) {
      const side = sideOf(pane);
      const st = panes[side];
      const token = String(opts.threadToken ?? '');
      const switched = Boolean(token && token !== st.threadToken);
      if (token) st.threadToken = token;
      if (switched) {
        st.jumpKey = '';
        st.jumpTop = -1;
      }
      scheduleSync(side, switched, opts.delayMs ?? SYNC_DEBOUNCE_MS);
    }

    function alignStreamTo(streamEl, target) {
      const sr = streamEl.getBoundingClientRect();
      const tr = target.getBoundingClientRect();
      const desired = streamEl.scrollTop + (tr.top - sr.top) - streamPadTop(streamEl);
      const max = Math.max(0, streamEl.scrollHeight - streamEl.clientHeight);
      const next = Math.max(0, Math.min(max, Math.round(desired)));
      if (Math.abs(next - streamEl.scrollTop) >= 1) {
        streamEl.scrollTo({ top: next, behavior: 'instant' });
      }
      return streamEl.scrollTop;
    }

    function flashTarget(el) {
      if (!el || prefersReducedMotion()) return;
      el.classList.remove('outline-jump-flash');
      void el.offsetWidth;
      el.classList.add('outline-jump-flash');
      setTimeout(() => el.classList.remove('outline-jump-flash'), 1000);
    }

    function jumpToKey(pane, key) {
      const side = sideOf(pane);
      if (S.isPinLocked?.()) return false;
      const st = panes[side];
      const streamEl = $(IDS[side].stream);
      if (!streamEl || !key) return false;
      let item = st.items.find((it) => it.key === key);
      if (!item || !item.target.isConnected) {
        syncNow(side);
        item = st.items.find((it) => it.key === key);
      }
      if (!item || !item.target.isConnected) return false;
      st.jumpKey = key;
      st.jumpTop = alignStreamTo(streamEl, item.target);
      applyActive(side, key);
      flashTarget(item.target);
      // Inline images, idle syntax colours and a split-focus change (the composer moving into this pane) can
      // still move the layout after the click: re-align for two frames unless the reader has scrolled since.
      let frames = 0;
      const settle = () => {
        if (st.jumpKey !== key || Math.abs(streamEl.scrollTop - st.jumpTop) > 2 || !item.target.isConnected) return;
        st.jumpTop = alignStreamTo(streamEl, item.target);
        frames += 1;
        if (frames < 2) requestAnimationFrame(settle);
      };
      requestAnimationFrame(settle);
      S.syncChatJumpToBottomUi?.(side);
      return true;
    }

    function revealRow(side, key) {
      const rail = getRail(side);
      const row = panes[side].rowByKey.get(key);
      const list = rail?.querySelector('.outline-rail-list');
      if (!row || !list || list.scrollHeight <= list.clientHeight) return;
      const rowTop = row.offsetTop;
      const rowBottom = rowTop + row.offsetHeight;
      if (rowTop < list.scrollTop) {
        list.scrollTop = Math.max(0, rowTop - 8);
      } else if (rowBottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = rowBottom - list.clientHeight + 8;
      }
    }

    function centerActiveRow(side) {
      const st = panes[side];
      const rail = getRail(side);
      const row = st.rowByKey.get(st.activeKey);
      const list = rail?.querySelector('.outline-rail-list');
      if (!row || !list || list.scrollHeight <= list.clientHeight) return;
      list.scrollTop = Math.max(0, row.offsetTop - (list.clientHeight - row.offsetHeight) / 2);
    }

    function markKbdRow(side, key) {
      const st = panes[side];
      for (const r of st.rowByKey.values()) r.classList.remove('is-kbd');
      const row = key ? st.rowByKey.get(key) : null;
      if (row) {
        row.classList.add('is-kbd');
        revealRow(side, key);
      }
    }

    function moveTickFocus(side, fromKey, delta, toEdge = '') {
      const st = panes[side];
      if (!st.items.length) return;
      let idx = st.items.findIndex((it) => it.key === fromKey);
      if (toEdge === 'first') idx = 0;
      else if (toEdge === 'last') idx = st.items.length - 1;
      else idx = Math.max(0, Math.min(st.items.length - 1, (idx < 0 ? 0 : idx) + delta));
      const nextKey = st.items[idx].key;
      const tick = st.tickByKey.get(nextKey);
      if (!tick) return;
      for (const t of st.tickByKey.values()) t.tabIndex = -1;
      tick.tabIndex = 0;
      tick.focus({ preventScroll: true });
    }

    function bindRail(side) {
      const rail = getRail(side);
      if (!rail || rail.dataset.outlineBound === '1') return;
      rail.dataset.outlineBound = '1';
      rail.addEventListener('click', (ev) => {
        const btn = ev.target?.closest?.('[data-outline-key]');
        if (!btn || !rail.contains(btn)) return;
        ev.preventDefault();
        jumpToKey(side, btn.getAttribute('data-outline-key') || '');
      });
      rail.addEventListener('keydown', (ev) => {
        const tick = ev.target?.closest?.('.outline-tick');
        if (!tick) return;
        const key = tick.getAttribute('data-outline-key') || '';
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Home' || ev.key === 'End') {
          ev.preventDefault();
          ev.stopPropagation();
          moveTickFocus(side, key, ev.key === 'ArrowDown' ? 1 : -1, ev.key === 'Home' ? 'first' : ev.key === 'End' ? 'last' : '');
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          tick.blur();
        }
      });
      rail.addEventListener('focusin', (ev) => {
        const tick = ev.target?.closest?.('.outline-tick');
        if (!tick) return;
        let kbd = true;
        try {
          kbd = tick.matches(':focus-visible');
        } catch {}
        rail.classList.toggle('is-kbd-open', kbd);
        markKbdRow(side, kbd ? tick.getAttribute('data-outline-key') || '' : '');
      });
      rail.addEventListener('focusout', (ev) => {
        if (ev.relatedTarget && rail.contains(ev.relatedTarget)) return;
        rail.classList.remove('is-kbd-open');
        markKbdRow(side, '');
        applyActive(side, panes[side].activeKey);
      });
      rail.addEventListener('pointerenter', () => centerActiveRow(side));
    }

    function bindListeners() {
      if (listenersBound || typeof document === 'undefined') return;
      const leftStream = $(IDS.left.stream);
      if (!leftStream) return;
      listenersBound = true;
      for (const side of ['left', 'right']) {
        bindRail(side);
        const streamEl = $(IDS[side].stream);
        if (!streamEl) continue;
        streamEl.addEventListener(
          'scroll',
          () => {
            const st = panes[side];
            if (!st.shown || st.scrollRaf) return;
            st.scrollRaf = requestAnimationFrame(() => {
              st.scrollRaf = 0;
              updateActive(side);
            });
          },
          { passive: true }
        );
      }
      window.addEventListener(
        'resize',
        () => {
          scheduleSync('left');
          scheduleSync('right');
        },
        { passive: true }
      );
    }

    S.outlineRail = {
      noteDirty,
      syncNow: (pane) => syncNow(sideOf(pane)),
      jumpToKey,
      plainLabel,
      getItems: (pane) => panes[sideOf(pane)].items.map((it) => ({ key: it.key, kind: it.kind, label: it.label, badge: it.badge, phase: it.phase })),
      getActiveKey: (pane) => panes[sideOf(pane)].activeKey,
      isShown: (pane) => panes[sideOf(pane)].shown
    };
    if (S.isHeadlessBrowser) {
      try {
        window.__theoOutlineRail = S.outlineRail;
      } catch {}
    }
  });
})();
