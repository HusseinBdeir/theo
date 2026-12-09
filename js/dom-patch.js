(() => {
  'use strict';

  // One keyed DOM-patch path for lists (Upgrade Plan Phase 2, folded Idea #1 part A). Lists that change with
  // every state frame (the session tree, the Inbox, the status-bar popovers) are drawn through this module so a
  // frame patches the nodes that changed and leaves the rest alone: a focused input keeps its caret and value, a
  // text selection survives, an open <details> stays open, hover stays on the node under the pointer, and a press
  // that started on a button still lands on that same button when the frame arrives mid-press.
  //
  //   patchKeyed(container, items, { key, alias, create, update })  keyed children, minimal moves
  //   morphInner(el, html)                                          make el's children match html, in place
  //   setHtml(el, html)                                             morphInner, skipped when html is unchanged
  //   isPointerHeldWithin(el) / runWhenPointerFree(el, key, fn)     hold a redraw while a press is under way
  //
  // No container is ever rebuilt by assigning its innerHTML; markup is parsed into an inert <template> and its
  // nodes are matched against the live ones.
  window.__theoRegisterModule('domPatch', (S) => {
    const KEY_ATTR = 'data-dp-key';
    const MOTION_LIST_SELECTOR =
      '#ide-sidebar-tree .ide-tree-group-items, #ide-inbox-list, .wb-home-list, #ide-sidebar-bgtasks, #bg-tasks-popover-list';
    const PLAIN_STREAM_SUFFIX_RE = /^[A-Za-z0-9 ,;?']+$/;
    const STREAM_BLOCK_LEAD_RE = /^(?:#{1,6}|[-*+•]|\d{1,9}[.)]?|>|\|)/;
    const STREAM_TAIL_DELIM_RE = /[.:/<\\*_`~$[\]()!#|]/;
    const STREAM_DP_HTML_TAIL = '</p><span class="stream-cursor"></span>';
    const stats = {
      keyedPatches: 0,
      created: 0,
      moved: 0,
      removed: 0,
      morphs: 0,
      morphSkips: 0,
      deferred: 0,
      tailAppends: 0
    };

    function prefersReducedMotion() {
      return Boolean(
        typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    }

    function isSurfaceOffline() {
      return Boolean((typeof navigator !== 'undefined' && navigator.onLine === false) || S.connMode === 'offline');
    }

    function escHtmlText(s) {
      return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function renderSurfaceStateHtml(opts = {}) {
      const kind = ['loading', 'empty', 'error', 'offline'].includes(opts.kind) ? opts.kind : 'empty';
      const extraClass = opts.extraClass ? ` ${escHtmlText(opts.extraClass)}` : '';
      if (kind === 'loading') {
        const count = Math.max(1, Math.min(6, Number(opts.skeletonRows || 3)));
        const rowsHtml = Array.from({ length: count }, (_, idx) => {
          const wCls = idx % 2 === 0 ? ' is-wide' : ' is-mid';
          return `<div class="ui-skeleton-row" aria-hidden="true"><span class="ui-skel-dot"></span><span class="ui-skel-body"><span class="ui-skel-line is-title${wCls}"></span><span class="ui-skel-line is-meta"></span></span></div>`;
        }).join('');
        const capHtml =
          opts.title || opts.titleHtml
            ? `<span class="ui-state-caption">${opts.titleHtml ? String(opts.titleHtml) : escHtmlText(opts.title)}</span>`
            : '';
        return `<div class="ui-state-block is-loading${extraClass}" data-ui-state="loading" role="status" aria-busy="true">${rowsHtml}${capHtml}</div>`;
      }
      const titleHtml = opts.titleHtml ? String(opts.titleHtml) : escHtmlText(opts.title || '');
      const detailHtml = opts.detailHtml
        ? String(opts.detailHtml)
        : opts.detail
          ? `<span class="ui-state-detail">${escHtmlText(opts.detail)}</span>`
          : '';
      const actionHtml = opts.actionLabel
        ? `<button type="button" class="btn-ghost-sm ui-state-action" ${String(opts.actionAttrs || '').trim()}>${escHtmlText(opts.actionLabel)}</button>`
        : '';
      const roleAttr = kind === 'error' ? ' role="alert"' : '';
      return `<div class="ui-state-block is-${kind}${extraClass}" data-ui-state="${kind}"${roleAttr}><div class="ui-state-copy">${titleHtml ? `<span class="ui-state-title">${titleHtml}</span>` : ''}${detailHtml}</div>${actionHtml}</div>`;
    }

    function spawnExitRowGhost(container, node) {
      if (!node || node.nodeType !== 1 || !document.body) return;
      if (document.querySelectorAll('.dp-row-exit-ghost').length >= 6) return;
      const rect = node.getBoundingClientRect();
      const cRect = container.getBoundingClientRect();
      if (rect.height <= 0 || rect.height > 96 || rect.bottom <= cRect.top || rect.top >= cRect.bottom) return;
      const lbl = (
        node.querySelector?.('.ide-tree-title, .ide-inbox-item-title, .wb-home-row-title, .ide-bg-title')?.textContent ||
        node.textContent ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 90);
      const ghost = document.createElement('div');
      ghost.className = 'dp-row-exit-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.left = `${Math.round(rect.left)}px`;
      ghost.style.top = `${Math.round(rect.top)}px`;
      ghost.style.width = `${Math.round(rect.width)}px`;
      ghost.style.height = `${Math.round(rect.height)}px`;
      ghost.textContent = lbl;
      document.body.appendChild(ghost);
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        ghost.remove();
      };
      ghost.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 160);
    }

    // Move a node that is already in `parent` before `ref`. moveBefore (Chromium 133+) keeps focus, selection and
    // running transitions on the moved node; insertBefore (removal then insertion) drops a focused button's focus.
    function moveNode(parent, node, ref) {
      if (typeof parent.moveBefore === 'function' && node.parentNode === parent && parent.isConnected) {
        try {
          parent.moveBefore(node, ref);
          return;
        } catch {}
      }
      parent.insertBefore(node, ref);
    }

    function sameKind(a, b) {
      if (!a || !b || a.nodeType !== b.nodeType) return false;
      if (a.nodeType !== 1) return true;
      return a.tagName === b.tagName && a.namespaceURI === b.namespaceURI;
    }

    function morphAttributes(from, to) {
      const isDetails = from.tagName === 'DETAILS';
      const syncDetailsOpen =
        isDetails &&
        from.hasAttribute('data-rendered-open') &&
        to.hasAttribute('data-rendered-open') &&
        from.getAttribute('data-rendered-open') !== to.getAttribute('data-rendered-open');
      const toAttrs = to.attributes;
      for (let i = 0; i < toAttrs.length; i++) {
        const { name, value } = toAttrs[i];
        // A <details> keeps the open state the reader gave it unless the app's own rendered-open state intentionally transitioned.
        if (isDetails && name === 'open') continue;
        if (from.getAttribute(name) !== value) from.setAttribute(name, value);
      }
      const fromAttrs = from.attributes;
      for (let i = fromAttrs.length - 1; i >= 0; i--) {
        const { name } = fromAttrs[i];
        if (isDetails && name === 'open') continue;
        // The key a keyed patch stamped on a node stays: markup for a list item does not repeat it.
        if (name === KEY_ATTR) continue;
        if (!to.hasAttribute(name)) from.removeAttribute(name);
      }
      if (syncDetailsOpen) {
        if (to.hasAttribute('open')) from.setAttribute('open', '');
        else from.removeAttribute('open');
      }
    }

    function syncFormValue(from, to) {
      if (from === document.activeElement) return;
      if (from.tagName === 'INPUT') {
        const type = String(from.type || '').toLowerCase();
        if (type === 'checkbox' || type === 'radio') {
          const want = to.hasAttribute('checked');
          if (from.checked !== want) from.checked = want;
          return;
        }
        const want = to.getAttribute('value') ?? '';
        if (from.value !== want) from.value = want;
      } else if (from.tagName === 'TEXTAREA') {
        const want = to.textContent || '';
        if (from.value !== want) from.value = want;
      }
    }

    function morphNode(from, to) {
      if (from.nodeType === 3 || from.nodeType === 8) {
        const cur = String(from.nodeValue ?? '');
        const next = String(to.nodeValue ?? '');
        if (cur !== next) {
          if (
            from.nodeType === 3 &&
            cur.length > 0 &&
            next.length > cur.length &&
            next.startsWith(cur) &&
            typeof from.appendData === 'function'
          ) {
            from.appendData(next.slice(cur.length));
          } else {
            from.nodeValue = next;
          }
        }
        return;
      }
      if (from.nodeType !== 1) return;
      if (
        from.tagName === 'CODE' &&
        from.classList.contains('is-hl') &&
        to.hasAttribute('data-hl') &&
        (from.getAttribute('data-hl-fam') || '') === (to.getAttribute('data-hl') || '') &&
        (from.textContent || '') === (to.textContent || '')
      ) {
        return;
      }
      morphAttributes(from, to);
      if (from.tagName === 'TEXTAREA') {
        syncFormValue(from, to);
        return;
      }
      if (from.tagName === 'INPUT') {
        syncFormValue(from, to);
        return;
      }
      if (from.hasAttribute('data-dp-own-children') || to.hasAttribute('data-dp-own-children')) {
        return;
      }
      morphChildren(from, to);
      if (from.tagName === 'SELECT' && from !== document.activeElement) {
        const idx = Array.from(to.options || []).findIndex((o) => o.hasAttribute('selected'));
        if (idx >= 0 && from.selectedIndex !== idx) from.selectedIndex = idx;
      }
    }

    // Make `fromParent`'s child nodes match `toParent`'s. Element children that carry data-dp-key are matched by
    // key wherever they sit; everything else is matched by position and kind. `toParent`'s nodes may be moved
    // into the live tree (it is a throwaway template fragment).
    function morphChildren(fromParent, toParent) {
      if (fromParent && '__fastStreamText' in fromParent) delete fromParent.__fastStreamText;
      if (fromParent && '__dpHtml' in fromParent) delete fromParent.__dpHtml;
      const toNodes = Array.from(toParent.childNodes);
      const oldKeyed = new Map();
      for (let n = fromParent.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1) {
          const k = n.getAttribute(KEY_ATTR);
          if (k && !oldKeyed.has(k)) oldKeyed.set(k, n);
        }
      }
      let cursor = fromParent.firstChild;
      for (const toNode of toNodes) {
        let match = null;
        const toKey = toNode.nodeType === 1 ? toNode.getAttribute(KEY_ATTR) : null;
        if (toKey) {
          match = oldKeyed.get(toKey) || null;
          if (match) oldKeyed.delete(toKey);
          if (match && !sameKind(match, toNode)) match = null;
        } else if (
          cursor &&
          sameKind(cursor, toNode) &&
          !(cursor.nodeType === 1 && cursor.hasAttribute(KEY_ATTR))
        ) {
          match = cursor;
        }
        if (match) {
          if (match === cursor) {
            cursor = cursor.nextSibling;
          } else {
            moveNode(fromParent, match, cursor);
          }
          morphNode(match, toNode);
        } else {
          fromParent.insertBefore(toNode, cursor);
        }
      }
      while (cursor) {
        const next = cursor.nextSibling;
        fromParent.removeChild(cursor);
        cursor = next;
      }
    }

    const parseTpl = document.createElement('template');
    function parseHtml(html) {
      const tpl = parseTpl.cloneNode(false);
      tpl.innerHTML = String(html ?? '');
      return tpl.content;
    }

    function morphInner(el, html) {
      if (!el) return;
      stats.morphs += 1;
      morphChildren(el, parseHtml(html));
    }

    // Patch el's children to `html`, or do nothing when el already shows exactly this markup.
    function setHtml(el, html) {
      if (!el) return false;
      const next = String(html ?? '');
      if (el.__dpHtml === next && (next === '' || el.firstChild)) {
        stats.morphSkips += 1;
        return false;
      }
      delete el.__fastStreamText;
      morphInner(el, next);
      el.__dpHtml = next;
      return true;
    }

    // O(1) plain-text tail append for live streaming replies: appends directly onto the trailing .md-p text
    // node when the delta adds only plain prose without markdown syntax, HTML specials, or newlines. Fails closed
    // to false on any ambiguity so the caller falls back to full formatTurnMarkdown + setHtml.
    function appendStreamingPlainTail(container, prevText, nextText) {
      if (!container || typeof prevText !== 'string' || prevText.length === 0 || typeof nextText !== 'string') {
        return false;
      }
      if (nextText.length <= prevText.length || !nextText.startsWith(prevText)) {
        return false;
      }
      const suffix = nextText.slice(prevText.length);
      if (!PLAIN_STREAM_SUFFIX_RE.test(suffix)) {
        return false;
      }
      const prevLastLine = prevText.slice(prevText.lastIndexOf('\n') + 1);
      if (!prevLastLine || /^[ \t]/.test(prevLastLine)) {
        return false;
      }
      const prevR = prevLastLine.trimEnd();
      if (!prevR || prevR.includes('<') || prevR.includes('\x00') || prevR.includes('|')) {
        return false;
      }
      if (STREAM_BLOCK_LEAD_RE.test(prevR)) {
        return false;
      }
      const tailIdx = prevR.search(/\S+$/);
      const tailWord = tailIdx >= 0 ? prevR.slice(tailIdx) : '';
      if (tailWord && STREAM_TAIL_DELIM_RE.test(tailWord)) {
        return false;
      }
      const nextR = (prevLastLine + suffix).trimEnd();
      if (!nextR.startsWith(prevR)) {
        return false;
      }
      const domSuffix = nextR.slice(prevR.length);
      if (domSuffix && !PLAIN_STREAM_SUFFIX_RE.test(domSuffix)) {
        return false;
      }
      const cursorEl = container.lastChild;
      if (!cursorEl || cursorEl.nodeType !== 1 || cursorEl.tagName !== 'SPAN' || !cursorEl.classList.contains('stream-cursor')) {
        return false;
      }
      const lastBlock = cursorEl.previousSibling;
      if (!lastBlock || lastBlock.nodeType !== 1 || lastBlock.tagName !== 'P' || !lastBlock.classList.contains('md-p')) {
        return false;
      }
      const lastText = lastBlock.lastChild;
      if (!lastText || lastText.nodeType !== 3 || !lastText.data || typeof lastText.appendData !== 'function') {
        return false;
      }
      if (domSuffix) {
        lastText.appendData(domSuffix);
        if (typeof container.__dpHtml === 'string' && container.__dpHtml.endsWith(STREAM_DP_HTML_TAIL)) {
          container.__dpHtml =
            container.__dpHtml.slice(0, -STREAM_DP_HTML_TAIL.length) + escHtmlText(domSuffix) + STREAM_DP_HTML_TAIL;
        } else {
          delete container.__dpHtml;
        }
      }
      stats.tailAppends += 1;
      return true;
    }

    // Patch el itself (attributes and children) to the single root element in `html`. Returns the element to keep:
    // el, or a new element when the markup's root is a different tag. Skipped when the markup is unchanged.
    function setOuterHtml(el, html) {
      const next = String(html ?? '');
      if (!el) return elementFromHtml(next);
      if (el.__dpOuter === next) {
        stats.morphSkips += 1;
        return el;
      }
      const to = parseHtml(next).firstElementChild;
      if (!to) return el;
      if (!sameKind(el, to)) {
        to.__dpOuter = next;
        return to;
      }
      delete el.__fastStreamText;
      stats.morphs += 1;
      morphNode(el, to);
      el.__dpOuter = next;
      return el;
    }

    function clear(el) {
      if (!el) return;
      delete el.__fastStreamText;
      while (el.firstChild) el.removeChild(el.firstChild);
      el.__dpHtml = '';
    }

    // Build one element from markup holding a single root element (used by create() callbacks).
    function elementFromHtml(html) {
      const frag = parseHtml(html);
      const el = frag.firstElementChild;
      return el || document.createElement('div');
    }

    // Keyed children of `container`, in the order of `items`. A child is owned when it carries data-dp-key;
    // anything else in the container is removed. `alias(item)` may name the key of an existing node to adopt
    // (a draft row whose real session id has just arrived keeps its node, so a press on it is not lost).
    // `update(el, item, key)` patches a node in place and may return a different element to use instead.
    function patchKeyed(container, items, opts = {}) {
      if (!container) return null;
      delete container.__dpHtml;
      const keyOf = typeof opts.key === 'function' ? opts.key : (it) => String(it?.id ?? '');
      const create = typeof opts.create === 'function' ? opts.create : () => document.createElement('div');
      const update = typeof opts.update === 'function' ? opts.update : null;
      const aliasOf = typeof opts.alias === 'function' ? opts.alias : null;
      stats.keyedPatches += 1;
      const existing = new Map();
      for (let n = container.firstElementChild; n; n = n.nextElementSibling) {
        const k = n.getAttribute(KEY_ATTR);
        if (k && !existing.has(k)) existing.set(k, n);
      }
      const used = new Set();
      const desired = [];
      const list = Array.isArray(items) ? items : [];
      const animateListRows = Boolean(
        existing.size > 0 &&
          container.isConnected &&
          container.clientHeight > 0 &&
          !prefersReducedMotion() &&
          typeof container.matches === 'function' &&
          container.matches(MOTION_LIST_SELECTOR)
      );
      if (!container.firstChild && existing.size === 0 && typeof opts.html === 'function' && list.length > 4) {
        const frag = parseHtml(list.map((it, idx) => String(opts.html(it, idx) || '')).join(''));
        const kids = Array.from(frag.children);
        if (kids.length === list.length) {
          for (let i = 0; i < kids.length; i++) {
            const it = list[i];
            const el = kids[i];
            const k = String(keyOf(it) ?? '');
            if (k && el.getAttribute(KEY_ATTR) !== k) el.setAttribute(KEY_ATTR, k);
            if (typeof opts.afterBulkItem === 'function') opts.afterBulkItem(el, it, k);
            stats.created += 1;
          }
          container.appendChild(frag);
          return kids;
        }
      }
      for (const item of list) {
        const key = String(keyOf(item) ?? '');
        if (!key) continue;
        let el = existing.get(key) || null;
        if (!el && aliasOf) {
          const ak = String(aliasOf(item) || '');
          const aliasEl = ak ? existing.get(ak) : null;
          if (aliasEl && !used.has(aliasEl) && !list.some((x) => String(keyOf(x) ?? '') === ak)) el = aliasEl;
        }
        if (el && used.has(el)) el = null;
        const isCreated = !el;
        if (!el) {
          el = create(item, key);
          stats.created += 1;
        }
        if (el.getAttribute(KEY_ATTR) !== key) el.setAttribute(KEY_ATTR, key);
        if (update) {
          const replaced = update(el, item, key);
          if (replaced && replaced !== el && replaced.nodeType === 1) {
            if (replaced.getAttribute(KEY_ATTR) !== key) replaced.setAttribute(KEY_ATTR, key);
            if (el.parentNode === container) container.replaceChild(replaced, el);
            el = replaced;
          }
        }
        if (isCreated && animateListRows && el.nodeType === 1) {
          el.classList.add('dp-row-enter');
          const cleanEnter = () => el.classList.remove('dp-row-enter');
          el.addEventListener('animationend', cleanEnter, { once: true });
          setTimeout(cleanEnter, 160);
        }
        used.add(el);
        desired.push(el);
      }
      for (let n = container.firstChild; n; ) {
        const next = n.nextSibling;
        if (!used.has(n)) {
          if (animateListRows && n.nodeType === 1) spawnExitRowGhost(container, n);
          if (typeof opts.onRemove === 'function' && n.nodeType === 1) opts.onRemove(n);
          container.removeChild(n);
          stats.removed += 1;
        }
        n = next;
      }
      let cursor = container.firstChild;
      if (!cursor && desired.length > 1) {
        const frag = document.createDocumentFragment();
        for (const el of desired) frag.appendChild(el);
        container.appendChild(frag);
        stats.moved += desired.length;
        return desired;
      }
      for (const el of desired) {
        if (cursor === el) {
          cursor = cursor.nextSibling;
        } else {
          moveNode(container, el, cursor);
          stats.moved += 1;
        }
      }
      return desired;
    }

    // A press under way: pointerdown seen, pointerup not yet. Lists hold a redraw that would move or reshape the
    // node under the press until it is released (the click is dispatched before the held redraw runs).
    let heldTarget = null;
    let holdTimer = null;
    const deferredByKey = new Map();
    // A press whose release never reaches the page (a drag out of the window) stops holding redraws after 4 s.
    const HOLD_MAX_MS = 4000;
    function flushDeferred() {
      if (heldTarget) return;
      const jobs = Array.from(deferredByKey.values());
      deferredByKey.clear();
      for (const fn of jobs) {
        try {
          fn();
        } catch (err) {
          console.warn('[THEO domPatch] deferred redraw failed', err);
        }
      }
    }
    function releasePointer() {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (!heldTarget) return;
      heldTarget = null;
      if (deferredByKey.size) setTimeout(flushDeferred, 0);
    }
    document.addEventListener('pointerdown', (e) => {
      heldTarget = e.target instanceof Node ? e.target : null;
      if (holdTimer) clearTimeout(holdTimer);
      holdTimer = heldTarget ? setTimeout(releasePointer, HOLD_MAX_MS) : null;
    }, true);
    document.addEventListener('pointerup', releasePointer, true);
    document.addEventListener('pointercancel', releasePointer, true);
    window.addEventListener('blur', releasePointer);

    function isPointerHeldWithin(el) {
      return Boolean(heldTarget && el && heldTarget.isConnected !== false && el.contains(heldTarget));
    }

    // A held redraw is replaced by the newest one for the same key, and dropped when a newer one runs at once, so a
    // stale redraw is never replayed after the press.
    function runWhenPointerFree(el, key, fn) {
      const k = String(key || 'default');
      if (isPointerHeldWithin(el)) {
        deferredByKey.set(k, fn);
        stats.deferred += 1;
        return false;
      }
      deferredByKey.delete(k);
      fn();
      return true;
    }

    // A held redraw that a newer frame made unnecessary (the node already shows that frame) is dropped, never
    // replayed stale on release.
    function cancelDeferred(key) {
      return deferredByKey.delete(String(key || 'default'));
    }

    const domPatch = {
      KEY_ATTR,
      stats,
      patchKeyed,
      morphInner,
      morphChildren,
      setHtml,
      setOuterHtml,
      clear,
      elementFromHtml,
      appendStreamingPlainTail,
      isPointerHeldWithin,
      runWhenPointerFree,
      cancelDeferred
    };
    S.domPatch = domPatch;
    S.renderSurfaceStateHtml = renderSurfaceStateHtml;
    S.isSurfaceOffline = isSurfaceOffline;
    if (S.isHeadlessBrowser) {
      try {
        window.__theoDomPatch = { stats, setHtml, patchKeyed, isPointerHeldWithin, appendStreamingPlainTail };
      } catch {}
    }
  });
})();
