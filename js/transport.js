(() => {
  'use strict';

  window.__theoRegisterModule('transport', (S) => {
  // Local, bounded metadata only. Keys stay private and are never exported.
  function createSendTimings(now, frame) {
    const records = new Map();
    let seqCounter = 0;
    const EXTRA_MARK_FIELDS = [
      'rendered', 'saved', 'transit', 'socketWrite', 'reconnectWait',
      'queued', 'starting', 'settled', 'firstActivity', 'activityPaint', 'firstText', 'textPaint'
    ];
    const CLIENT_ROUTES = ['local', 'relay', 'http', 'cloud', 'queued'];
    const HUB_ROUTES = ['local', 'relay', 'http'];
    const HUB_TOKEN_RE = /^[0-9a-f]{32}$/;
    const HUB_MS_FIELDS = [
      'validated', 'attachmentsReady', 'committed', 'receiptReady', 'repeat', 'queued',
      'waitCapacity', 'waitEarlier', 'waitSession', 'waitAccount', 'waitProvider', 'waitDevice',
      'waitPressure', 'waitRateLimit', 'waitInteractive', 'waitOther', 'dequeued', 'admitted',
      'claimed', 'execute', 'accountStart', 'inventoryReady', 'refreshStart', 'refreshEnd',
      'reserved', 'runnerStart', 'engineStart', 'engineReady', 'threadStart', 'toolsStart', 'threadReady',
      'submit', 'providerAccepted', 'turnStarted', 'toolsReady', 'promptRecorded', 'firstModelItem',
      'firstRetry', 'firstActivity', 'firstOutput', 'firstTextFlush', 'outcome', 'recorded',
      'cancelRequested', 'cancelled'
    ];
    const elapsed = r => Math.max(0, Math.round(now() - r.start));
    const diff = (a, b) => (typeof a === 'number' && typeof b === 'number' && b >= a ? b - a : null);
    const schedulePaint = typeof frame === 'function' ? frame : (cb => cb());

    function begin(key, thread, start) {
      const tid = String(thread ?? '');
      const base = typeof start === 'number' && Number.isFinite(start) ? start : now();
      const item = {
        seq: ++seqCounter,
        start: base,
        thread: tid,
        draft: tid.startsWith('draft-new-') ? tid : '',
        route: null,
        hubRoute: null,
        token: null,
        reconnects: 0,
        reconnectPending: false,
        lateReceipt: false,
        stage: '',
        outcome: null,
        closed: false,
        _actPaintPending: false,
        _txtPaintPending: false,
        times: {},
        hubMs: {}
      };
      records.set(key, item);
      if (records.size > 128) records.delete(records.keys().next().value);
      // A second frame is an upper bound on the first paint opportunity.
      schedulePaint(() => schedulePaint(() => { item.times.paintBy = elapsed(item); }));
    }

    function mark(key, field) {
      const r = records.get(key);
      if (r && (['dispatch', 'response', 'receipt', 'started'].includes(field) || EXTRA_MARK_FIELDS.includes(field))) {
        r.times[field] ??= elapsed(r);
        if (field === 'started') {
          r.stage = 'started';
          r.outcome ??= 'started';
        }
      }
    }

    function matchStreamRecord(thread, draft, cmdId) {
      if (cmdId) {
        const exact = records.get(cmdId);
        return exact && !exact.closed ? exact : null;
      }
      const t = String(thread || '');
      const d = String(draft || '');
      if (!t && !d) return null;
      const matches = [];
      for (const r of records.values()) {
        if (r.closed || (!r.thread && !r.draft)) continue;
        const hitsThread = Boolean(t && (r.thread === t || r.draft === t));
        const hitsDraft = Boolean(d && (r.thread === d || r.draft === d));
        if (hitsThread || hitsDraft) matches.push(r);
      }
      if (!matches.length) return null;
      if (matches.length === 1) {
        return matches[0].stage === 'saving' || matches[0].stage === 'queued' ? null : matches[0];
      }
      const running = matches.filter(r => r.times.started !== undefined || r.stage === 'starting');
      if (running.length) return running.length === 1 ? running[0] : null;
      const eligible = matches.filter(r => r.stage !== 'saving' && r.stage !== 'queued');
      return eligible.length === 1 ? eligible[0] : null;
    }

    function output(thread, draft, cmdId = '') {
      const r = matchStreamRecord(thread, draft, cmdId);
      if (r) r.times.firstOutput ??= elapsed(r);
    }

    function bind(draft, thread, cmdId) {
      const cleanDraft = String(draft || '');
      const cleanThread = String(thread || '');
      if (!cleanDraft || !cleanThread) return;
      if (cmdId && records.has(cmdId)) {
        const r = records.get(cmdId);
        if (r && (r.thread === cleanDraft || r.draft === cleanDraft)) {
          r.draft ||= cleanDraft;
          r.thread = cleanThread;
        }
        return;
      }
      for (const r of records.values()) {
        if (r.thread === cleanDraft) {
          r.draft ||= cleanDraft;
          r.thread = cleanThread;
        }
      }
    }

    function noteStage(key, stage) {
      const r = records.get(key);
      if (!r) return;
      const s = String(stage || '');
      if (['saving', 'transit', 'received', 'queued', 'starting', 'started'].includes(s)) {
        if (r.stage !== 'started') r.stage = s;
      }
      if (s === 'queued' || s === 'starting') r.times[s] ??= elapsed(r);
      if (s === 'failed' || s === 'cancelled') {
        r.outcome = s;
        r.closed = true;
      } else if (s === 'uncertain' && !r.outcome) {
        r.outcome = 'uncertain';
      }
    }

    function noteWrite(key, route, reconnectAttempts = 0) {
      const r = records.get(key);
      if (!r) return;
      r.times.socketWrite ??= elapsed(r);
      if (CLIENT_ROUTES.includes(route)) r.route = route;
      if (typeof reconnectAttempts === 'number' && Number.isFinite(reconnectAttempts) && reconnectAttempts > 0) {
        r.reconnects = Math.max(r.reconnects, Math.min(99, Math.floor(reconnectAttempts)));
      }
    }

    function noteReconnect(connected = false) {
      for (const r of records.values()) {
        if (r.closed || r.times.receipt !== undefined || r.times.started !== undefined) continue;
        if (!connected) {
          r.reconnectPending = true;
          r.reconnects = Math.min(99, r.reconnects + 1);
        } else if (r.reconnectPending || r.reconnects > 0) {
          r.reconnectPending = false;
          r.times.reconnectWait ??= elapsed(r);
        }
      }
    }

    function noteHubTiming(key, timing, opts = {}) {
      const r = records.get(key);
      if (!r) return;
      if (opts && opts.late && r.times.receipt === undefined) r.lateReceipt = true;
      if (!timing || typeof timing !== 'object' || Array.isArray(timing)) return;
      // Never combine samples across Hub restarts or different attempts.
      if (typeof timing.token !== 'string' || !HUB_TOKEN_RE.test(timing.token) ||
          !HUB_ROUTES.includes(timing.route) || (r.token && r.token !== timing.token) ||
          (r.hubRoute && r.hubRoute !== timing.route)) return;
      r.token = timing.token;
      r.hubRoute = timing.route;
      const ms = timing.ms;
      if (ms && typeof ms === 'object' && !Array.isArray(ms)) {
        for (const f of HUB_MS_FIELDS) {
          if (!Object.prototype.hasOwnProperty.call(ms, f)) continue;
          const v = ms[f];
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 86400000) {
            r.hubMs[f] ??= Math.round(v);
          }
        }
      }
    }

    // The delivery receipt usually settles before the first text. Merge a later
    // sample only with the receipt that already established its opaque token.
    function noteHubStreamTiming(timing) {
      if (!timing || typeof timing.token !== 'string' || !HUB_TOKEN_RE.test(timing.token)) return;
      for (const [key, r] of records) {
        if (r.token === timing.token && r.hubRoute === timing.route) {
          noteHubTiming(key, timing);
          return;
        }
      }
    }

    function noteStarted(key, route) {
      const r = records.get(key);
      if (!r || r.closed) return;
      if (CLIENT_ROUTES.includes(route) && !r.route) r.route = route;
      r.times.started ??= elapsed(r);
      r.stage = 'started';
      r.outcome = 'started';
    }

    function noteOutcome(key, outcome) {
      const r = records.get(key);
      if (!r) return;
      if (['started', 'failed', 'cancelled', 'uncertain'].includes(outcome)) {
        r.outcome = outcome;
        if (outcome === 'failed' || outcome === 'cancelled') r.closed = true;
      }
    }

    function noteStream(info = {}) {
      const r = matchStreamRecord(info.thread, info.draft, info.cmdId);
      if (!r) return false;
      if (info.hasActivity || info.hasText) r.times.firstActivity ??= elapsed(r);
      if (info.hasText) r.times.firstText ??= elapsed(r);
      if (info.isDone) r.closed = true;
      return true;
    }

    function matchPaintRecord(thread, draft, cmdId) {
      const openHit = matchStreamRecord(thread, draft, cmdId);
      if (openHit) return openHit;
      if (cmdId && records.has(cmdId)) return records.get(cmdId);
      const t = String(thread || '');
      const d = String(draft || '');
      if (!t && !d) return null;
      let candidate = null;
      for (const r of records.values()) {
        const needsActPaint = r.times.firstActivity !== undefined && r.times.activityPaint === undefined;
        const needsTxtPaint = r.times.firstText !== undefined && r.times.textPaint === undefined;
        if (!needsActPaint && !needsTxtPaint) continue;
        const hitsThread = Boolean(t && (r.thread === t || r.draft === t));
        const hitsDraft = Boolean(d && (r.thread === d || r.draft === d));
        if (hitsThread || hitsDraft) candidate = r;
      }
      return candidate;
    }

    function noteStreamPaint(info = {}) {
      const r = matchPaintRecord(info.thread, info.draft, info.cmdId);
      if (!r) return false;
      if ((info.hasActivity || info.hasText) && r.times.activityPaint === undefined && !r._actPaintPending) {
        r._actPaintPending = true;
        r.times.firstActivity ??= elapsed(r);
        schedulePaint(() => {
          r._actPaintPending = false;
          r.times.activityPaint ??= elapsed(r);
        });
      }
      if (info.hasText && r.times.textPaint === undefined && !r._txtPaintPending) {
        r._txtPaintPending = true;
        r.times.firstText ??= elapsed(r);
        schedulePaint(() => {
          r._txtPaintPending = false;
          r.times.textPaint ??= elapsed(r);
        });
      }
      return true;
    }

    function buildTrace(r) {
      const t = r.times;
      const h = r.hubMs;
      const writeToReceipt = diff(t.socketWrite, t.receipt);
      const residualReceiptRtt = !r.lateReceipt && h.repeat === undefined && r.route === r.hubRoute
        ? diff(h.receiptReady, writeToReceipt) : null;
      return {
        seq: r.seq,
        token: r.token,
        route: r.route,
        hubRoute: r.hubRoute,
        reconnects: r.reconnects,
        lateReceipt: r.lateReceipt,
        outcome: r.outcome,
        client: { ...t },
        hub: { ...h },
        intervals: {
          tapToPaint: typeof t.paintBy === 'number' ? t.paintBy : null,
          tapToSaved: typeof t.saved === 'number' ? t.saved : null,
          saveToWrite: diff(t.saved, t.socketWrite),
          writeToReceipt,
          residualReceiptRtt,
          receiptToStarted: diff(t.receipt, t.started),
          tapToStarted: typeof t.started === 'number' ? t.started : null,
          startedToActivity: (typeof t.started === 'number' && typeof t.firstActivity === 'number')
            ? Math.max(0, t.firstActivity - t.started)
            : null,
          activityToPaint: diff(t.firstActivity, t.activityPaint),
          activityToText: diff(t.firstActivity, t.firstText),
          startedToText: (typeof t.started === 'number' && typeof t.firstText === 'number')
            ? Math.max(0, t.firstText - t.started)
            : null,
          textToPaint: diff(t.firstText, t.textPaint),
          hubCommit: typeof h.committed === 'number' ? h.committed : null,
          hubReceiptReady: diff(h.committed, h.receiptReady),
          hubQueueWait: diff(h.queued, h.admitted),
          hubToProviderAccepted: diff(h.committed, h.providerAccepted),
          hubAcceptedToText: diff(h.providerAccepted, h.firstOutput),
          hubTextToFlush: diff(h.firstOutput, h.firstTextFlush)
        }
      };
    }

    function summaryFor(key) {
      const r = records.get(key);
      return r ? { route: r.route, client: { ...r.times }, hub: { ...r.hubMs } } : null;
    }

    function formatTraces() {
      const list = Array.from(records.values(), buildTrace);
      const quantile = (vals, q) => {
        if (!vals.length) return null;
        const sorted = vals.slice().sort((a, b) => a - b);
        const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
        return sorted[idx];
      };
      const metricKeys = [
        'tapToPaint', 'tapToSaved', 'writeToReceipt', 'residualReceiptRtt',
        'tapToStarted', 'startedToActivity', 'activityToText', 'startedToText'
      ];
      const summary = {};
      for (const k of metricKeys) {
        const vals = list.map(tr => tr.intervals[k]).filter(v => typeof v === 'number');
        summary[k] = vals.length
          ? { n: vals.length, p50: quantile(vals, 0.5), p90: quantile(vals, 0.9), max: Math.max(...vals) }
          : null;
      }
      const fmtVal = v => (typeof v === 'number' ? `${v}ms` : '?');
      const rows = list.map(tr => {
        const c = tr.client;
        const iv = tr.intervals;
        const parts = [
          `#${tr.seq}`,
          `[${tr.route || tr.hubRoute || 'unrouted'}]`,
          `paint=${fmtVal(c.paintBy)}`,
          `saved=${fmtVal(c.saved)}`,
          `write=${fmtVal(c.socketWrite)}`,
          `receipt=${fmtVal(c.receipt)}`,
          `rtt=${fmtVal(iv.residualReceiptRtt)}`,
          `start=${fmtVal(c.started)}`,
          `activity=${fmtVal(c.firstActivity)}(paint=${fmtVal(c.activityPaint)})`,
          `text=${fmtVal(c.firstText)}(paint=${fmtVal(c.textPaint)})`
        ];
        if (tr.reconnects > 0) parts.push(`reconnects=${tr.reconnects}`);
        if (tr.token) parts.push(`tok=${tr.token.slice(0, 8)}`);
        return parts.join(' ');
      });
      return { count: list.length, summary, rows, traces: list, text: rows.join('\n') };
    }

    return {
      begin, mark, output, bind,
      noteStage, noteWrite, noteReconnect, noteHubTiming, noteHubStreamTiming, noteStarted, noteOutcome,
      noteStream, noteStreamPaint, summaryFor,
      traces: () => Array.from(records.values(), buildTrace),
      formatTraces,
      snapshot: () => Array.from(records.values(), r => ({ ...r.times }))
    };
  }
  S.sendTimings = createSendTimings(() => performance.now(), cb => requestAnimationFrame(cb));
  // One session-local observation per v1 send. No client storage and no retry.
  // A stream token is public to paired viewers. Only the direct submitter has
  // the second, single-use grant. Either the receipt or the stream can arrive first.
  function createResponseReporter(send, build, windowMs = 2000) {
    const pending = new Map(), streams = new Map(), reported = new Set(), queue = [];
    let timer, busy = false;
    const TTL_MS = 900000;
    const deadlineMs = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 2000;
    const hex = v => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);
    const clear = id => { if (id && typeof clearTimeout === 'function') clearTimeout(id); };
    function releaseStream(s) {
      if (!s) return;
      clear(s.timer);
      s.timer = s.target = null;
    }
    function sweep(now) {
      for (const [k, r] of pending) {
        if (now - r.start > TTL_MS) { releaseStream(r.stream); pending.delete(k); }
        else break;
      }
      for (const [k, s] of streams) {
        if (now - s.at > TTL_MS) { releaseStream(s); streams.delete(k); }
      }
    }
    function bounded(map, key, value, onEvict) {
      if (!map.has(key) && map.size >= 128) {
        const first = map.keys().next().value;
        onEvict?.(map.get(first));
        map.delete(first);
      }
      map.set(key, value);
    }
    async function drain() {
      timer = null;
      if (busy || !queue.length) return;
      busy = true;
      const device = queue[0].device, items = [];
      for (let i=0;i<queue.length && items.length<16;) {
        if (queue[i].device === device) items.push(queue.splice(i,1)[0].item);
        else i++;
      }
      try { await send(device,{op:'report',items}); } catch {}
      finally { busy = false; if (queue.length) timer ??= setTimeout(drain,250); }
    }
    function finish(r) {
      const s = r.stream;
      if (!s || !r.grant || (!s.reason && s.paint == null) || (r.token && reported.has(r.token)) || !pending.delete(r.key)) return;
      if (r.token) {
        reported.add(r.token);
        if (reported.size > 256) reported.delete(reported.values().next().value);
      }
      releaseStream(s);
      const since = value => value == null ? undefined : Math.round(value-r.start);
      const item = {v:1,build,token:r.token,grant:r.grant,receipt:since(r.receipt),
        reconnects:r.reconnects,activity:since(s.activity),firstText:since(s.text)};
      // A queued first-text frame may not run until the tab resumes.
      // Time spent in the background cannot establish a foreground delay.
      if (r.hidden && s.text != null) {
        item.reason = 'hidden';
      } else if (s.reason) {
        item.reason = s.reason;
        if (s.reason === 'offscreen') item.paintState = s.paintState === 'offscreen' ? 'offscreen' : 'unobserved';
      } else {
        item.paint = since(s.paint);
      }
      if (queue.length < 64) queue.push({device:r.device,item});
      timer ??= setTimeout(drain,250);
    }
    function link(r,s) {
      if (r.token !== s.token || r.device !== s.device || s.at < r.start || (s.cmdId && s.cmdId !== r.key)) return;
      r.stream = s;
      s.owner = r;
      finish(r);
    }
    function missing(s,reason,paintState) {
      if (s.reason || s.paint != null) return;
      s.reason = reason;
      if (reason === 'offscreen') s.paintState = paintState === 'offscreen' ? 'offscreen' : 'unobserved';
      releaseStream(s);
      if (s.owner) finish(s.owner);
    }
    function expire(s) {
      s.timer = null;
      if (s.reason || s.paint != null) return;
      if (document.hidden) return missing(s,'hidden');
      if (s.target) {
        const { element, stillCurrent } = s.target;
        if (streams.get(s.key) !== s || !stillCurrent() || !element.isConnected) return missing(s,'stale');
        // A newly revealed target still needs two frames. Without those
        // frames it is neither a measured paint nor confirmed offscreen.
        s.sawOffscreen = !visible(element);
      }
      missing(s,'offscreen',s.sawOffscreen ? 'offscreen' : 'unobserved');
    }
    function hasPendingOnOrBefore(device,at) {
      for (const r of pending.values()) {
        if (r.start <= at && (!r.device || r.device === device)) return true;
      }
      return false;
    }
    function pendingTokenStartsAfter(token,device,at) {
      for (const r of pending.values()) {
        if (r.token === token && r.device === device) return r.start > at;
      }
      return false;
    }
    function begin(key,start) {
      const base = typeof start === 'number' && Number.isFinite(start) ? start : performance.now();
      sweep(base);
      bounded(pending,key,{key,start:base,reconnects:0,hidden:Boolean(document.hidden)});
    }
    function receipt(key,device,reply) {
      sweep(performance.now());
      const r = pending.get(key), token = reply?.timing?.token;
      if (!r || r.grant || !hex(token) || !hex(reply.responseGrant) || reply.deviceId !== device || reply.cmdId !== key) return;
      Object.assign(r,{device,token,grant:reply.responseGrant,receipt:performance.now()});
      for (const s of streams.values()) if (s.token === token) link(r,s);
    }
    function delta(frame,token,activity,text,terminal) {
      const key = frame.runKey;
      if (!key || !pending.size || !frame.deviceId) return;
      const now = performance.now();
      sweep(now);
      let s = streams.get(key);
      // Some engines reuse the thread key. Start fresh on a new token, new command,
      // another host, or a stale tokenless stream predating the matching send.
      if (!s || s.device !== frame.deviceId ||
          (hex(token) && s.token && token !== s.token) ||
          (frame.cmdId && s.cmdId && frame.cmdId !== s.cmdId) ||
          ((s.reason || s.paint != null) && !text && !terminal && !token) ||
          (!s.token && hex(token) && pendingTokenStartsAfter(token,frame.deviceId,s.at)) ||
          (!s.owner && !hasPendingOnOrBefore(frame.deviceId,s.at))) {
        const keptTarget = s && !s.token && s.device === frame.deviceId && s.target &&
          (!s.cmdId || !frame.cmdId || s.cmdId === frame.cmdId) &&
          hex(token) && !pendingTokenStartsAfter(token,frame.deviceId,s.target.at) ? s.target : null;
        releaseStream(s);
        s = {at:now,device:frame.deviceId,key,sawOffscreen:false,target:keptTarget};
        bounded(streams,key,s,releaseStream);
      }
      if (s.device !== frame.deviceId || s.reason || s.paint != null) return;
      if (frame.cmdId && !s.cmdId) s.cmdId = frame.cmdId;
      if (activity) s.activity ??= now;
      if (hex(token) && !s.token) {
        s.token = token;
        for (const r of pending.values()) if (r.token === token) link(r,s);
      }
      if (text && s.text == null) {
        s.text = now;
        if (document.hidden) missing(s,'hidden');
        else s.timer = setTimeout(()=>expire(s),deadlineMs);
      }
      if (s.text != null && s.token && s.target && !s.checking && !s.reason && s.paint == null) {
        checkStream(s,true);
      }
      if (terminal && s.text == null) missing(s,frame.status === 'cancelled' ? 'cancelled' : 'noText');
    }
    function visible(el) {
      if (!el?.isConnected || !el.checkVisibility?.({visibilityProperty:true,opacityProperty:true})) return false;
      const vv = typeof visualViewport === 'object' && visualViewport;
      const vw = Number(vv?.width) || (typeof innerWidth === 'number' ? innerWidth : 0);
      const vh = Number(vv?.height) || (typeof innerHeight === 'number' ? innerHeight : 0);
      const vx = Number(vv?.offsetLeft) || 0;
      const vy = Number(vv?.offsetTop) || 0;
      if (vw > 0 && vh > 0 && typeof el.getBoundingClientRect === 'function') {
        const eb = el.getBoundingClientRect();
        if (eb.width <= 0 || eb.height <= 0 || eb.bottom <= vy || eb.top >= vy + vh ||
            eb.right <= vx || eb.left >= vx + vw) return false;
      }
      const range = document.createRange();
      const hitsSlice = (node, startIdx, endIdx) => {
        range.setStart(node, startIdx);
        range.setEnd(node, endIdx);
        const list = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : [];
        const rects = list.length ? list : [range.getBoundingClientRect()];
        for (let rIdx = 0; rIdx < rects.length && rIdx < 6; rIdx++) {
          const rect = rects[rIdx];
          if (!rect || !rect.width || !rect.height) continue;
          let px, py;
          if (vw > 0 && vh > 0) {
            const left = Math.max(rect.left ?? rect.x, vx);
            const right = Math.min(rect.right ?? (rect.x + rect.width), vx + vw);
            const top = Math.max(rect.top ?? rect.y, vy);
            const bottom = Math.min(rect.bottom ?? (rect.y + rect.height), vy + vh);
            if (right - left < 1 || bottom - top < 1) continue;
            px = (left + right) / 2;
            py = (top + bottom) / 2;
          } else {
            px = rect.x + rect.width / 2;
            py = rect.y + rect.height / 2;
          }
          const hit = document.elementFromPoint(px, py);
          if (hit && el.contains(hit) && (!node.parentElement?.contains || node.parentElement.contains(hit))) return true;
        }
        return false;
      };
      const hitsNode = node => {
        const data = node?.data;
        if (typeof data !== 'string') return false;
        const i = data.search(/\S/);
        if (i < 0 || node.parentElement?.closest?.('.stream-cursor,button,[aria-hidden="true"]')) return false;
        const headEnd = Math.min(i + 32, data.length);
        if (hitsSlice(node, i, headEnd)) return true;
        if (data.length > headEnd) {
          const trimLen = data.trimEnd().length;
          if (trimLen > headEnd && hitsSlice(node, Math.max(i, trimLen - 32), trimLen)) return true;
        }
        return false;
      };
      const walker = document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      const seen = new Set();
      for (let n=0,node; n<32 && (node=walker.nextNode()); n++) {
        seen.add(node);
        if (hitsNode(node)) return true;
      }
      if (typeof walker.lastChild === 'function' && typeof walker.previousNode === 'function') {
        walker.currentNode = el;
        let depth = 0;
        while (depth++ < 64 && walker.lastChild()) {}
        for (let n=0,node=walker.currentNode; n<32 && node && node !== el; n++, node=walker.previousNode()) {
          if (node.nodeType === 3 && !seen.has(node) && hitsNode(node)) return true;
        }
      }
      return false;
    }
    function checkStream(s,fromRender) {
      if (!s || s.text == null || !s.token || s.checking || s.paint != null || s.reason || !s.target) return;
      const { key } = s;
      const { element, stillCurrent } = s.target;
      // A redraw between frames may have replaced a detached bubble.
      // Restart the two checks for that replacement on this same run.
      function replaced() {
        if (s.target?.element === element) return false;
        checkStream(s,true);
        return true;
      }
      s.checking = true;
      requestAnimationFrame(()=>{
        s.checking = false;
        if (s.paint != null || s.reason || replaced()) return;
        if (document.hidden) return missing(s,'hidden');
        if (streams.get(key) !== s || !stillCurrent() || !element.isConnected) {
          s.target = null;
          if (fromRender && !s.sawOffscreen) missing(s,'stale');
          return;
        }
        if (!visible(element)) {
          s.sawOffscreen = true;
          return;
        }
        s.checking = true;
        requestAnimationFrame(()=>{
          s.checking = false;
          if (s.paint != null || s.reason || replaced()) return;
          if (document.hidden) return missing(s,'hidden');
          if (streams.get(key) !== s || !stillCurrent() || !element.isConnected) {
            s.target = null;
            if (!s.sawOffscreen) missing(s,'stale');
            return;
          }
          if (!visible(element)) {
            s.sawOffscreen = true;
            return;
          }
          s.paint = performance.now();
          releaseStream(s);
          if (s.owner) finish(s.owner);
        });
      });
    }
    function render(key,element,stillCurrent) {
      const s = streams.get(key);
      if (!s || s.text == null || s.paint != null || s.reason || !element || typeof stillCurrent !== 'function') return;
      s.target = { element, stillCurrent, at: performance.now() };
      checkStream(s,true);
    }
    function recheck() {
      if (document.hidden) return;
      for (const s of streams.values()) {
        if (s.target && s.text != null && s.token && !s.checking && s.paint == null && !s.reason) {
          checkStream(s,false);
        }
      }
    }
    function outcome(key,reason) {
      const r = pending.get(key);
      if (!r) return;
      if (!r.stream) r.stream = {};
      r.stream.reason = reason;
      finish(r);
    }
    function visibility() {
      if (document.hidden) {
        for (const r of pending.values()) {
          if (r.stream?.paint == null) r.hidden = true;
        }
        for (const s of streams.values()) {
          if (s.text != null) missing(s,'hidden');
        }
      } else {
        recheck();
      }
    }
    function reconnect() {
      for (const r of pending.values()) r.reconnects = Math.min(99,r.reconnects+1);
    }
    return {begin,receipt,delta,render,recheck,outcome,visibility,reconnect};
  }

  async function responseRequest(targetDeviceId,input) {
    if (!targetDeviceId || targetDeviceId === 'auto') throw Error('Select a connected PC');
    const cmd = {...input,type:'responseDiagnostics',v:1,targetDeviceId};
    const local = localWsDevice?.id === targetDeviceId && isLocalWsAuthoritativeForDevice(targetDeviceId);
    let result;
    if (local || (edgeWsAuthed && edgeWs?.readyState === 1)) {
      const rpc = await sendWsRpc(local ? localWs : edgeWs,{type:'rpc_cmd',targetDeviceId,cmd},7000);
      result = rpc?.result;
    } else if (localWsDevice?.id === targetDeviceId && connMode === 'local' && localBridgeBase) {
      const res = await authFetchLocal(localBridgeBase+'/api/rpc',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(cmd),signal:AbortSignal.timeout(7000)});
      result = await res.json();
    }
    if (result?.deviceId !== targetDeviceId || !result.ok) throw Error('Response diagnostics unavailable');
    S.noteResponseWarnings?.(result.warnings || 0);
    return result;
  }
  function lastSubstantiveResponseRun(tid) {
    const msgs = S.threadsCache?.[tid]?.messages;
    if (!Array.isArray(msgs) || !msgs.length) return '';
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (!m || m.role === 'checkpoint' || m.kind === 'task-notification') continue;
      return m.role === 'assistant' ? String(m.responseRun || '') : '';
    }
    return '';
  }
  S.lastSubstantiveResponseRun = lastSubstantiveResponseRun;
  S.responseRequest = responseRequest;
  S.responseReporter = createResponseReporter(responseRequest,document.querySelector('[data-product-build]')?.dataset.productBuild);
  document.addEventListener('visibilitychange',S.responseReporter.visibility);
  document.addEventListener('animationend',S.responseReporter.recheck,{passive:true});
  document.addEventListener('transitionend',S.responseReporter.recheck,{passive:true});
  if (typeof window !== 'undefined' && window.visualViewport) {
    window.visualViewport.addEventListener('resize',S.responseReporter.recheck,{passive:true});
    window.visualViewport.addEventListener('scroll',S.responseReporter.recheck,{passive:true});
  }
  let pairClaimInFlight = false;
  let pairCodeGenInFlight = false;
  let activeGeneratedPairCode = null;
  let showQuickPairLinkFallback = false;
  let fleetTotpBusy = false;
  let fleetTotpStatus = {
    loading: false,
    loaded: false,
    enrolled: false,
    allEnrolled: false,
    fitnessReady: false,
    browserEpoch: 1,
    apps: {},
    error: ''
  };
  let activeFleetSetupQr = null;
  let fleetSetupQrTimer = null;

  function clearActiveFleetSetupQr(silent = false) {
    if (fleetSetupQrTimer) {
      clearTimeout(fleetSetupQrTimer);
      fleetSetupQrTimer = null;
    }
    if (activeFleetSetupQr) {
      activeFleetSetupQr.passcode = '';
      activeFleetSetupQr.passcodeFormatted = '';
      activeFleetSetupQr.uri = '';
      activeFleetSetupQr.svg = '';
      activeFleetSetupQr = null;
    }
    if (!silent && typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') {
      S.renderAnalyticsView();
    }
  }

  function resetTransportsForFreshPairing() {
    clearActiveFleetSetupQr(true);
    fleetTotpStatus = { loading: false, loaded: false, enrolled: false, allEnrolled: false, fitnessReady: false, browserEpoch: 1, apps: {}, error: '' };
    lastLocalProbeFailedAt = 0;
    cachedBridgeTokenHex = '';
    cachedBridgeTokenSrc = '';
    edgeReconnectAttempts = 0;
    localWsReconnectAttempts = 0;
    showQuickPairLinkFallback = false;
    quietHostsState = {};
    pendingQuietHostOverrides.clear();
    if (edgeWs) {
      try {
        edgeWs.close();
      } catch {}
      edgeWs = null;
      edgeWsAuthed = false;
      edgeWsUrlConnected = '';
      edgeWsTokenConnected = '';
    }
    if (localWs) {
      try {
        localWs.close();
      } catch {}
      localWs = null;
      localWsAuthed = false;
    }
    if (
      document.activeElement &&
      typeof document.activeElement.blur === 'function' &&
      document.activeElement.closest?.('.quick-pair-card, #pairing-grid')
    ) {
      document.activeElement.blur();
    }
  }

  // v64: the cloud store lives on the Edge relay Worker (<edge base>/store) and its key is derived from the
  // edge access key, so a device paired before the move keeps working with no re-pairing and no stored store secret.
  function sha256HexSync(text) {
    const K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    const H = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    const bytes = new TextEncoder().encode(String(text));
    const len = bytes.length;
    const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[len] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000), false);
    view.setUint32(padded.length - 4, (len * 8) >>> 0, false);
    const w = new Uint32Array(64);
    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }
    return H.map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  let edgeStoreKeySrc = '';
  let edgeStoreKeyHex = '';
  function getEdgeStoreKeyHex(edgeKey) {
    const clean = String(edgeKey || '').trim();
    if (!clean) return '';
    if (clean.startsWith('bt1.')) {
      edgeStoreKeySrc = clean;
      edgeStoreKeyHex = clean;
      return clean;
    }
    if (edgeStoreKeySrc !== clean) {
      edgeStoreKeySrc = clean;
      edgeStoreKeyHex = sha256HexSync(`theo-edge-v1:${clean}`);
      // Cross-check against WebCrypto; if the two ever disagree the platform digest wins.
      deriveEdgeAuthTokenHex(clean)
        .then((hex) => {
          if (hex && edgeStoreKeySrc === clean) edgeStoreKeyHex = hex;
        })
        .catch(() => {});
    }
    return edgeStoreKeyHex;
  }

  function getEdgeStoreUrl() {
    const cfg = window.THEO_CLOUD_CFG || {};
    const raw = String(
      S.prefs.edgeRelayUrl || cfg.edgeRelayUrl || 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws'
    ).trim();
    const base = raw
      .replace(/^wss:\/\//i, 'https://')
      .replace(/^ws:\/\//i, 'http://')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .replace(/\/ws$/i, '')
      .replace(/\/+$/, '');
    if (!/^https:\/\/[^\s]+$/i.test(base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(base)) {
      return '';
    }
    return `${base}/store`;
  }

  const cloudCfg = { url: '', key: '', edgeAccessKey: '', port: 4318 };
  function refreshCloudConfig() {
    const cfg = window.THEO_CLOUD_CFG || {};
    let fallbackUrl = '';
    let fallbackKey = '';
    try {
      fallbackUrl = cfg.u ? atob(cfg.u) : '';
      fallbackKey = cfg.k ? atob(cfg.k) : '';
    } catch {}
    cloudCfg.edgeAccessKey = String(S.prefs.edgeAccessKey || '').trim();
    const edgeStoreUrl = cloudCfg.edgeAccessKey ? getEdgeStoreUrl() : '';
    if (edgeStoreUrl) {
      cloudCfg.url = edgeStoreUrl;
      cloudCfg.key = getEdgeStoreKeyHex(cloudCfg.edgeAccessKey);
    } else {
      cloudCfg.url = String(S.prefs.cloudUrl || fallbackUrl || '').trim();
      cloudCfg.key = String(S.prefs.cloudKey || fallbackKey || '').trim();
    }
    cloudCfg.port = Number(S.prefs.port || cfg.port || 4318) || 4318;
    return cloudCfg;
  }

  function hasAnyPairingCredentials() {
    refreshCloudConfig();
    return Boolean(
      localBridgeBase ||
        (S.localBootInfo && S.localBootInfo.token) ||
        cloudCfg.edgeAccessKey ||
        (cloudCfg.url && cloudCfg.key) ||
        cachedPairingInfo?.pairUrl ||
        cachedPairingInfo?.mobilePairUrl
    );
  }
  let connMode = 'probing'; // 'local' | 'edge' | 'cloud' | 'offline'
  let localBridgeBase = '';
  let localBridgeWsPath = '/ws';
  let sseSource = null;
  let localWs = null;
  let localWsAuthed = false;
  // Counts local links made, so the open-tab list goes again over each new one (a frame has no answer).
  let pwaTabsLinkEpoch = 0;
  let localWsRttMs = 0;
  let localWsDevice = null;
  let localWsPingTimer = null;
  let localWsReconnectTimer = null;
  let edgeWs = null;
  let edgeWsAuthed = false;
  let edgeWsRttMs = 0;
  let edgeWsUrlConnected = '';
  let edgeWsTokenConnected = '';
  const DEFAULT_EDGE_RELAY_URL = 'wss://theo-edge-relay.husseinbdeir.workers.dev/ws';
  let edgeWsPingTimer = null;
  let edgeWsReconnectTimer = null;
  let discoveredEdgeUrl = S.localBootInfo?.edgeRelayUrl || S.prefs.edgeRelayUrl || DEFAULT_EDGE_RELAY_URL;
  let lastCloudBackstopAt = 0;
  let lastCloudQueue = null;
  let edgeReconnectAttempts = 0;
  let localWsReconnectAttempts = 0;
  let cachedBridgeTokenHex = '';
  let cachedBridgeTokenSrc = '';
  let cachedPairingInfo = null;
  let wsRenderSeq = 0;
  let hasProvidersHydrated = Boolean(S.appState?.providers);
  const hostSnapshotsByDevice = new Map();
  // ---- The newest copy per PC and per session (owner 2026-12-12: "the side bar is lagging a bit ... the linked
  // session moved randomly, also inside the session part of the texts disappear for a few seconds then appear
  // again") ----
  // A PC's session list and a session's history reach this page two ways. Live: the local or Edge link (list frames
  // in order, sent when something changes on the PC) and a PC's answer when a session is asked for. Stored: the THEO
  // Store, read every 60 s and on a forced sync, and the copy the relay saved for a PC (sent when this page connects,
  // and for a PC that is away). A stored copy was written some time before it is read, and no two copies cover the
  // same ground: the Edge link carries the top of a PC's list (its first 100 rows), the store its own choice of up
  // to 300 (every grouped, pinned or open session, at most 20 archived ones) plus fields no live frame has (the
  // release line on the store's shared list), and a stored history is a session's last 14 or 22 messages with long
  // text cut. Each copy used to replace the last one whole, so rows left the list and came back (the stream then
  // drew a stand-in row elsewhere, under another name) and text left the open chat. Now each copy is used for what
  // it is the newest word on:
  //   - A PC's list. Two copies are held: the top-of-list copy (the live list, or the relay's saved one) and the
  //     newest store copy. Rows (joinHostListRows): a live list speaks for the sessions it lists while it is live (a
  //     live list in the last two minutes), the later copy by the PC's clock otherwise, and each adds the sessions
  //     only it has. Fields: a live list's are always taken; the newest store copy supplies the fields the
  //     top-of-list copy does not carry, and replaces the others only when it is the later one and no live list
  //     came in the last two minutes; any other copy only fills a field no copy has said anything about. What a
  //     live list says, an empty value included, is never replaced by an older copy.
  //   - A session's history. A PC's answer is always taken. A stored copy is taken where nothing is held, or when
  //     it is the later one (storedThreadCopyIsTaken), no PC answered in the last two minutes and no stream is
  //     live (heard in the last 45 s, as everywhere a stream counts as live).
  //   - A stored copy that carries no time proves nothing: it only fills what is missing, or follows another such
  //     copy.
  // The times compared are the PC's own (`generatedAt` on a list, `updatedAt` and message times on a history), never
  // this device's clock against a PC's; the two minutes are counted on this device's clock alone. A PC whose clock is
  // set back leaves a store copy dated after everything it sends next: a live list still speaks for its own
  // sessions while it is live, and the first store copy dated more than two minutes before that one is taken as
  // the newest (a PC's own store entry otherwise only moves forward).
  const LIVE_COPY_HOLD_MS = 120000;
  // deviceId -> the copies held for that PC's list:
  //   liveRows    the rows of the top-of-list copy: a live list, or the relay's saved one (null: none held)
  //   liveAt      that copy's time on the PC's clock (0 unknown)
  //   liveKeys    the fields that copy carries
  //   liveSeenAt  when a live list last came, on this device's clock (0: never, or the relay's saved copy is held)
  //   storedRows  the rows of the newest store copy used (null: none)
  //   storedAt    that copy's time on the PC's clock (0 unknown)
  const hostCopyMarksByDevice = new Map();
  // session id -> when a PC last answered for it over a live link.
  const lastLiveThreadCopyAtById = new Map();
  // session id -> the row the list last showed for it, so a stand-in row drawn from a stream keeps its place.
  const lastListedRowById = new Map();
  const LISTED_ROWS_KEEP = 1200;

  function hostCopyTimeMs(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
    if (typeof v !== 'string' || !v.trim()) return 0;
    const asNum = Number(v);
    if (Number.isFinite(asNum)) return asNum > 0 ? asNum : 0;
    const parsed = Date.parse(v);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function isWithinLiveCopyHold(seenAt, nowMs) {
    const at = Number(seenAt || 0);
    return at > 0 && Math.abs(nowMs - at) < LIVE_COPY_HOLD_MS;
  }

  const RELEASE_CONTINUITY_STATES = new Set([
    'waiting',
    'checking',
    'retry',
    'queued',
    'releasing',
    'verifying',
    'verified',
    'blocked',
    'cancelled'
  ]);
  const RELEASE_CONTINUITY_TERMINAL = new Set(['verified', 'blocked', 'cancelled']);

  function sanitizeReleaseContinuityText(text, maxLen = 160) {
    return String(text ?? '')
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link removed]')
      .replace(/(?:\b[a-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home|tmp|var|private|etc|opt|mnt|root|srv)\/)\S*/gi, '[path removed]')
      .replace(/(?:\.\.?[\\/]\S+|\b[\w.-]+(?:[\\/][\w.-]+)+\.(?:py|js|cjs|mjs|json|txt|md|log|ps1|cmd|sh|exe|html|css)\b)/gi, '[path removed]')
      .replace(/(?:^|\s)(?:--[a-zA-Z0-9][\w-]*(?:=\S+)?|-[uU]\b)/g, ' [arg removed]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function sanitizeReleaseContinuityVersion(ver) {
    if (typeof ver !== 'string' || !ver.trim()) return '';
    const cleaned = sanitizeReleaseContinuityText(ver, 40);
    if (!cleaned || /\[(?:link|path|arg) removed\]/.test(cleaned)) return '';
    const m = /^[vV]?[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/.exec(cleaned);
    return m ? m[0] : '';
  }

  function parseReleaseContinuityTokenMs(token) {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z-[a-f0-9]{6,32}$/i.exec(String(token || '').trim());
    if (!m) return 0;
    const ts = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  }

  function normalizeReleaseContinuity(raw) {
    if (raw === undefined) return undefined;
    if (raw === null) return null;
    if (typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        token: '',
        state: 'unknown',
        rawState: '',
        known: false,
        terminal: false,
        observedAt: 0,
        nextAt: 0,
        reason: '',
        noticeId: '',
        version: ''
      };
    }
    if (raw._rcNorm === 1) return raw;
    const rawToken = typeof raw.token === 'string' ? sanitizeReleaseContinuityText(raw.token, 120) : '';
    const token = /\[(?:link|path|arg) removed\]/.test(rawToken) ? '' : rawToken;
    const rawState = typeof raw.state === 'string' ? raw.state.trim().toLowerCase() : '';
    const known = RELEASE_CONTINUITY_STATES.has(rawState);
    const state = known ? rawState : 'unknown';
    const terminal = RELEASE_CONTINUITY_TERMINAL.has(state);
    const observedAt = Math.floor(hostCopyTimeMs(raw.observedAt));
    const nextAt = Math.floor(hostCopyTimeMs(raw.nextAt));
    const reason = sanitizeReleaseContinuityText(raw.reason, 160);
    const version = sanitizeReleaseContinuityVersion(raw.version);
    const rawNotice = typeof raw.noticeId === 'string' ? sanitizeReleaseContinuityText(raw.noticeId, 160) : '';
    const noticeId =
      rawNotice && !/\[(?:link|path|arg) removed\]/.test(rawNotice)
        ? rawNotice
        : terminal && token
          ? `${token}:${state}`
          : '';
    return Object.freeze({
      _rcNorm: 1,
      token,
      state,
      rawState: rawState.slice(0, 40),
      known,
      terminal,
      observedAt,
      nextAt,
      reason,
      ...(noticeId ? { noticeId } : {}),
      ...(version ? { version } : {})
    });
  }

  function pickWinningReleaseContinuity(prevRaw, nextRaw, opts = {}) {
    const prev = normalizeReleaseContinuity(prevRaw);
    const next = normalizeReleaseContinuity(nextRaw);
    if (!prev) return next;
    if (!next) {
      if (nextRaw === null && opts.allowExplicitClear) return null;
      if (nextRaw === undefined && opts.allowOmittedClear) return undefined;
      return prev;
    }
    if (prev.token && prev.token === next.token) {
      if (prev.terminal && !next.terminal &&
          !(prev.state === 'blocked' && next.observedAt > prev.observedAt &&
            ['waiting', 'queued', 'releasing', 'verifying'].includes(next.state))) return prev;
      if (!prev.terminal && next.terminal) return next;
      if (next.state === 'unknown') return opts.isOutOfOrderSnap ? prev : next;
      if (prev.state === 'unknown' && next.known) return next;
      if (prev.observedAt > 0 && next.observedAt > 0) {
        return next.observedAt >= prev.observedAt ? next : prev;
      }
      return next.observedAt > 0 ? next : prev.observedAt > 0 && opts.isOutOfOrderSnap ? prev : next;
    }
    if (!prev.token && !next.token) {
      if (prev.terminal && !next.terminal && opts.isOutOfOrderSnap) return prev;
      if (prev.observedAt > 0 && next.observedAt > 0 && next.observedAt < prev.observedAt && opts.isOutOfOrderSnap) {
        return prev;
      }
      return next;
    }
    const pTokMs = parseReleaseContinuityTokenMs(prev.token);
    const nTokMs = parseReleaseContinuityTokenMs(next.token);
    if (pTokMs > 0 && nTokMs > 0 && pTokMs !== nTokMs) {
      return nTokMs > pTokMs ? next : prev;
    }
    if (opts.isOutOfOrderSnap) {
      const pTime = prev.observedAt || pTokMs;
      const nTime = next.observedAt || nTokMs;
      if (pTime > 0 && nTime > 0 && nTime < pTime) return prev;
    }
    return next;
  }

  function applyRowReleaseContinuity(row, rc) {
    if (!row || typeof row !== 'object') return row;
    if (rc && typeof rc === 'object') {
      return row.releaseContinuity === rc ? row : { ...row, releaseContinuity: rc };
    }
    if (!Object.prototype.hasOwnProperty.call(row, 'releaseContinuity')) return row;
    const { releaseContinuity: _droppedRc, ...rest } = row;
    return rest;
  }

  // Renames have their own revision. A newer message, store replay or a
  // previously paged row may still carry an older name. Never copy aliases
  // across owners or infer revision support from a legacy snapshot.
  function retainNewerTitle(row, prior) {
    if (!Number.isSafeInteger(row.titleRev) || !Number.isSafeInteger(prior?.titleRev) ||
        prior.titleRev <= row.titleRev || prior.deviceId !== row.deviceId ||
        prior.provider !== row.provider) return row;
    const { title, titleRev, titleSource, titleLocked, titleAliases } = prior;
    return { ...row, title, titleRev, titleSource, titleLocked, titleAliases };
  }

  // (Check #86 runs the helpers above, with mergeRemoteThreads, outside the page.)

  // A PC's top-of-list copy with the sessions below it that an older store copy holds. A PC lists its pinned
  // sessions first and the rest by last activity (theo-hub data.js compareProjectedSessionRows), and a live link
  // carries the top of that list. A stored row that list does not have belongs below it when it is older than every
  // unpinned row the list has; a newer one is missing because the PC no longer lists it and stays out. So does a
  // pinned one (a PC's list has every pinned session at its head: one it lacks was unpinned or archived since), and
  // a draft row never comes from a stored copy.
  function withStoredRowsBelow(liveRows, storedRows) {
    if (!Array.isArray(liveRows) || !liveRows.length || !Array.isArray(storedRows) || !storedRows.length) return liveRows;
    const liveIds = new Set();
    let tailAt = Infinity;
    for (const r of liveRows) {
      liveIds.add(r.id);
      if (!r.pinned && !r.draft) tailAt = Math.min(tailAt, Number(r.at || 0));
    }
    if (!Number.isFinite(tailAt)) return liveRows;
    const below = storedRows.filter(
      (r) =>
        !liveIds.has(r.id) &&
        !r.draft &&
        !String(r.id).startsWith('draft-') &&
        !(r.pinned && !r.archived) &&
        Number(r.at || 0) < tailAt
    );
    return below.length ? liveRows.concat(below) : liveRows;
  }

  // A session the store keeps whenever its PC lists it, whatever its place in the list (theo-hub remote.js picks
  // these before it cuts the rest at 280).
  function isStoreKeptRow(r) {
    return Boolean(
      (r.pinned && !r.archived) ||
        r.group ||
        r.open ||
        r.active ||
        r.unread ||
        r.status === 'waiting' ||
        r.status === 'working' ||
        r.releaseContinuity
    );
  }

  // The rows shown for a PC: its top-of-list copy joined with the newest store copy.
  //   - The top-of-list copy is the later one, or as late: it speaks, and the store copy adds the sessions below it.
  //   - The store copy is dated later. While the top-of-list copy is live (a live list in the last two minutes) it
  //     still speaks for the sessions it lists: a PC stamps a store copy some seconds after it reads its rows, so a
  //     copy dated later can hold an earlier word on a session (its old plan, its old name). The store's row wins
  //     there only when it shows later activity (`at`), the store adds the sessions the live list lacks, except a
  //     draft (the live list may already show the session it became), and every row of the live list stays.
  //   - The store copy is dated later and no live list came for two minutes: it speaks for every session it lists.
  //     Of the sessions only the top-of-list copy has, those the store would hold if the PC still listed them are
  //     gone (one it always keeps, or one newer than the store copy's own tail); the archived ones (the store holds
  //     at most 20) and the ones below the store's cut (it shares 280 places among every PC's sessions) stay.
  //   - A draft row is the live list's to show while it is live, and is never kept past that.
  function joinHostListRows(marks, nowMs = Date.now()) {
    const top = marks.liveRows;
    const stored = marks.storedRows;
    if (!top) return stored || [];
    if (!stored || !stored.length) return top;
    if (!(Number(marks.storedAt || 0) > Number(marks.liveAt || 0))) return withStoredRowsBelow(top, stored);
    const live = isWithinLiveCopyHold(marks.liveSeenAt, nowMs);
    const topById = new Map(top.map((r) => [r.id, r]));
    const storedIds = new Set();
    const rows = [];
    let cutAt = Infinity;
    for (const r of stored) {
      storedIds.add(r.id);
      if (!r.archived && !isStoreKeptRow(r)) cutAt = Math.min(cutAt, Number(r.at || 0));
      if (live) {
        const liveRow = topById.get(r.id);
        if (liveRow) {
          const baseRow = Number(r.at || 0) > Number(liveRow.at || 0) ? r : liveRow;
          const winRc = pickWinningReleaseContinuity(liveRow.releaseContinuity, r.releaseContinuity);
          rows.push(applyRowReleaseContinuity(baseRow, winRc));
          continue;
        }
        if (r.draft || String(r.id).startsWith('draft-')) continue;
      }
      rows.push(r);
    }
    for (const r of top) {
      if (storedIds.has(r.id)) continue;
      if (live || (!r.draft && (r.archived || (!isStoreKeptRow(r) && Number(r.at || 0) < cutAt)))) rows.push(r);
    }
    return rows;
  }

  function noteListedRows(rows) {
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r?.id) continue;
      // Local optimistic overrides mutate the visible row after this point.
      const versioned = Number.isSafeInteger(r.titleRev);
      lastListedRowById.set(r.id, versioned ? { ...r } : r);
      const thread = S.threadsCache?.[r.id];
      if (versioned && r.title && thread && (!thread.deviceId || thread.deviceId === r.deviceId)) {
        thread.title = r.title;
      }
    }
    if (lastListedRowById.size > LISTED_ROWS_KEEP) {
      const listedNow = new Set((Array.isArray(rows) ? rows : []).map((r) => r && r.id));
      for (const id of Array.from(lastListedRowById.keys())) {
        if (lastListedRowById.size <= LISTED_ROWS_KEEP * 0.75) break;
        if (!listedNow.has(id)) lastListedRowById.delete(id);
      }
    }
  }

  // Each host's kept fleet-wide view of the release pills (noteFleetReleaseMarkView). A view this much older than the
  // newest one is not used: a host that stopped sending full states (a coordinator handoff) must not speak for the
  // fleet with what it saw then.
  const fleetReleaseMarkViews = new Map();
  const FLEET_RELEASE_MARK_VIEW_STALE_MS = 5 * 60 * 1000;
  const wsPendingRpcs = new Map();
  const fleetDevicesMap = new Map();
  const liveStreamsByThreadId = new Map();
  let streamDomRafId = 0;
  const streamDomPendingTids = new Set();
  const pendingThreadRequests = new Map();
  const lastThreadDetailFetchAtById = new Map();
  const lastThreadDetailReceivedAtById = new Map();
  const lastSeenThreadStepStampById = new Map();
  // The PC each on-screen session's row last named, so a fetch made while the row is missing asks that PC.
  const lastRowDeviceIdById = new Map();

  // Connectivity Engine: Probes Direct Local Bridge (:4318) first, then Edge WS & Cloud Relay fallback
  let lastLocalProbeFailedAt = 0;
  let syncInFlight = false;
  let pendingSyncAfterFlight = false;

  async function deriveEdgeAuthTokenHex(rawKey) {
    const clean = String(rawKey || '').trim();
    if (!clean) return '';
    if (clean.startsWith('bt1.')) return clean;
    if (!window.crypto || !window.crypto.subtle) return '';
    const bytes = new TextEncoder().encode(`theo-edge-v1:${clean}`);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  let browserRevokeNoticeAt = 0;
  function handleBrowserTrustRevoked(reason = '') {
    const hadAnyCreds = Boolean(S.prefs.edgeAccessKey || S.prefs.cloudKey);
    S.prefs.edgeAccessKey = '';
    S.prefs.cloudKey = '';
    S.prefs.cloudUrl = '';
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    edgeStoreKeySrc = '';
    edgeStoreKeyHex = '';
    cachedBridgeTokenSrc = '';
    cachedBridgeTokenHex = '';
    clearActiveFleetSetupQr(true);
    if (edgeWsReconnectTimer) {
      clearTimeout(edgeWsReconnectTimer);
      edgeWsReconnectTimer = null;
    }
    if (edgeWs) {
      try {
        edgeWs.close(4000, 'Browser session cleared');
      } catch {}
      edgeWs = null;
      edgeWsAuthed = false;
      edgeWsTokenConnected = '';
    }
    refreshCloudConfig();
    if (connMode === 'edge' || connMode === 'cloud') connMode = S.appState ? 'offline' : 'offline';
    updateConnectionBanner();
    // What the section shows belongs to the sign-in that just ended.
    googleConnection?.destroy();
    googleConnection = null;
    S.syncAuthFirstGateUi?.();
    S.renderAll();
    if (S.prefs.activeTab === 'analytics') openGoogleConnection();
    const now = Date.now();
    if (hadAnyCreds || now - browserRevokeNoticeAt > 3000) {
      browserRevokeNoticeAt = now;
      S.showToast(reason || 'Browser session revoked — verify with Authenticator to reconnect.');
    }
    return true;
  }

  async function maybeHandleEdgeHttpAuthError(res, parsedBody = null) {
    if (!res || res.status !== 401) return false;
    let data = parsedBody;
    if (!data) {
      try {
        data = await res.clone().json();
      } catch {
        data = {};
      }
    }
    const curEdgeKey = String(cloudCfg.edgeAccessKey || S.prefs.edgeAccessKey || '').trim();
    if (data?.code === 'browser_trust_revoked' || curEdgeKey.startsWith('bt1.')) {
      handleBrowserTrustRevoked(
        data?.code === 'browser_trust_revoked'
          ? 'Browser session revoked — verify with Authenticator to reconnect.'
          : 'Browser authorization expired — verify with Authenticator to reconnect.'
      );
      return true;
    }
    return false;
  }

  async function getBridgeAuthTokenHex() {
    if (window.__THEO_MOCK_BRIDGE_TOKEN) {
      return String(window.__THEO_MOCK_BRIDGE_TOKEN).trim();
    }
    if (S.localBootInfo && typeof S.localBootInfo.token === 'string' && S.localBootInfo.token.trim()) {
      return S.localBootInfo.token.trim();
    }
    refreshCloudConfig();
    const rawSecret = cloudCfg.edgeAccessKey || cloudCfg.key || '';
    if (!rawSecret) return '';
    if (cachedBridgeTokenHex && cachedBridgeTokenSrc === rawSecret) {
      return cachedBridgeTokenHex;
    }
    const derived = await deriveEdgeAuthTokenHex(rawSecret);
    if (derived) {
      cachedBridgeTokenSrc = rawSecret;
      cachedBridgeTokenHex = derived;
    }
    return derived;
  }

  async function authFetchLocal(url, init = {}) {
    const token = await getBridgeAuthTokenHex();
    const headers = Object.assign({}, init.headers || {});
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(url, { ...init, headers });
  }

  async function fetchPairingInfoFromBridge() {
    if (S.isHeadlessBrowser || !localBridgeBase) return cachedPairingInfo;
    try {
      const res = await authFetchLocal(`${localBridgeBase}/api/pairing-info`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) {
          cachedPairingInfo = data;
          return data;
        }
      }
    } catch {}
    return cachedPairingInfo;
  }

  async function probeLocalBridge(force = false) {
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) return '';
    refreshCloudConfig();
    const candidates = [];
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    const isMobileDevice = /iPhone|iPad|iPod|Android/i.test(ua);
    const isPublicHosted =
      location.hostname.endsWith('.github.io') || location.hostname.endsWith('.workers.dev');

    if (
      location.port === String(cloudCfg.port) ||
      (location.protocol === 'http:' && !isPublicHosted)
    ) {
      candidates.push(location.origin.replace(/\/+$/, ''));
    }
    if (S.prefs.customBridgeUrl) {
      candidates.push(S.prefs.customBridgeUrl.replace(/\/+$/, ''));
    }
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      candidates.push(`http://127.0.0.1:${cloudCfg.port}`);
      candidates.push(`http://localhost:${cloudCfg.port}`);
    }
    if (!isMobileDevice) {
      candidates.push(`http://127.0.0.1:${cloudCfg.port}`);
    }

    if (!candidates.length) return '';
    if (!force && lastLocalProbeFailedAt && Date.now() - lastLocalProbeFailedAt < 30000) {
      return '';
    }

    const seen = new Set();
    for (const base of candidates) {
      if (!base || seen.has(base)) continue;
      seen.add(base);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 750);
        const res = await authFetchLocal(`${base}/api/ping`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok) {
            if (data.edgeRelayUrl && !S.prefs.edgeRelayUrl && S.isSafeEdgeEndpointUrl(data.edgeRelayUrl)) {
              discoveredEdgeUrl = String(data.edgeRelayUrl).trim();
            }
            const isAuthedPing =
              data.authenticated !== false && !(data.authRequired && !data.localUrl);
            if (!isAuthedPing) {
              continue;
            }
            localBridgeBase = base;
            lastLocalProbeFailedAt = 0;
            if (data.device && data.device.id) {
              localWsDevice = data.device;
              updateFleetDevices([{ ...data.device, online: true, local: true, lastSeen: Date.now() }]);
            }
            fetchPairingInfoFromBridge().catch(() => {});
            return base;
          }
        }
      } catch {}
    }
    lastLocalProbeFailedAt = Date.now();
    return '';
  }

  const initialNoSse = location.search.includes('nosse=1');

  // A session belongs to the host that published it: every host stamps `deviceId` on the rows it sends, and a row
  // without a stamp belongs to the host whose snapshot it arrived in. Nothing here knows a PC by name or folder.
  // The name shown is the host's current name from the fleet list, so a renamed PC shows its new name at once.
  function inferFrontendRowDeviceId(r, fallbackId = '', fallbackName = '') {
    const id = String(r?.deviceId || fallbackId || '').trim();
    const devMeta = id ? fleetDevicesMap.get(id) : null;
    const name = String(devMeta?.name || r?.deviceName || fallbackName || id || '').trim();
    return { id, name };
  }

  function sanitizeFleetPcSetup(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const totalCount = Math.max(0, Math.min(99, Math.trunc(Number(raw.totalCount) || 0)));
    if (totalCount <= 0) return null;
    const okCount = Math.max(0, Math.min(totalCount, Math.trunc(Number(raw.okCount) || 0)));
    const hasPendingArray = Array.isArray(raw.pending);
    if (hasPendingArray) {
      const rawObjPending = raw.pending.filter((p) => p && typeof p === 'object');
      const autoItems = rawObjPending.filter((p) => p.auto === true);
      const ownerItems = rawObjPending.filter((p) => p.auto !== true);
      const autoIdSet = new Set(autoItems.map((p) => String(p.id || '').trim()).filter(Boolean));
      const rawPendingCount =
        raw.pendingCount !== undefined ? Math.trunc(Number(raw.pendingCount) || 0) : totalCount - okCount;
      const pendingCount = Math.min(
        totalCount,
        Math.max(ownerItems.length, Math.max(0, Math.min(totalCount, rawPendingCount - autoItems.length)))
      );
      const effectiveOkCount = Math.max(0, Math.min(totalCount, okCount + autoItems.length));
      const rawIds =
        !rawObjPending.length && Array.isArray(raw.pendingIds)
          ? raw.pendingIds
          : ownerItems.map((p) => String(p.id || '').trim());
      const pendingIds = rawIds
        .map((x) => String(x || '').trim())
        .filter((x) => /^[a-z0-9._-]{1,64}$/i.test(x))
        .slice(0, 16);
      const rawTitles =
        !rawObjPending.length && Array.isArray(raw.pendingTitles)
          ? raw.pendingTitles
          : ownerItems.map((p) => p.name || p.title || p.id);
      const pendingTitles = rawTitles
        .map((x) => String(x || '').replace(/[\\/]+/g, ' ').trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 16);
      return {
        ok: Boolean((raw.ok || raw.ready || autoItems.length > 0) && pendingCount === 0 && effectiveOkCount === totalCount),
        checkedAt: Number(raw.checkedAt || 0),
        totalCount,
        okCount: effectiveOkCount,
        pendingCount,
        pendingIds,
        pendingTitles
      };
    }
    const pendingCount = Math.max(
      0,
      Math.min(
        totalCount,
        raw.pendingCount !== undefined ? Math.trunc(Number(raw.pendingCount) || 0) : totalCount - okCount
      )
    );
    const pendingIds = Array.isArray(raw.pendingIds)
      ? raw.pendingIds
          .map((x) => String(x || '').trim())
          .filter((x) => /^[a-z0-9._-]{1,64}$/i.test(x))
          .slice(0, 16)
      : [];
    // A host sends its pending steps as `pending: [{ id, name }]`; older snapshots used `pendingTitles`.
    const rawTitles = Array.isArray(raw.pendingTitles)
      ? raw.pendingTitles
      : [];
    const pendingTitles = rawTitles
      .map((x) => String(x || '').replace(/[\\/]+/g, ' ').trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 16);
    return {
      ok: Boolean((raw.ok || raw.ready) && pendingCount === 0),
      checkedAt: Number(raw.checkedAt || 0),
      totalCount,
      okCount,
      pendingCount,
      pendingIds,
      pendingTitles
    };
  }

  // Whether a PC can be driven from the phone alone, with no VS Code window open (theo-hub pc-setup.js
  // buildPwaReadySummary), carried on each fleet device entry like pcSetup. null = that PC's build does not
  // report it. Counts are recomputed from the checks, never taken from the wire.
  function sanitizeFleetPwaReady(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.checks)) return null;
    const checks = [];
    for (const c of raw.checks) {
      if (!c || typeof c !== 'object') continue;
      const id = String(c.id || '').trim();
      if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || checks.some((x) => x.id === id)) continue;
      checks.push({
        id,
        ok: Boolean(c.ok),
        level: c.level === 'required' ? 'required' : 'info',
        title: String(c.title || id).replace(/\s+/g, ' ').trim().slice(0, 60),
        detail: String(c.detail || '').replace(/\s+/g, ' ').trim().slice(0, 200)
      });
      if (checks.length >= 16) break;
    }
    const required = checks.filter((c) => c.level === 'required');
    if (!required.length) return null;
    const okCount = required.filter((c) => c.ok).length;
    return {
      ready: okCount === required.length,
      okCount,
      totalCount: required.length,
      // The PC's build runs an account sign-in itself and reports its progress (the sign-in sheet needs that).
      signIn: raw.signIn === true,
      checks
    };
  }

  // Unsaved git working folders per PC (theo-hub unsaved-work.js, hourly theo-worktree-guard report), carried on
  // each fleet device entry like pcSetup. null = this PC has no report (older build, or none yet).
  const UNSAVED_WORK_MAX_ITEMS = 50;
  const UNSAVED_WORK_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
  const UNSAVED_WORK_OLD_AFTER_MS = 2 * 3600 * 1000;
  // opts.age (render time only): add the time since the check to each folder's idle hours and re-mark 24 h+, so a
  // report from a PC that has been off for days still shows true idle times. Stored copies keep the PC's values.
  function sanitizeFleetUnsavedWork(raw, now = Date.now(), opts = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const checkedAt = Math.max(0, Math.trunc(Number(raw.checkedAt) || 0));
    if (!checkedAt || now - checkedAt > UNSAVED_WORK_MAX_AGE_MS) return null;
    if (checkedAt - now > 10 * 60 * 1000) return null; // stamped in the future: would never age out
    const ageH = opts.age ? Math.max(0, now - checkedAt) / 3600000 : 0;
    const staleHoursRaw = Number(raw.staleHours);
    const staleHours = Number.isFinite(staleHoursRaw) && staleHoursRaw > 0 ? staleHoursRaw : 24;
    const clip = (v, max) =>
      String(v == null ? '' : v)
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .trim()
        .slice(0, max);
    const items = [];
    for (const it of Array.isArray(raw.items) ? raw.items : []) {
      if (!it || typeof it !== 'object') continue;
      const idle = it.idleHours == null ? NaN : Number(it.idleHours);
      const idleHours = Number.isFinite(idle) ? Math.max(0, idle) + ageH : null;
      items.push({
        repo: clip(it.repo, 40) || '?',
        branch: clip(it.branch, 60) || '-',
        where: clip(it.where, 40),
        why: clip(it.why, 60),
        path: clip(it.path, 180),
        idleHours,
        stale: Boolean(it.stale) || (idleHours != null && idleHours >= staleHours)
      });
      if (items.length >= UNSAVED_WORK_MAX_ITEMS) break;
    }
    const count = (v, fallback) => Math.max(0, Math.min(999, Math.trunc(Number(v ?? fallback) || 0)));
    const unsavedCount = Math.max(items.length, count(raw.unsavedCount, items.length));
    const listedStale = items.filter((i) => i.stale).length;
    let stalledWt = null;
    const rawSt =
      raw.stalledWt && typeof raw.stalledWt === 'object' && !Array.isArray(raw.stalledWt)
        ? raw.stalledWt
        : null;
    if (rawSt) {
      const stTsRaw =
        typeof rawSt.checkedAt === 'number' && Number.isFinite(rawSt.checkedAt)
          ? Math.max(0, Math.trunc(rawSt.checkedAt))
          : rawSt.checkedAt
            ? Math.max(0, Date.parse(String(rawSt.checkedAt)) || 0)
            : 0;
      const stCheckedAt = stTsRaw && stTsRaw - now <= 10 * 60 * 1000 ? stTsRaw : checkedAt;
      const stAgeH = opts.age ? Math.max(0, now - stCheckedAt) / 3600000 : 0;
      const stItems = [];
      for (const sit of Array.isArray(rawSt.items) ? rawSt.items : []) {
        if (!sit || typeof sit !== 'object') continue;
        const ah = sit.ageHours == null ? NaN : Number(sit.ageHours);
        const ageHours = Number.isFinite(ah) ? Math.max(0, ah) + stAgeH : null;
        stItems.push({
          repo: clip(sit.repo, 40) || '?',
          branch: clip(sit.branch, 60) || '-',
          sha: clip(sit.sha, 16),
          ageHours,
          ahead: Math.max(0, Math.min(999, Math.trunc(Number(sit.ahead) || 0))),
          subject: clip(sit.subject, 80)
        });
        if (stItems.length >= UNSAVED_WORK_MAX_ITEMS) break;
      }
      const stCount = Math.max(stItems.length, count(rawSt.stalledCount, stItems.length));
      if (stCount > 0 || stItems.length > 0) {
        const cutRaw = Number(rawSt.cutoffHours ?? rawSt.hours);
        stalledWt = {
          checkedAt: stCheckedAt,
          cutoffHours: Number.isFinite(cutRaw) && cutRaw >= 0 ? cutRaw : 24,
          stalledCount: stCount,
          items: stItems
        };
      }
    }
    return {
      checkedAt,
      staleHours,
      unsavedCount,
      // The PC's own count also covers folders past the 50 sent; aging can only add to it.
      staleCount: Math.min(unsavedCount, Math.max(listedStale, count(raw.staleCount, listedStale))),
      unchecked: count(raw.unchecked, 0),
      items,
      ...(stalledWt ? { stalledWt } : {})
    };
  }

  // Several copies of a PC's list reach the phone (its own fleet entry, host snapshots, other hosts' device lists).
  // The newest report wins; only the PC's own entry (authoritative) may clear it, and an older copy can never refill
  // a list the PC itself cleared.
  const uwAuthClearedAt = new Map();
  function mergeFleetUnsavedWork(devId, prev, incomingRaw, authoritative) {
    if (incomingRaw === undefined) return prev || null;
    const inc = sanitizeFleetUnsavedWork(incomingRaw);
    if (!inc) {
      if (authoritative) {
        uwAuthClearedAt.set(devId, Date.now());
        return null;
      }
      return prev || null;
    }
    if (authoritative) uwAuthClearedAt.delete(devId);
    if (!prev) {
      const clearedAt = uwAuthClearedAt.get(devId) || 0;
      return !authoritative && clearedAt && inc.checkedAt <= clearedAt ? null : inc;
    }
    return inc.checkedAt >= Number(prev.checkedAt || 0) ? inc : prev;
  }

  function sanitizeFleetHostHealth(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const clip = (v, max) =>
      String(v == null ? '' : v)
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .trim()
        .slice(0, max);
    const out = {};
    if (raw.hotSwapHold && typeof raw.hotSwapHold === 'object') {
      const h = raw.hotSwapHold;
      out.hotSwapHold = {
        held: Boolean(h.held),
        stage: clip(h.stage || h.version, 40),
        file: clip(h.file, 80),
        error: clip(h.error || h.reason, 220),
        since: Number(h.since || h.heldAt || h.updatedAt || 0)
      };
    }
    const skipMsg = clip(raw.skipMessage || raw.bridge?.skipMessage || raw.bridge?.patchSkipNotice, 360);
    if (skipMsg) out.skipMessage = skipMsg;
    if (raw.parityDue && typeof raw.parityDue === 'object' && !Array.isArray(raw.parityDue)) {
      const pd = raw.parityDue;
      const dueCount = Math.max(0, Math.floor(Number(pd.dueCount || 0) || 0));
      const headline = clip(pd.headline, 120);
      if (dueCount > 0 && headline) {
        out.parityDue = {
          dueCount,
          overdueCount: Math.max(0, Math.floor(Number(pd.overdueCount || 0) || 0)),
          gapCount: Math.max(0, Math.floor(Number(pd.gapCount || 0) || 0)),
          reviewCount: Math.max(0, Math.floor(Number(pd.reviewCount || 0) || 0)),
          minDays: Number.isFinite(Number(pd.minDays)) ? Math.trunc(Number(pd.minDays)) : 0,
          blocking: Boolean(pd.blocking),
          headline,
          digestLine: clip(pd.digestLine || `Parity: ${headline}`, 160),
          items: Array.isArray(pd.items)
            ? pd.items
                .filter((it) => it && typeof it === 'object' && it.key)
                .slice(0, 6)
                .map((it) => ({
                  key: clip(it.key, 64),
                  // A parity date names its provider as THEO knows it (Codex's gaps included), never as Antigravity.
                  provider: S.knownProvider(it.provider) || S.REFUSED_PROVIDER,
                  kind: it.kind === 'review' ? 'review' : 'gap',
                  date: clip(it.date, 16),
                  days: Math.trunc(Number(it.days || 0) || 0),
                  label: clip(it.label, 160)
                }))
            : []
        };
      }
    }
    if (raw.attachFailed || raw.bridge?.attachFailed) {
      out.attachFailed = true;
      out.bridgeMessage = clip(raw.bridgeMessage || raw.bridge?.message, 280);
    }
    return Object.keys(out).length ? out : null;
  }

  function renderFleetPcSetupPillHtml(d) {
    const ps = d && d.pcSetup ? sanitizeFleetPcSetup(d.pcSetup) : null;
    if (!ps) return '';
    const hostLbl = String(d?.name || d?.id || 'Host').trim();
    if (ps.ok || ps.pendingCount === 0) {
      return ` <span class="fleet-setup-pill is-ready tabular" aria-label="${S.esc(hostLbl)} PC setup ready (${ps.okCount}/${ps.totalCount})">✓ ${ps.okCount}/${ps.totalCount}</span>`;
    }
    return ` <span class="fleet-setup-pill is-pending tabular" aria-label="${S.esc(hostLbl)}: ${ps.pendingCount} PC setup update(s) pending (${ps.okCount}/${ps.totalCount})">! ${ps.okCount}/${ps.totalCount}</span>`;
  }

  function getFleetStalledWtCount(d) {
    const uw = d && d.unsavedWork ? sanitizeFleetUnsavedWork(d.unsavedWork) : null;
    return uw && uw.stalledWt && uw.stalledWt.stalledCount > 0 ? uw.stalledWt.stalledCount : 0;
  }

  function renderFleetStalledWtPillHtml(d) {
    const cnt = getFleetStalledWtCount(d);
    if (!cnt) return '';
    const hostLbl = String(d?.name || d?.id || 'Host').trim();
    return ` <span class="fleet-stalled-pill tabular" aria-label="${S.esc(hostLbl)}: ${cnt} stalled wt/* branch(es)">⎇ ${cnt} wt/*</span>`;
  }

  let quietHostsState = {};
  const pendingQuietHostOverrides = new Map();
  // Quiet Host ends by itself 2 h after it is turned on (theo-hub unsaved-work.js QUIET_HOST_DURATION_MS). The Store
  // entry carries no end of its own: it ends 2 h after its `updatedAt`; a host also reports its exact end
  // (`hostPower.quietExpiresAt`). A passed end reads as off here even while the PC is asleep and has not said so.
  const QUIET_HOST_DURATION_MS = 2 * 60 * 60 * 1000;

  function cleanQuietHostEntry(raw, fallbackAt = 0) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.enabled !== 'boolean') {
      return null;
    }
    const rawTs = Number(raw.updatedAt || fallbackAt || 0);
    const rawEnd = Number(raw.expiresAt || 0);
    return {
      enabled: Boolean(raw.enabled),
      updatedAt: Number.isFinite(rawTs) && rawTs > 0 ? Math.floor(rawTs) : 0,
      expiresAt: raw.enabled && Number.isFinite(rawEnd) && rawEnd > 0 ? Math.floor(rawEnd) : 0,
      updatedBy: String(raw.updatedBy || '').trim().slice(0, 80),
      reason: String(raw.reason || '').trim().slice(0, 80)
    };
  }

  function quietEndFor(stampMs, sentEndMs) {
    const at = Math.max(0, Math.floor(Number(stampMs || 0) || 0));
    const sent = Math.max(0, Math.floor(Number(sentEndMs || 0) || 0));
    const fromStamp = at > 0 ? at + QUIET_HOST_DURATION_MS : 0;
    if (sent > 0 && fromStamp > 0) return Math.min(sent, fromStamp);
    return sent || fromStamp;
  }

  function getEffectiveQuietHostInfo(device) {
    const devId = String(device?.id || '').trim();
    if (!devId) return { quietHost: false, quietUpdatedAt: 0, quietExpiresAt: 0 };
    const now = Date.now();
    const hp = device?.hostPower && typeof device.hostPower === 'object' ? device.hostPower : null;
    const srvEnabled = Boolean(hp?.quietHost);
    const srvTs = Math.max(0, Math.floor(Number(hp?.quietUpdatedAt || 0) || 0));
    const srvEnd = srvEnabled ? quietEndFor(srvTs, hp?.quietExpiresAt) : 0;
    // A host that reports Quiet ON itself but not `quietExpirySupported` runs a build that never ends it: show it on,
    // with no countdown, so a tap sends the off it needs instead of a second on.
    const legacyHost = Boolean(hp && srvEnabled && srvTs > 0 && hp.quietExpirySupported !== true);
    const docEntry = quietHostsState[devId] || null;
    const docTs = docEntry ? Math.max(0, Math.floor(Number(docEntry.updatedAt || 0) || 0)) : 0;
    const useDoc = Boolean(docEntry && docTs >= srvTs);
    let bestEnabled = useDoc ? Boolean(docEntry.enabled) : srvEnabled;
    let bestTs = Math.max(srvTs, docTs);
    let bestEnd = 0;
    if (bestEnabled) {
      // Same stamp on both: the host's own end wins over the one worked out from the stamp.
      bestEnd = useDoc
        ? docTs === srvTs && srvEnabled && Number(hp?.quietExpiresAt || 0) > 0
          ? srvEnd
          : quietEndFor(docTs, docEntry.expiresAt)
        : srvEnd;
    }
    const pend = pendingQuietHostOverrides.get(devId);
    let pendApplied = false;
    if (pend) {
      const expired = now - Number(pend.setAt || 0) >= 15000;
      const superseded = bestTs >= Number(pend.updatedAt || 0) && bestEnabled === Boolean(pend.enabled);
      if (expired || superseded) {
        pendingQuietHostOverrides.delete(devId);
      } else {
        pendApplied = true;
        bestEnabled = Boolean(pend.enabled);
        bestTs = Math.max(bestTs, Number(pend.updatedAt || 0));
        bestEnd = bestEnabled ? Number(pend.expiresAt || 0) || now + QUIET_HOST_DURATION_MS : 0;
      }
    }
    if (legacyHost && bestEnabled && !pendApplied) bestEnd = 0;
    // A stamp from a clock that runs ahead never shows more than the full 2 h left.
    if (bestEnabled && bestEnd > 0) bestEnd = Math.min(bestEnd, now + QUIET_HOST_DURATION_MS);
    if (bestEnabled && bestEnd > 0 && now >= bestEnd) {
      bestEnabled = false;
      bestEnd = 0;
    }
    return { quietHost: Boolean(bestEnabled), quietUpdatedAt: bestTs, quietExpiresAt: bestEnabled ? bestEnd : 0 };
  }

  // hostPower arrives in parts (snapshots, frames, this phone's own taps): an end is kept only with the stamp it came
  // with, so a newer stamp from a host build that sends no end never inherits an older end.
  function mergeHostPowerParts(prev, next) {
    const base = prev && typeof prev === 'object' ? prev : {};
    if (!next || typeof next !== 'object') return { ...base };
    const merged = { ...base, ...next };
    if (
      next.quietExpiresAt === undefined &&
      next.quietUpdatedAt !== undefined &&
      Number(next.quietUpdatedAt || 0) !== Number(base.quietUpdatedAt || 0)
    ) {
      merged.quietExpiresAt = 0;
    }
    return merged;
  }

  function formatQuietHostLeft(ms) {
    const mins = Math.max(0, Math.ceil(Number(ms || 0) / 60000));
    if (mins < 1) return '<1m';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
  }

  // Time left on a device's Quiet Host ('' when off), from the merged `hostPower` getUnifiedFleetDevices builds.
  function quietHostLeftText(device) {
    const hp = device?.hostPower || null;
    if (!hp?.quietHost) return '';
    const end = Number(hp.quietExpiresAt || 0);
    return end > 0 ? formatQuietHostLeft(end - Date.now()) : '';
  }

  function quietPillLabel(device, variant = 'strip') {
    const on = Boolean(device?.hostPower?.quietHost);
    const left = quietHostLeftText(device);
    if (variant === 'modal') return on ? `Quiet ON${left ? ` · ${left}` : ''}` : 'Quiet';
    if (variant === 'sidebar') {
      if (on) return left || 'Quiet';
      if (device?.hostPower?.onBattery) return formatHostPowerBadge(device) || 'Batt';
      return 'Quiet';
    }
    return on && left ? `Quiet ${left}` : 'Quiet';
  }

  function quietSidebarTip(device) {
    const hp = device?.hostPower && typeof device.hostPower === 'object' ? device.hostPower : null;
    if (!hp) return '';
    const on = Boolean(getEffectiveQuietHostInfo(device).quietHost);
    const left = quietHostLeftText(device);
    const onBatt = Boolean(hp.onBattery);
    const pwrLabel = formatHostPowerBadge(device) || (onBatt ? 'Batt' : 'AC');
    return on
      ? `Quiet Host active (${pwrLabel}, 1 browser lane / 1 light suite)${left ? `, ends by itself in ${left}` : ''}. A release already running keeps 1 lane until it finishes. Click to resume normal AC concurrency now.`
      : `${onBatt ? 'On battery power' : 'On AC power'} (${pwrLabel}). Click for 2 h of Quiet Host 1-lane desk mode; it ends by itself.`;
  }

  function quietPillAria(device) {
    const name = String(device?.name || device?.id || 'host');
    if (!device?.hostPower?.quietHost) return `Enable Quiet Host for ${name} for 2 hours`;
    const left = quietHostLeftText(device);
    return `Disable Quiet Host for ${name}${left ? ` (ends by itself in ${left})` : ''}`;
  }

  // Counts every Quiet pill down in place (hidden ones too: the account modal keeps its pills while closed) and turns
  // a pill whose 2 h ran out off where it stands; never a full redraw. True when a pill changed on or off.
  function refreshQuietHostPills() {
    if (typeof document === 'undefined') return false;
    const pills = document.querySelectorAll('[data-quiet-toggle]');
    if (!pills.length) return false;
    const byId = new Map(getUnifiedFleetDevices().filter((d) => d && d.id).map((d) => [d.id, d]));
    let moved = false;
    pills.forEach((btn) => {
      const dev = byId.get(btn.dataset.quietToggle || '');
      if (!dev) return;
      const variant = btn.dataset.quietVariant || 'strip';
      const on = Boolean(dev.hostPower?.quietHost);
      if ((btn.getAttribute('aria-pressed') === 'true') !== on) {
        moved = true;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.classList.toggle('active', on);
      }
      if (variant === 'sidebar') {
        btn.classList.toggle('is-battery', Boolean(dev.hostPower?.onBattery));
        btn.dataset.microTip = quietSidebarTip(dev);
      }
      const label = quietPillLabel(dev, variant);
      const txtEl = variant === 'sidebar' ? btn.querySelector?.('.quiet-pill-text') : null;
      if (txtEl) {
        if (txtEl.textContent !== label) txtEl.textContent = label;
      } else if (btn.textContent !== label) {
        btn.textContent = label;
      }
      btn.setAttribute('aria-label', quietPillAria(dev));
    });
    return moved;
  }

  function formatHostPowerBadge(device) {
    const hp = device?.hostPower && typeof device.hostPower === 'object' ? device.hostPower : null;
    if (!hp) return '';
    const hasPct = hp.batteryPct !== undefined && hp.batteryPct !== null && Number.isFinite(Number(hp.batteryPct));
    const pctStr = hasPct ? ` ${Math.max(0, Math.min(100, Math.round(Number(hp.batteryPct))))}%` : '';
    return hp.onBattery ? `Batt${pctStr}` : `AC${pctStr}`;
  }

  function ingestQuietHostsDoc(rawDoc, _opts = {}) {
    if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) return false;
    let changed = false;
    const applyOne = (devId, rawEntry, hpObj) => {
      const id = String(devId || '').trim();
      const entry = cleanQuietHostEntry(rawEntry);
      if (!id || !entry) return;
      const prev = quietHostsState[id];
      if (!prev || entry.updatedAt >= Number(prev.updatedAt || 0)) {
        // The Store copy of the same stamp carries no end: keep the one a host or this phone already gave.
        if (entry.enabled && !entry.expiresAt && prev && prev.enabled && prev.updatedAt === entry.updatedAt) {
          entry.expiresAt = Number(prev.expiresAt || 0);
        }
        if (
          !prev ||
          prev.enabled !== entry.enabled ||
          prev.updatedAt !== entry.updatedAt ||
          Number(prev.expiresAt || 0) !== entry.expiresAt
        ) {
          quietHostsState = { ...quietHostsState, [id]: entry };
          changed = true;
        }
      }
      const pend = pendingQuietHostOverrides.get(id);
      if (pend && entry.updatedAt >= Number(pend.updatedAt || 0) && entry.enabled === Boolean(pend.enabled)) {
        pendingQuietHostOverrides.delete(id);
      }
      if (hpObj && typeof hpObj === 'object') {
        if (S.appState?.device?.id === id) {
          S.appState.device = { ...S.appState.device, hostPower: mergeHostPowerParts(S.appState.device.hostPower, hpObj) };
          changed = true;
        }
        const curFleet = fleetDevicesMap.get(id);
        if (curFleet) {
          fleetDevicesMap.set(id, { ...curFleet, hostPower: mergeHostPowerParts(curFleet.hostPower, hpObj) });
          changed = true;
        }
      }
    };
    if (rawDoc.type === 'quiet_host_updated' || (rawDoc.deviceId && typeof rawDoc.enabled === 'boolean')) {
      applyOne(rawDoc.deviceId, rawDoc, rawDoc.hostPower || null);
      return changed;
    }
    const hostsMap = rawDoc.hosts && typeof rawDoc.hosts === 'object' && !Array.isArray(rawDoc.hosts) ? rawDoc.hosts : null;
    if (hostsMap) {
      for (const [id, entry] of Object.entries(hostsMap)) {
        applyOne(id, entry, null);
      }
    }
    return changed;
  }

  try {
    const bootCache = S.loadJson?.(S.STORAGE_KEYS?.CACHE, null);
    if (bootCache?.quietHosts && typeof bootCache.quietHosts === 'object') {
      ingestQuietHostsDoc({ hosts: bootCache.quietHosts }, { fromCache: true });
    }
  } catch {}

  async function setQuietHostRemote(deviceId, rawEnabled, opts = {}) {
    refreshCloudConfig();
    const fleetDevs = getUnifiedFleetDevices();
    const preferred =
      String(deviceId || '').trim() ||
      (S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all' ? S.prefs.selectedDeviceFilter : '') ||
      String(fleetDevs.find((d) => d && d.online)?.id || fleetDevs[0]?.id || S.appState?.device?.id || '').trim();
    if (!preferred) {
      S.showToast('No paired desktop host available yet');
      return { ok: false, error: 'no_device' };
    }
    const targetDev = fleetDevs.find((d) => d && d.id === preferred) || { id: preferred, name: preferred };
    const nextEnabled = Boolean(rawEnabled);
    const curTs = Math.max(
      0,
      Number(getEffectiveQuietHostInfo(targetDev).quietUpdatedAt || 0),
      Number(quietHostsState[preferred]?.updatedAt || 0)
    );
    const now =
      opts.fromOutbox && Number(opts.createdAt || 0) > 0
        ? Math.floor(Number(opts.createdAt))
        : Math.max(Date.now(), curTs + 1);
    // The 2 h run from the tap on this phone's clock (`now` may sit ahead of it to beat a skewed peer stamp).
    const expiresAt = nextEnabled
      ? opts.fromOutbox && Number(opts.expiresAt || 0) > 0
        ? Math.floor(Number(opts.expiresAt))
        : opts.fromOutbox && Number(opts.createdAt || 0) > 0
          ? Math.floor(Number(opts.createdAt)) + QUIET_HOST_DURATION_MS
          : Date.now() + QUIET_HOST_DURATION_MS
      : 0;

    if (!opts.fromOutbox) {
      S.outbox = (Array.isArray(S.outbox) ? S.outbox : []).filter(
        (c) => !(c && c.type === 'setQuietHost' && c.targetDeviceId === preferred)
      );
      S.saveJson(S.STORAGE_KEYS.OUTBOX, S.outbox);
      renderOutboxBadge();
      pendingQuietHostOverrides.set(preferred, { enabled: nextEnabled, updatedAt: now, expiresAt, setAt: Date.now() });
      quietHostsState = {
        ...quietHostsState,
        [preferred]: { enabled: nextEnabled, updatedAt: now, expiresAt, updatedBy: 'THEO Remote', reason: 'desk' }
      };
      if (S.appState?.device?.id === preferred) {
        S.appState.device = {
          ...S.appState.device,
          hostPower: {
            ...(S.appState.device.hostPower || { onBattery: false, acOnline: true, batteryPct: null, charging: false }),
            quietHost: nextEnabled,
            quietUpdatedAt: now,
            quietExpiresAt: expiresAt
          }
        };
      }
      const curFleet = fleetDevicesMap.get(preferred);
      if (curFleet) {
        fleetDevicesMap.set(preferred, {
          ...curFleet,
          hostPower: {
            ...(curFleet.hostPower || { onBattery: false, acOnline: true, batteryPct: null, charging: false }),
            quietHost: nextEnabled,
            quietUpdatedAt: now,
            quietExpiresAt: expiresAt
          }
        });
      }
      persistCache();
      S.renderAll();
      // renderAll does not redraw the account modal: bring its pills (and any other) up to date at once.
      refreshQuietHostPills();
      S.haptic(18);
      if (!opts.silent) {
        const hostName = String(targetDev.name || preferred);
        S.showToast(`${hostName}: Quiet Host ${nextEnabled ? 'ON for 2h (1 browser lane, ends by itself)' : 'OFF (AC normal)'}`);
      }
    }

    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) {
      return { ok: true, mode: 'headless', deviceId: preferred, enabled: nextEnabled, updatedAt: now };
    }

    let storePatched = false;
    let hostReached = false;
    if (cloudCfg.url && cloudCfg.key) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      try {
        const res = await fetch(cloudCfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({
            key: cloudCfg.key,
            op: 'patch',
            ackOnly: true,
            patch: {
              quiet_hosts: {
                hosts: {
                  [preferred]: {
                    enabled: nextEnabled,
                    updatedAt: now,
                    updatedBy: 'THEO Remote',
                    reason: 'desk'
                  }
                }
              }
            }
          }),
          signal: ctrl.signal
        });
        if (res.ok) {
          const ack = await res.json().catch(() => ({}));
          if (ack && ack.ok !== false) {
            storePatched = true;
            if (ack.quiet_hosts || ack.docs?.quiet_hosts) {
              ingestQuietHostsDoc(ack.quiet_hosts || ack.docs.quiet_hosts, { fromStoreAck: true });
            }
          }
        } else if (res.status === 401) {
          await maybeHandleEdgeHttpAuthError(res);
        }
      } catch {} finally {
        clearTimeout(timer);
      }
    }

    const wsFrame = {
      type: 'quiet_host_updated',
      deviceId: preferred,
      enabled: nextEnabled,
      alreadyStored: storePatched,
      updatedAt: now,
      expiresAt,
      updatedBy: 'THEO Remote',
      reason: 'desk'
    };
    if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
      try {
        edgeWs.send(JSON.stringify(wsFrame));
        hostReached = true;
      } catch {}
    }

    const rpcRes = await dispatchRemoteCommand({
      type: 'setQuietHost',
      targetDeviceId: preferred,
      enabled: nextEnabled,
      updatedAt: now,
      expiresAt,
      alreadyStored: storePatched,
      updatedBy: 'THEO Remote',
      reason: 'desk',
      liveOnly: true
    }).catch(() => null);
    if (rpcRes && rpcRes.ok && rpcRes.mode !== 'queued' && rpcRes.mode !== 'no_live_link' && rpcRes.mode !== 'quarantined') {
      hostReached = true;
      if (rpcRes.hostPower && S.appState?.device?.id === preferred) {
        S.appState.device = { ...S.appState.device, hostPower: rpcRes.hostPower };
      }
    }

    if (!storePatched && !hostReached) {
      S.outbox = [
        ...(Array.isArray(S.outbox) ? S.outbox : []).filter(
          (c) => !(c && c.type === 'setQuietHost' && c.targetDeviceId === preferred)
        ),
        {
          id: `cmd-quiet-${preferred}`,
          type: 'setQuietHost',
          targetDeviceId: preferred,
          enabled: nextEnabled,
          createdAt: now,
          updatedAt: now,
          expiresAt,
          status: 'pending'
        }
      ];
      S.saveJson(S.STORAGE_KEYS.OUTBOX, S.outbox);
      renderOutboxBadge();
      persistCache();
      return { ok: true, mode: 'queued', deviceId: preferred, enabled: nextEnabled };
    }
    persistCache();
    S.renderAll();
    return { ok: true, mode: storePatched ? 'store' : 'ws', deviceId: preferred, enabled: nextEnabled, updatedAt: now };
  }

  async function toggleQuietHostButton(btn) {
    const qDevId = btn?.dataset?.quietToggle || '';
    const fleetDev = getUnifiedFleetDevices().find((d) => d && d.id === qDevId) || { id: qDevId };
    const curOn = Boolean(getEffectiveQuietHostInfo(fleetDev).quietHost);
    // A pill still drawn ON after its 2 h ran out (it counts down every 20 s): the tap meant off, and off it already
    // is. Redraw the pills; never send an on.
    if (!curOn && btn?.getAttribute?.('aria-pressed') === 'true') {
      refreshQuietHostPills();
      return { ok: true, mode: 'already_off', deviceId: qDevId, enabled: false };
    }
    return setQuietHostRemote(qDevId, !curOn);
  }

  async function toggleQuietHostFromPalette() {
    const fleet = getUnifiedFleetDevices();
    const picked =
      (S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? fleet.find((d) => d && d.id === S.prefs.selectedDeviceFilter)
        : null) ||
      fleet.find((d) => d && d.online) ||
      fleet[0] ||
      null;
    const curOn = Boolean(picked && getEffectiveQuietHostInfo(picked).quietHost);
    return setQuietHostRemote(picked?.id || '', !curOn);
  }

  // opts.authoritative: the list holds each PC's own entry (store device_states, or a host's own device), so a
  // null unsaved-work list there means "no report" rather than "not mentioned".
  function updateFleetDevices(list, opts = {}) {
    if (!Array.isArray(list)) return;
    for (const d of list) {
      if (!d || !d.id) continue;
      const prev = fleetDevicesMap.get(d.id) || {};
      const nextPcSetup =
        d.pcSetup !== undefined
          ? sanitizeFleetPcSetup(d.pcSetup)
          : prev.pcSetup || null;
      // Like pcSetup: a list that does not mention it (edge presence frames) keeps the last copy.
      const nextUnsavedWork = mergeFleetUnsavedWork(
        d.id,
        prev.unsavedWork || null,
        d.unsavedWork,
        Boolean(opts.authoritative)
      );
      // A list that does not carry it (edge presence frames, another host's copy) keeps the last report.
      const nextPwaReady =
        (d.pwaReady !== undefined ? sanitizeFleetPwaReady(d.pwaReady) : null) || prev.pwaReady || null;
      const nextHostHealth =
        d.hostHealth !== undefined
          ? sanitizeFleetHostHealth(d.hostHealth)
          : prev.hostHealth || null;
      const nextHostPower =
        d.hostPower && typeof d.hostPower === 'object'
          ? mergeHostPowerParts(prev.hostPower, d.hostPower)
          : prev.hostPower || null;
      fleetDevicesMap.set(d.id, {
        ...prev,
        ...d,
        id: d.id,
        name: d.name || prev.name || d.hostname || d.id,
        online: d.online !== undefined ? Boolean(d.online) : Boolean(prev.online),
        lastSeen: Number(d.lastSeen || d.updatedAt || prev.lastSeen || Date.now()),
        sessionCount: Number(
          d.sessionCount !== undefined ? d.sessionCount : prev.sessionCount || 0
        ),
        pcSetup: nextPcSetup,
        pwaReady: nextPwaReady,
        unsavedWork: nextUnsavedWork,
        hostHealth: nextHostHealth,
        ...(nextHostPower ? { hostPower: nextHostPower } : {})
      });
    }
  }

  function getUnifiedFleetDevices() {
    if (Array.isArray(S.appState?.devices)) {
      updateFleetDevices(S.appState.devices);
    }
    const stateDev = S.appState?.device || S.appState?.connection?.device;
    if (stateDev && stateDev.id) {
      const prevStateDev = fleetDevicesMap.get(stateDev.id);
      const stateDevOnline =
        connMode === 'local' || connMode === 'edge'
          ? true
          : stateDev.online !== undefined
            ? Boolean(stateDev.online)
            : Boolean(prevStateDev?.online);
      updateFleetDevices([
        {
          ...stateDev,
          online: stateDevOnline,
          sessionCount: (S.appState?.rows || []).filter(
            (r) => !r.archived && (!r.deviceId || r.deviceId === stateDev.id)
          ).length
        }
      ]);
    }
    const all = Array.from(fleetDevicesMap.values()).map((d) => {
      if (!d || !d.id) return d;
      const qInfo = S.getEffectiveQuietHostInfo ? S.getEffectiveQuietHostInfo(d) : null;
      if (!d.hostPower && !qInfo?.quietUpdatedAt && !qInfo?.quietHost) return d;
      return {
        ...d,
        hostPower: {
          onBattery: false,
          acOnline: true,
          batteryPct: null,
          charging: false,
          ...(d.hostPower || {}),
          ...(qInfo
            ? { quietHost: qInfo.quietHost, quietUpdatedAt: qInfo.quietUpdatedAt, quietExpiresAt: qInfo.quietExpiresAt }
            : {})
        }
      };
    });
    return S.rankByFreq(
      all,
      'devices',
      (d) => d.id,
      (d) => (d.local ? 500 : d.online ? 300 : 100) + Math.min(99, Number(d.sessionCount || 0))
    );
  }

  // A list field that names its PC on every item, as a whole copy does.
  function listFieldForDevice(key, value, devId, devName) {
    if ((key !== 'approvals' && key !== 'workspaces') || !Array.isArray(value)) return value;
    // The approval door: a request of a provider this app does not run is left out with its session's row, so no
    // card is drawn for it and no answer can be sent for it as an Antigravity one.
    // Requests pass their own door (what Codex asks before it acts, since Codex Phase 5).
    const kept = key === 'approvals' ? value.filter((item) => S.keepsProviderRecord(item, 'headless_approvals')) : value;
    return kept.map((item) => ({
      ...item,
      deviceId: item.deviceId || devId,
      deviceName: item.deviceName || devName
    }));
  }

  // One copy of a PC's list comes in (see "The newest copy per PC and per session" at the top of this file).
  // opts.stored: 'store' for a copy read from the THEO Store (opts.storedAt: the store's stamp on its entry, used
  // when the list carries no time; opts.shared: the store's shared list, not the PC's own entry), 'relay' for the relay's saved copy, 'boot' for the state this page saved before
  // it was closed (every PC's sessions in one list: shown until a PC's first copy comes, which is then used whole, as
  // if nothing were held); without it the copy is a live list. Returns the PC's id.
  function storeHostSnapshotEntry(snap, hintDeviceId = '', opts = {}) {
    if (!snap || typeof snap !== 'object') return '';
    const devObj = snap.device || snap.connection?.device || {};
    const devId = String(hintDeviceId || devObj.id || 'primary-host').trim();
    const devName = String(
      devObj.name || snap.connection?.hostname || fleetDevicesMap.get(devId)?.name || devId
    ).trim();
    const kind =
      opts && opts.stored === 'relay' ? 'relay' : opts && opts.stored === 'boot' ? 'boot' : opts && opts.stored ? 'store' : 'live';
    const nowMs = Date.now();
    const copyAt = hostCopyTimeMs(snap.generatedAt) || (kind === 'store' ? hostCopyTimeMs(opts.storedAt) : 0);
    const heldEntry = hostSnapshotsByDevice.get(devId) || null;
    const heldMarks = hostCopyMarksByDevice.get(devId) || null;
    // The state saved at the last close has no marks: no copy of this PC's list has come yet.
    const held = heldMarks ? heldEntry : null;
    const prev = heldMarks || {
      liveRows: null,
      liveAt: 0,
      liveKeys: null,
      liveSeenAt: 0,
      storedRows: null,
      storedAt: 0
    };
    const marks = { ...prev };

    const prevRcById = new Map();
    for (const srcRows of [heldEntry?.rows, prev.storedRows, prev.liveRows]) {
      for (const pr of Array.isArray(srcRows) ? srcRows : []) {
        if (!pr?.id || pr.releaseContinuity == null) continue;
        prevRcById.set(pr.id, pickWinningReleaseContinuity(prevRcById.get(pr.id), pr.releaseContinuity));
      }
    }
    const liveClockSetBack = copyAt > 0 && Number(prev.liveAt || 0) > copyAt + LIVE_COPY_HOLD_MS;
    const isOutOfOrderLive =
      kind === 'live' && !liveClockSetBack && copyAt > 0 && Number(prev.liveAt || 0) > 0 && copyAt < Number(prev.liveAt || 0);
    const isAuthoritativeLive = kind === 'live' && !isOutOfOrderLive;

    // The row door: a session of a provider this app does not run (a PC on a newer build may list one) is left out
    // here, so nothing after it can draw or send to it as an Antigravity session. Codex rows pass since Codex Phase 4
    // (listed and opened read-only).
    const normalizedRows = (Array.isArray(snap.rows) ? snap.rows : [])
      .filter((r) => r && r.id && S.keepsProviderRecord(r, 'programmatic_direct_listed'))
      .map((r) => {
        const owner = inferFrontendRowDeviceId(r, devId, devName);
        const ownerId = owner.id || devId;
        const winRc = pickWinningReleaseContinuity(prevRcById.get(r.id), r.releaseContinuity, {
          allowExplicitClear: isAuthoritativeLive && ownerId === devId,
          allowOmittedClear: isAuthoritativeLive && ownerId === devId,
          isOutOfOrderSnap: !isAuthoritativeLive
        });
        return applyRowReleaseContinuity(
          {
            ...r,
            deviceId: ownerId,
            deviceName: owner.name || devName
          },
          winRc
        );
      });

    // How much of this copy's fields is used:
    //   'all'     every field: the copy is the newest word on this PC
    //   'beside'  the fields the top-of-list copy held does not carry
    //   'fill'    only a field the list held does not have at all
    let use = 'all';
    if (kind === 'boot') {
      // Shown as saved; nothing is marked, so the first copy of this PC's list is used whole.
    } else if (kind === 'live') {
      marks.liveRows = normalizedRows;
      marks.liveAt = isOutOfOrderLive ? Number(prev.liveAt || 0) : copyAt;
      marks.liveKeys = new Set(Object.keys(snap));
      marks.liveSeenAt = nowMs;
    } else if (kind === 'relay') {
      // The relay's saved copy is a PC's own earlier live list: the top-of-list copy when none is held or it is
      // the later one, and the newest word on the fields only against an older store copy. It is not a live list
      // itself: it starts no two minutes, and leaves running the ones a live list started.
      if (!held || !prev.liveRows || (copyAt > 0 && copyAt > Number(prev.liveAt || 0))) {
        marks.liveRows = normalizedRows;
        marks.liveAt = copyAt;
        marks.liveKeys = new Set(Object.keys(snap));
        marks.liveSeenAt = isWithinLiveCopyHold(prev.liveSeenAt, nowMs) ? prev.liveSeenAt : 0;
        use = !held || !prev.storedRows || (copyAt > 0 && copyAt > Number(prev.storedAt || 0)) ? 'all' : 'fill';
      } else {
        use = 'fill';
      }
    } else {
      // A store copy is used when it is the newest one so far (the same one read again counts: its rows are joined
      // afresh). One that carries no time follows only another such copy. A PC's own entry only moves forward, and
      // a copy of it dated more than two minutes before the newest one used means the PC's clock was set back
      // since: it is the newest. The store's shared list (opts.shared) is another matter: a PC that stopped
      // writing it leaves an old one there.
      const clockSetBack = !opts.shared && copyAt > 0 && Number(prev.storedAt || 0) > copyAt + LIVE_COPY_HOLD_MS;
      const newestStoreCopy =
        !held ||
        clockSetBack ||
        (copyAt > 0
          ? copyAt >= Number(prev.storedAt || 0)
          : !prev.liveRows && !(Number(prev.storedAt || 0) > 0));
      if (newestStoreCopy) {
        marks.storedRows = normalizedRows;
        marks.storedAt = copyAt;
        if (!prev.liveRows) use = 'all';
        else use = copyAt > Number(prev.liveAt || 0) && !isWithinLiveCopyHold(prev.liveSeenAt, nowMs) ? 'all' : 'beside';
      } else {
        use = 'fill';
      }
    }

    const copyUsedForRows = marks.liveRows !== prev.liveRows || marks.storedRows !== prev.storedRows;
    const rows =
      kind === 'boot' ? normalizedRows : copyUsedForRows || !held ? joinHostListRows(marks, nowMs) : held.rows || [];

    // The fleet list a copy carries (the store's shared list has every PC; an Edge list has none): taken from every
    // copy but one that only fills.
    if (use !== 'fill' && Array.isArray(snap.devices)) {
      updateFleetDevices(snap.devices);
    }

    if (devId && devId !== 'primary-host' && (use === 'all' || copyUsedForRows)) {
      const sessionCount = rows.filter((r) => !r.archived && r.deviceId === devId).length;
      if (use === 'all') {
        updateFleetDevices([
          {
            ...devObj,
            id: devId,
            name: devName,
            hostname: snap.connection?.hostname || devObj.hostname || '',
            sessionCount,
            lastSeen: Number(snap.generatedAt || Date.now()),
            ...(devObj.pcSetup || snap.pcSetup ? { pcSetup: devObj.pcSetup || snap.pcSetup } : {})
          }
        ], { authoritative: true });
      } else {
        updateFleetDevices([{ id: devId, sessionCount }]);
      }
    }

    // A host's fleet-wide view of the release pills (noteFleetReleaseMarkView) is a fact of its own: a live link may
    // carry only this PC's own sessions, and the store's shared list is then the one place the pills it decided for
    // other PCs' sessions come from. A stored copy's view is kept when it is not older than the view already kept.
    if (kind === 'live' || kind === 'boot') {
      noteFleetReleaseMarkView(devId, snap, normalizedRows);
    } else {
      const viewAt = hostCopyTimeMs(snap.generatedAt);
      const heldView = fleetReleaseMarkViews.get(devId);
      if (!held || (viewAt > 0 && (!heldView || viewAt >= Number(heldView.at || 0)))) {
        noteFleetReleaseMarkView(devId, snap, normalizedRows);
      }
    }

    if (use === 'all') {
      const prevSnap = heldEntry || {};
      hostSnapshotsByDevice.set(devId, {
        ...prevSnap,
        ...snap,
        device: { ...devObj, id: devId, name: devName },
        rows,
        approvals: Array.isArray(snap.approvals)
          ? listFieldForDevice('approvals', snap.approvals, devId, devName)
          : prevSnap.approvals || [],
        workspaces: Array.isArray(snap.workspaces)
          ? listFieldForDevice('workspaces', snap.workspaces, devId, devName)
          : prevSnap.workspaces || [],
        groups: Array.isArray(snap.groups) ? snap.groups : prevSnap.groups || [],
        groupOrder: Array.isArray(snap.groupOrder) ? snap.groupOrder : prevSnap.groupOrder || [],
        groupOrderUpdatedAt: Number(snap.groupOrderUpdatedAt ?? prevSnap.groupOrderUpdatedAt ?? 0) || 0,
        providers: snap.providers || prevSnap.providers || null,
        accountOrder: Array.isArray(snap.accountOrder) ? snap.accountOrder : prevSnap.accountOrder || [],
        summary: snap.summary || prevSnap.summary || null,
        summaryByProvider: snap.summaryByProvider || prevSnap.summaryByProvider || null,
        topSessions: Array.isArray(snap.topSessions) ? snap.topSessions : prevSnap.topSessions || [],
        generatedAt: Number(snap.generatedAt || Date.now())
      });
    } else {
      // The fields the top-of-list copy carried before this copy came are that copy's to say, an empty value
      // included. Of the others, the newest store copy says what they are, an empty value included (a sign-in that
      // ended, a top-up that finished); any other copy only fills a field no copy has said anything about.
      let next = null;
      for (const [k, v] of Object.entries(snap)) {
        if (k === 'rows' || k === 'device' || k === 'generatedAt' || v === undefined) continue;
        if (prev.liveKeys && prev.liveKeys.has(k)) continue;
        if (use === 'beside') {
          const heldEmpty = held[k] === undefined || held[k] === null;
          if (v === null ? heldEmpty : held[k] === v) continue;
          next = next || { ...held };
          next[k] = v === null ? null : listFieldForDevice(k, v, devId, devName);
        } else if (v !== null && held[k] === undefined) {
          next = next || { ...held };
          next[k] = listFieldForDevice(k, v, devId, devName);
        }
      }
      if (copyUsedForRows) {
        next = next || { ...held };
        next.rows = rows;
      }
      if (next) hostSnapshotsByDevice.set(devId, next);
    }
    const stored = hostSnapshotsByDevice.get(devId);
    if (stored?.pwaAudit && stored.pwaAudit === snap.pwaAudit && snap.pwaAudit.deviceId === devId) {
      const confirmedAt = hostCopyTimeMs(snap.pwaAudit.confirmedAt) || copyAt || (kind === 'live' ? nowMs : 0);
      stored.pwaAudit = { ...snap.pwaAudit, confirmedAt };
    }
    if (kind === 'boot') hostCopyMarksByDevice.delete(devId);
    else hostCopyMarksByDevice.set(devId, marks);

    if (hostSnapshotsByDevice.get(devId)?.providers) {
      hasProvidersHydrated = true;
    }
    return devId;
  }

  // v119: what holds the release line on one PC, gathered over every host that is online now. `entries` =
  // [deviceId, snapshot] pairs. Main failing a check: the newest record still inside its 30 minutes. Checks set aside:
  // each gate once, while its time has not run out. A host that is offline keeps its last snapshot here, and what it
  // said then is not shown as current. Returns { mainRed: object | null, gatesAside: [] } (at most 9 gates).
  function pickFleetReleaseHolds(entries, isOnline, nowMs) {
    let mainRed = null;
    const aside = new Map();
    for (const [devId, snap] of Array.isArray(entries) ? entries : []) {
      const rq = snap && typeof snap === 'object' ? snap.releaseQueue : null;
      if (!rq || typeof rq !== 'object' || !isOnline(devId)) continue;
      const mr = rq.mainRed;
      if (mr && typeof mr === 'object' && Number(mr.until) > nowMs && (!mainRed || Number(mr.at) > Number(mainRed.at))) {
        mainRed = mr;
      }
      for (const g of Array.isArray(rq.gatesAside) ? rq.gatesAside : []) {
        if (g && g.gate && Number(g.until) > nowMs && !aside.has(g.gate)) aside.set(g.gate, g);
      }
    }
    return { mainRed, gatesAside: Array.from(aside.values()).slice(0, 9) };
  }

  const progressPhases = new Set([
    'RECEIVED', 'WAITING', 'TESTING', 'READY', 'REBUILDING', 'PUBLISHING', 'RECONCILING', 'INTERVENTION', 'VERIFIED'
  ]);
  const progressNumber = (n) => Number.isSafeInteger(n) && n >= 0;
  const progressId = (s) => typeof s === 'string' && /^[A-Za-z0-9._-]{1,120}$/.test(s);

  // Boot cache and live peers both pass through this reader. Keep only the room's public display fields.
  function readReleaseProgress(q) {
    if (q?.reservationV !== 1 || !progressNumber(q.progressRev) || !Array.isArray(q.progress) || q.progress.length > 200) return null;
    const latest = new Map();
    for (const e of q.progress) {
      if (!progressId(e?.submissionId) || !progressPhases.has(e.phase) ||
          !progressNumber(e.revision) || !e.revision || e.revision > q.progressRev ||
          !progressNumber(e.submittedAt) || !progressNumber(e.updatedAt) || e.updatedAt < e.submittedAt ||
          e.updatedAt > Date.now() + 60000 || latest.get(e.submissionId)?.revision >= e.revision) continue;
      const { submissionId, revision, phase, submittedAt, updatedAt } = e;
      const row = { submissionId, revision, phase, submittedAt, updatedAt };
      if (Array.isArray(e.entryIds)) row.entryIds = e.entryIds.slice(0, 20).filter(progressId);
      if (typeof e.shadow === 'boolean') row.shadow = e.shadow;
      if (typeof e.candidateVersion === 'string' && e.candidateVersion.length <= 24 && /^\d+(?:\.\d+)+$/.test(e.candidateVersion)) {
        row.candidateVersion = e.candidateVersion;
      }
      for (const key of ['stage', 'activeCheck', 'reason']) {
        const s = e[key];
        if (typeof s === 'string' && s.length <= (key === 'reason' ? 240 : 120) && /^[A-Za-z0-9 .,:_()+-]+$/.test(s) &&
            !/\.\.|--|[A-Za-z0-9_-]{32,}|(?:error|exception):|\b(?:authorization|bearer|password|secret|token|traceback|git|python3?|node|powershell|cmd|curl|npm)\b/i.test(s)) {
          row[key] = s.trim();
        }
      }
      if (progressNumber(e.total)) row.total = e.total;
      if (progressNumber(e.passed) && (row.total === undefined || e.passed <= row.total)) row.passed = e.passed;
      if (progressNumber(e.testStartedAt) && e.testStartedAt >= submittedAt && e.testStartedAt <= updatedAt) {
        row.testStartedAt = e.testStartedAt;
      }
      if (progressNumber(e.testElapsedMs) && e.testElapsedMs <= updatedAt - submittedAt) row.testElapsedMs = e.testElapsedMs;
      if ((phase === 'INTERVENTION' || phase === 'VERIFIED') && progressId(e.outcomeId)) row.outcomeId = e.outcomeId;
      latest.set(submissionId, row);
    }
    if (q.progress.length && !latest.size) return null;
    const progress = [...latest.values()].sort((a, b) => b.revision - a.revision).slice(0, 24);
    return { reservationV: 1, progressRev: q.progressRev, progress };
  }

  // A single room publishes complete snapshots. Remember the newest across a reconnect, even when
  // the same PC replaces its entire host snapshot. Never union expired receipts back into a newer list.
  let lastReleaseProgress = null;
  function pickFleetReleaseProgress(entries) {
    let best = null;
    for (const [id, snap] of entries) {
      if (fleetDevicesMap.get(id)?.online === false) continue;
      const q = snap?.releaseQueue;
      const view = readReleaseProgress(q);
      if (!view || (best && (view.progressRev < best.progressRev ||
          (view.progressRev === best.progressRev && !best.progressOffline)))) continue;
      best = { ...view, progressOffline: Boolean(q.offline) };
    }
    lastReleaseProgress ??= readReleaseProgress(S.appState?.releaseQueue);
    if (lastReleaseProgress && (!best || lastReleaseProgress.progressRev > best.progressRev)) {
      return { ...lastReleaseProgress, progressOffline: Boolean(best?.progressOffline), progressDelayed: true };
    }
    if (best && best.progressRev === lastReleaseProgress?.progressRev) {
      return { ...lastReleaseProgress, progressOffline: best.progressOffline };
    }
    if (best) {
      const held = new Map(lastReleaseProgress?.progress.map((e) => [e.submissionId, e]));
      best.progress = best.progress.map((e) => {
        const prior = held.get(e.submissionId);
        return prior && prior.revision >= e.revision ? prior : e;
      }).sort((a, b) => b.revision - a.revision);
      lastReleaseProgress = best;
    }
    return best;
  }

  function pickFleetReleaseStopwatch(entries, isOnline) {
    const rankOf = (sw) => {
      if (!sw || typeof sw !== 'object') return -1;
      if (sw.slowAlert) return 3;
      if (sw.statusKind === 'waiting_quiet') return 2;
      if (sw.statusKind === 'canary_ok_owed') return 1;
      return sw.statusLine ? 1 : -1;
    };
    let best = null;
    let bestRank = -1;
    for (const [devId, snap] of Array.isArray(entries) ? entries : []) {
      if (!isOnline(devId)) continue;
      const sw = snap?.releaseQueue?.stopwatch;
      const rank = rankOf(sw);
      if (rank < 0) continue;
      if (
        rank > bestRank ||
        (rank === bestRank && Number(sw.checkedAt || 0) > Number(best?.checkedAt || 0))
      ) {
        best = sw;
        bestRank = rank;
      }
    }
    return best;
  }

  // Release Lanes Phase 5 progress (owner 2026-12-10): each PC sends its own `tiers`, isabi's tier_shadow_report.py run
  // on its own shadow log (theo-hub unsaved-work.js refreshReleaseTiers). Shown: an online PC first (its live words
  // and drill follow its checkout now; an offline PC's are as of its last word), then the most evidence (full runs
  // that shipped), the most batches, the newest log, and the PC id, so the pick never flips between polls. Every
  // other PC's copy rides along as `others` (red-team 2026-12-10: a preflight logs its miss on the PC its session ran
  // on, so a miss there must still hold a tier back and a drill run there must still show; views.js
  // buildReleaseTiersView). `isOnline(devId)` defaults to online. Returns { tiers, devId, others: [{ devId, tiers }] }
  // or null.
  function pickFleetReleaseTiers(entries, isOnline = () => true) {
    const copies = [];
    for (const [devId, snap] of Array.isArray(entries) ? entries : []) {
      const t = snap?.releaseQueue?.tiers;
      if (!t || typeof t !== 'object' || Number(t.v) !== 1 || !Array.isArray(t.tiers) || !t.tiers.length) continue;
      copies.push({ devId: String(devId || ''), tiers: t, online: isOnline(devId) !== false });
    }
    if (!copies.length) return null;
    const rankOf = (c) => [c.online ? 1 : 0, Number(c.tiers.evidence) || 0, Number(c.tiers.batches) || 0, Number(c.tiers.asOf) || 0];
    copies.sort((x, y) => {
      const a = rankOf(x);
      const b = rankOf(y);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
      return x.devId < y.devId ? -1 : x.devId > y.devId ? 1 : 0;
    });
    const [best, ...rest] = copies;
    return { tiers: best.tiers, devId: best.devId, others: rest.map((c) => ({ devId: c.devId, tiers: c.tiers })) };
  }

  // Release pills are decided by the hosts (owner 2026-12-08, theo-hub compat/release-marks.cjs): each row a host
  // sends carries its `releaseMark`, and the merged row's own copy may come from any host. A PC knows the auto-wake
  // state of its own sessions only, so a row shows the pill decided by the PC the session lives on while that PC is
  // online and reaches the release room; otherwise that of the host whose release line is shown (`bestDevId`), then
  // of any other online host that decides pills, reaches the room and lists the row; failing all of those, the
  // owner's, the shown line's host's, then any deciding host's that lists the row; otherwise none (an offline host's
  // last snapshot is not current). A host decides pills when its last word says `rowReleaseMarks` (older code says
  // nothing); whether it reaches the room is `releaseRoomReached` (compact snapshots carry no line), else its line's
  // `offline`. `entries` = [deviceId, snapshot] pairs. Returns (row) -> row with the chosen `releaseMark`, or without.
  // Whether a host's word says its line is current: `releaseRoomReached`, else the line's own `offline` flag.
  function releaseMarkHostReachesRoom(snap) {
    if (typeof snap?.releaseRoomReached === 'boolean') return snap.releaseRoomReached;
    const rq = snap?.releaseQueue;
    return Boolean(rq && typeof rq === 'object' && !rq.offline);
  }

  function releaseMarksOfRows(rows) {
    const marks = new Map();
    for (const r of Array.isArray(rows) ? rows : []) {
      if (r && r.id) marks.set(String(r.id), r.releaseMark && typeof r.releaseMark === 'object' ? r.releaseMark : null);
    }
    return marks;
  }

  // A host's fleet-wide view of the pills (red-team 2026-12-08): a full state (the coordinator's cloud
  // `state.snapshot`, a PC's full WS state) lists other PCs' sessions with the pills this host decided for them, but
  // the compact snapshot of the same host that follows (cloud device_states, Edge host_state) lists its own sessions
  // only and replaces those rows. The view is kept aside, so a sleeping PC or one on older code keeps its sessions'
  // pills; a word that this host no longer decides pills drops it. fleetReleaseMarkViews: deviceId -> { marks,
  // reachesRoom }.
  function noteFleetReleaseMarkView(devId, snap, rows) {
    if (!devId || !snap || typeof snap !== 'object' || !Object.prototype.hasOwnProperty.call(snap, 'rowReleaseMarks')) return;
    if (!(Number(snap.rowReleaseMarks) >= 1)) {
      fleetReleaseMarkViews.delete(devId);
      return;
    }
    if (!(Array.isArray(rows) ? rows : []).some((r) => r && r.deviceId && r.deviceId !== devId)) return;
    fleetReleaseMarkViews.set(devId, {
      marks: releaseMarksOfRows(rows),
      reachesRoom: releaseMarkHostReachesRoom(snap),
      at: Number(snap.generatedAt ? new Date(snap.generatedAt).getTime() : 0) || Date.now()
    });
  }

  function pickFleetReleaseMarkSource(entries, isOnline, bestDevId, fleetViews = null) {
    const byDev = new Map();
    for (const [devId, snap] of Array.isArray(entries) ? entries : []) {
      if (!devId || !snap || typeof snap !== 'object' || !(Number(snap.rowReleaseMarks) >= 1) || !isOnline(devId)) continue;
      byDev.set(String(devId), { marks: releaseMarksOfRows(snap.rows), reachesRoom: releaseMarkHostReachesRoom(snap) });
    }
    const best = bestDevId ? byDev.get(String(bestDevId)) || null : null;
    const hosts = Array.from(byDev.values());
    // Kept fleet views of hosts online now: the shown line's host first, then newest first; none far older than the
    // newest.
    const online = [];
    for (const [devId, view] of fleetViews instanceof Map ? fleetViews : []) {
      if (!devId || !view || !(view.marks instanceof Map) || !isOnline(devId)) continue;
      online.push({ devId: String(devId), view, at: Number(view.at) || 0 });
    }
    const newestAt = online.reduce((m, v) => Math.max(m, v.at), 0);
    const views = online
      .filter((v) => newestAt - v.at <= FLEET_RELEASE_MARK_VIEW_STALE_MS)
      .sort((a, b) => Number(b.devId === String(bestDevId || '')) - Number(a.devId === String(bestDevId || '')) || b.at - a.at)
      .map((v) => v.view);
    return (row) => {
      if (!row || typeof row !== 'object' || !row.id) return row;
      const id = String(row.id);
      const own = row.deviceId ? byDev.get(String(row.deviceId)) || null : null;
      const knows = (h) => Boolean(h && h.marks.has(id));
      const source =
        (knows(own) && own.reachesRoom ? own : null) ||
        (knows(best) && best.reachesRoom ? best : null) ||
        hosts.find((h) => h.reachesRoom && knows(h)) ||
        views.find((v) => v.reachesRoom && knows(v)) ||
        (knows(own) ? own : null) ||
        (knows(best) ? best : null) ||
        hosts.find(knows) ||
        views.find(knows) ||
        null;
      const mark = source ? source.marks.get(id) : null;
      if (mark) return row.releaseMark === mark ? row : { ...row, releaseMark: mark };
      if (!Object.prototype.hasOwnProperty.call(row, 'releaseMark')) return row;
      const { releaseMark: _dropped, ...rest } = row;
      return rest;
    };
  }

  // A row's model is its PC's word for what the session ran on. A model picked on this page for the next message is
  // shown over it, with the PC's word kept in hostModel (models.js rowRanModel); this page's own saved list (the boot
  // copy) can hold such a row, so every rebuild starts from the PC's word and the picks are laid on again
  // (sidebar.js applyPendingLocalOverrides).
  function withHostModelRestored(r) {
    const hasHostModel = Boolean(r && r.hostModel);
    const hasHostOrch = Boolean(r && Object.prototype.hasOwnProperty.call(r, 'hostOrchestratorModel'));
    if (!hasHostModel && !hasHostOrch) return r;
    const { hostModel, hostOrchestratorModel, orchestratorModel: prevOrch, ...rest } = r;
    const restoredOrch = hasHostOrch ? hostOrchestratorModel : prevOrch;
    return {
      ...rest,
      ...(hasHostModel ? { model: hostModel } : {}),
      ...(restoredOrch ? { orchestratorModel: restoredOrch } : {})
    };
  }

  // Keep the age of this PC's actual speed report, even when a peer
  // updates its own session list or the fleet is restored from storage.
  function fleetBrowserWork(entries) {
    const choices = [];
    for (const [id, snap] of entries) {
      const report = snap?.browserWork;
      if (report?.deviceId !== id || !Array.isArray(report.jobs)) continue;
      const offline = fleetDevicesMap.get(id)?.online === false;
      choices.push({deviceId:id, offline, jobs:report.jobs.map(job=>offline ? {...job,cancellable:false} : job)});
    }
    return choices.sort((a,b)=>Number(b.jobs.some(j=>j.cancellable))-Number(a.jobs.some(j=>j.cancellable)) ||
      (b.jobs[0]?.updatedAt||0)-(a.jobs[0]?.updatedAt||0))[0] || null;
  }

  function fleetSpeedReport(entries) {
    const match = entries.find(([id, snap]) => snap?.pwaAudit?.deviceId === id);
    if (!match) return null;
    const [id, snap] = match;
    return {
      ...snap.pwaAudit,
      confirmedAt: hostCopyTimeMs(snap.pwaAudit.confirmedAt),
      offline: fleetDevicesMap.get(id)?.online === false
    };
  }

  function rebuildUnifiedAppState(preferredDeviceId = '') {
    if (hostSnapshotsByDevice.size === 0) return S.appState;
    const entries = Array.from(hostSnapshotsByDevice.entries()).sort((a, b) => {
      const aLocal = localWsDevice?.id && a[0] === localWsDevice.id ? 1 : 0;
      const bLocal = localWsDevice?.id && b[0] === localWsDevice.id ? 1 : 0;
      if (aLocal !== bLocal) return bLocal - aLocal;
      return Number(b[1]?.generatedAt || 0) - Number(a[1]?.generatedAt || 0);
    });

    const primarySnap =
      (preferredDeviceId && hostSnapshotsByDevice.get(preferredDeviceId)) ||
      (localWsDevice?.id && hostSnapshotsByDevice.get(localWsDevice.id)) ||
      entries[0][1];

    const rowMap = new Map();
    const appMap = new Map();
    const wsMap = new Map();
    const grpMap = new Map();
    let maxGeneratedAt = 0;
    let chosenProviders = primarySnap?.providers || null;
    let chosenAccountOrder = Array.isArray(primarySnap?.accountOrder) ? primarySnap.accountOrder : [];
    let chosenSummary = primarySnap?.summary || null;
    let chosenSummaryByProv = primarySnap?.summaryByProvider || null;
    let chosenTopSessions = Array.isArray(primarySnap?.topSessions) ? primarySnap.topSessions : [];
    let bestModelCatalog = primarySnap?.antigravityModelCatalog || null;
    let bestClaudeCatalog = primarySnap?.claudeModelCatalog || null;
    // Codex's model list, from whichever PC runs Codex (Codex plan Phase 5).
    let bestCodexCatalog = primarySnap?.codexModelCatalog || null;
    let bestClaudeMode = S.extractClaudeModeFields(
      primarySnap?.claudePermissionMode || primarySnap?.connection?.claudePermissionMode
    );
    let bestHide3p =
      typeof primarySnap?.hideThirdPartyQuota === 'boolean'
        ? {
            value: primarySnap.hideThirdPartyQuota,
            updatedAt: Number(primarySnap.hideThirdPartyQuotaUpdatedAt || 0)
          }
        : null;
    let bestHideDesktop =
      typeof primarySnap?.hideClaudeDesktop === 'boolean'
        ? {
            value: primarySnap.hideClaudeDesktop,
            updatedAt: Number(primarySnap.hideClaudeDesktopUpdatedAt || 0)
          }
        : null;
    let bestSmartFold =
      typeof primarySnap?.smartFold === 'boolean'
        ? {
            value: primarySnap.smartFold,
            updatedAt: Number(primarySnap.smartFoldUpdatedAt || 0)
          }
        : null;
    let bestGroupOrder =
      Array.isArray(primarySnap?.groupOrder) &&
      (Number(primarySnap?.groupOrderUpdatedAt || 0) > 0 || primarySnap.groupOrder.length > 0)
        ? {
            order: primarySnap.groupOrder,
            updatedAt: Number(primarySnap.groupOrderUpdatedAt || 0)
          }
        : null;

    // A sign-in waiting on a PC is offered here for an account provider (Antigravity, Claude Code, Codex since Phase
    // 3 of the Codex plan), never for another name: resuming it would start an Antigravity sign-in.
    const isOfferedLogin = (pl) => Boolean(pl?.active) && S.isAccountDoorProvider(pl.provider);
    let activePendingLogin = isOfferedLogin(primarySnap?.pendingAccountLogin) ? primarySnap.pendingAccountLogin : null;
    // Every host polls the same ISABI release room and dates a change by the room's own clock: keep the newest copy
    // (one that reached Cloudflare beats one that did not), and never take it from a host that is offline now (its
    // last snapshot stays here and would show an old line as current).
    let bestReleaseQueue = null;
    let bestReleaseQueueDevId = '';
    let bestMfgTopup = null;
    const mfgTopupRank = (mt) => {
      if (!mt || typeof mt !== 'object') return -1;
      const ph = String(mt.phase || '').trim();
      if (ph === 'preparing' || ph === 'extracting' || ph === 'verifying' || ph === 'reconciling' || ph === 'releasing') {
        return 3e15 + (Number(mt.startedAtMs || 0) || 0);
      }
      if (ph === 'done' || ph === 'failed') {
        return 2e15 + (Number(mt.finishedAtMs || mt.startedAtMs || 0) || 0);
      }
      if (mt.behind === true) {
        return 1e15 + (Number(mt.totalAddedDays || 0) || 0) * 1000 + (Number(mt.totalEditedDays || 0) || 0);
      }
      return -1;
    };
    const leftOutWakeMeta = new Map();
    // v119: what stops the line on one PC (main failing a check, checks set aside) is that PC's own fact, read from
    // its files, so it may sit on another host's copy than the one chosen below: gathered from every online host.
    const fleetHolds = pickFleetReleaseHolds(entries, (devId) => fleetDevicesMap.get(devId)?.online !== false, Date.now());
    const fleetStopwatch = pickFleetReleaseStopwatch(entries, (devId) => fleetDevicesMap.get(devId)?.online !== false);
    const fleetProgress = pickFleetReleaseProgress(entries);
    const fleetTiers = pickFleetReleaseTiers(entries, (devId) => fleetDevicesMap.get(devId)?.online !== false);
    const releaseQueueRank = (rq) =>
      rq && typeof rq === 'object' ? (rq.offline ? 0 : 1e15) + Number(rq.changedAt || 0) : -1;
    // v155.26.0: a row's words beyond its place (No ticket, Held, Wakes after v...) come from its host on each entry
    // (`mark`) and the app holds no copy of them. Between two current copies of the same line (dated within a minute of
    // each other by the room), the one whose host decided the words (`entryMarks`) is shown, so a PC still on older code
    // does not blank them. Never more than that: a copy kept here from an earlier full state can be far older than
    // its `offline` flag says (red-team 2026-12-08), and a newer line always wins over words.
    const RELEASE_MARKS_TIE_MS = 60000;
    const releaseQueuePrefersMarks = (cand, best) =>
      Boolean(cand && best) &&
      !cand.offline &&
      !best.offline &&
      cand.entryMarks === 1 &&
      best.entryMarks !== 1 &&
      Math.abs(Number(cand.changedAt || 0) - Number(best.changedAt || 0)) <= RELEASE_MARKS_TIE_MS;
    for (const [devId, snap] of entries) {
      maxGeneratedAt = Math.max(maxGeneratedAt, Number(snap?.generatedAt || 0));
      if (snap && 'releaseQueue' in snap && fleetDevicesMap.get(devId)?.online !== false) {
        if (Array.isArray(snap.releaseQueue?.leftOut)) {
          for (const le of snap.releaseQueue.leftOut) {
            if (le?.id && le.wakeState && !leftOutWakeMeta.has(le.id)) {
              leftOutWakeMeta.set(le.id, {
                wakeState: le.wakeState,
                wakeDeviceId: le.wakeDeviceId || devId,
                // v155.26.0: the words for that wake, as decided by the host that knows it (theo-hub releaseEntryMark).
                mark: le.mark && typeof le.mark === 'object' && le.mark.kind === 'wake' ? le.mark : null
              });
            }
          }
        }
        const candRank = releaseQueueRank(snap.releaseQueue);
        const bestRank = releaseQueueRank(bestReleaseQueue);
        const tiePrefersBlocked =
          candRank === bestRank &&
          bestReleaseQueue &&
          (!bestReleaseQueue.lock || bestReleaseQueue.lock.expired || bestReleaseQueue.lock.stuck) &&
          (!snap.releaseQueue?.lock || snap.releaseQueue.lock.expired || snap.releaseQueue.lock.stuck) &&
          Boolean(snap.releaseQueue?.driverBlocked) &&
          !bestReleaseQueue.driverBlocked;
        const cand = snap.releaseQueue;
        const keepForMarks = releaseQueuePrefersMarks(bestReleaseQueue, cand);
        const takeForMarks = releaseQueuePrefersMarks(cand, bestReleaseQueue);
        if (takeForMarks || (!keepForMarks && (candRank > bestRank || tiePrefersBlocked))) {
          bestReleaseQueue = snap.releaseQueue;
          bestReleaseQueueDevId = devId;
        }
      }
      if (!activePendingLogin && isOfferedLogin(snap?.pendingAccountLogin)) {
        activePendingLogin = { ...snap.pendingAccountLogin, hostId: snap.pendingAccountLogin.hostId || devId };
      }
      if (snap?.mfgTopup && typeof snap.mfgTopup === 'object' && fleetDevicesMap.get(devId)?.online !== false) {
        if (mfgTopupRank(snap.mfgTopup) > mfgTopupRank(bestMfgTopup)) {
          bestMfgTopup = {
            ...snap.mfgTopup,
            hostDeviceId: snap.mfgTopup.hostDeviceId || devId
          };
        }
      }
      if (typeof snap?.hideThirdPartyQuota === 'boolean') {
        const candAt = Number(snap.hideThirdPartyQuotaUpdatedAt || 0);
        if (!bestHide3p || candAt > bestHide3p.updatedAt) {
          bestHide3p = { value: snap.hideThirdPartyQuota, updatedAt: candAt };
        }
      }
      if (typeof snap?.hideClaudeDesktop === 'boolean') {
        const candAt = Number(snap.hideClaudeDesktopUpdatedAt || 0);
        if (!bestHideDesktop || candAt > bestHideDesktop.updatedAt) {
          bestHideDesktop = { value: snap.hideClaudeDesktop, updatedAt: candAt };
        }
      }
      if (typeof snap?.smartFold === 'boolean') {
        const candAt = Number(snap.smartFoldUpdatedAt || 0);
        if (!bestSmartFold || candAt > bestSmartFold.updatedAt) {
          bestSmartFold = { value: snap.smartFold, updatedAt: candAt };
        }
      }
      const candMode = S.extractClaudeModeFields(
        snap?.claudePermissionMode || snap?.connection?.claudePermissionMode
      );
      if (candMode) {
        if (
          !bestClaudeMode ||
          candMode.rev > bestClaudeMode.rev ||
          (candMode.rev === bestClaudeMode.rev && candMode.updatedAt > bestClaudeMode.updatedAt)
        ) {
          bestClaudeMode = candMode;
        }
      }
      if (!chosenProviders && snap?.providers) chosenProviders = snap.providers;
      if (!chosenAccountOrder.length && Array.isArray(snap?.accountOrder) && snap.accountOrder.length) {
        chosenAccountOrder = snap.accountOrder;
      }
      if ((!chosenSummary || !Number(chosenSummary?.week?.tokens || 0)) && snap?.summary) {
        chosenSummary = snap.summary;
      }
      if (!chosenSummaryByProv && snap?.summaryByProvider) {
        chosenSummaryByProv = snap.summaryByProvider;
      }
      if (!chosenTopSessions.length && Array.isArray(snap?.topSessions) && snap.topSessions.length) {
        chosenTopSessions = snap.topSessions;
      }

      if (
        snap?.antigravityModelCatalog &&
        Array.isArray(snap.antigravityModelCatalog.models) &&
        (!bestModelCatalog ||
          Number(snap.antigravityModelCatalog.updatedAt || 0) >= Number(bestModelCatalog.updatedAt || 0))
      ) {
        bestModelCatalog = snap.antigravityModelCatalog;
      }
      if (
        snap?.claudeModelCatalog &&
        Array.isArray(snap.claudeModelCatalog.models) &&
        (!bestClaudeCatalog ||
          Number(snap.claudeModelCatalog.updatedAt || 0) >= Number(bestClaudeCatalog.updatedAt || 0))
      ) {
        bestClaudeCatalog = snap.claudeModelCatalog;
      }
      if (
        snap?.codexModelCatalog &&
        Array.isArray(snap.codexModelCatalog.models) &&
        (!bestCodexCatalog || Number(snap.codexModelCatalog.updatedAt || 0) >= Number(bestCodexCatalog.updatedAt || 0))
      ) {
        bestCodexCatalog = snap.codexModelCatalog;
      }

      const snapAt = Number(snap?.generatedAt || Date.now());
      for (const snapRow of snap.rows || []) {
        // Each copy speaks with its PC's word before copies are joined (a boot copy's pick must not ride onto a
        // newer live row through the field merge below).
        const r = withHostModelRestored(snapRow);
        if (!r || !r.id) continue;
        const prev = rowMap.get(r.id);
        if (!prev) {
          rowMap.set(r.id, { ...r, _snapAt: snapAt });
        } else {
          const rAt = Number(r.at || 0);
          const pAt = Number(prev.at || 0);
          const rOwned = r.deviceId === devId;
          const pOwned = prev.deviceId !== r.deviceId;
          const rWinsRow = rAt > pAt || (rAt === pAt && rOwned && pOwned);
          const effArchived = rWinsRow ? Boolean(r.archived) : Boolean(prev.archived);
          const rChatUpd = Number(r.pinUpdatedAt || (r.pinned ? r.pinnedAt || 1 : 0));
          const pChatUpd = Number(prev.pinUpdatedAt || (prev.pinned ? prev.pinnedAt || 1 : 0));
          let winChatPinned = Boolean(prev.pinned && !effArchived);
          let winChatPinnedAt = winChatPinned ? Number(prev.pinnedAt || 0) : 0;
          let winChatPinUpd = pChatUpd;
          if (effArchived) {
            winChatPinned = false;
            winChatPinnedAt = 0;
            winChatPinUpd = Math.max(rChatUpd, pChatUpd);
          } else if (
            rChatUpd > pChatUpd ||
            (rChatUpd === pChatUpd && rChatUpd > 0 && !r.pinned && Boolean(prev.pinned))
          ) {
            winChatPinned = Boolean(r.pinned);
            winChatPinnedAt = winChatPinned ? Number(r.pinnedAt || rChatUpd || 1) : 0;
            winChatPinUpd = rChatUpd;
          }
          const rParId = String(r.parentId || '').trim();
          const pParId = String(prev.parentId || '').trim();
          const rParUpd = Number(r.parentUpdatedAt || (rParId ? 1 : 0));
          const pParUpd = Number(prev.parentUpdatedAt || (pParId ? 1 : 0));
          let winParId = effArchived ? '' : pParId;
          let winParUpd = effArchived ? Math.max(rParUpd, pParUpd) : pParUpd;
          if (!effArchived) {
            if (
              rParUpd > pParUpd ||
              (rParUpd === pParUpd && ((rParUpd > 0 && !rParId && Boolean(pParId)) || (rWinsRow && rParId !== pParId)))
            ) {
              winParId = rParId;
              winParUpd = rParUpd;
            }
          }
          const winRc = pickWinningReleaseContinuity(prev.releaseContinuity, r.releaseContinuity);
          const named = rWinsRow ? retainNewerTitle(r, prev) : retainNewerTitle(prev, r);
          if (rWinsRow) {
            // What the session ran on is the winning copy's word alone (a PC too old to send ranModel leaves none).
            const {
              promptSuggestion: _dropPrevSug,
              ranModel: _dropPrevRan,
              ranModelAt: _dropPrevRanAt,
              orchestratorModel: _dropPrevOrch,
              releaseContinuity: _dropPrevRc,
              linkedChatV1: _dropPrevLinkedChatV1,
              planReview: _dropPrevPlanReview,
              ...prevBase
            } = prev;
            if (r.linkedChatV1 !== true && S.threadsCache?.[r.id]?.linkedChatV1) {
              delete S.threadsCache[r.id].linkedChatV1;
            }
            rowMap.set(
              r.id,
              applyRowReleaseContinuity(
                {
                  ...prevBase,
                  ...named,
                  _snapAt: snapAt,
                  pinned: winChatPinned,
                  pinnedAt: winChatPinnedAt,
                  pinUpdatedAt: winChatPinUpd,
                  parentId: winParId,
                  ...(winParUpd > 0 ? { parentUpdatedAt: winParUpd } : {})
                },
                winRc
              )
            );
          } else if (
            named !== prev ||
            winChatPinUpd > pChatUpd ||
            winChatPinned !== Boolean(prev.pinned) ||
            winParUpd > pParUpd ||
            winParId !== pParId ||
            winRc !== prev.releaseContinuity
          ) {
            rowMap.set(
              r.id,
              applyRowReleaseContinuity(
                {
                  ...named,
                  pinned: winChatPinned,
                  pinnedAt: winChatPinnedAt,
                  pinUpdatedAt: winChatPinUpd,
                  parentId: winParId,
                  ...(winParUpd > 0 ? { parentUpdatedAt: winParUpd } : {})
                },
                winRc
              )
            );
          }
        }
      }

      for (const a of snap.approvals || []) {
        if (!a || !S.keepsProviderRecord(a, 'headless_approvals')) continue;
        const aKey = String(a.id || a.approvalId || `${devId}:${a.sessionId || ''}`);
        if (aKey && !appMap.has(aKey)) {
          appMap.set(aKey, { ...a });
        }
      }

      for (const w of snap.workspaces || []) {
        if (!w || !w.id) continue;
        const prevW = wsMap.get(w.id);
        if (!prevW || w.deviceId === localWsDevice?.id || Number(snap.generatedAt || 0) >= Number(prevW._snapAt || 0)) {
          wsMap.set(w.id, { ...w, _snapAt: Number(snap.generatedAt || 0) });
        }
      }

      for (const g of snap.groups || []) {
        if (g && g.id && !grpMap.has(g.id)) {
          grpMap.set(g.id, { ...g });
        }
      }
      if (Array.isArray(snap.groupOrder)) {
        const snapOrderAt = Number(snap.groupOrderUpdatedAt || 0);
        if (
          !bestGroupOrder ||
          snapOrderAt > bestGroupOrder.updatedAt ||
          (snapOrderAt === bestGroupOrder.updatedAt &&
            bestGroupOrder.order.length === 0 &&
            snap.groupOrder.length > 0)
        ) {
          bestGroupOrder = {
            order: snap.groupOrder,
            updatedAt: snapOrderAt
          };
        }
      }
    }

    if (bestClaudeMode) {
      S.ingestClaudePermissionModeDoc(bestClaudeMode, { fromHostSnapshot: true });
    }
    if (bestModelCatalog) {
      S.ingestLiveAntigravityCatalog(bestModelCatalog);
      S.syncDefaultModelPrefsIfAuto('antigravity');
    }
    if (bestClaudeCatalog) {
      S.ingestLiveClaudeCatalog(bestClaudeCatalog);
      S.syncDefaultModelPrefsIfAuto('claude');
    }
    if (bestCodexCatalog) S.ingestLiveCodexCatalog(bestCodexCatalog);

    // A host's own copy of the tiers never stands for the fleet's: the pick below decides them (no host sends the
    // fleet fields, and one that did is not believed).
    const {
      stopwatch: _bestStopwatch,
      reservationV: _reservationV,
      progress: _progress,
      progressRev: _progressRev,
      progressOffline: _progressOffline,
      progressDelayed: _progressDelayed,
      tiers: _bestTiers,
      tiersOthers: _bestTiersOthers,
      tiersDeviceId: _bestTiersDev,
      ...bestQueueWithoutStopwatch
    } = bestReleaseQueue || {};
    const { mainRed: _bestMainRed, gatesAside: _bestGatesAside, ...bestQueueOnly } = bestQueueWithoutStopwatch;
    const mergedReleaseQueue = bestReleaseQueue
      ? {
          ...bestQueueOnly,
          ...fleetProgress,
          ...(fleetHolds.mainRed ? { mainRed: fleetHolds.mainRed } : {}),
          ...(fleetHolds.gatesAside.length ? { gatesAside: fleetHolds.gatesAside } : {}),
          ...(fleetStopwatch ? { stopwatch: fleetStopwatch } : {}),
          ...(fleetTiers
            ? { tiers: fleetTiers.tiers, tiersDeviceId: fleetTiers.devId || '', ...(fleetTiers.others.length ? { tiersOthers: fleetTiers.others } : {}) }
            : {}),
          bestReleaseQueueDeviceId: bestReleaseQueueDevId || '',
          leftOut: Array.isArray(bestReleaseQueue.leftOut)
            ? bestReleaseQueue.leftOut.map((le) => {
                const meta = le?.id ? leftOutWakeMeta.get(le.id) : null;
                if (!meta) return le;
                const nextWakeState = le.wakeState || meta.wakeState;
                // A wake state ends the batch wait, and its words go with it: this entry's own when the state is its
                // own, else those of the host the state came from (none from a host on older code). A batch wait's
                // words never stay beside a wake state.
                const { waitBatchVer: _wbv, waitBatchKind: _wbk, mark: _ownMark, ...rest } = le;
                const mark = le.wakeState ? (le.mark && le.mark.kind === 'wake' ? le.mark : null) : meta.mark;
                return {
                  ...rest,
                  wakeState: nextWakeState,
                  wakeDeviceId: le.wakeDeviceId || meta.wakeDeviceId || bestReleaseQueueDevId || '',
                  ...(mark ? { mark } : {})
                };
              })
            : []
        }
      : null;

    const withFleetReleaseMark = pickFleetReleaseMarkSource(
      entries,
      (devId) => fleetDevicesMap.get(devId)?.online !== false,
      bestReleaseQueueDevId,
      fleetReleaseMarkViews
    );

    const unifiedRows = Array.from(rowMap.values())
      .map(r => retainNewerTitle(r, lastListedRowById.get(r.id)))
      .map(withHostModelRestored)
      .map(withFleetReleaseMark)
      .sort(S.compareRowsPinnedFirst);
    noteListedRows(unifiedRows);
    return {
      ...primarySnap,
      generatedAt: maxGeneratedAt || Date.now(),
      rows: unifiedRows,
      approvals: Array.from(appMap.values()),
      workspaces: Array.from(wsMap.values()),
      groups: S.sortGroupsByOrder
        ? S.sortGroupsByOrder(
            Array.from(grpMap.values()),
            Number(S.prefs.groupOrderUpdatedAt || 0) >= Number(bestGroupOrder?.updatedAt || 0) &&
              Array.isArray(S.prefs.groupOrder) &&
              S.prefs.groupOrder.length
              ? S.prefs.groupOrder
              : bestGroupOrder?.order || S.prefs.groupOrder || []
          )
        : Array.from(grpMap.values()),
      groupOrder: bestGroupOrder
        ? [...bestGroupOrder.order]
        : Array.isArray(primarySnap?.groupOrder)
          ? [...primarySnap.groupOrder]
          : [],
      groupOrderUpdatedAt: bestGroupOrder
        ? bestGroupOrder.updatedAt
        : Number(primarySnap?.groupOrderUpdatedAt || 0),
      providers: chosenProviders || S.appState?.providers || {},
      accountOrder: chosenAccountOrder.length ? chosenAccountOrder : S.appState?.accountOrder || [],
      summary: chosenSummary || S.appState?.summary || null,
      summaryByProvider: chosenSummaryByProv || S.appState?.summaryByProvider || null,
      // The same door as the rows: a top session of a provider this app does not run is not listed.
      topSessions: (chosenTopSessions.length ? chosenTopSessions : S.appState?.topSessions || []).filter((r) => S.keepsProviderRecord(r, 'programmatic_direct_listed')),
      antigravityModelCatalog: bestModelCatalog || S.appState?.antigravityModelCatalog || null,
      claudeModelCatalog: bestClaudeCatalog || S.appState?.claudeModelCatalog || null,
      codexModelCatalog: bestCodexCatalog || S.appState?.codexModelCatalog || null,
      claudePermissionMode: { ...S.claudeModeState },
      pendingAccountLogin: activePendingLogin || null,
      releaseQueue: mergedReleaseQueue,
      // Only the designated PC publishes the audit, including in compact snapshots.
      pwaAudit: fleetSpeedReport(entries),
      browserWork: fleetBrowserWork(entries),
      mfgTopup: bestMfgTopup || null,
      pcSetup: sanitizeFleetPcSetup(primarySnap?.pcSetup),
      ...(bestHide3p
        ? {
            hideThirdPartyQuota: bestHide3p.value,
            hideThirdPartyQuotaUpdatedAt: bestHide3p.updatedAt
          }
        : {}),
      ...(bestHideDesktop
        ? {
            hideClaudeDesktop: bestHideDesktop.value,
            hideClaudeDesktopUpdatedAt: bestHideDesktop.updatedAt
          }
        : {}),
      ...(bestSmartFold
        ? {
            smartFold: bestSmartFold.value,
            smartFoldUpdatedAt: bestSmartFold.updatedAt
          }
        : {})
    };
  }

  function reconcileIncomingSmartFold(stateObj, rawIncoming = null) {
    if (!stateObj || typeof stateObj !== 'object') return;
    const nowMs = Date.now();
    if (S.pendingSmartFold) {
      if (nowMs >= S.pendingSmartFold.expiresAt) {
        S.pendingSmartFold = null;
      } else if (
        typeof stateObj.smartFold === 'boolean' &&
        stateObj.smartFold === S.pendingSmartFold.value &&
        Number(stateObj.smartFoldUpdatedAt || 0) >= S.pendingSmartFold.startedAt
      ) {
        S.pendingSmartFold = null;
      } else {
        stateObj.smartFold = S.pendingSmartFold.value;
        stateObj.smartFoldUpdatedAt = S.pendingSmartFold.startedAt;
        return;
      }
    }
    const snapSfAt = Number(stateObj.smartFoldUpdatedAt || 0);
    const localSfAt = Number(S.prefs.smartFoldGroupsUpdatedAt || 0);
    const rawHasSmartFold = typeof rawIncoming?.smartFold === 'boolean';
    if (
      typeof stateObj.smartFold === 'boolean' &&
      (typeof S.prefs.smartFoldGroups !== 'boolean' ||
        snapSfAt > localSfAt ||
        (localSfAt === 0 && rawHasSmartFold))
    ) {
      if (
        S.prefs.smartFoldGroups !== stateObj.smartFold ||
        (snapSfAt > 0 && localSfAt !== snapSfAt)
      ) {
        if (S.prefs.smartFoldGroups !== stateObj.smartFold) {
          S.clearSmartFoldOverrides?.();
        }
        S.prefs.smartFoldGroups = stateObj.smartFold;
        if (snapSfAt > 0) S.prefs.smartFoldGroupsUpdatedAt = snapSfAt;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
    } else if (typeof S.prefs.smartFoldGroups === 'boolean') {
      stateObj.smartFold = S.prefs.smartFoldGroups;
      stateObj.smartFoldUpdatedAt = localSfAt;
    }
  }

  function reconcileIncomingGroupOrder(stateObj) {
    if (!stateObj || typeof stateObj !== 'object') return;
    const snapOrderAt = Number(stateObj.groupOrderUpdatedAt || 0);
    const localOrderAt = Number(S.prefs.groupOrderUpdatedAt || 0);
    const snapOrder = Array.isArray(stateObj.groupOrder)
      ? Array.from(new Set(stateObj.groupOrder.map((x) => String(x || '').trim()).filter(Boolean)))
      : [];
    const localOrder = Array.isArray(S.prefs.groupOrder) ? S.prefs.groupOrder : [];
    if (
      Array.isArray(stateObj.groupOrder) &&
      (snapOrderAt > localOrderAt || (snapOrder.length > 0 && localOrderAt === 0 && localOrder.length === 0))
    ) {
      const same =
        localOrder.length === snapOrder.length && localOrder.every((id, idx) => id === snapOrder[idx]);
      if (!same || (snapOrderAt > 0 && localOrderAt !== snapOrderAt)) {
        S.prefs.groupOrder = snapOrder;
        if (snapOrderAt > 0) S.prefs.groupOrderUpdatedAt = snapOrderAt;
        S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
      }
      stateObj.groups = S.sortGroupsByOrder(stateObj.groups || [], snapOrder);
    } else if (localOrder.length > 0) {
      stateObj.groupOrder = [...localOrder];
      stateObj.groupOrderUpdatedAt = localOrderAt;
      stateObj.groups = S.sortGroupsByOrder(stateObj.groups || [], localOrder);
    }
  }

  // Sessions on screen: the open chat, both split panes and the watch pane.
  function collectWatchedThreadIds() {
    const splitPeers = S.isSplitViewLayoutActive?.()
      ? [S.prefs.splitLeftThreadId, S.prefs.splitRightThreadId]
      : [];
    return Array.from(new Set([
      S.prefs.selectedThreadId,
      ...splitPeers,
      S.prefs.splitWatchOpen ? S.prefs.splitWatchThreadId : ''
    ].filter((id) => id && id !== '__new__' && id !== '__home__' && !String(id).startsWith('draft-new-'))));
  }

  // An open session can be missing from the PC's list (2026-12-09: the list came back nearly empty for ten minutes
  // and an answer never showed). While it waits for a reply its history is still loaded, so the answer the PC wrote
  // appears without the row: every 3 s for the first 2 minutes after the question, then every 10 s, for 30 minutes.
  // Waiting = the last message is the owner's, or the PC last sent the reply still streaming (a run that ends after
  // its row went leaves exactly that behind). The fetch asks the PC the row last named, never whichever PC answers.
  const ROWLESS_REPLY_WAIT_MS = 30 * 60 * 1000;
  const ROWLESS_FAST_WINDOW_MS = 2 * 60 * 1000;
  const ROWLESS_FAST_FETCH_MS = 3000;
  const ROWLESS_SLOW_FETCH_MS = 10000;

  // A message's time in ms: a local send's optimisticAt, an ISO createdAt, or the PC's `at` (seconds, or ms).
  function threadMessageTimeMs(m) {
    if (!m || typeof m !== 'object') return 0;
    const opt = Number(m.optimisticAt || 0);
    if (opt > 0) return opt;
    const created = Date.parse(m.createdAt || '');
    if (Number.isFinite(created) && created > 0) return created;
    const at = Number(m.at || 0);
    if (!Number.isFinite(at) || at <= 0) return 0;
    return at < 1e12 ? at * 1000 : at;
  }

  function rowlessThreadReplyWaitStartedAt(tid, nowMs = Date.now()) {
    const cleanId = String(tid || '').trim();
    if (!cleanId || cleanId === '__new__' || cleanId === '__home__' || cleanId.startsWith('draft-')) return 0;
    if ((S.appState?.rows || []).some((r) => r && r.id === cleanId)) return 0;
    const live = liveStreamsByThreadId.get(cleanId);
    if (live && live.status === 'working' && nowMs - Number(live.receivedAt || 0) < 45000) {
      return Number(live.receivedAt || nowMs);
    }
    const cached = S.threadsCache?.[cleanId] || null;
    const msgs = Array.isArray(cached?.messages) ? cached.messages : [];
    // The cache can still hold a stale partial after the final answer (`mergeRemoteThreads` ends it only on a fresh PC
    // answer saying the run is over; a cloud copy keeps it): a finished reply before a streaming one means answered,
    // unless the PC still said the run was working (a finished tool step inside a run that goes on).
    const runWasWorking = cached?.status === 'working';
    let startedAt = 0;
    let sawStreaming = false;
    for (let i = msgs.length - 1; i >= 0; i -= 1) {
      const m = msgs[i];
      if (!m) continue;
      if (m.role === 'assistant' && m.isStreaming) {
        sawStreaming = true;
        startedAt = Math.max(startedAt, threadMessageTimeMs(m));
        continue;
      }
      if (m.role === 'user') {
        startedAt = Math.max(startedAt, threadMessageTimeMs(m));
        break;
      }
      if (!sawStreaming || !runWasWorking) return 0;
    }
    return startedAt > 0 && nowMs - startedAt < ROWLESS_REPLY_WAIT_MS ? startedAt : 0;
  }

  function rowlessThreadDeviceId(tid) {
    // (A session this page started on a PC of its own, with no row from it yet: that PC.)
    const known = String(lastRowDeviceIdById.get(tid) || S.threadsCache?.[tid]?.deviceId || S.sessionStartDeviceOf(tid) || '').trim();
    if (known) return known;
    // Nothing names the PC: only a fleet of one online PC can answer for certain.
    const onlineHosts = Array.from(fleetDevicesMap.values()).filter(
      (d) => d && d.id && d.online && (!d.role || d.role === 'host')
    );
    return onlineHosts.length === 1 ? String(onlineHosts[0].id) : '';
  }

  function maybeFetchRowlessOpenThread(tid, nowMs = Date.now()) {
    if (S.isHeadlessBrowser || document.hidden || historicalThreadWindowById.has(tid)) return false;
    const waitStartedAt = rowlessThreadReplyWaitStartedAt(tid, nowMs);
    if (!waitStartedAt) return false;
    const gapMs = nowMs - waitStartedAt < ROWLESS_FAST_WINDOW_MS ? ROWLESS_FAST_FETCH_MS : ROWLESS_SLOW_FETCH_MS;
    if (nowMs - (lastThreadDetailFetchAtById.get(tid) || 0) < gapMs) return false;
    if (nowMs - (lastThreadDetailReceivedAtById.get(tid) || 0) < gapMs) return false;
    const deviceId = rowlessThreadDeviceId(tid);
    if (!deviceId) return false;
    S.setBoundedMap(lastThreadDetailFetchAtById, tid, nowMs);
    fetchThreadDetail(tid, S.threadsCache?.[tid]?.provider || S.pinnedNavProvider || '', { deviceId }).catch(() => {});
    return true;
  }

  // Called on the app's 4.5 s tick too: with the PC's list unchanged no state frame arrives to trigger the check.
  function refreshRowlessOpenThreads() {
    if (S.isHeadlessBrowser || document.hidden) return 0;
    const nowMs = Date.now();
    let fetched = 0;
    for (const tid of collectWatchedThreadIds()) {
      if (maybeFetchRowlessOpenThread(tid, nowMs)) fetched += 1;
    }
    return fetched;
  }

  // opts.stored: the relay's saved copy of this PC's list (recordWsFullState); every other caller brings a live one.
  function ingestIncomingHostState(st, sourceDeviceId = '', opts = {}) {
    if (!st || typeof st !== 'object') return;
    st = withRecentTail(st, sourceDeviceId, opts);
    if (st.antigravityModelCatalog) {
      S.ingestLiveAntigravityCatalog(st.antigravityModelCatalog);
      S.syncDefaultModelPrefsIfAuto('antigravity');
    }
    if (st.claudeModelCatalog) {
      S.ingestLiveClaudeCatalog(st.claudeModelCatalog);
      S.syncDefaultModelPrefsIfAuto('claude');
    }
    if (st.codexModelCatalog) S.ingestLiveCodexCatalog(st.codexModelCatalog);
    const directMode = st.claudePermissionMode || st.connection?.claudePermissionMode;
    if (directMode) {
      S.ingestClaudePermissionModeDoc(directMode, { fromHostSnapshot: true });
    }
    const devId = storeHostSnapshotEntry(st, sourceDeviceId, opts && opts.stored ? { stored: opts.stored } : {});
    const nextState = rebuildUnifiedAppState(devId) || st;
    nextState.pcSetup = sanitizeFleetPcSetup(nextState.pcSetup);
    nextState.claudePermissionMode = { ...S.claudeModeState };

    const nowMs = Date.now();
    if (S.pendingHideThirdPartyQuota) {
      if (nowMs >= S.pendingHideThirdPartyQuota.expiresAt) {
        S.pendingHideThirdPartyQuota = null;
      } else if (
        typeof st.hideThirdPartyQuota === 'boolean' &&
        st.hideThirdPartyQuota === S.pendingHideThirdPartyQuota.value &&
        Number(st.hideThirdPartyQuotaUpdatedAt || 0) >= S.pendingHideThirdPartyQuota.startedAt
      ) {
        S.pendingHideThirdPartyQuota = null;
      } else {
        nextState.hideThirdPartyQuota = S.pendingHideThirdPartyQuota.value;
        nextState.hideThirdPartyQuotaUpdatedAt = S.pendingHideThirdPartyQuota.startedAt;
      }
    }
    if (!S.pendingHideThirdPartyQuota) {
      const snapUpdatedAt = Number(nextState.hideThirdPartyQuotaUpdatedAt || 0);
      const localUpdatedAt = Number(S.prefs.hideThirdPartyQuotaUpdatedAt || 0);
      if (
        typeof nextState.hideThirdPartyQuota === 'boolean' &&
        (typeof S.prefs.hideThirdPartyQuota !== 'boolean' ||
          snapUpdatedAt > localUpdatedAt ||
          (localUpdatedAt === 0 && typeof st.hideThirdPartyQuota === 'boolean'))
      ) {
        if (
          S.prefs.hideThirdPartyQuota !== nextState.hideThirdPartyQuota ||
          (snapUpdatedAt > 0 && localUpdatedAt !== snapUpdatedAt)
        ) {
          S.prefs.hideThirdPartyQuota = nextState.hideThirdPartyQuota;
          if (snapUpdatedAt > 0) S.prefs.hideThirdPartyQuotaUpdatedAt = snapUpdatedAt;
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      } else if (typeof S.prefs.hideThirdPartyQuota === 'boolean') {
        nextState.hideThirdPartyQuota = S.prefs.hideThirdPartyQuota;
        nextState.hideThirdPartyQuotaUpdatedAt = localUpdatedAt;
      }
    }

    if (S.pendingHideClaudeDesktop) {
      if (nowMs >= S.pendingHideClaudeDesktop.expiresAt) {
        S.pendingHideClaudeDesktop = null;
      } else if (
        typeof st.hideClaudeDesktop === 'boolean' &&
        st.hideClaudeDesktop === S.pendingHideClaudeDesktop.value &&
        Number(st.hideClaudeDesktopUpdatedAt || 0) >= S.pendingHideClaudeDesktop.startedAt
      ) {
        S.pendingHideClaudeDesktop = null;
      } else {
        nextState.hideClaudeDesktop = S.pendingHideClaudeDesktop.value;
        nextState.hideClaudeDesktopUpdatedAt = S.pendingHideClaudeDesktop.startedAt;
      }
    }
    if (!S.pendingHideClaudeDesktop) {
      const snapDeskAt = Number(nextState.hideClaudeDesktopUpdatedAt || 0);
      const localDeskAt = Number(S.prefs.hideClaudeDesktopUpdatedAt || 0);
      if (
        typeof nextState.hideClaudeDesktop === 'boolean' &&
        (typeof S.prefs.hideClaudeDesktop !== 'boolean' ||
          snapDeskAt > localDeskAt ||
          (localDeskAt === 0 && typeof st.hideClaudeDesktop === 'boolean'))
      ) {
        if (
          S.prefs.hideClaudeDesktop !== nextState.hideClaudeDesktop ||
          (snapDeskAt > 0 && localDeskAt !== snapDeskAt)
        ) {
          S.prefs.hideClaudeDesktop = nextState.hideClaudeDesktop;
          if (snapDeskAt > 0) S.prefs.hideClaudeDesktopUpdatedAt = snapDeskAt;
          S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      } else if (typeof S.prefs.hideClaudeDesktop === 'boolean') {
        nextState.hideClaudeDesktop = S.prefs.hideClaudeDesktop;
        nextState.hideClaudeDesktopUpdatedAt = localDeskAt;
      }
    }

    reconcileIncomingSmartFold(nextState, st);
    reconcileIncomingGroupOrder(nextState);

    for (const [tid, live] of liveStreamsByThreadId.entries()) {
      if (live && live.status === 'working' && Date.now() - Number(live.receivedAt || 0) < 45000) {
        const matchRow = (nextState.rows || []).find((r) => r && r.id === tid);
        if (matchRow) {
          // A fresh frame held for the owner's answer (handleStreamDelta) keeps the row waiting, as the PC's own row
          // reads, never running: a snapshot after the question would otherwise bring the green dot back.
          const held = Number(live.pendingPermissionCount || 0) > 0;
          matchRow.status = held ? 'waiting' : 'working';
          matchRow.statusLabel = held ? 'Needs your answer' : 'Streaming Live';
          matchRow.dot = held ? 'waiting' : 'running';
        }
      }
    }

    // Compact pushes omit all but a handful of archived rows. Retain metadata for
    // open History tabs until an authoritative row replaces it or the tab closes.
    if (Array.isArray(nextState.rows) && S.prefs.historyTabs?.length) {
      const known = new Set(nextState.rows.map(r => r.id));
      for (const r of S.appState?.rows || []) {
        if (r.archived && S.prefs.historyTabs.includes(r.id) && S.prefs.openEditorTabs?.includes(r.id) &&
            !known.has(r.id) && !(nextState.hideClaudeDesktop && S.isClaudeDesktopRow(r))) nextState.rows.push(r);
      }
    }
    S.applyStoppedSessionOverrides(nextState);
    S.applyAnsweredQuestionOverrides(nextState);
    S.applyPendingLocalOverrides(nextState);
    S.checkLiveStateNotifications(nextState);
    S.appState = nextState;
    S.reconcilePendingNewSessionBind(nextState, lastCloudQueue);
    persistCache();
    S.renderAll();

    if (!S.isHeadlessBrowser) {
      const watchedIds = collectWatchedThreadIds();
      const nowMs = Date.now();
      for (const tid of watchedIds) {
        const row = (nextState.rows || []).find((r) => r && r.id === tid);
        if (!row) {
          maybeFetchRowlessOpenThread(tid, nowMs);
          continue;
        }
        if (row.deviceId) S.setBoundedMap(lastRowDeviceIdById, tid, String(row.deviceId));
        const rowStamp = `${row.status || ''}:${row.stepCount || 0}:${row.bgRunningCount || 0}:${row.at || 0}:${String(row.preview || '').slice(0, 64)}`;
        const prevStamp = lastSeenThreadStepStampById.get(tid) || '';
        S.setBoundedMap(lastSeenThreadStepStampById, tid, rowStamp);
        const isWorking = Boolean(row.status === 'working' || row.dot === 'running');
        const stampChanged = Boolean(prevStamp && rowStamp !== prevStamp);
        if (
          (isWorking || stampChanged) &&
          !historicalThreadWindowById.has(tid) &&
          nowMs - (lastThreadDetailFetchAtById.get(tid) || 0) >= 950 &&
          nowMs - (lastThreadDetailReceivedAtById.get(tid) || 0) >= 800
        ) {
          S.setBoundedMap(lastThreadDetailFetchAtById, tid, nowMs);
          fetchThreadDetail(tid, row.provider || '').catch(() => {});
        }
      }
    }
  }

  function applyProbedProvidersSnapshot(providersObj, targetDeviceId = '') {
    if (!providersObj || typeof providersObj !== 'object') return false;
    if (S.appState && typeof S.appState === 'object') {
      S.appState.providers = providersObj;
    }
    const cleanDevId = String(targetDeviceId || '').trim();
    if (cleanDevId && hostSnapshotsByDevice.has(cleanDevId)) {
      const ent = hostSnapshotsByDevice.get(cleanDevId);
      if (ent && typeof ent === 'object') ent.providers = providersObj;
    } else if (localWsDevice?.id && hostSnapshotsByDevice.has(localWsDevice.id)) {
      const ent = hostSnapshotsByDevice.get(localWsDevice.id);
      if (ent && typeof ent === 'object') ent.providers = providersObj;
    } else {
      const firstEntry = hostSnapshotsByDevice.values().next().value;
      if (firstEntry && typeof firstEntry === 'object') firstEntry.providers = providersObj;
    }
    persistCache();
    return true;
  }

  function ingestIncomingThreadDetailFrame(msg) {
    const tObj = msg?.thread?.thread || msg?.thread || msg?.detail || null;
    const tid = String(msg?.threadId || msg?.id || tObj?.id || '').trim();
    if (!tid || !tObj || typeof tObj !== 'object') return false;
    S.setBoundedMap(lastThreadDetailReceivedAtById, tid, Date.now());
    mergeRemoteThreads({ [tid]: tObj }, { markFresh: true });
    persistCache();
    if (S.prefs.activeTab === 'chat' && (S.prefs.selectedThreadId === tid || S.isThreadVisibleInChat?.(tid))) {
      S.renderChatView(false);
    } else if (
      S.prefs.activeTab === 'chat' &&
      S.prefs.splitWatchOpen &&
      S.prefs.splitWatchThreadId === tid
    ) {
      S.renderSplitWatchPane();
    }
    return true;
  }

  function flushLiveStreamingDomPatches() {
    streamDomRafId = 0;
    const tids = Array.from(streamDomPendingTids);
    streamDomPendingTids.clear();
    for (const tid of tids) {
      patchLiveStreamingDom(tid);
    }
  }

  function patchLiveStreamingDom(tid) {
    if (S.prefs.activeTab !== 'chat' || (S.prefs.selectedThreadId !== tid && !S.isThreadVisibleInChat?.(tid))) {
      return;
    }
    const containers = (
      S.getChatStreamContainersForThread?.(tid) || [{ pane: 'left', streamEl: S.$('chat-stream') }]
    ).filter((c) => c && c.streamEl);
    if (!containers.length) return;
    const live = liveStreamsByThreadId.get(tid);
    if (!live || live.status !== 'working' || containers.some((c) =>
      !c.streamEl.querySelector('[data-streaming-turn="1"]') ||
      c.streamEl.querySelector('[data-prompt-status="working"] [data-prompt-working-elapsed]'))) {
      S.renderChatView(false);
      return;
    }
    // The first thought of a turn drawn before it (a run's first frame has none): the card exists only in the full
    // render, and the live status line needs it to open.
    if (
      String(live.fullThinking || '').trim() &&
      containers.some((c) => !c.streamEl.querySelector('[data-streaming-turn="1"] [data-stream-think-wrap]'))
    ) {
      S.renderChatView(false);
      return;
    }
    // The full render groups adjacent assistant messages into one bubble. Patch that
    // same body, including commentary already saved before the live message. Keep
    // the common single-message path independent of the length of the history.
    const messages = S.threadsCache[tid]?.messages || [];
    const last = messages.at(-1);
    let nextText = String(live.fullText || '');
    if (last?.isStreaming) {
      nextText = String(last.text || '');
      let start = messages.length - 1;
      while (start > 0 && messages[start - 1]?.role === 'assistant') start--;
      // The body the full render draws (js/chat.js projectPublicTurn): a reply whose source labels its parts shows
      // its answer, any other keeps the whole live text. A lone live message with no labels and no error line stays
      // on the short path.
      let turn = last;
      if (
        start < messages.length - 1 ||
        Array.isArray(last.publicSegments) ||
        last.publicErrorText ||
        String(last.status || '').toUpperCase() === 'ERROR'
      ) {
        turn = S.coalesceThreadMessages(messages.slice(start)).at(-1);
        nextText = S.publicTurnBodyText(turn);
      }
      // This patch redraws text and steps only. The fold's updates and the error block come from the full render, so
      // when what they were built from changes (the labels went with a changed text, another update arrived, an
      // error line) the turn is drawn again: an update never stays in the fold while its words show in the body.
      const publicSig = S.publicTurnSig(turn);
      if (
        containers.some(
          (c) => c.streamEl.querySelector('[data-streaming-turn="1"]')?.getAttribute('data-public-sig') !== publicSig
        )
      ) {
        S.renderChatView(false);
        return;
      }
    }
    const liveTools = Array.isArray(live.toolSteps) ? live.toolSteps : [];
    const hStr = S.fastHashStr || ((v) => String(v ?? '').length);
    const nextToolsSig = [
      live.status || '',
      live.activeTool || '',
      String(live.toolStepCount || ''),
      // The live line follows a hold for the owner's answer and the first reply text (it stops saying "Thinking…").
      String(Number(live.pendingPermissionCount || 0) > 0 ? 1 : 0),
      String(live.fullText || '').trim() ? 'T' : '',
      String(live.fullThinking || '').length,
      ...liveTools.map((ts) => {
        const outVal = ts?.output ?? ts?.stdout ?? ts?.stderr ?? '';
        const diffVal = ts?.diff ?? ts?.snippet ?? '';
        const argsVal = typeof ts?.args === 'string' ? ts.args : ts?.args ? JSON.stringify(ts.args) : '';
        return `${ts?.name || ''}:${ts?.label || ''}:${hStr(ts?.summary || '')}:${hStr(ts?.command || '')}:${ts?.state || ''}:${ts?.exitCode ?? ''}:${ts?.addedLines ?? ts?.added ?? ''}:${ts?.removedLines ?? ts?.removed ?? ''}:${ts?.durationMs ?? ''}:${ts?.matchCount ?? ''}:${hStr(outVal)}:${hStr(diffVal)}:${hStr(argsVal)}`;
      })
    ].join('|');

    for (const { pane, streamEl } of containers) {
      const turnEl = streamEl.querySelector('[data-streaming-turn="1"]');
      if (!turnEl) continue;
      const prevScrollTop = streamEl.scrollTop;
      const wasNearBottom = streamEl.scrollHeight - prevScrollTop - streamEl.clientHeight <= 120;
      const thinkWrap = turnEl.querySelector('[data-stream-think-wrap]');
      const thinkBody = turnEl.querySelector('[data-stream-think-body]');
      const focusSlot = turnEl.querySelector('[data-stream-focus-slot]');
      const stepsSlot = turnEl.querySelector('[data-stream-steps-slot]');
      const textWrap = turnEl.querySelector('[data-stream-text-body]');
      const toolSlot = turnEl.querySelector('[data-stream-tool-slot]');

      if (focusSlot && typeof S.renderLiveFocusBannerHtml === 'function') {
        const nextFocusHtml = S.renderLiveFocusBannerHtml(live.focusText || '', true);
        if (focusSlot.dataset.focusSig !== nextFocusHtml) {
          focusSlot.dataset.focusSig = nextFocusHtml;
          S.domPatch.setHtml(focusSlot, nextFocusHtml);
          focusSlot.hidden = !nextFocusHtml;
        }
      }
      if (stepsSlot && typeof S.renderStepsChecklistCardHtml === 'function') {
        const nextStepsHtml = S.renderStepsChecklistCardHtml(
          Array.isArray(live.stepsChecklist) ? live.stepsChecklist : [],
          `stream-${tid}`,
          true
        );
        if (stepsSlot.dataset.stepsSig !== nextStepsHtml) {
          stepsSlot.dataset.stepsSig = nextStepsHtml;
          S.domPatch.setHtml(stepsSlot, nextStepsHtml);
          stepsSlot.hidden = !nextStepsHtml;
        }
      }

      if (thinkWrap && thinkBody) {
        if (live.fullThinking) {
          thinkWrap.hidden = false;
          S.domPatch.setHtml(thinkBody, S.formatTurnMarkdown(live.fullThinking));
          const thinkPrev = turnEl.querySelector('[data-stream-think-preview]');
          if (thinkPrev) {
            const lastLine = String(live.fullThinking)
              .trim()
              .split(/\n+/)
              .filter(Boolean)
              .pop() || '';
            const prevHtml = S.formatMarkdownExcerpt ? S.formatMarkdownExcerpt(lastLine, { max: 96 }) : S.esc(lastLine.slice(0, 96));
            if (S.domPatch?.setHtml && S.domPatch.runWhenPointerFree) {
              S.domPatch.runWhenPointerFree(thinkPrev.closest('summary') || thinkPrev, 'stream-think-preview', () => S.domPatch.setHtml(thinkPrev, prevHtml));
            } else {
              thinkPrev.textContent = lastLine.slice(0, 96);
            }
          }
        } else {
          thinkWrap.hidden = true;
        }
      }

      if (turnEl.dataset.streamToolsSig !== nextToolsSig) {
        const activeInStream =
          document.activeElement &&
          streamEl.contains(document.activeElement) &&
          document.activeElement.matches('input, textarea, select');
        if (!activeInStream) {
          if (typeof S.patchLiveTurnAgentWorkDom === 'function') {
            S.patchLiveTurnAgentWorkDom(turnEl, live, tid);
            turnEl.dataset.streamToolsSig = nextToolsSig;
          } else {
            S.renderChatView(false);
            const refreshedTurn = streamEl.querySelector('[data-streaming-turn="1"]');
            if (refreshedTurn) refreshedTurn.dataset.streamToolsSig = nextToolsSig;
            return;
          }
        }
      }
      if (toolSlot) {
        if (live.activeTool) {
          const bAct = S.formatBrowserToolFallbackClient
            ? S.formatBrowserToolFallbackClient(String(live.activeTool), '')
            : { isBrowser: false, label: String(live.activeTool) };
          toolSlot.hidden = false;
          toolSlot.textContent = `⚡ ${bAct.isBrowser ? bAct.label : live.activeTool}`;
        } else {
          toolSlot.hidden = true;
        }
      }
      if (textWrap) {
        if (nextText && textWrap.__fastStreamText === nextText && textWrap.firstChild) {
          // Unchanged fullText on a tool/status-only delta: O(1) skip.
        } else if (
          nextText &&
          S.domPatch?.appendStreamingPlainTail?.(textWrap, textWrap.__fastStreamText, nextText)
        ) {
          textWrap.__fastStreamText = nextText;
        } else {
          const rendered = nextText ? S.formatTurnMarkdown(nextText) : '';
          S.domPatch.setHtml(textWrap, rendered + '<span class="stream-cursor"></span>');
          textWrap.__fastStreamText = nextText;
          S.hydrateChatInlineImages?.(turnEl, pane);
        }
      }
      if (wasNearBottom) {
        streamEl.scrollTop = streamEl.scrollHeight;
        S.markOffscreenStreamActivity?.(false, pane);
      } else {
        if (streamEl.scrollTop !== prevScrollTop) streamEl.scrollTop = prevScrollTop;
        S.markOffscreenStreamActivity?.(true, pane);
      }
      if (nextText.trim()) {
        const run = live.runKey;
        try { S.responseReporter?.render(run,textWrap,()=>streamEl.contains(textWrap) &&
          (liveStreamsByThreadId.get(tid)?.runKey === run || lastSubstantiveResponseRun(tid) === run)); } catch {}
      }
      S.syncChatJumpToBottomUi?.(pane);
      // A live reply can open a new section heading: the outline rail rescans at most every 600 ms while it streams.
      S.outlineRail?.noteDirty?.(pane, { delayMs: 600 });
    }
    const paintedText = Boolean(String(nextText || '').trim());
    const paintedActivity = Boolean(
      paintedText ||
      String(live.fullThinking || '').trim() ||
      live.activeTool ||
      liveTools.length > 0 ||
      String(live.focusText || '').trim() ||
      (Array.isArray(live.stepsChecklist) && live.stepsChecklist.length > 0)
    );
    if (paintedActivity || paintedText) {
      S.sendTimings?.noteStreamPaint?.({ thread: tid, cmdId: live.cmdId, hasActivity: paintedActivity, hasText: paintedText });
    }
    if (S.prefs.selectedThreadId === tid) {
      S.updateComposerActionButton();
      S.syncComposerPromptSuggestions?.();
    }
  }

  // The length the PC names a session at (theo-hub data.js SESSION_TITLE_MAX; this page's sidebar.js the same).
  const STAND_IN_TITLE_MAX = 120;

  function handleStreamDelta(rawDelta) {
    let delta = rawDelta?.delta && typeof rawDelta.delta === 'object' ? rawDelta.delta : rawDelta;
    if (!delta || typeof delta !== 'object') return;
    if (delta.deliveryVersion === 1 && delta.deliveryId) {
      wakeDeliveryLookup(delta);
      return;
    }
    // The stream door: a frame of a provider this app does not run (a newer PC's run, passed on by the relay or by
    // this PC) adds no row and opens no chat.
    // A Codex run's frames pass since Codex Phase 5 (the live stream of a session THEO started).
    if (!S.isDoorProvider(delta.provider, 'live_steps_and_focus')) return;
    const prov = S.providerOfFeature(delta.provider, 'live_steps_and_focus');
    // A frame comes only from the PC that runs the session: a Codex session with a live run takes messages.
    const runIsCodex = /*parity:live_steps_and_focus*/ prov === 'codex';
    const realId = cleanTargetThreadId(delta.realThreadId || delta.threadId || '');
    const draftId = String(delta.draftThreadId || delta.draftId || '').trim();
    const tid = realId || draftId || String(delta.runKey || delta.runId || '').trim();
    if (!tid) return;
    const prevLiveEntry = liveStreamsByThreadId.get(tid) || null;
    // A relayed copy can arrive behind the local connection for the same run.
    if (delta.runKey && delta.runKey === prevLiveEntry?.runKey && delta.seq < prevLiveEntry.seq &&
        !(delta.updatedAt > prevLiveEntry.updatedAt)) return;
    const responseToken = delta.firstTextTiming?.token;
    if (delta.firstTextTiming) {
      // Never copy the sample into a live thread, cached message or snapshot.
      const { firstTextTiming, ...frame } = delta;
      S.sendTimings?.noteHubStreamTiming?.(firstTextTiming);
      delta = frame;
    }
    const streamCmdId = String(delta.cmdId || '').trim();
    if (delta.textDelta || delta.thinkingDelta) S.sendTimings?.output(realId, draftId, streamCmdId);
    // Apply the same complete-partition check as a thread redraw. Unlabelled
    // text remains readable. Labelled progress belongs in the activity fold.
    const parts = Array.isArray(delta.publicSegments)
      ? S.projectPublicTurn?.({ text: delta.fullText, publicSegments: delta.publicSegments })
      : null;
    const labelled = parts?.source === 'segments';
    const hasDeltaText = labelled ? Boolean(parts.answer.trim()) : Boolean(
      (typeof delta.textDelta === 'string' && delta.textDelta.trim().length > 0) ||
      (typeof delta.fullText === 'string' && delta.fullText.trim().length > 0)
    );
    const hasDeltaActivity = Boolean(
      hasDeltaText || parts?.progress.length ||
      (typeof delta.thinkingDelta === 'string' && delta.thinkingDelta.length > 0) ||
      (typeof delta.fullThinking === 'string' && delta.fullThinking.trim().length > 0) ||
      delta.activeTool ||
      (Array.isArray(delta.toolSteps) && delta.toolSteps.length > 0) ||
      (typeof delta.focusText === 'string' && delta.focusText.trim().length > 0) ||
      (Array.isArray(delta.stepsChecklist) && delta.stepsChecklist.length > 0)
    );
    const isDeltaTerminal = ['done', 'completed', 'failed', 'error', 'cancelled'].includes(String(delta.status || ''));
    try { S.responseReporter?.delta(delta,responseToken,hasDeltaActivity,hasDeltaText,isDeltaTerminal); } catch {}
    if (hasDeltaActivity || hasDeltaText || isDeltaTerminal) {
      S.sendTimings?.noteStream?.({
        thread: realId,
        draft: draftId,
        cmdId: streamCmdId,
        hasActivity: hasDeltaActivity,
        hasText: hasDeltaText,
        isDone: isDeltaTerminal
      });
      S.noteTurnRealActivity?.(realId || draftId, draftId, {
        cmdId: streamCmdId, hasActivity: hasDeltaActivity, hasText: hasDeltaText, isDone: isDeltaTerminal
      });
    }

    if (realId && S.pendingNewSessionBind) {
      const wantDev = S.pendingNewSessionBind.targetDeviceId || '';
      const deltaDev = String(delta.deviceId || '').trim();
      const devMatches = !wantDev || !deltaDev || wantDev === deltaDev;
      const namesDraft = Boolean(draftId && S.pendingNewSessionBind.draftThreadId === draftId);
      const matchesDraft =
        namesDraft ||
        (!draftId && !S.threadsCache[S.pendingNewSessionBind.draftThreadId]?.cloudSend &&
          devMatches && S.pendingNewSessionBind.provider === prov &&
          Date.now() - Number(S.pendingNewSessionBind.createdAt || 0) < 35000 &&
          !(S.pendingNewSessionBind.knownIds && S.pendingNewSessionBind.knownIds.has(realId)));
      if (matchesDraft) {
        // Certain only when the stream names this draft; the provider-and-time match is a guess.
        S.bindDraftThreadToRealSession(S.pendingNewSessionBind.draftThreadId, realId, prov, { certain: namesDraft });
      }
    }
    // A stream that names a held grouping draft settles its start even when this page stopped waiting for that draft
    // (after 90 s, a reload, or a second send). A queued draft can still open its exact session.
    if (realId && draftId.startsWith('draft-new-')) {
      const draft = S.threadsCache[draftId];
      if (draft?.cloudSend && draft.provider === prov) {
        S.bindDraftThreadToRealSession(draftId, realId, prov, { certain: true });
      }
      S.noteGroupingDraftBound?.(draftId, realId, prov, { certain: true });
    }

    // An earlier answer can still be part of the transcript. Its final frame
    // cannot mark a different, confirmed prompt on this thread as completed.
    const waitingFor = S.pendingStartCommand?.(tid);
    const previousTurn = Boolean(waitingFor && streamCmdId && streamCmdId !== waitingFor);

    // A run held for the owner's answer (a Claude question, permission or dialog card) still streams `working`; its
    // frame's pendingPermissionCount says it waits. The host's own row for such a run reads waiting (remote.js and
    // relay_keepalive.cjs `runHeld`), so this frame must not turn it back to running: the session showed the green
    // running dot beside its own Inbox question (owner 2026-12-10). Read per frame: a frame without the count
    // (an IDE-route stream) is not held, and never inherits an older frame's count.
    const heldForAnswer = delta.status === 'working' && Number(delta.pendingPermissionCount || 0) > 0;
    // The run took a steer (theo-hub direct-runner.js _noteClaudeReplay): its live text restarted for the part after
    // the steer. A page that watched the run from before that point holds the earlier part in its live bubble; a page
    // with no live entry yet holds it in a thread copy built before that split (the PC's streaming reply). Both times
    // come from the PC's clock (the copy carries `liveSteerSplitAt`), never the page's.
    const deltaSplitAt = Number(delta.steerSplitAt || 0);
    const steerSplitNow = prevLiveEntry
      ? deltaSplitAt > Number(prevLiveEntry.steerSplitAt || 0)
      : deltaSplitAt > 0 && deltaSplitAt > Number(S.threadsCache[tid]?.liveSteerSplitAt || 0);
    const mergedDelta = {
      ...(liveStreamsByThreadId.get(tid) || {}),
      ...delta,
      cmdId: streamCmdId || (delta.runKey && delta.runKey === prevLiveEntry?.runKey ? prevLiveEntry.cmdId : ''),
      pendingPermissionCount: heldForAnswer ? Number(delta.pendingPermissionCount) : 0,
      provider: prov,
      receivedAt: Date.now()
    };
    if (labelled) {
      mergedDelta.publicSegments = delta.publicSegments.map(({ id, kind, text }) => ({ id, kind, text }));
    } else if (delta.publicSegments || mergedDelta.fullText !== prevLiveEntry?.fullText) {
      delete mergedDelta.publicSegments;
    }
    if (delta.status === 'working') delete mergedDelta.promptSuggestion;
    liveStreamsByThreadId.set(tid, mergedDelta);

    // A stream may precede the first list snapshot, including from an older
    // Hub. Redact before clipping, and keep the same label in the tab cache.
    const streamTitle = () => String(S.sessionTitleFromPrompt?.(delta.prompt) ||
      S.redactSessionTitleSecrets?.(delta.title) || delta.title || 'Live Session').slice(0, STAND_IN_TITLE_MAX);
    let streamStatusChanged = false;
    let listedTitle = '';
    if (S.appState && Array.isArray(S.appState.rows)) {
      let row = S.appState.rows.find((r) => r && r.id === tid);
      if (!row && realId) {
        // A stand-in for a running session the list does not show (not yet, or no longer). When the list did show
        // it before, the stand-in keeps that row's name and place (group, the plan it is linked under, pin), so the
        // session does not jump out of its family under another name until the list has it again. A change this page
        // made and the PC has not confirmed (pendingRowOverrides: a rename, a move, a link, a pin) comes first, and a
        // session this page archived takes nothing from its old row.
        const listed = lastListedRowById.get(realId);
        const pending = S.pendingRowOverrides.get(realId) || null;
        const pendingSays = (key) => Boolean(pending) && Object.prototype.hasOwnProperty.call(pending, key);
        const known = listed && !listed.archived && !(pendingSays('archived') && pending.archived) ? listed : null;
        // A worker can stream before its first list entry. Once listed, the owner's
        // placement (including an unlink) takes precedence over launch metadata.
        const launchParent = !listed && !pending?.archived && delta.parentId !== realId &&
          Number(delta.parentUpdatedAt) > 0 && cleanTargetThreadId(delta.parentId || '') ? delta : null;
        const placement = pendingSays('parentId') ? pending : known || launchParent;
        const keptTitle = (pendingSays('title') && pending.title) || known?.title || '';
        const keptPin = pendingSays('pinned')
          ? pending.pinned
            ? { pinned: true, pinnedAt: Number(pending.pinnedAt || 0), pinUpdatedAt: Number(pending.pinUpdatedAt || 0) }
            : null
          : known?.pinned
            ? { pinned: true, pinnedAt: Number(known.pinnedAt || 0), pinUpdatedAt: Number(known.pinUpdatedAt || 0) }
            : null;
        row = {
          id: realId,
          // Cut where the PC cuts (STAND_IN_TITLE_MAX), so the name stays the same when the real row lands; a 64 cut
          // grew a long name then.
          title: keptTitle ? String(keptTitle).slice(0, 400) : streamTitle(),
          provider: prov,
          folder: delta.folder || delta.workspaceName || known?.folder || '',
          model: delta.model || known?.model || '',
          group: (pendingSays('group') ? pending.group : known?.group) || '',
          parentId: placement?.parentId || '',
          parentUpdatedAt: Number(placement?.parentUpdatedAt || 0),
          ...(known?.createdAt ? { createdAt: known.createdAt } : {}),
          ...(placement && placement === launchParent ? { linkedLaunchAt: launchParent.parentUpdatedAt } : {}),
          ...(keptPin || {}),
          ...(known?.open ? { open: true } : {}),
          deviceId: delta.deviceId || known?.deviceId || '',
          deviceName: delta.deviceName || known?.deviceName || '',
          status: heldForAnswer ? 'waiting' : 'working',
          statusLabel: heldForAnswer ? 'Needs your answer' : 'Streaming Live',
          dot: heldForAnswer ? 'waiting' : 'running',
          ...(runIsCodex ? { readOnly: false } : {}),
          at: Date.now()
        };
        S.appState.rows.unshift(row);
        S.appState.rows.sort(S.compareRowsPinnedFirst);
        streamStatusChanged = true;
      } else if (row && !previousTurn) {
        const prevWorking = row.status === 'working' || row.dot === 'running';
        const prevStatus = row.status;
        if (runIsCodex && row.readOnly !== false) {
          row.readOnly = false;
          streamStatusChanged = true;
        }
        row.at = Date.now();
        S.noteRowOverride(row.id, { lastWorkedAt: row.at });
        if (delta.deviceId) row.deviceId = delta.deviceId;
        if (delta.deviceName) row.deviceName = delta.deviceName;
        if (heldForAnswer) {
          row.status = 'waiting';
          row.statusLabel = 'Needs your answer';
          row.dot = 'waiting';
          delete row.promptSuggestion;
          if (S.threadsCache[tid]) delete S.threadsCache[tid].promptSuggestion;
        } else if (delta.status === 'working') {
          row.status = 'working';
          row.statusLabel = 'Streaming Live';
          row.dot = 'running';
          delete row.promptSuggestion;
          if (S.threadsCache[tid]) delete S.threadsCache[tid].promptSuggestion;
        } else if (delta.status === 'failed' || delta.status === 'error') {
          row.status = 'completed';
          row.statusLabel = 'Failed';
          row.dot = row.open ? 'idle' : null;
          delete row.promptSuggestion;
          if (S.threadsCache[tid]) delete S.threadsCache[tid].promptSuggestion;
        } else if (delta.status === 'done' || delta.status === 'completed') {
          row.status = 'completed';
          row.statusLabel = 'Completed';
          row.dot = row.open ? 'idle' : null;
          const deltaSug =
            /*parity:prompt_suggestions*/ prov === 'claude' && typeof delta.promptSuggestion === 'string'
              ? delta.promptSuggestion.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
              : '';
          if (deltaSug) {
            row.promptSuggestion = deltaSug;
            if (S.threadsCache[tid]) S.threadsCache[tid].promptSuggestion = deltaSug;
          } else {
            delete row.promptSuggestion;
            if (S.threadsCache[tid]) delete S.threadsCache[tid].promptSuggestion;
          }
        }
        listedTitle = row.title;
        const nextWorking = row.status === 'working' || row.dot === 'running';
        // A held frame on a row this page had as finished turns it waiting: redraw for that too.
        if (prevWorking !== nextWorking || prevStatus !== row.status) streamStatusChanged = true;
        S.appState.rows.sort(S.compareRowsPinnedFirst);
      }
    }

    if (!S.threadsCache[tid]) {
      S.threadsCache[tid] = {
        id: tid,
        provider: prov,
        title: listedTitle || streamTitle(),
        ...(runIsCodex ? { readOnly: false } : {}),
        messages: []
      };
    }
    if (delta.status === 'done' || delta.status === 'completed') {
      const deltaSug =
        /*parity:prompt_suggestions*/ prov === 'claude' && typeof delta.promptSuggestion === 'string'
          ? delta.promptSuggestion.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)
          : '';
      if (deltaSug) S.threadsCache[tid].promptSuggestion = deltaSug;
      else delete S.threadsCache[tid].promptSuggestion;
    } else if (delta.status === 'working' || delta.status === 'failed' || delta.status === 'error') {
      delete S.threadsCache[tid].promptSuggestion;
    }
    const isFailed = delta.status === 'failed' || delta.status === 'error';
    const errText = isFailed ? String(delta.error || mergedDelta.error || '').trim() : '';
    const msgs = Array.isArray(S.threadsCache[tid].messages) ? S.threadsCache[tid].messages : [];
    const streamMsgId = `stream-${delta.runKey || delta.runId || tid}`;
    if (steerSplitNow) {
      // Keep the part before the steer as it stood (the next thread read replaces it with the transcript's copy, the
      // steer in its place), and let the part after it stream into a new bubble below the steer.
      const before = msgs.find((m) => m && (m.id === streamMsgId || m.isStreaming));
      if (before) {
        before.id = `${streamMsgId}-before-${Number(delta.steerSplitAt)}`;
        before.isStreaming = false;
        before.activeTool = '';
        before.focusText = '';
      }
      setTimeout(() => {
        fetchThreadDetail(tid, prov).catch(() => {});
      }, 600);
    }
    let streamMsg = msgs.find((m) => m && (m.id === streamMsgId || m.isStreaming));
    const isWorking = delta.status === 'working';
    const incomingTrimmed = String(mergedDelta.fullText || '').trim();
    const displayStreamText =
      mergedDelta.fullText || (!isWorking && errText ? `⚠️ Session failed: ${errText}` : '');
    const lastNonStreamAssistant = [...msgs]
      .reverse()
      .find((m) => m && m.role === 'assistant' && m.id !== streamMsgId && !m.isStreaming);
    const alreadyPersisted = Boolean(
      !isWorking &&
        incomingTrimmed &&
        lastNonStreamAssistant &&
        String(lastNonStreamAssistant.text || '').trim() === incomingTrimmed
    );

    if (!streamMsg && !alreadyPersisted) {
      streamMsg = {
        id: streamMsgId,
        role: 'assistant',
        createdAt: new Date().toISOString(),
        text: displayStreamText,
        thinking: mergedDelta.fullThinking || '',
        toolCalls: Array.isArray(mergedDelta.toolSteps) ? mergedDelta.toolSteps : [],
        ...(Number(mergedDelta.toolStepCount) > 0 ? { totalTurnTools: Math.floor(Number(mergedDelta.toolStepCount)) } : {}),
        stepsChecklist: Array.isArray(mergedDelta.stepsChecklist) ? mergedDelta.stepsChecklist : [],
        focusText: isWorking ? String(mergedDelta.focusText || '') : '',
        activeTool: mergedDelta.activeTool || '',
        deviceName: mergedDelta.deviceName || '',
        isStreaming: isWorking
      };
      msgs.push(streamMsg);
    } else if (streamMsg) {
      const textBeforeFrame = streamMsg.text;
      if (displayStreamText) streamMsg.text = displayStreamText;
      else if (mergedDelta.fullText !== undefined) streamMsg.text = mergedDelta.fullText;
      // Labels and a named error line describe the text they came with: a frame that changes it leaves neither.
      if (streamMsg.text !== textBeforeFrame) {
        delete streamMsg.publicSegments;
        delete streamMsg.publicErrorText;
      }
      if (mergedDelta.fullThinking !== undefined) streamMsg.thinking = mergedDelta.fullThinking;
      if (Array.isArray(mergedDelta.toolSteps)) streamMsg.toolCalls = mergedDelta.toolSteps;
      // Every step the run has made (the frame carries the latest 12): the live line and Worked for count them all.
      if (Number(mergedDelta.toolStepCount) > 0) streamMsg.totalTurnTools = Math.floor(Number(mergedDelta.toolStepCount));
      if (Array.isArray(mergedDelta.stepsChecklist)) streamMsg.stepsChecklist = mergedDelta.stepsChecklist;
      streamMsg.focusText = isWorking ? String(mergedDelta.focusText || '') : '';
      streamMsg.activeTool = isWorking ? mergedDelta.activeTool || '' : '';
      streamMsg.isStreaming = isWorking;
      if (mergedDelta.deviceName) streamMsg.deviceName = mergedDelta.deviceName;
    }
    // Keep late frames associated with their own turn during a redraw. The
    // local association is excluded from serialized messages and snapshots.
    if (streamMsg) {
      if (labelled && streamMsg.text === delta.fullText) streamMsg.publicSegments = mergedDelta.publicSegments;
      Object.defineProperty(streamMsg, 'responseRun', { value:mergedDelta.runKey, configurable:true });
      Object.defineProperty(streamMsg, 'streamCmdId', { value: mergedDelta.cmdId, configurable: true });
    }
    S.threadsCache[tid].messages = msgs;
    if (isFailed) {
      const wasPendingDraft = S.pendingNewSessionBind?.draftThreadId === tid;
      if (tid.startsWith('draft-') && wasPendingDraft) {
        S.pendingNewSessionBind = null;
        // The run failed before it had an id: no session was started for any grouping it carried.
        S.forgetGroupingDraftStart?.(tid);
      }
      if (errText && (S.prefs.selectedThreadId === tid || wasPendingDraft)) {
        S.showToast?.(errText);
      }
    }

    if (!isWorking) {
      const skipUnboundDraftFetch = tid.startsWith('draft-');
      setTimeout(() => {
        if (!skipUnboundDraftFetch) {
          fetchThreadDetail(tid, prov)
            .then((loaded) => {
              if (loaded && Array.isArray(loaded.messages) && loaded.messages.length > 0) {
                const curLive = liveStreamsByThreadId.get(tid);
                if (curLive && curLive.status !== 'working') {
                  liveStreamsByThreadId.delete(tid);
                }
              }
            })
            .catch(() => {});
        }
        S.renderPulseView();
        S.renderSessionsView();
      }, 450);
    }

    if (S.prefs.activeTab === 'chat' && (S.prefs.selectedThreadId === tid || S.isThreadVisibleInChat?.(tid))) {
      streamDomPendingTids.add(tid);
      if (!streamDomRafId) {
        streamDomRafId = requestAnimationFrame(flushLiveStreamingDomPatches);
      }
    } else if (S.prefs.activeTab === 'chat' && S.prefs.splitWatchOpen && S.prefs.splitWatchThreadId === tid) {
      S.renderSplitWatchPane();
    } else if (!isWorking) {
      S.renderPulseView();
      S.renderSessionsView();
    }
    if (streamStatusChanged || !isWorking) {
      S.renderIdeSidebar();
      S.syncAndRenderEditorTabs();
      S.renderSessionsView();
    }
  }

  function rejectPendingRpcsForSocket(wsConn, reason = 'ws_closed') {
    for (const [reqId, pending] of Array.from(wsPendingRpcs.entries())) {
      if (!wsConn || pending.ws === wsConn) {
        clearTimeout(pending.timer);
        wsPendingRpcs.delete(reqId);
        pending.reject(new Error(reason));
      }
    }
  }

  function sendWsRpc(wsConn, framePayload, timeoutMs = 9000) {
    return new Promise((resolve, reject) => {
      if (!wsConn || wsConn.readyState !== 1) {
        reject(new Error('ws_not_open'));
        return;
      }
      const reqId = `rpc-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
      let stopLookup;
      const timer = setTimeout(() => {
        stopLookup?.();
        wsPendingRpcs.delete(reqId);
        reject(new Error('ws_rpc_timeout'));
      }, timeoutMs);
      wsPendingRpcs.set(reqId, {
        resolve(value) { stopLookup?.(); resolve(value); },
        reject(error) { stopLookup?.(); reject(error); },
        timer, ws: wsConn
      });
      try {
        wsConn.send(JSON.stringify({ ...framePayload, reqId }));
        if (framePayload.cmd?.type === 'send') {
          const edge = wsConn === edgeWs;
          const cmd = framePayload.cmd;
          if (cmd.deliveryVersion === 1) {
            stopLookup = watchFirstReceipt(cmd.cmdId, framePayload.targetDeviceId, receipt => {
              const pending = wsPendingRpcs.get(reqId);
              if (!pending || pending.ws !== wsConn) return;
              clearTimeout(pending.timer);
              wsPendingRpcs.delete(reqId);
              pending.resolve(receipt);
            });
          }
          try {
            S.sendTimings?.noteWrite?.(framePayload.cmd.cmdId, edge ? 'relay' : 'local',
              edge ? edgeReconnectAttempts : localWsReconnectAttempts);
          } catch { /* A diagnostic must never turn a successful write into a retry. */ }
        }
      } catch (err) {
        clearTimeout(timer);
        wsPendingRpcs.delete(reqId);
        reject(err);
      }
    });
  }

  const wsBaselineBySocket = new WeakMap();
  const wsDeltaStats = {
    stateFrames: 0,
    patchFrames: 0,
    patchedRows: 0,
    resyncRequests: 0,
    lastSeq: 0,
    edgeSuppressedForLocal: 0,
    prewarmHintsSent: 0
  };

  const PREWARM_HINT_MIN_INTERVAL_MS = 12000;
  const PREWARM_HINT_PENDING_TTL_MS = 45000;
  const lastPrewarmHintById = new Map();
  let pendingPrewarmHint = null;

  function flushPendingPrewarmHint() {
    if (!pendingPrewarmHint) return false;
    const item = pendingPrewarmHint;
    pendingPrewarmHint = null;
    if (
      !item ||
      !item.threadId ||
      Date.now() - Number(item.at || 0) > PREWARM_HINT_PENDING_TTL_MS ||
      S.isPinLocked()
    ) {
      return false;
    }
    const stillActive =
      item.threadId === S.prefs.selectedThreadId || item.threadId === S.prefs.splitWatchThreadId;
    if (!stillActive) return false;
    return emitPrewarmHint(item.threadId, { ...(item.opts || {}), noQueue: true });
  }

  function emitPrewarmHint(threadId, opts = {}) {
    if ((S.isHeadlessBrowser && !window.__THEO_ALLOW_MOCK_WS) || S.isPinLocked()) {
      return false;
    }
    const cleanTid = String(threadId || '')
      .trim()
      .replace(/^(?:antigravity|claude):/, '');
    if (
      !cleanTid ||
      cleanTid === '__new__' ||
      cleanTid === '__new_claude__' ||
      cleanTid.startsWith('cmd-') ||
      cleanTid.startsWith('draft-') ||
      !/^[A-Za-z0-9._:-]{1,160}$/.test(cleanTid)
    ) {
      return false;
    }
    const now = Date.now();
    if (!opts.force) {
      const lastSent = Number(lastPrewarmHintById.get(cleanTid) || 0);
      if (now - lastSent < PREWARM_HINT_MIN_INTERVAL_MS) {
        return false;
      }
    }
    const matchedRow = (S.appState?.rows || []).find((r) => r && r.id === cleanTid) || null;
    const rowDeviceId = String(opts.targetDeviceId || matchedRow?.deviceId || '').trim();
    const resolvedProv = String(opts.provider || matchedRow?.provider || '').trim();
    const isRemotePeerRow = Boolean(
      rowDeviceId && localWsDevice?.id && rowDeviceId !== localWsDevice.id
    );
    const frame = {
      type: 'prewarm_hint',
      threadId: cleanTid,
      ...(resolvedProv ? { provider: resolvedProv } : {}),
      ...(rowDeviceId ? { targetDeviceId: rowDeviceId } : {}),
      source: String(opts.source || 'tap').trim().slice(0, 32),
      ts: now
    };
    let transportSent = false;
    if (!isRemotePeerRow && localWsAuthed && localWs && localWs.readyState === 1) {
      try {
        localWs.send(JSON.stringify(frame));
        transportSent = 'local';
      } catch {}
    } else if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
      try {
        edgeWs.send(JSON.stringify({ ...frame, targetDeviceId: rowDeviceId || 'auto' }));
        transportSent = 'edge';
      } catch {}
    } else if (localWsAuthed && localWs && localWs.readyState === 1) {
      try {
        localWs.send(JSON.stringify(frame));
        transportSent = 'local-forward';
      } catch {}
    }
    if (!transportSent) {
      if (!opts.noQueue) {
        pendingPrewarmHint = {
          threadId: cleanTid,
          opts: { ...opts, noQueue: true },
          at: now
        };
      }
      return false;
    }
    if (pendingPrewarmHint && pendingPrewarmHint.threadId === cleanTid) {
      pendingPrewarmHint = null;
    }
    S.setBoundedMap(lastPrewarmHintById, cleanTid, now, 64);
    wsDeltaStats.prewarmHintsSent += 1;
    return transportSent;
  }

  function getSocketBaselineMap(ws) {
    if (!ws || typeof ws !== 'object') return null;
    let map = wsBaselineBySocket.get(ws);
    if (!map) {
      map = new Map();
      wsBaselineBySocket.set(ws, map);
    }
    return map;
  }

  function cloneBaselineSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    return {
      ...snap,
      rows: Array.isArray(snap.rows)
        ? snap.rows.map((r) => (r && typeof r === 'object' ? { ...r } : r))
        : []
    };
  }

  // Live only. A lost acknowledgement can be retried explicitly with the same
  // request ID. Never put a scan, investigation or schedule change in the outbox.
  async function requestPwaAudit(targetDeviceId, input) {
    if (!targetDeviceId || targetDeviceId === 'auto') throw Error('Missing speed host');
    const command = { ...input, requestId: input.requestId || crypto.randomUUID(), createdAt: Date.now() };
    const cmd = { type: 'pwaAudit', targetDeviceId, command };
    const localOwner = localWsDevice?.id === targetDeviceId;
    const local = localOwner && isLocalWsAuthoritativeForDevice(targetDeviceId);
    const edge = edgeWsAuthed && edgeWs?.readyState === 1;
    const timeout = ['state', 'preview'].includes(input.action) ? 15000 : 65000;
    let reply;
    if (local || edge) {
      const rpc = await sendWsRpc(local ? localWs : edgeWs, { type: 'rpc_cmd', targetDeviceId, cmd }, timeout);
      reply = rpc?.result;
    } else if (localOwner && connMode === 'local' && localBridgeBase) {
      const res = await authFetchLocal(localBridgeBase + '/api/rpc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cmd), signal: AbortSignal.timeout(timeout)
      });
      reply = await res.json();
    }
    if (reply?.deviceId !== targetDeviceId || reply.pwaAudit?.deviceId !== targetDeviceId ||
        (reply.rev != null && !(reply.pwaAudit.rev >= reply.rev))) {
      throw Error('Unconfirmed speed request');
    }
    return { ...reply, pwaAudit: { ...reply.pwaAudit, confirmedAt: Date.now(), offline: false } };
  }

  async function requestBrowserWork(targetDeviceId, input) {
    if (!['state','cancel'].includes(input.action) || !targetDeviceId || targetDeviceId === 'auto') throw Error('Missing browser task or host');
    const command = { action: input.action, id: input.id, createdAt: Date.now() };
    const cmd = { type: 'browserWork', targetDeviceId, command };
    const localOwner = localWsDevice?.id === targetDeviceId;
    const local = localOwner && isLocalWsAuthoritativeForDevice(targetDeviceId);
    const edge = edgeWsAuthed && edgeWs?.readyState === 1;
    const timeout = 15000;
    let reply;
    if (local || edge) {
      const rpc = await sendWsRpc(local ? localWs : edgeWs, { type: 'rpc_cmd', targetDeviceId, cmd }, timeout);
      reply = rpc?.result;
    } else if (localOwner && connMode === 'local' && localBridgeBase) {
      const res = await authFetchLocal(localBridgeBase + '/api/rpc', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cmd), signal: AbortSignal.timeout(timeout)
      });
      reply = await res.json();
    }
    if (reply?.deviceId!==targetDeviceId || reply.browserWork?.deviceId!==targetDeviceId)
      throw Error('Browser activity unconfirmed. Reconnect to check this task.');
    return reply;
  }

  async function requestAutoQueue(command) {
    if (!edgeWsAuthed || edgeWs?.readyState !== 1) throw Error('Reconnect to the fleet to check the queue.');
    const response = await sendWsRpc(edgeWs, {type:'rpc_cmd',targetDeviceId:'edge_cache',
      cmd:{type:'autoQueue',command}},15000);
    if (!response?.ok || !response.result) throw Error(response?.error || 'Check queue status before starting again.');
    return response.result;
  }

  // Deliberately live-only. A timeout is ambiguous, so never fail over after sending.
  async function requestAutoJob(targetDeviceId, input) {
    if (!targetDeviceId || targetDeviceId === 'auto') throw Error('Choose a connected device.');
    const read = input.action === 'state';
    const command = read ? {...input,action:'state',targetDeviceId} :
      {...input,targetDeviceId,requestId:input.requestId || crypto.randomUUID(),createdAt:Date.now()};
    const cmd = {version:1,type:read?'autoState':'autoCommand',targetDeviceId,command};
    let out;
    // A local socket may hold a mirrored snapshot of another server. Auto
    // requests must reach the owner, which rejects commands for a peer.
    const localOwner = localWsDevice?.id === targetDeviceId;
    const local = localOwner && isLocalWsAuthoritativeForDevice(targetDeviceId);
    const edge = edgeWsAuthed && edgeWs?.readyState === 1;
    const canUseHttp = connMode === 'local' && localBridgeBase && localOwner;
    const viaSocket = async ws => {
      const response = await sendWsRpc(ws,{type:'rpc_cmd',targetDeviceId,cmd},read ? 30000 : 65000);
      if (read && response?.result?.error === 'Waiting for fresh THEO state') {
        requestWsStateResync(ws,targetDeviceId,ws === localWs ? 'local' : 'edge');
      }
      if (!response?.result && response?.error) throw Error(response.error);
      return response?.result;
    };
    const viaHttp = async () => {
      const res=await authFetchLocal(localBridgeBase+'/api/rpc',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(cmd),signal:AbortSignal.timeout(read ? 30000 : 65000)});
      return res.json();
    };
    if (local || edge) {
      try {
        out = await viaSocket(local ? localWs : edgeWs);
      } catch (err) {
        if (!read) throw err;
        if (local && edge) out = await viaSocket(edgeWs);
        else if (canUseHttp) out = await viaHttp();
        else throw err;
      }
    } else if (canUseHttp) out = await viaHttp();
    else throw Error('Reconnect to THEO to check this server.');
    if(!out?.ok || out.version!==1 || out.deviceId!==targetDeviceId || out.supported!==true)
      throw Error(out?.error || (read?'Update the selected host to use Auto.':'No confirmation. Check the host before starting another job.'));
    return out;
  }

  function isLocalWsAuthoritativeForDevice(devId) {
    const cleanId = String(devId || '').trim();
    if (!cleanId || !localWsAuthed || !localWs || localWs.readyState !== 1) {
      return false;
    }
    if (localWsDevice?.id && String(localWsDevice.id).trim() === cleanId) {
      return true;
    }
    return Boolean(wsBaselineBySocket.get(localWs)?.has(cleanId));
  }

  // Keep extra rows outside the socket baseline. The relay's patches only
  // describe the compact frame, so a new revision must replace the whole tail.
  const recentTails = new Map();
  function withRecentTail(snapshot, deviceId, opts) {
    const revision = snapshot.recentTail;
    const ws = edgeWs;
    if (!deviceId || !revision || !ws || ws.readyState !== 1 || !edgeWsAuthed) {
      if (!opts.stored) recentTails.delete(deviceId);
      return snapshot;
    }
    let entry = recentTails.get(deviceId);
    if (entry?.revision !== revision || entry.ws !== ws) {
      entry = { revision, ws };
      recentTails.set(deviceId, entry);
    }
    if (entry.rows) {
      const rows = snapshot.rows || [];
      const known = new Set(rows.map(r => r.id));
      return { ...snapshot, rows: rows.concat(entry.rows.filter(r => !known.has(r.id))) };
    }
    entry.latest = { snapshot, opts };
    if (!entry.pending && !(entry.retryAt > Date.now())) {
      entry.pending = true;
      loadRecentTail(deviceId, entry).catch(() => {
        // A newer live frame starts its own request. Retry transient failures
        // on a subsequent heartbeat without flooding an offline PC.
        entry.pending = false;
        entry.retryAt = Date.now() + 5000;
      });
    }
    return snapshot;
  }

  async function loadRecentTail(deviceId, entry) {
    const { revision, ws } = entry;
    const rows = [];
    const current = () => recentTails.get(deviceId) === entry && ws === edgeWs &&
      ws.readyState === 1 && !isLocalWsAuthoritativeForDevice(deviceId);
    while (current()) {
      const rpc = await sendWsRpc(ws, { type: 'rpc_cmd', targetDeviceId: deviceId,
        cmd: { type: 'searchSessions', recentTail: revision, offset: rows.length } }, 6000);
      if (!current()) return;
      const page = rpc?.result || rpc;
      if (rpc?.cached || !page?.ok || page.recentTail !== revision || page.offset !== rows.length ||
          !Array.isArray(page.results) || !page.results.length || page.results.length > 50 ||
          page.results.some(r => !r?.id || r.archived || r.remotePeer || (r.deviceId && r.deviceId !== deviceId))) {
        throw Error('Recent sessions unavailable');
      }
      rows.push(...page.results);
      if (!page.more) {
        entry.rows = rows;
        const { snapshot, opts } = entry.latest;
        delete entry.latest;
        ingestIncomingHostState(snapshot, deviceId, opts);
        return;
      }
    }
  }

  // opts.saved: the relay's saved copy of a PC's list (`cached: true` on the frame or the answer): the PC's last
  // list as the relay holds it, however long ago that was. It still sets the baseline that row patches build on,
  // but as a list it is a stored copy (storeHostSnapshotEntry 'relay'), never a live one.
  function recordWsFullState(ws, snap, fallbackDevId = '', seq = null, transport = 'local', opts = {}) {
    if (!snap || typeof snap !== 'object') return false;
    const devId = String(snap?.device?.id || fallbackDevId || localWsDevice?.id || '').trim();
    const mapKey = devId || '__default__';
    const sockMap = getSocketBaselineMap(ws);
    if (sockMap) {
      const prevEntry = sockMap.get(mapKey);
      const nextSeq = typeof seq === 'number' && Number.isFinite(seq) ? seq : null;
      sockMap.set(mapKey, {
        seq: nextSeq,
        snapshot: cloneBaselineSnapshot(snap),
        lastResyncReqAt: nextSeq === null ? Number(prevEntry?.lastResyncReqAt || 0) : 0
      });
    }
    wsDeltaStats.stateFrames += 1;
    if (typeof seq === 'number' && Number.isFinite(seq)) {
      wsDeltaStats.lastSeq = seq;
    }
    if (transport === 'edge' && isLocalWsAuthoritativeForDevice(devId)) {
      wsDeltaStats.edgeSuppressedForLocal += 1;
      return false;
    }
    ingestIncomingHostState(
      cloneBaselineSnapshot(snap),
      devId || fallbackDevId,
      opts && opts.saved ? { stored: 'relay' } : {}
    );
    return true;
  }

  function requestWsStateResync(ws, devId = '', transport = 'local') {
    if (!ws || ws.readyState !== 1) return false;
    const sockMap = getSocketBaselineMap(ws);
    const mapKey = String(devId || '').trim() || '__default__';
    let entry = sockMap ? sockMap.get(mapKey) : null;
    const now = Date.now();
    if (entry && now - Number(entry.lastResyncReqAt || 0) < 1500) {
      return false;
    }
    if (!entry) {
      entry = { seq: null, snapshot: null, lastResyncReqAt: now };
      if (sockMap) sockMap.set(mapKey, entry);
    } else {
      entry.lastResyncReqAt = now;
    }
    wsDeltaStats.resyncRequests += 1;
    if (transport === 'local') {
      try {
        ws.send(JSON.stringify({ type: 'resync_state', targetDeviceId: devId || undefined }));
      } catch {}
      return true;
    }
    sendWsRpc(ws, { type: 'rpc_cmd', action: 'getState', targetDeviceId: devId || undefined }, 8000)
      .then((res) => {
        const st = res?.result?.state || res?.state || null;
        const resolvedSeq =
          typeof res?.result?.seq === 'number'
            ? res.result.seq
            : typeof res?.seq === 'number'
              ? res.seq
              : typeof st?.seq === 'number'
                ? st.seq
                : null;
        if (st && typeof st === 'object') {
          recordWsFullState(ws, st, devId, resolvedSeq, 'edge', { saved: Boolean(res?.cached || res?.result?.cached) });
        }
      })
      .catch(() => {});
    return true;
  }

  function applyIncomingWsRowPatch(ws, msg, fallbackDevId = '', transport = 'local') {
    if (!msg || typeof msg !== 'object') return false;
    const sockMap = getSocketBaselineMap(ws);
    const rawDevId = String(msg.deviceId || msg.device?.id || fallbackDevId || '').trim();
    const lookupKey = rawDevId || '__default__';
    const base = (sockMap && (sockMap.get(lookupKey) || sockMap.get('__default__'))) || null;
    const hasSeq = typeof msg.seq === 'number' && Number.isFinite(msg.seq);
    const seqValid =
      !hasSeq ||
      (base && typeof base.seq === 'number' && Number.isFinite(base.seq) && msg.seq === base.seq + 1);
    if (!base || !base.snapshot || !seqValid) {
      requestWsStateResync(ws, rawDevId, transport);
      return false;
    }

    const remIds = new Set(Array.isArray(msg.removedIds) ? msg.removedIds.map(String) : []);
    const remKeys = new Set(Array.isArray(msg.removedKeys) ? msg.removedKeys.map(String) : []);
    const hasExplicitRemKeys = remKeys.size > 0;
    const prevRows = Array.isArray(base.snapshot.rows) ? base.snapshot.rows : [];
    const nextRows = [];
    const idxByKey = new Map();
    const idxById = new Map();
    for (let i = 0; i < prevRows.length; i += 1) {
      const r = prevRows[i];
      if (!r || typeof r !== 'object') continue;
      const rawKey = String(r.key || '').trim();
      const rid = String(r.id || '').trim();
      const rk = rawKey || rid;
      const shouldDrop = hasExplicitRemKeys
        ? Boolean((rk && remKeys.has(rk)) || (!rawKey && rid && remIds.has(rid)))
        : Boolean((rid && remIds.has(rid)) || (rk && remKeys.has(rk)));
      if (shouldDrop) {
        continue;
      }
      const cloned = { ...r };
      const idx = nextRows.length;
      nextRows.push(cloned);
      if (rawKey) idxByKey.set(rawKey, idx);
      if (rid) {
        const list = idxById.get(rid) || [];
        list.push({ idx, rawKey });
        idxById.set(rid, list);
      }
    }

    const rawUpserts = Array.isArray(msg.upserts) ? msg.upserts : [];
    for (let i = 0; i < rawUpserts.length; i += 1) {
      const u = rawUpserts[i];
      if (!u || typeof u !== 'object') continue;
      const rawUKey = String(u.key || '').trim();
      const rid = String(u.id || u.key || '').trim();
      const rk = rawUKey || rid;
      if (!rid && !rk) continue;
      let hitIdx = rawUKey && idxByKey.has(rawUKey) ? idxByKey.get(rawUKey) : undefined;
      if (hitIdx === undefined && rid && idxById.has(rid)) {
        const idEntries = idxById.get(rid);
        if (!rawUKey) {
          if (idEntries.length === 1) {
            hitIdx = idEntries[0].idx;
          } else {
            const keylessMatch = idEntries.find((e) => !e.rawKey);
            if (keylessMatch) hitIdx = keylessMatch.idx;
          }
        } else {
          const keylessMatch = idEntries.find((e) => !e.rawKey);
          if (keylessMatch) hitIdx = keylessMatch.idx;
        }
      }
      if (hitIdx !== undefined) {
        const prevKey = String(nextRows[hitIdx]?.key || '').trim();
        const mergedKey = rawUKey || prevKey;
        const cloned = mergedKey ? { ...u, id: rid || mergedKey, key: mergedKey } : { ...u, id: rid };
        nextRows[hitIdx] = cloned;
        if (mergedKey) idxByKey.set(mergedKey, hitIdx);
        if (rid && idxById.has(rid)) {
          for (const entry of idxById.get(rid)) {
            if (entry.idx === hitIdx) entry.rawKey = mergedKey;
          }
        }
      } else {
        const cloned = rawUKey ? { ...u, id: rid || rawUKey, key: rawUKey } : { ...u, id: rid };
        const newIdx = nextRows.length;
        nextRows.push(cloned);
        if (rawUKey) idxByKey.set(rawUKey, newIdx);
        if (rid) {
          const list = idxById.get(rid) || [];
          list.push({ idx: newIdx, rawKey: rawUKey });
          idxById.set(rid, list);
        }
      }
    }

    nextRows.sort(S.compareRowsPinnedFirst);

    const nextSnap = {
      ...base.snapshot,
      generatedAt: Number(msg.generatedAt || Date.now()),
      total: typeof msg.total === 'number' ? msg.total : nextRows.length,
      rows: nextRows,
      ...(msg.pendingActiveKey !== undefined ? { pendingActiveKey: msg.pendingActiveKey } : {}),
      ...(msg.summary !== undefined ? { summary: msg.summary } : {}),
      ...(msg.summaryByProvider !== undefined ? { summaryByProvider: msg.summaryByProvider } : {}),
      ...(Array.isArray(msg.topSessions) ? { topSessions: msg.topSessions.filter((r) => S.keepsProviderRecord(r, 'programmatic_direct_listed')) } : {}),
      ...(msg.connection !== undefined && msg.connection !== null ? { connection: msg.connection } : {})
    };

    base.snapshot = cloneBaselineSnapshot(nextSnap);
    if (hasSeq) {
      base.seq = msg.seq;
      wsDeltaStats.lastSeq = msg.seq;
    }
    wsDeltaStats.patchFrames += 1;
    wsDeltaStats.patchedRows += rawUpserts.length + Math.max(remIds.size, remKeys.size);

    const effectiveDevId = rawDevId || String(nextSnap?.device?.id || '').trim();
    if (transport === 'edge' && isLocalWsAuthoritativeForDevice(effectiveDevId)) {
      wsDeltaStats.edgeSuppressedForLocal += 1;
      return false;
    }
    ingestIncomingHostState(cloneBaselineSnapshot(nextSnap), effectiveDevId || fallbackDevId);
    return true;
  }

  function connectLocalWs(base, opts = {}) {
    if (
      (S.isHeadlessBrowser && !window.__THEO_ALLOW_MOCK_WS) ||
      (!window.__THEO_ALLOW_MOCK_WS && (initialNoSse || location.search.includes('nosse=1'))) ||
      !base ||
      typeof WebSocket === 'undefined'
    ) {
      return;
    }
    const cleanBase = String(base || '').replace(/\/+$/, '');
    const sameBase = Boolean(localBridgeBase && localBridgeBase === cleanBase);
    localBridgeBase = cleanBase;
    const rawSubpath =
      opts && opts.wsPath
        ? String(opts.wsPath)
        : sameBase && localBridgeWsPath
          ? localBridgeWsPath
          : '/ws';
    const wsSubpath = rawSubpath.startsWith('/') ? rawSubpath : `/${rawSubpath}`;
    localBridgeWsPath = wsSubpath;
    const wsUrl = `${cleanBase.replace(/^http/i, 'ws')}${wsSubpath}`;
    if (localWs && localWsAuthed && (localWs.readyState === 0 || localWs.readyState === 1)) {
      return;
    }
    if (localWs && localWs.readyState === 0) {
      return;
    }
    if (localWs) {
      try {
        localWs.close();
      } catch {}
      localWs = null;
      localWsAuthed = false;
    }
    if (localWsReconnectTimer) {
      clearTimeout(localWsReconnectTimer);
      localWsReconnectTimer = null;
    }
    try {
      const ws = new WebSocket(wsUrl);
      localWs = ws;
      ws.addEventListener('open', async () => {
        try {
          const token = await getBridgeAuthTokenHex();
          ws.send(JSON.stringify({ type: 'auth', role: 'client', token, protocol: 2, supportsRowPatch: true }));
          ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        } catch {}
        if (localWsPingTimer) clearInterval(localWsPingTimer);
        localWsPingTimer = setInterval(() => {
          if (ws.readyState === 1) {
            try {
              ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
            } catch {}
          }
        }, 20000);
      });
      ws.addEventListener('message', (ev) => {
        if (ws !== localWs) return;
        try {
          const msg = JSON.parse(ev.data);
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'welcome' || msg.type === 'auth_ok') {
            if (!localWsAuthed) pwaTabsLinkEpoch += 1;
            localWsAuthed = true;
            retryPartialSearch();
            localWsReconnectAttempts = 0;
            S.sendTimings?.noteReconnect?.(true);
            connMode = 'local';
            const wDev = msg.device || msg.status?.device;
            if (wDev) {
              localWsDevice = wDev;
              updateFleetDevices([{ ...wDev, online: true, local: true, lastSeen: Date.now() }]);
            }
            if (Array.isArray(msg.devices)) updateFleetDevices(msg.devices);
            const wEdge = msg.edgeRelayUrl || msg.status?.edgeRelayUrl;
            if (wEdge && !S.prefs.edgeRelayUrl) {
              discoveredEdgeUrl = String(wEdge).trim();
            }
            const wSnap = msg.state || msg.snapshot;
            if (wSnap) {
              recordWsFullState(
                ws,
                wSnap,
                wDev?.id || '',
                typeof msg.seq === 'number' ? msg.seq : null,
                'local'
              );
            }
            flushOutbox().catch(() => {});
            flushPendingPrewarmHint();
            updateConnectionBanner();
          } else if (msg.type === 'pong') {
            const sentTs = Number(msg.echoTs || msg.ts || 0);
            if (sentTs) localWsRttMs = Math.max(1, Date.now() - sentTs);
            updateConnectionBanner();
          } else if (msg.type === 'state' || msg.type === 'host_state') {
            const snap = msg.state || msg.snapshot;
            if (snap) {
              recordWsFullState(
                ws,
                snap,
                msg.deviceId || localWsDevice?.id || '',
                typeof msg.seq === 'number' ? msg.seq : null,
                'local'
              );
            }
          } else if (msg.type === 'rowPatch' || msg.type === 'host_row_patch') {
            applyIncomingWsRowPatch(ws, msg, localWsDevice?.id || '', 'local');
          } else if (msg.type === 'devices_presence') {
            if (Array.isArray(msg.devices)) {
              updateFleetDevices(msg.devices);
              updateConnectionBanner();
              S.renderPulseView();
              S.renderSessionsView();
            }
          } else if (msg.type === 'thread_detail') {
            ingestIncomingThreadDetailFrame(msg);
          } else if (msg.type === 'stream_delta') {
            handleStreamDelta(msg);
          } else if (msg.type === 'claude_permission_mode') {
            if (S.ingestClaudePermissionModeDoc(msg, { fromWsFrame: true })) {
              persistCache();
              S.renderAll();
            }
          } else if (msg.type === 'quiet_host_updated') {
            if (S.ingestQuietHostsDoc?.(msg, { fromWsFrame: true })) {
              persistCache();
              S.renderAll();
            }
          } else if (msg.type === 'rpc_res' && msg.reqId && wsPendingRpcs.has(msg.reqId)) {
            const p = wsPendingRpcs.get(msg.reqId);
            clearTimeout(p.timer);
            wsPendingRpcs.delete(msg.reqId);
            p.resolve(msg);
          }
        } catch {}
      });
      ws.addEventListener('close', (ev) => {
        rejectPendingRpcsForSocket(ws, 'local_ws_closed');
        const closedDevIds = new Set();
        if (localWsDevice?.id) closedDevIds.add(String(localWsDevice.id));
        const closedSockMap = wsBaselineBySocket.get(ws);
        if (closedSockMap) {
          for (const k of closedSockMap.keys()) {
            if (k && k !== '__default__') closedDevIds.add(k);
          }
        }
        if (localWs === ws) {
          localWs = null;
          localWsAuthed = false;
        }
        if (localWsPingTimer) {
          clearInterval(localWsPingTimer);
          localWsPingTimer = null;
        }
        if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
          const edgeMap = wsBaselineBySocket.get(edgeWs);
          if (edgeMap) {
            for (const devId of closedDevIds) {
              const edgeEntry = edgeMap.get(devId);
              const curSnap = hostSnapshotsByDevice.get(devId);
              if (
                edgeEntry?.snapshot &&
                Number(edgeEntry.snapshot.generatedAt || 0) > Number(curSnap?.generatedAt || 0)
              ) {
                ingestIncomingHostState(cloneBaselineSnapshot(edgeEntry.snapshot), devId);
              }
            }
          }
        }
        updateConnectionBanner();
        const code = Number(ev?.code || 0);
        localWsReconnectAttempts += 1;
        S.sendTimings?.noteReconnect?.(false);
        S.responseReporter?.reconnect();
        const delay = code === 4001 ? 30000 : Math.min(20000, 2500 * localWsReconnectAttempts);
        if (!initialNoSse && localBridgeBase) {
          localWsReconnectTimer = setTimeout(
            () => connectLocalWs(localBridgeBase, { wsPath: localBridgeWsPath }),
            delay
          );
        }
      });
    } catch {}
  }

  function normalizeEdgeWsUrl(rawUrl) {
    let u = String(rawUrl || '').trim();
    if (!u) return '';
    u = u.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://').replace(/\/+$/, '');
    if (!/\/ws(\?|$)/i.test(u)) u += '/ws';
    u += u.includes('?') ? '&role=client' : '?role=client';
    return u;
  }

  async function connectEdgeWs(rawUrl) {
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_MOCK_WS) return;
    const cleanTarget = normalizeEdgeWsUrl(rawUrl || S.prefs.edgeRelayUrl || discoveredEdgeUrl);
    const token = await getBridgeAuthTokenHex();
    if (
      (!window.__THEO_ALLOW_MOCK_WS && (initialNoSse || location.search.includes('nosse=1'))) ||
      !cleanTarget ||
      !token ||
      typeof WebSocket === 'undefined'
    ) {
      return;
    }
    if (
      edgeWs &&
      edgeWsUrlConnected === cleanTarget &&
      edgeWsTokenConnected === token &&
      (edgeWs.readyState === 0 || edgeWs.readyState === 1)
    ) {
      return;
    }
    if (edgeWs) {
      try {
        edgeWs.close();
      } catch {}
      edgeWs = null;
      edgeWsAuthed = false;
      edgeWsTokenConnected = '';
    }
    if (edgeWsReconnectTimer) {
      clearTimeout(edgeWsReconnectTimer);
      edgeWsReconnectTimer = null;
    }

    try {
      const ws = new WebSocket(cleanTarget);
      edgeWs = ws;
      edgeWsUrlConnected = cleanTarget;
      edgeWsTokenConnected = token;
      ws.addEventListener('open', async () => {
        try {
          const freshToken = await getBridgeAuthTokenHex();
          ws.send(
            JSON.stringify({
              type: 'auth_client',
              token: freshToken,
              protocol: 2,
              supportsRowPatch: true,
              clientLabel: (navigator.userAgent || 'THEO PWA').slice(0, 64)
            })
          );
        } catch {}
      });
      ws.addEventListener('message', (ev) => {
        if (ws !== edgeWs) return;
        try {
          const msg = JSON.parse(ev.data);
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'auth_ok') {
            edgeWsAuthed = true;
            retryPartialSearch();
            edgeReconnectAttempts = 0;
            S.sendTimings?.noteReconnect?.(true);
            if (!localWsAuthed) connMode = 'edge';
            if (Array.isArray(msg.devices)) updateFleetDevices(msg.devices);
            if (msg.cachedSnapshots && typeof msg.cachedSnapshots === 'object') {
              for (const [devId, entry] of Object.entries(msg.cachedSnapshots)) {
                const snap = entry?.snapshot || entry?.state || entry;
                if (snap) {
                  recordWsFullState(
                    ws,
                    snap,
                    devId,
                    typeof entry?.seq === 'number'
                      ? entry.seq
                      : typeof snap?.seq === 'number'
                        ? snap.seq
                        : null,
                    'edge',
                    { saved: true }
                  );
                }
              }
            }
            try {
              ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
            } catch {}
            if (edgeWsPingTimer) clearInterval(edgeWsPingTimer);
            edgeWsPingTimer = setInterval(() => {
              if (ws.readyState === 1) {
                try {
                  ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
                } catch {}
              }
            }, 22000);
            flushOutbox().catch(() => {});
            flushPendingPrewarmHint();
            updateConnectionBanner();
            S.renderAll();
          } else if (msg.type === 'browser_trust_revoked') {
            handleBrowserTrustRevoked(msg.reason || 'Browser session revoked — verify with Authenticator to reconnect.');
            try {
              ws.close(4003, 'Browser trust revoked');
            } catch {}
          } else if (msg.type === 'auth_err') {
            if (msg.code === 'browser_trust_revoked') {
              handleBrowserTrustRevoked(msg.error || 'Browser session revoked — verify with Authenticator to reconnect.');
            }
            edgeReconnectAttempts = Math.max(edgeReconnectAttempts, 5);
            try {
              ws.close(msg.code === 'browser_trust_revoked' ? 4003 : undefined);
            } catch {}
          } else if (msg.type === 'pong') {
            const sentTs = Number(msg.echoTs || msg.ts || 0);
            if (sentTs) edgeWsRttMs = Math.max(1, Date.now() - sentTs);
            updateConnectionBanner();
          } else if (msg.type === 'devices_presence') {
            if (Array.isArray(msg.devices)) {
              updateFleetDevices(msg.devices);
              updateConnectionBanner();
              S.renderPulseView();
              S.renderSessionsView();
            }
          } else if (msg.type === 'host_state' || msg.type === 'state') {
            const snap = msg.snapshot || msg.state;
            if (snap) {
              const frameSeq =
                typeof msg.seq === 'number'
                  ? msg.seq
                  : typeof snap?.seq === 'number'
                    ? snap.seq
                    : null;
              // The relay replays each PC's saved list as a `cached` frame when this page connects.
              recordWsFullState(
                ws,
                snap,
                msg.deviceId || '',
                frameSeq,
                'edge',
                { saved: Boolean(msg.cached) }
              );
            }
          } else if (msg.type === 'rowPatch' || msg.type === 'host_row_patch') {
            const patchPayload =
              msg.patch && typeof msg.patch === 'object'
                ? {
                    ...msg.patch,
                    deviceId: msg.deviceId || msg.patch.deviceId,
                    seq: msg.seq ?? msg.patch.seq
                  }
                : msg;
            applyIncomingWsRowPatch(ws, patchPayload, msg.deviceId || '', 'edge');
          } else if (msg.type === 'thread_detail') {
            ingestIncomingThreadDetailFrame(msg);
          } else if (msg.type === 'stream_delta') {
            handleStreamDelta(msg);
          } else if (msg.type === 'claude_permission_mode') {
            if (S.ingestClaudePermissionModeDoc(msg, { fromWsFrame: true })) {
              persistCache();
              S.renderAll();
            }
          } else if (msg.type === 'quiet_host_updated') {
            if (S.ingestQuietHostsDoc?.(msg, { fromWsFrame: true })) {
              persistCache();
              S.renderAll();
            }
          } else if (msg.type === 'rpc_res' && msg.reqId && wsPendingRpcs.has(msg.reqId)) {
            const p = wsPendingRpcs.get(msg.reqId);
            clearTimeout(p.timer);
            wsPendingRpcs.delete(msg.reqId);
            p.resolve(msg);
          }
        } catch {}
      });
      ws.addEventListener('close', (ev) => {
        rejectPendingRpcsForSocket(ws, 'edge_ws_closed');
        if (edgeWs === ws) {
          edgeWs = null;
          edgeWsAuthed = false;
          edgeWsTokenConnected = '';
          if (connMode === 'edge') connMode = S.appState ? 'cloud' : 'offline';
        }
        if (edgeWsPingTimer) {
          clearInterval(edgeWsPingTimer);
          edgeWsPingTimer = null;
        }
        updateConnectionBanner();
        const code = Number(ev?.code || 0);
        const reasonStr = String(ev?.reason || '');
        const isRevokedClose =
          code === 4003 &&
          (/revoked/i.test(reasonStr) || String(S.prefs.edgeAccessKey || '').trim().startsWith('bt1.'));
        if (isRevokedClose) {
          handleBrowserTrustRevoked();
          return;
        }
        edgeReconnectAttempts += 1;
        S.sendTimings?.noteReconnect?.(false);
        S.responseReporter?.reconnect();
        const delay =
          code === 4001 || code === 4003
            ? 45000
            : Math.min(35000, Math.round(2500 * Math.pow(1.6, Math.min(edgeReconnectAttempts, 7))));
        const retryUrl = S.prefs.edgeRelayUrl || discoveredEdgeUrl;
        if (!initialNoSse && retryUrl) {
          edgeWsReconnectTimer = setTimeout(() => {
            connectEdgeWs(retryUrl).catch(() => {});
          }, delay);
        }
      });
    } catch {}
  }

  async function saveEdgeRelayConfig(nextUrl) {
    const clean = String(nextUrl || '').trim();
    S.prefs.edgeRelayUrl = clean;
    discoveredEdgeUrl = clean || DEFAULT_EDGE_RELAY_URL;
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    if (S.isHeadlessBrowser) return true;
    if (localBridgeBase) {
      try {
        await authFetchLocal(`${localBridgeBase}/api/edge-config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ edgeRelayUrl: clean, url: clean })
        });
      } catch {}
    }
    if (cloudCfg.url && cloudCfg.key) {
      try {
        await fetch(cloudCfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({
            key: cloudCfg.key,
            op: 'patch',
            ackOnly: true,
            patch: { edge_relay: { url: clean, updatedAt: Date.now() } }
          })
        });
      } catch {}
    }
    if (clean) {
      connectEdgeWs(clean).catch(() => {});
    } else if (edgeWs) {
      try {
        edgeWs.close();
      } catch {}
      edgeWs = null;
      edgeWsAuthed = false;
    }
    updateConnectionBanner();
    S.renderAnalyticsView();
    return true;
  }

  async function connectSse(base) {
    if (S.isHeadlessBrowser || initialNoSse || location.search.includes('nosse=1') || !base) {
      return;
    }
    connectLocalWs(base);
    // Avoid opening duplicate SSE stream when WebSocket is available (#14.1)
    if (typeof WebSocket !== 'undefined') {
      if (sseSource) {
        try {
          sseSource.close();
        } catch {}
        sseSource = null;
      }
      return;
    }
    if (sseSource) {
      try {
        sseSource.close();
      } catch {}
      sseSource = null;
    }
    try {
      const token = await getBridgeAuthTokenHex();
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      const es = new EventSource(`${base}/api/events${qs}`);
      es.addEventListener('state', (ev) => {
        try {
          const st = JSON.parse(ev.data);
          if (st) ingestIncomingHostState(st, localWsDevice?.id || '');
        } catch {}
      });
      es.addEventListener('stream_delta', (ev) => {
        try {
          handleStreamDelta(JSON.parse(ev.data));
        } catch {}
      });
      sseSource = es;
    } catch {}
  }

  function persistCache() {
    S.saveJson(S.STORAGE_KEYS.CACHE, {
      state: S.appState,
      threads: S.threadsCache,
      workspacesDetail: S.workspacesDetailCache,
      quietHosts: quietHostsState,
      updatedAt: Date.now()
    });
  }

  // A streaming partial outlives its run when the run's end never reached this page (asleep, a dropped socket, a
  // reload): the PC's history holds the final answer, and the kept partial would sit under it with a typing cursor
  // (the chat folds it into the answer's turn). A fresh answer from the PC that says the run is not working ends
  // the stream, unless this page heard that PC's run still working after the answer was asked for (or, for an answer
  // the PC pushed with no request time, within the last 45 s). A cloud copy, the relay's saved copy (`cached`, sent
  // while the PC is away) or a PC that sends no status ends nothing.
  function remoteThreadEndsStream(tid, remoteThread, opts, nowMs) {
    if (!opts || !opts.markFresh || opts.cached || !remoteThread || typeof remoteThread !== 'object') return false;
    const status = String(remoteThread.status || '').trim();
    if (!status || status === 'working') return false;
    const live = liveStreamsByThreadId.get(tid);
    if (!live || live.status !== 'working') return true;
    const liveDev = String(live.deviceId || '').trim();
    const answerDev = String(remoteThread.deviceId || '').trim();
    if (liveDev && answerDev && liveDev !== answerDev) return false;
    const heardAt = Number(live.receivedAt || 0);
    const askedAt = Number(opts.requestedAt || 0);
    return askedAt > 0 ? heardAt < askedAt : nowMs - heardAt >= 45000;
  }

  // A bubble this page made itself: an unsent message, or a stream's text (streaming or ended; dated by this
  // device's clock, never a PC's).
  function isOwnThreadBubble(m) {
    return Boolean(m.optimistic || m.isStreaming || String(m.id || '').startsWith('stream-'));
  }

  // What a copy of a session's history holds: its messages from a PC or the store (never this page's own bubbles)
  // and the length of their text.
  function threadCopyWeight(threadObj) {
    let count = 0;
    let chars = 0;
    for (const m of Array.isArray(threadObj?.messages) ? threadObj.messages : []) {
      if (!m || isOwnThreadBubble(m)) continue;
      count += 1;
      chars += String(m.text || '').length;
    }
    return { count, chars };
  }

  // The time of the newest message a copy of a history holds, on the PC's clock (0 unknown).
  function threadCopyLastMessageAt(threadObj) {
    let at = 0;
    for (const m of Array.isArray(threadObj?.messages) ? threadObj.messages : []) {
      if (!m || isOwnThreadBubble(m)) continue;
      at = Math.max(at, hostCopyTimeMs(m.createdAt));
    }
    return at;
  }

  // Whether a stored copy of a session's history (the store's `threads`, or the relay's saved copy for a PC that is
  // away) replaces the one held: see "The newest copy per PC and per session" at the top.
  //   - Nothing from a PC or the store is held: taken. It holds no message: never.
  //   - A PC answered for the session in the last two minutes, or its stream is live (heard in the last 45 s):
  //     never (a stored copy is cut down: its last 14 or 22 messages, long text cut).
  //   - It is the later copy: taken. Later by its own time; or, when its time is not later, by what it holds. A PC
  //     dates a running session's history by its run (to the millisecond) and an idle one by its transcript (to the
  //     second, never after the run's last word), so the copy with the finished answer can carry an earlier time
  //     than one made while the run went on: it is the later copy when its newest message is later, or when it has
  //     the same newest message and says the run the held copy saw working is over.
  //   - The same time: taken only when it holds more (a fuller copy the PC wrote for a session this page asked for
  //     through the store).
  function storedThreadCopyIsTaken(tid, held, incoming, nowMs) {
    const heldWeight = threadCopyWeight(held);
    if (heldWeight.count === 0) return true;
    const inWeight = threadCopyWeight(incoming);
    if (inWeight.count === 0) return false;
    const live = liveStreamsByThreadId.get(tid);
    const liveHeld =
      isWithinLiveCopyHold(lastLiveThreadCopyAtById.get(tid), nowMs) ||
      Boolean(live && live.status === 'working' && Math.abs(nowMs - Number(live.receivedAt || 0)) < 45000);
    const inAt = hostCopyTimeMs(incoming.updatedAt);
    const heldAt = hostCopyTimeMs(held.updatedAt);
    if (!(inAt > 0)) return !(heldAt > 0) && !liveHeld;
    if (liveHeld) return false;
    if (inAt > heldAt) return true;
    const inMsgAt = threadCopyLastMessageAt(incoming);
    const heldMsgAt = threadCopyLastMessageAt(held);
    if (inMsgAt > 0 && inMsgAt > heldMsgAt) return true;
    const inStatus = String(incoming.status || '').trim();
    if (inMsgAt > 0 && inMsgAt === heldMsgAt && String(held.status || '').trim() === 'working' && inStatus && inStatus !== 'working') {
      return true;
    }
    if (inAt < heldAt) return false;
    return inWeight.count > heldWeight.count || (inWeight.count === heldWeight.count && inWeight.chars > heldWeight.chars);
  }

  // opts.markFresh: a PC's answer for the session (over a live link, or the relay's saved copy when opts.cached);
  // without it the copies come from the store.
  function mergeRemoteThreads(incomingThreads, opts = {}) {
    if (!incomingThreads || typeof incomingThreads !== 'object') return;
    const now = Date.now();
    const markFresh = Boolean(opts && opts.markFresh);
    const storedCopy = !markFresh || Boolean(opts && opts.cached);
    for (const [tid, remoteThread] of Object.entries(incomingThreads)) {
      if (!remoteThread || typeof remoteThread !== 'object') continue;
      // A history of a provider this app does not run is not kept (it would open as an Antigravity chat); a Codex
      // history is, read-only, since Codex Phase 4.
      if (!S.isDoorProvider(remoteThread.provider, 'open_session_and_draft')) continue;
      const streamEnded = remoteThreadEndsStream(tid, remoteThread, opts, now);
      if (streamEnded && liveStreamsByThreadId.get(tid)?.status === 'working') {
        // The PC says the run is over after the last word this page heard from it: its live entry would otherwise
        // keep the row "Streaming Live" and the rowless wait going for up to 45 s more.
        liveStreamsByThreadId.delete(tid);
      }
      const existing = S.threadsCache[tid];
      if (storedCopy) {
        // Older than the history held, the same, or behind a live copy: the held one stays as it is.
        if (existing && typeof existing === 'object' && !storedThreadCopyIsTaken(tid, existing, remoteThread, now)) continue;
      } else {
        S.setBoundedMap(lastLiveThreadCopyAtById, tid, now, 240);
      }
      const remoteMsgs = Array.isArray(remoteThread.messages) ? [...remoteThread.messages] : [];
      const optEditMsg =
        existing && Array.isArray(existing.messages)
          ? existing.messages.find(
              (m) => m && m.optimisticEdit && now - Number(m.optimisticAt || 0) < 45000
            ) || null
          : null;
      const cleanOptEditText = optEditMsg
        ? String(optEditMsg.text || '')
            .replace(/\n*\[Attached Files saved on workstation\]:[\s\S]*$/i, '')
            .replace(/\r?\n*\[Referenced Session Context\]:[\s\S]*$/i, '')
            .replace(/\n*(?:📎\s*)?Attached:.*$/s, '')
            .trim()
        : '';
      const optEditCutIdx = optEditMsg ? Math.max(0, Number(optEditMsg.editCutIdx || 0) || 0) : 0;
      const remoteHasEditedTurn = optEditMsg
        ? remoteMsgs.some((rm, rIdx) => {
            if (!rm || rm.role !== 'user' || rIdx < optEditCutIdx) return false;
            const rClean = String(rm.text || '')
              .replace(/\n*\[Attached Files saved on workstation\]:[\s\S]*$/i, '')
              .replace(/\r?\n*\[Referenced Session Context\]:[\s\S]*$/i, '')
              .replace(/\n*(?:📎\s*)?Attached:.*$/s, '')
              .trim();
            return Boolean(cleanOptEditText) && rClean === cleanOptEditText;
          })
        : false;
      const keepOptimisticEditedView = Boolean(
        optEditMsg && !remoteHasEditedTurn && now - Number(optEditMsg.optimisticAt || 0) < 25000
      );
      if (keepOptimisticEditedView) {
        const fetchedAt = markFresh
          ? now
          : Number(remoteThread._fetchedAt || existing?._fetchedAt || 0);
        S.threadsCache[tid] = {
          ...remoteThread,
          ...(remoteThread.linkedMode === undefined && existing?.linkedMode ? { linkedMode: existing.linkedMode } : {}),
          ...(remoteThread.linkedSourceId === undefined && existing?.linkedSourceId ? { linkedSourceId: existing.linkedSourceId } : {}),
          ...(existing?.cloudSend ? { cloudSend: existing.cloudSend } : {}),
          ...(fetchedAt > 0 ? { _fetchedAt: fetchedAt } : {}),
          messages: [...existing.messages]
        };
        continue;
      }
      if (existing && Array.isArray(existing.messages)) {
        const optimisticMsgs = existing.messages.filter((m) => {
          if (!m) return false;
          if (m.isStreaming) {
            if (streamEnded) return false;
            // The PC's streaming overlay and our live bubble are two copies of
            // one reply. Keep the longer prefix for the same prompt and steer.
            const remote = remoteMsgs.at(-1);
            if (remote?.isStreaming) {
              const prompt = (msgs) => msgs.findLast((msg) => msg?.role === 'user')?.text;
              const localText = String(m.text || '');
              if (
                localText.length > String(remote.text || '').length &&
                localText.startsWith(remote.text || '') &&
                prompt(existing.messages) === prompt(remoteMsgs) &&
                Number(existing.liveSteerSplitAt || 0) === Number(remoteThread.liveSteerSplitAt || 0)
              ) {
                remoteMsgs[remoteMsgs.length - 1] = { ...remote, text: localText };
              }
              return false;
            }
            const streamTxt = String(m.text || '').trim();
            const alreadyInRemote =
              streamTxt &&
              remoteMsgs.some(
                (rm) => rm && rm.role === 'assistant' && String(rm.text || '').trim() === streamTxt
              );
            return !alreadyInRemote;
          }
          if (!m.optimistic) return false;
          const optAt = Number(m.optimisticAt || 0);
          if (now - optAt >= 45000) return false;
          const cleanOptText = String(m.text || '')
            .replace(/\n*\[Attached Files saved on workstation\]:[\s\S]*$/i, '')
            .replace(/\r?\n*\[Referenced Session Context\]:[\s\S]*$/i, '')
            .replace(/\n*(?:📎\s*)?Attached:.*$/s, '')
            .trim();
          const matchedRemoteUser = remoteMsgs.some((rm) => {
            if (!rm || rm.role !== 'user') return false;
            const rTxt = String(rm.text || '')
              .replace(/\n*\[Attached Files saved on workstation\]:[\s\S]*$/i, '')
              .replace(/\r?\n*\[Referenced Session Context\]:[\s\S]*$/i, '')
              .replace(/\n*(?:📎\s*)?Attached:.*$/s, '')
              .trim();
            if (!cleanOptText) return false;
            if (rTxt === cleanOptText) return true;
            return !m.optimisticEdit && cleanOptText.length >= 4 && rTxt.includes(cleanOptText);
          });
          if (matchedRemoteUser) return false;
          if (m.optimisticQuestionAnswer) {
            const baseCount = Number(m.baseMsgCount || 0);
            const hasServerQuestionReply = remoteMsgs.some((rm) => {
              if (!rm || rm.role !== 'user') return false;
              const rid = String(rm.id || '');
              if (rid.startsWith('agy-q-') || rid.startsWith('claude-qa-')) {
                const rmTs = rm.createdAt ? Date.parse(rm.createdAt) : 0;
                if (!rmTs || rmTs >= optAt - 20000 || remoteMsgs.length > baseCount) return true;
              }
              return false;
            });
            if (hasServerQuestionReply || (baseCount > 0 && remoteMsgs.length > baseCount)) {
              return false;
            }
          }
          return true;
        });
        if (optimisticMsgs.length) {
          remoteMsgs.push(...optimisticMsgs);
        }
      }
      // Preserve non-enumerable active turn identity across a fresh transcript merge only when
      // the preceding user prompt, device, and prior assistant boundary prove it is the same turn.
      if (!storedCopy && existing && Array.isArray(existing.messages) && !remoteThread.isHistoricalWindow &&
          remoteThread.provider === existing.provider &&
          (!remoteThread.deviceId || !existing.deviceId || remoteThread.deviceId === existing.deviceId)) {
        const isSub = m => Boolean(m && m.role !== 'checkpoint' && m.kind !== 'task-notification');
        const stripMeta = txt => String(txt || '')
          .replace(/^(?:\[(?:Repo|File): [^\r\n]+\]\r?\n)+/i, '')
          .replace(/\n*\[Attached Files saved on workstation\]:[\s\S]*$/i, '')
          .replace(/\r?\n*\[Referenced Session Context\]:[\s\S]*$/i, '')
          .replace(/\n*(?:📎\s*)?Attached:.*$/s, '')
          .trim();
        let prevIdx = existing.messages.length - 1;
        while (prevIdx >= 0 && !isSub(existing.messages[prevIdx])) prevIdx--;
        const prevLast = prevIdx >= 0 ? existing.messages[prevIdx] : null;
        let nextIdx = remoteMsgs.length - 1;
        while (nextIdx >= 0 && !isSub(remoteMsgs[nextIdx])) nextIdx--;
        const nextLast = nextIdx >= 0 ? remoteMsgs[nextIdx] : null;
        if (prevLast?.role === 'assistant' && prevLast.responseRun &&
            nextLast?.role === 'assistant' && !nextLast.responseRun) {
          let pUserIdx = prevIdx - 1;
          while (pUserIdx >= 0 && existing.messages[pUserIdx]?.role !== 'user') pUserIdx--;
          let priorAsstId = '';
          for (let k = pUserIdx - 1; k >= 0; k--) {
            if (existing.messages[k]?.role === 'assistant' && existing.messages[k].id) {
              priorAsstId = String(existing.messages[k].id);
              break;
            }
          }
          let nUserIdx = nextIdx - 1;
          while (nUserIdx >= 0 && remoteMsgs[nUserIdx]?.role !== 'user') nUserIdx--;
          const pPrompt = pUserIdx >= 0 ? stripMeta(existing.messages[pUserIdx].text) : '';
          const nPrompt = nUserIdx >= 0 ? stripMeta(remoteMsgs[nUserIdx].text) : '';
          const prevTxt = String(prevLast.text || '').trim();
          const nextTxt = String(nextLast.text || '').trim();
          const prevUser = existing.messages[pUserIdx], nextUser = remoteMsgs[nUserIdx];
          // The same prompt can occur on several turns. Require stable identity or
          // the same preceding assistant and a single new prompt on both sides.
          const sameUser = prevUser?.id && prevUser.id === nextUser?.id;
          let prior = nUserIdx - 1;
          while (prior >= 0 && !isSub(remoteMsgs[prior])) prior--;
          const priorReply = remoteMsgs[prior];
          const sameBoundary = priorAsstId && priorReply?.role === 'assistant' &&
            priorReply.id === priorAsstId && nextLast.id && nextLast.id !== priorAsstId &&
            prevUser?.optimistic && !nextUser?.optimistic;
          // On the first bound turn the host replaces the local user ID.
          // Neither side may contain any earlier substantive history.
          const firstTurn = pUserIdx === 0 && nUserIdx === 0 && prevIdx === 1 && nextIdx === 1 &&
            prevUser?.optimistic && !nextUser?.optimistic && nextUser?.id && nextLast.id &&
            !existing.isHistoricalWindow && !existing.hasEarlier && !remoteThread.hasEarlier;
          const samePrompt = Boolean(pPrompt && pPrompt === nPrompt && (sameUser || sameBoundary || firstTurn) &&
            (!nextLast.streamCmdId || nextLast.streamCmdId === prevLast.streamCmdId));
          const compatibleText = Boolean(
            (prevTxt && nextTxt && (nextTxt === prevTxt || nextTxt.startsWith(prevTxt) || prevTxt.startsWith(nextTxt)))
          );
          if (samePrompt && compatibleText) {
            // Work on a local copy. The incoming transcript can be frozen or
            // shared with another pane and must not acquire device-local marks.
            const local = remoteMsgs[nextIdx] = { ...nextLast };
            Object.defineProperty(local, 'responseRun', { value: prevLast.responseRun, configurable: true });
            if (prevLast.streamCmdId && !nextLast.streamCmdId) {
              Object.defineProperty(local, 'streamCmdId', { value: prevLast.streamCmdId, configurable: true });
            }
          }
        }
      }
      const fetchedAt = markFresh
        ? now
        : Number(remoteThread._fetchedAt || existing?._fetchedAt || 0);
      // Detail responses can be older than the host list, even on a live link.
      const listed = S.appState?.rows?.find(r => r.id === tid);
      const preservedTitle = Number.isSafeInteger(listed?.titleRev) &&
        (!remoteThread.deviceId || remoteThread.deviceId === listed.deviceId) && listed.title
        ? listed.title
        : remoteMsgs.length === 0 &&
        (!remoteThread.title || remoteThread.title === 'Session') &&
        existing?.title &&
        existing.title !== 'Session'
          ? existing.title
          : remoteThread.title;
      S.threadsCache[tid] = {
        ...remoteThread,
        ...(remoteThread.linkedMode === undefined && existing?.linkedMode ? { linkedMode: existing.linkedMode } : {}),
        ...(remoteThread.linkedSourceId === undefined && existing?.linkedSourceId ? { linkedSourceId: existing.linkedSourceId } : {}),
        ...(existing?.cloudSend ? { cloudSend: existing.cloudSend } : {}),
        ...(preservedTitle ? { title: preservedTitle } : {}),
        ...(fetchedAt > 0 ? { _fetchedAt: fetchedAt } : {}),
        messages: remoteMsgs
      };
      if (remoteMsgs.length > 0) {
        if (!storedCopy && !remoteThread.isHistoricalWindow) S.noteThreadResponse?.(tid);
        pendingThreadRequests.delete(tid);
      }
    }
  }

  // Grouping starts (v155.19.0, js/chat.js): with `items`, adds this page's starts to the store doc and gets the
  // merged doc back; without, reads that doc alone (`get_docs`). Resolves { ok, status?, doc } or null when there is
  // no store to ask. Automated browsers never reach the store unless a check allows it.
  async function callGroupingStartsStore(items) {
    refreshCloudConfig();
    if (!cloudCfg.url || !cloudCfg.key) return null;
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) return null;
    const sending = items && typeof items === 'object' && Object.keys(items).length > 0;
    const body = sending
      ? { key: cloudCfg.key, op: 'patch', ackOnly: true, patch: { grouping_starts: { items } } }
      : { key: cloudCfg.key, op: 'get_docs', keys: ['grouping_starts'] };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(cloudCfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      if (res.status === 401) {
        await maybeHandleEdgeHttpAuthError(res);
        return { ok: false, status: 401 };
      }
      if (!res.ok) return { ok: false, status: res.status };
      const json = await res.json().catch(() => null);
      if (!json || json.ok === false) return { ok: false, status: res.status };
      return { ok: true, status: res.status, doc: json.grouping_starts || json.docs?.grouping_starts || null };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Open tabs for the PCs' auto-archive (v155.41.0): every PC archives an idle ungrouped session a day after it began
  // unless something keeps it (theo-hub data.js collectAutoArchiveCandidates). A tab open in VS Code keeps it, and so
  // does a tab open here: this page writes the sessions it has open as tabs to the THEO Store doc
  // `pwa_tabs:<this device's id>`, which every PC reads on its poll. A page with no store key (the loopback page) sends
  // the list over its local link and that PC copies it to the store. Written within about 7 s of a change, at once when
  // the page is put away, and again every 12 hours while the app is in use; a PC holds a list 30 days, so a phone left
  // shut for weeks keeps its tabs. Two windows of the app write one union (collectDevicePwaTabIds), never each other's
  // list in turn. Automated browsers never write unless a check sets __THEO_TEST_PWA_TABS_PUBLISH.
  const PWA_TABS_DOC_PREFIX = 'pwa_tabs:';
  const PWA_TABS_SENT_KEY = 'theo_pwa_tabs_sent_v1';
  const PWA_TABS_WINDOWS_KEY = 'theo_pwa_tabs_windows_v1';
  const PWA_TABS_HEARTBEAT_MS = 12 * 3600 * 1000;
  const PWA_TABS_DEBOUNCE_MS = 2000;
  const PWA_TABS_RETRY_MS = 60 * 1000;
  const PWA_TABS_WINDOW_LIVE_MS = 24 * 3600 * 1000;
  const PWA_TABS_STALL_MS = 15 * 1000;
  const PWA_TABS_WINDOW_BEAT_MS = 60 * 1000;
  const PWA_TABS_MAX_IDS = 200;
  const PWA_TABS_DEVICE_MAX_IDS = 400;
  const PWA_TABS_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,199}$/;
  const pwaTabsWindowId = `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  let pwaTabsTimer = null;
  // When the write in flight began (0: none). A keepalive write left pending across a suspend stops counting after
  // 15 s, so it never holds the next one back.
  let pwaTabsInFlightAt = 0;
  let pwaTabsRetryAt = 0;
  // The local link (pwaTabsLinkEpoch) this window last sent its list over.
  let pwaTabsLinkEpochSent = -1;
  const pwaTabsBusy =() => pwaTabsInFlightAt > 0 && Date.now() - pwaTabsInFlightAt < PWA_TABS_STALL_MS;

  function pwaTabsReporterAllowed() {
    return !S.isHeadlessBrowser || window.__THEO_TEST_PWA_TABS_PUBLISH === true;
  }

  // The id this page already uses for its push registration (app.js getDeviceId); made the same way when missing.
  function getPwaTabsDeviceId() {
    let id = String(S.loadJson(S.STORAGE_KEYS.DEVID, '') || '').trim();
    if (!id) {
      id = `theo_dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      S.saveJson(S.STORAGE_KEYS.DEVID, id);
    }
    return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : '';
  }

  // The sessions open in this page: the strip's tabs, the open session and both split panes. Sorted; at most 200
  // (the open session and the panes first, then the strip from its right end, where new tabs land).
  function collectPwaOpenTabIds() {
    const prefs = S.prefs || {};
    const picked = [];
    const seen = new Set();
    const add = (raw) => {
      const id = cleanTargetThreadId(raw);
      if (!id || seen.has(id) || !PWA_TABS_ID_RE.test(id) || id.startsWith('draft-')) return;
      seen.add(id);
      picked.push(id);
    };
    add(prefs.selectedThreadId);
    if (prefs.splitViewOpen) {
      add(prefs.splitLeftThreadId);
      add(prefs.splitRightThreadId);
    }
    if (prefs.splitWatchOpen) add(prefs.splitWatchThreadId);
    const strip = Array.isArray(prefs.openEditorTabs) ? prefs.openEditorTabs : [];
    for (let i = strip.length - 1; i >= 0; i--) add(strip[i]);
    return picked.slice(0, PWA_TABS_MAX_IDS).sort();
  }

  // Archive protection includes sleeping windows. For the sidebar, only a visible
  // page can speak for its own tabs. Never infer presence from persisted ids.
  let otherWindowTabs = new Set();
  const tabPeers = new Map();
  const peerBeatMs = 1500;
  let tabChannel, peerTimer, lastWakeReply;

  function refreshOtherWindowTabs() {
    const now = Date.now();
    const next = new Set();
    for (const [wid, peer] of tabPeers) {
      if (now - peer.at >= 3 * peerBeatMs || now < peer.at) tabPeers.delete(wid);
      else for (const id of peer.ids) next.add(id);
    }
    if (!tabPeers.size || document.hidden) {
      clearInterval(peerTimer);
      peerTimer = null;
    } else if (!peerTimer) {
      peerTimer = setInterval(() => {
        refreshOtherWindowTabs();
        announceTabs('query');
      }, peerBeatMs);
    }
    if (next.size === otherWindowTabs.size && [...next].every(id => otherWindowTabs.has(id))) return;
    otherWindowTabs = next;
    S.renderIdeSidebar?.();
  }

  function announceTabs(type) {
    if (!tabChannel) return;
    const ids = type === 'leave' ? [] : collectPwaOpenTabIds();
    tabChannel.postMessage({ type, wid: pwaTabsWindowId, at: Date.now(), ids });
  }

  function joinTabChannel() {
    if (tabChannel || document.hidden) return;
    try {
      // Older pages answer even when hidden, so keep their traffic separate.
      tabChannel = new BroadcastChannel('theo-live-tabs-v2');
    } catch {
      return; // No reliable signal in this browser.
    }
    tabChannel.onmessage = ({ data }) => {
      const { type, wid, at, ids } = data || {};
      if (typeof wid !== 'string' || wid === pwaTabsWindowId || !PWA_TABS_ID_RE.test(wid)) return;
      if (type === 'leave') tabPeers.delete(wid);
      else {
        if (type !== 'query' && type !== 'reply') return;
        const now = Date.now();
        if (!Number.isFinite(at) || at > now || !Array.isArray(ids)) return;
        if (now - at >= 3 * peerBeatMs) {
          refreshOtherWindowTabs();
          // A suspended page may wake after its peers stopped polling. Answer
          // the backlog once with current tabs, never revive the sender's old ids.
          if (type === 'query' && (lastWakeReply == null || now - lastWakeReply >= peerBeatMs || now < lastWakeReply)) {
            lastWakeReply = now;
            announceTabs('reply');
          }
          return;
        }
        tabPeers.set(wid, { at, ids: ids.slice(0, PWA_TABS_MAX_IDS).filter(id => typeof id === 'string' && PWA_TABS_ID_RE.test(id)) });
        if (type === 'query') announceTabs('reply');
      }
      refreshOtherWindowTabs();
    };
    announceTabs('query');
  }

  function leaveTabChannel() {
    if (!tabChannel) return;
    announceTabs('leave');
    tabChannel.onmessage = null;
    tabChannel.close();
    tabChannel = null;
    tabPeers.clear();
    refreshOtherWindowTabs();
  }

  window.addEventListener('pagehide', leaveTabChannel);
  window.addEventListener('pageshow', joinTabChannel);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leaveTabChannel();
    else joinTabChannel();
  });
  joinTabChannel();

  // The device's list: every window's set plus the saved prefs (the tabs the app reopens with). Windows of one app
  // share the device id but not their tabs (prefs are read once per page), so each window keeps its own set in
  // localStorage, refreshed each minute while it runs, and every window reports the same union instead of overwriting
  // the others'. A window leaves the union when it closes or reloads (pagehide); one that never said so (killed while
  // suspended) leaves after 24 hours, since a minimized or sleeping window may not run for long stretches.
  function collectDevicePwaTabIds(nowMs = Date.now()) {
    const own = collectPwaOpenTabIds();
    const stored = S.loadJson(PWA_TABS_WINDOWS_KEY, null);
    const wins = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
    const next = {};
    for (const [wid, e] of Object.entries(wins)) {
      const at = Number(e?.at) || 0;
      if (wid === pwaTabsWindowId || !Array.isArray(e?.ids) || at > nowMs + 60000 || nowMs - at >= PWA_TABS_WINDOW_LIVE_MS) continue;
      next[wid] = { ids: e.ids.filter((x) => typeof x === 'string' && PWA_TABS_ID_RE.test(x)).slice(0, PWA_TABS_MAX_IDS), at };
    }
    const mine = wins[pwaTabsWindowId];
    const mineFresh =
      Array.isArray(mine?.ids) && mine.ids.join('\n') === own.join('\n') && nowMs - (Number(mine.at) || 0) < PWA_TABS_WINDOW_BEAT_MS;
    next[pwaTabsWindowId] = mineFresh ? mine : { ids: own, at: nowMs };
    if (!mineFresh || Object.keys(next).length !== Object.keys(wins).length) S.saveJson(PWA_TABS_WINDOWS_KEY, next);
    const all = new Set(own);
    for (const e of Object.values(next)) for (const id of e.ids) all.add(id);
    const saved = S.loadJson(S.STORAGE_KEYS.PREFS, null) || {};
    for (const raw of [saved.selectedThreadId, ...(Array.isArray(saved.openEditorTabs) ? saved.openEditorTabs : [])]) {
      const id = cleanTargetThreadId(raw);
      if (id && PWA_TABS_ID_RE.test(id) && !id.startsWith('draft-')) all.add(id);
    }
    return Array.from(all).sort().slice(0, PWA_TABS_DEVICE_MAX_IDS);
  }

  // What to write now, or null when the PCs already hold this set (and it is under 12 hours old) or there is no way
  // to reach them. An empty set is written only to replace a list that had tabs.
  function planPwaTabsPublish(nowMs = Date.now()) {
    if (!pwaTabsReporterAllowed()) return null;
    refreshCloudConfig();
    const viaStore = Boolean(cloudCfg.url && cloudCfg.key);
    const viaLink = !viaStore && Boolean(localWs && localWsAuthed && localWs.readyState === 1);
    if (!viaStore && !viaLink) return null;
    const devId = getPwaTabsDeviceId();
    if (!devId) return null;
    const ids = collectDevicePwaTabIds(nowMs);
    // What was sent is kept per route (shared by the app's windows), so a window on the store and one on a link never
    // undo each other's record. A link frame has no answer, so each window also sends once on every new link it makes.
    const route = viaStore ? `store|${cloudCfg.url}` : 'link';
    const sig = sha256HexSync(`${route}\n${devId}\n${ids.join('\n')}`).slice(0, 24);
    const stored = S.loadJson(PWA_TABS_SENT_KEY, null);
    const sent = stored && typeof stored === 'object' && stored[route] && typeof stored[route] === 'object' ? stored[route] : {};
    const sentAt = Number(sent.at) || 0;
    const fresh = sentAt > 0 && sentAt <= nowMs && nowMs - sentAt < PWA_TABS_HEARTBEAT_MS;
    const linkCovered = viaStore || pwaTabsLinkEpochSent === pwaTabsLinkEpoch;
    if (sent.sig === sig && linkCovered && (fresh || ids.length === 0)) return null;
    if (ids.length === 0 && !(Number(sent.n) > 0)) return null;
    return { viaStore, devId, ids, sig, route, linkEpoch: pwaTabsLinkEpoch };
  }

  async function publishPwaOpenTabs({ keepalive = false } = {}) {
    if (pwaTabsBusy()) return false;
    const plan = planPwaTabsPublish();
    if (!plan) return false;
    const startedAt = Date.now();
    pwaTabsInFlightAt = startedAt;
    const doc = { v: 1, ids: plan.ids, updatedAt: Date.now() };
    const ctrl = keepalive ? null : new AbortController();
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    let ok = false;
    try {
      if (plan.viaStore) {
        const res = await fetch(cloudCfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ key: cloudCfg.key, op: 'patch', ackOnly: true, patch: { [PWA_TABS_DOC_PREFIX + plan.devId]: doc } }),
          ...(keepalive ? { keepalive: true } : { signal: ctrl.signal })
        });
        if (res.status === 401) await maybeHandleEdgeHttpAuthError(res);
        const json = res.ok ? await res.json().catch(() => null) : null;
        ok = Boolean(json && json.ok !== false);
      } else {
        localWs.send(JSON.stringify({ type: 'pwa_open_tabs', deviceId: plan.devId, ids: doc.ids, updatedAt: doc.updatedAt }));
        ok = true;
      }
    } catch {
      ok = false;
    } finally {
      if (timer) clearTimeout(timer);
      if (pwaTabsInFlightAt === startedAt) pwaTabsInFlightAt = 0;
    }
    if (ok) {
      pwaTabsRetryAt = 0;
      if (!plan.viaStore) pwaTabsLinkEpochSent = plan.linkEpoch;
      const stored = S.loadJson(PWA_TABS_SENT_KEY, null);
      const routes = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
      const kept = {};
      for (const [r, v] of Object.entries(routes)) {
        if (r !== plan.route && v && typeof v === 'object' && doc.updatedAt - (Number(v.at) || 0) < 30 * 86400 * 1000) kept[r] = v;
      }
      kept[plan.route] = { sig: plan.sig, at: doc.updatedAt, n: plan.ids.length };
      S.saveJson(PWA_TABS_SENT_KEY, kept);
    } else {
      pwaTabsRetryAt = Date.now() + PWA_TABS_RETRY_MS;
    }
    return ok;
  }

  // Run every 5 s and when the page shows; cheap when nothing changed (one hash of the ids, no request).
  function checkPwaOpenTabs() {
    if (pwaTabsTimer || pwaTabsBusy() || Date.now() < pwaTabsRetryAt) return;
    if (!planPwaTabsPublish()) return;
    pwaTabsTimer = setTimeout(() => {
      pwaTabsTimer = null;
      publishPwaOpenTabs().catch(() => {});
    }, PWA_TABS_DEBOUNCE_MS);
  }

  // A change not yet written when the page is put away goes now (keepalive): a phone may not run this page for days.
  function flushPwaOpenTabs() {
    if (pwaTabsTimer) {
      clearTimeout(pwaTabsTimer);
      pwaTabsTimer = null;
    }
    if (Date.now() < pwaTabsRetryAt) return;
    publishPwaOpenTabs({ keepalive: true }).catch(() => {});
  }

  // A window that closes or reloads leaves the shared window list once its last change is on its way (the list it
  // sent stays with the PCs; a reloaded window enters again under a new id).
  function leavePwaTabsWindows() {
    flushPwaOpenTabs();
    const stored = S.loadJson(PWA_TABS_WINDOWS_KEY, null);
    if (stored && typeof stored === 'object' && !Array.isArray(stored) && stored[pwaTabsWindowId]) {
      const { [pwaTabsWindowId]: _gone, ...rest } = stored;
      S.saveJson(PWA_TABS_WINDOWS_KEY, rest);
    }
  }

  function startPwaOpenTabsReporter() {
    if (!pwaTabsReporterAllowed()) return;
    setTimeout(checkPwaOpenTabs, 4000);
    setInterval(checkPwaOpenTabs, 5000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushPwaOpenTabs();
      else checkPwaOpenTabs();
    });
    window.addEventListener('pagehide', leavePwaTabsWindows);
  }

  function maybePollCloudClaudeModeBackstop() {
    if (!cloudCfg.url || !cloudCfg.key || edgeWsAuthed) return;
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) return;
    if (Date.now() - lastCloudBackstopAt < 60000) return;
    lastCloudBackstopAt = Date.now();
    fetch(cloudCfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ key: cloudCfg.key, op: 'get_theo' })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const store = raw?.docs && typeof raw.docs === 'object' ? raw.docs : raw || {};
        if (store?.grouping_starts) S.ingestGroupingStartsDoc?.(store.grouping_starts);
        if (store?.queue) S.resolveGroupingHeldStarts?.(store.queue);
        if (
          (store?.claude_permission_mode &&
            S.ingestClaudePermissionModeDoc(store.claude_permission_mode, { fromStore: true })) ||
          (store?.quiet_hosts && S.ingestQuietHostsDoc?.(store.quiet_hosts, { fromStore: true }))
        ) {
          persistCache();
          S.renderAll();
        }
      })
      .catch(() => {});
  }

  async function retireOldTheoPushDevice() {
    refreshCloudConfig();
    const mf = S.getTheoMigrationMeta();
    if (!cloudCfg.url || !cloudCfg.key || !mf || mf.pushRetired || !mf.oldPushDeviceId) {
      return false;
    }
    let retired = false;
    S.theoPushRegistryLock = S.theoPushRegistryLock.then(async () => {
      try {
        const curRes = await S.callCloudPush({ op: 'get' });
        if (!curRes || curRes.ok === false) return;
        const curDocs = (curRes && curRes.docs) || curRes || {};
        const existing = Array.isArray(curDocs?.push_registry?.items)
          ? curDocs.push_registry.items
          : [];
        const filtered = existing.filter((x) => x && x.id !== mf.oldPushDeviceId);
        if (filtered.length !== existing.length) {
          const patchRes = await S.callCloudPush({
            op: 'patch',
            patch: {
              push_registry: {
                items: filtered,
                updatedAt: new Date().toISOString()
              }
            }
          });
          if (!patchRes || patchRes.ok === false) return;
        }
        const latestMf = S.getTheoMigrationMeta();
        if (latestMf) {
          S.saveTheoMigrationMeta({ ...latestMf, pushRetired: true });
        }
        retired = true;
      } catch {}
    });
    await S.theoPushRegistryLock;
    return retired;
  }

  function buildTheoMigrationUrl() {
    refreshCloudConfig();
    const kv = {};
    for (const k of S.THEO_MIGRATE_ALLOWLIST) {
      try {
        const raw = localStorage.getItem(k);
        if (raw === null) continue;
        if (k === S.STORAGE_KEYS.PIN_HASH || k === S.STORAGE_KEYS.PIN) {
          kv[k] = raw;
          continue;
        }
        kv[k] = JSON.parse(raw);
      } catch {}
    }
    const oldPushDeviceId = S.loadJson(S.STORAGE_KEYS.DEVID, '') || '';
    const encodePayload = (obj) => {
      const json = JSON.stringify(obj);
      const bytes = new TextEncoder().encode(json);
      return S.bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    };
    const payload = { v: 1, app: 'theo', oldPushDeviceId, ts: Date.now(), kv };
    let encoded = encodePayload(payload);
    for (const dropKey of [S.STORAGE_KEYS.PERSONAL, S.STORAGE_KEYS.COMMAND, S.STORAGE_KEYS.NOTIFS, S.STORAGE_KEYS.ANSWERED_QUESTIONS]) {
      if (encoded.length <= 240000) break;
      delete kv[dropKey];
      encoded = encodePayload(payload);
    }
    return `${S.THEO_CF_MIGRATE_URL}#migrate=${encoded}`;
  }

  function renderTheoMigrationBannerHtml() {
    if (S.isTheoOldGithubOrigin()) {
      return `
        <div class="push-banner-card">
          <div class="push-banner-top">
            <strong>New Cloudflare address</strong>
            <span class="pill-count amber">Move App</span>
          </div>
          <div class="meta-timestamp" style="color:var(--text-secondary);font-size:var(--fs-md)">
            THEO moved off GitHub Pages to <strong>theo.husseinbdeir.workers.dev</strong>. Move your pairing and PIN in one tap.
          </div>
          <div class="push-banner-actions">
            <button type="button" class="btn-brass-sm" data-push-act="cf-migrate-now">Move to Cloudflare App</button>
          </div>
        </div>
      `;
    }
    const mf = S.getTheoMigrationMeta();
    if (!mf || !mf.needsPushPrompt) return '';
    const nf = Object.assign({ ...S.DEFAULT_NOTIF }, S.prefs.notif || {});
    const pushActive = Boolean(nf.enabled && S.pushSub && S.notifPerm() === 'granted');
    return `
      <div class="push-banner-card">
        <div class="push-banner-top">
          <strong>Moved to Cloudflare</strong>
          <span class="pill-count emerald">Ready</span>
        </div>
        <div class="meta-timestamp" style="color:var(--text-secondary);font-size:var(--fs-md)">
          ${pushActive ? 'Your data moved and your old GitHub push slot is retired.' : 'Your pairing moved here safely. Re-enable Push Notifications on this device so alerts work.'}
        </div>
        <div class="push-banner-actions">
          ${!pushActive ? `<button type="button" class="btn-brass-sm" data-push-act="enable">${S.pushBusy ? 'Enabling…' : 'Enable Push'}</button>` : ''}
          <button type="button" class="btn-ghost-sm" data-push-act="cf-migrate-dismiss">Dismiss</button>
        </div>
      </div>
    `;
  }

  async function syncData(options = {}) {
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) return false;
    refreshCloudConfig();
    if (syncInFlight) {
      if (options.force || options.toast) {
        pendingSyncAfterFlight = true;
      }
      return false;
    }
    syncInFlight = true;
    try {
      retireOldTheoPushDevice().catch(() => {});
      if (options.toast || connMode === 'probing' || !S.appState) {
        updateConnectionBanner('syncing');
      }

      // 1. Try Direct Local Bridge first
      const bridgeBase = localBridgeBase || (await probeLocalBridge(Boolean(options.toast)));
      if (bridgeBase) {
        if (
          localWsAuthed &&
          localWs &&
          localWs.readyState === 1 &&
          S.appState &&
          !options.force &&
          !options.toast
        ) {
          connMode = 'local';
          updateConnectionBanner();
          flushOutbox().catch(() => {});
          maybePollCloudClaudeModeBackstop();
          if (
            S.prefs.activeTab === 'chat' &&
            S.prefs.selectedThreadId &&
            S.isSessionActivelyRunning(S.prefs.selectedThreadId) &&
            Date.now() - (lastThreadDetailFetchAtById.get(S.prefs.selectedThreadId) || 0) >= 1400 &&
            Date.now() - (lastThreadDetailReceivedAtById.get(S.prefs.selectedThreadId) || 0) >= 1200
          ) {
            lastThreadDetailFetchAtById.set(S.prefs.selectedThreadId, Date.now());
            fetchThreadDetail(S.prefs.selectedThreadId, S.pinnedNavProvider || '').catch(() => {});
          }
          return true;
        }
        try {
          const res = await authFetchLocal(`${bridgeBase}/api/state`);
          if (res.ok) {
            const payload = await res.json();
            if (payload?.state) {
              connMode = 'local';
              ingestIncomingHostState(
                payload.state,
                payload.state?.device?.id || localWsDevice?.id || ''
              );
              connectLocalWs(bridgeBase);
              const candidateEdge = S.prefs.edgeRelayUrl || discoveredEdgeUrl;
              if (candidateEdge) connectEdgeWs(candidateEdge).catch(() => {});
              if (
                S.pushSub &&
                S.prefs.notif &&
                S.prefs.notif.enabled &&
                Date.now() - S.lastPushScheduleSyncAt > 10 * 60 * 1000
              ) {
                S.schedulePushSync();
              }
              flushOutbox().catch(() => {});
              if (
                S.prefs.selectedThreadId &&
                S.prefs.selectedThreadId !== '__new__' &&
                !String(S.prefs.selectedThreadId).startsWith('draft-new-') &&
                !historicalThreadWindowById.has(S.prefs.selectedThreadId)
              ) {
                fetchThreadDetail(S.prefs.selectedThreadId, S.pinnedNavProvider || '').catch(() => {});
              }
              if (options.toast) {
                S.showToast(`Connected to host (${(S.appState?.rows || []).length} sessions)`);
              }
              maybePollCloudClaudeModeBackstop();
              return true;
            }
          } else if (res.status === 401 || res.status === 403) {
            localBridgeBase = '';
            lastLocalProbeFailedAt = Date.now();
          }
        } catch {
          localBridgeBase = '';
        }
      }

      // 2. Worldwide Multi-Device Sync via Cloudflare Edge WS (<70ms) + Cloud Relay 60s Backstop
      const candidateEdgeBoot = S.prefs.edgeRelayUrl || discoveredEdgeUrl;
      if (candidateEdgeBoot) {
        connectEdgeWs(candidateEdgeBoot).catch(() => {});
      }
      if (
        edgeWsAuthed &&
        edgeWs &&
        edgeWs.readyState === 1 &&
        S.appState &&
        !options.force &&
        !options.toast &&
        Date.now() - lastCloudBackstopAt < 60000
      ) {
        connMode = 'edge';
        updateConnectionBanner();
        flushOutbox().catch(() => {});
        if (
          S.prefs.activeTab === 'chat' &&
          S.prefs.selectedThreadId &&
          S.isSessionActivelyRunning(S.prefs.selectedThreadId) &&
          Date.now() - (lastThreadDetailFetchAtById.get(S.prefs.selectedThreadId) || 0) >= 1400 &&
          Date.now() - (lastThreadDetailReceivedAtById.get(S.prefs.selectedThreadId) || 0) >= 1200
        ) {
          lastThreadDetailFetchAtById.set(S.prefs.selectedThreadId, Date.now());
          fetchThreadDetail(S.prefs.selectedThreadId, S.pinnedNavProvider || '').catch(() => {});
        }
        return true;
      }

      if (cloudCfg.url && cloudCfg.key) {
        try {
          const res = await fetch(cloudCfg.url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ key: cloudCfg.key, op: 'get_theo' })
          });
          if (res.ok) {
            lastCloudBackstopAt = Date.now();
            const rawStore = await res.json();
            const store =
              rawStore?.docs && typeof rawStore.docs === 'object' ? rawStore.docs : rawStore || {};
            lastCloudQueue = store?.queue || null;
            // A grouping send queued in the cloud: its command's result names the session it started (v155.19.0).
            S.resolveGroupingHeldStarts?.(lastCloudQueue);
            connMode = edgeWsAuthed ? 'edge' : 'cloud';
            if (store?.edge_relay?.url && !S.prefs.edgeRelayUrl) {
              discoveredEdgeUrl = String(store.edge_relay.url).trim();
            }
            const candidateEdge = S.prefs.edgeRelayUrl || discoveredEdgeUrl;
            if (candidateEdge) {
              connectEdgeWs(candidateEdge).catch(() => {});
            }
            if (store?.threads && typeof store.threads === 'object') {
              mergeRemoteThreads(store.threads);
            }
            // Stored copies: each is used for what it is the newest word on (see "The newest copy per PC and per
            // session" at the top of this file).
            if (store?.state?.snapshot) {
              storeHostSnapshotEntry(
                store.state.snapshot,
                store.state.snapshot?.device?.id || '',
                { stored: 'store', shared: true }
              );
            }
            if (store?.device_states && typeof store.device_states === 'object') {
              for (const [devId, entry] of Object.entries(store.device_states)) {
                if (!entry || typeof entry !== 'object') continue;
                const snap = entry.snapshot || (Array.isArray(entry.rows) ? entry : null);
                const dInfo = entry.device || snap?.device || { id: devId, name: devId };
                const ageMs = Date.now() - Number(entry.updatedAt || snap?.generatedAt || 0);
                // The session count goes with the list shown for the PC (storeHostSnapshotEntry sets it from the
                // rows it joins); here it is set only for a PC seen for the first time.
                updateFleetDevices([
                  {
                    ...dInfo,
                    id: devId,
                    online: Boolean(fleetDevicesMap.get(devId)?.online) || ageMs < 90000,
                    lastSeen: Number(entry.updatedAt || snap?.generatedAt || Date.now()),
                    ...(fleetDevicesMap.has(devId)
                      ? {}
                      : {
                          sessionCount: Array.isArray(snap?.rows)
                            ? snap.rows.filter((r) => r && !r.archived).length
                            : 0
                        })
                  }
                ], { authoritative: true });
                if (entry.threads && typeof entry.threads === 'object') {
                  mergeRemoteThreads(entry.threads);
                }
                if (snap) {
                  storeHostSnapshotEntry(snap, devId, { stored: 'store', storedAt: entry.updatedAt });
                }
              }
            }
            if (store?.claude_permission_mode) {
              S.ingestClaudePermissionModeDoc(store.claude_permission_mode, { fromStore: true });
            }
            if (store?.quiet_hosts) {
              S.ingestQuietHostsDoc?.(store.quiet_hosts, { fromStore: true });
            }
            if (store?.grouping_starts) {
              S.ingestGroupingStartsDoc?.(store.grouping_starts);
            }
            const unified = rebuildUnifiedAppState();
            if (unified) {
              reconcileIncomingSmartFold(unified);
              reconcileIncomingGroupOrder(unified);
              S.applyStoppedSessionOverrides(unified);
              S.applyAnsweredQuestionOverrides(unified);
              S.applyPendingLocalOverrides(unified);
              S.checkLiveStateNotifications(unified);
              unified.claudePermissionMode = { ...S.claudeModeState };
              S.appState = unified;
              S.reconcilePendingNewSessionBind(unified, lastCloudQueue);
            }
            if (store?.state?.workspacesDetail && typeof store.state.workspacesDetail === 'object') {
              S.workspacesDetailCache = { ...S.workspacesDetailCache, ...store.state.workspacesDetail };
            }
            const focusedSplitTid = S.prefs.splitViewOpen
              ? S.prefs.splitFocusedPane === 'right'
                ? S.prefs.splitRightThreadId
                : S.prefs.splitLeftThreadId
              : '';
            const keepFocusedSplit = Boolean(
              S.prefs.splitViewOpen &&
                focusedSplitTid &&
                (S.prefs.selectedThreadId || '__home__') === focusedSplitTid
            );
            if (!S.hasExplicitBootUrlNav && S.pinnedNavThreadId && Date.now() < S.pinnedNavUntil && !keepFocusedSplit) {
              // The app snapping back to the pinned session is not the owner leaving the one shown.
              if (S.prefs.selectedThreadId !== S.pinnedNavThreadId || S.prefs.activeTab !== 'chat') S.forgetShownSessionForRead?.();
              S.prefs.selectedThreadId = S.pinnedNavThreadId;
              S.prefs.activeTab = 'chat';
              S.noteSplitActiveThreadSelected?.(S.pinnedNavThreadId);
            }
            persistCache();
            S.renderAll();
            if (
              S.pushSub &&
              S.prefs.notif &&
              S.prefs.notif.enabled &&
              Date.now() - S.lastPushScheduleSyncAt > 10 * 60 * 1000
            ) {
              S.schedulePushSync();
            }
            flushOutbox().catch(() => {});
            if (
              S.prefs.selectedThreadId &&
              S.prefs.selectedThreadId !== '__new__' &&
              !String(S.prefs.selectedThreadId).startsWith('draft-new-')
            ) {
              fetchThreadDetail(S.prefs.selectedThreadId, S.pinnedNavProvider || '').catch(() => {});
            }
            if (options.toast) {
              S.showToast(`Synced Multi-Device Fleet (${(S.appState?.rows || []).length} sessions)`);
            }
            return true;
          } else if (res.status === 401) {
            await maybeHandleEdgeHttpAuthError(res);
          }
        } catch {}
      }

      connMode = edgeWsAuthed ? 'edge' : 'offline';
      S.renderAll();
      if (options.toast && connMode === 'offline') {
        const hasCreds = hasAnyPairingCredentials();
        if (hasCreds) {
          S.showToast('Offline — showing cached snapshot');
        } else {
          const activeViewInput = document.querySelector(
            '.view-pane.active [data-pair-code-input], #conn-modal:not([hidden]) [data-pair-code-input]'
          );
          if (activeViewInput) {
            setTimeout(() => activeViewInput.focus({ preventScroll: false }), 20);
          } else {
            openConnModal();
          }
          S.showToast('Enter your 6-digit pairing code to connect live');
        }
      }
      return false;
    } finally {
      syncInFlight = false;
      if (pendingSyncAfterFlight) {
        pendingSyncAfterFlight = false;
        setTimeout(() => {
          syncData().catch(() => {});
        }, 80);
      }
    }
  }

  const historicalThreadWindowById = new Map();

  function clearHistoricalThreadWindow(threadId = '') {
    if (threadId) historicalThreadWindowById.delete(threadId);
    else historicalThreadWindowById.clear();
  }

  async function fetchThreadDetail(threadId, providerHint = '', opts = {}) {
    const allowHeadlessMock = Boolean(
      window.__THEO_ALLOW_PROBE_MOCK_FETCH || window.__THEO_ALLOW_MOCK_WS
    );
    if (String(threadId || '').trim().startsWith('draft-')) {
      return S.threadsCache[threadId] || null;
    }
    if ((S.isHeadlessBrowser && !allowHeadlessMock) || !threadId) return null;
    const requestedAt = Date.now();
    S.setBoundedMap(lastThreadDetailFetchAtById, threadId, requestedAt);
    const matchedRow = (S.appState?.rows || []).find((r) => r && r.id === threadId);
    // (A session this page started on a PC of its own, with no row from that PC yet, is read from that PC.)
    const rowDeviceId = String(opts?.deviceId || matchedRow?.deviceId || S.sessionStartDeviceOf(threadId) || '').trim();
    const isRemoteDeviceSession = Boolean(
      rowDeviceId && localWsDevice?.id && rowDeviceId !== localWsDevice.id
    );
    const hadAnyCachedTurns = Boolean(S.threadsCache[threadId]?.messages?.length);
    const aroundByteOffset = Math.max(0, Number(opts?.aroundByteOffset || 0) || 0);
    const aroundMessageId = String(opts?.aroundMessageId || '').trim();
    const wantWindow = aroundByteOffset > 0 || Boolean(aroundMessageId);
    if (!wantWindow && opts?.backgroundRefresh && historicalThreadWindowById.has(threadId)) {
      return historicalThreadWindowById.get(threadId);
    }
    const effectiveLocalBase =
      connMode === 'local' && localBridgeBase && !isRemoteDeviceSession
        ? localBridgeBase
        : !isRemoteDeviceSession && S.prefs.customBridgeUrl && allowHeadlessMock
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';

    // `cached`: the relay answered from its saved copy because the PC is away (never proof that a run ended).
    const applyLoadedThread = (threadObj, cached = false) => {
      if (!threadObj || typeof threadObj !== 'object' || (threadObj.error && !Array.isArray(threadObj.messages))) {
        return null;
      }
      if (!S.isDoorProvider(threadObj.provider, 'open_session_and_draft')) return null;
      S.setBoundedMap(lastThreadDetailReceivedAtById, threadId, Date.now());
      if (threadObj.isHistoricalWindow) {
        S.setBoundedMap(historicalThreadWindowById, threadId, threadObj, 12);
        if (S.prefs.activeTab === 'chat' && (S.prefs.selectedThreadId === threadId || S.isThreadVisibleInChat?.(threadId))) {
          S.renderChatView(false);
        }
        return threadObj;
      }
      if (!wantWindow) {
        historicalThreadWindowById.delete(threadId);
      }
      mergeRemoteThreads({ [threadId]: threadObj }, { markFresh: true, requestedAt, cached });
      persistCache();
      if (S.prefs.activeTab === 'chat' && (S.prefs.selectedThreadId === threadId || S.isThreadVisibleInChat?.(threadId))) {
        S.renderChatView(!hadAnyCachedTurns);
      } else if (S.prefs.activeTab === 'chat' && S.prefs.splitWatchOpen && S.prefs.splitWatchThreadId === threadId) {
        S.renderSplitWatchPane();
      }
      return S.threadsCache[threadId];
    };

    if (effectiveLocalBase) {
      try {
        const winParams =
          (aroundByteOffset > 0 ? `&aroundByteOffset=${encodeURIComponent(String(aroundByteOffset))}` : '') +
          (aroundMessageId ? `&aroundMessageId=${encodeURIComponent(aroundMessageId)}` : '');
        const res = await authFetchLocal(
          `${effectiveLocalBase}/api/thread?id=${encodeURIComponent(threadId)}&provider=${encodeURIComponent(providerHint)}${winParams}`
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.thread) {
            return applyLoadedThread(data.thread);
          }
        }
      } catch {}
    }

    if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
      try {
        const rpcCmd = { type: 'getThread', id: threadId, threadId, provider: providerHint };
        if (aroundByteOffset > 0) rpcCmd.aroundByteOffset = aroundByteOffset;
        if (aroundMessageId) rpcCmd.aroundMessageId = aroundMessageId;
        const rpcOut = await sendWsRpc(
          edgeWs,
          {
            type: 'rpc_cmd',
            targetDeviceId: rowDeviceId,
            cmd: rpcCmd
          },
          6500
        );
        const threadObj =
          rpcOut?.result?.thread ||
          rpcOut?.thread ||
          (Array.isArray(rpcOut?.result?.messages) ? rpcOut.result : null);
        if (threadObj) {
          return applyLoadedThread(threadObj, Boolean(rpcOut?.cached));
        }
      } catch {}
    }

    if (cloudCfg.url && cloudCfg.key && !S.isHeadlessBrowser && !String(threadId || '').startsWith('draft-')) {
      const cached = S.threadsCache[threadId];
      const hasMessages = Array.isArray(cached?.messages) && cached.messages.length > 0;
      const lastReq = pendingThreadRequests.get(threadId) || 0;
      if (!hasMessages && Date.now() - lastReq > 30000) {
        pendingThreadRequests.set(threadId, Date.now());
        if (S.prefs.activeTab === 'chat' && S.prefs.selectedThreadId === threadId) {
          S.renderChatView(false);
        }
        dispatchRemoteCommand({
          type: 'requestThread',
          id: threadId,
          threadId,
          targetDeviceId: rowDeviceId,
          provider: providerHint
        })
          .then(() => {
            setTimeout(() => syncData(), 2500);
            setTimeout(() => syncData(), 6000);
          })
          .catch(() => {});
      }
    }
    return (wantWindow ? historicalThreadWindowById.get(threadId) : null) || S.threadsCache[threadId] || null;
  }

  // "Load earlier" (owner 2026-12-10: "why isnt the full session showing? i wrote commence phase 8 but it isnt
  // showing"). The PC's view of a session says what it left out (`hasEarlier`, `historyStartOffset` = the byte the
  // first shown message starts at); earlier pages come from the PC that holds the session (`beforeByteOffset`) and
  // are kept here in memory, joined in front of the live view, never written into `S.threadsCache`, the cloud or
  // the Edge thread cache. When the live view's start moves on (the 80-turn cap), the gap between is filled once
  // (`fromByteOffset`); a gap that cannot be filled drops the pages and the row comes back.
  const earlierThreadHistoryById = new Map();
  const EARLIER_HISTORY_KEEP = 8;

  function earlierMessageIds(m) {
    if (!m) return [];
    const ids = Array.isArray(m.mergedIds) && m.mergedIds.length ? m.mergedIds.map(String) : [];
    if (m.id) ids.push(String(m.id));
    return ids;
  }

  // A page's messages as kept here: never editable, each with the byte it starts at (`pageOffset`, -1 unknown).
  function keepEarlierPageMessages(page, knownIds) {
    const offs = Array.isArray(page?.messageOffsets) ? page.messageOffsets : [];
    const out = [];
    (page?.messages || []).forEach((m, idx) => {
      if (!m || earlierMessageIds(m).some((id) => knownIds.has(id))) return;
      const off = Number(offs[idx]);
      out.push({ ...m, editable: false, earlierPage: true, pageOffset: Number.isFinite(off) && off >= 0 ? off : -1 });
    });
    return out;
  }

  function noteEarlierHistoryChanged(threadId, st) {
    if (st) st.version = Number(st.version || 0) + 1;
    if (st && !earlierThreadHistoryById.has(threadId)) {
      earlierThreadHistoryById.set(threadId, st);
      while (earlierThreadHistoryById.size > EARLIER_HISTORY_KEEP) {
        const oldest = earlierThreadHistoryById.keys().next().value;
        if (oldest === threadId) break;
        earlierThreadHistoryById.delete(oldest);
      }
    }
    if (S.prefs.activeTab === 'chat' && (S.prefs.selectedThreadId === threadId || S.isThreadVisibleInChat?.(threadId))) {
      S.renderChatView(false);
    }
  }

  // An earlier page straight from the PC that holds the session (local link, else the Edge link). Never the cloud
  // queue: a page is only worth having now. Null when no live link answered with a real page.
  async function fetchEarlierThreadPage(threadId, providerHint = '', { beforeByteOffset = 0, fromByteOffset = 0 } = {}) {
    const before = Math.max(0, Math.floor(Number(beforeByteOffset) || 0));
    const from = Math.max(0, Math.floor(Number(fromByteOffset) || 0));
    if (!threadId || !(before > 0)) return null;
    const allowHeadlessMock = Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH || window.__THEO_ALLOW_MOCK_WS);
    if (S.isHeadlessBrowser && !allowHeadlessMock) return null;
    const matchedRow = (S.appState?.rows || []).find((r) => r && r.id === threadId);
    const rowDeviceId = String(matchedRow?.deviceId || S.threadsCache[threadId]?.deviceId || '').trim();
    const isRemoteDeviceSession = Boolean(rowDeviceId && localWsDevice?.id && rowDeviceId !== localWsDevice.id);
    const prov = providerHint || matchedRow?.provider || S.threadsCache[threadId]?.provider || '';
    const isPage = (t) => Boolean(t && typeof t === 'object' && t.earlierPage === true && Array.isArray(t.messages));
    const localBase =
      connMode === 'local' && localBridgeBase && !isRemoteDeviceSession
        ? localBridgeBase
        : !isRemoteDeviceSession && S.prefs.customBridgeUrl && allowHeadlessMock
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    if (localBase) {
      try {
        const res = await authFetchLocal(
          `${localBase}/api/thread?id=${encodeURIComponent(threadId)}&provider=${encodeURIComponent(prov)}` +
            `&beforeByteOffset=${encodeURIComponent(String(before))}` +
            (from > 0 ? `&fromByteOffset=${encodeURIComponent(String(from))}` : '')
        );
        if (res.ok) {
          const data = await res.json();
          if (isPage(data?.thread)) return data.thread;
        }
      } catch {}
    }
    if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
      try {
        const rpcCmd = { type: 'getThread', id: threadId, threadId, provider: prov, beforeByteOffset: before };
        if (from > 0) rpcCmd.fromByteOffset = from;
        const rpcOut = await sendWsRpc(edgeWs, { type: 'rpc_cmd', targetDeviceId: rowDeviceId, cmd: rpcCmd }, 12000);
        const threadObj = rpcOut?.result?.thread || rpcOut?.thread || null;
        if (isPage(threadObj)) return threadObj;
      } catch {}
    }
    return null;
  }

  function getEarlierThreadHistoryState(threadId) {
    return earlierThreadHistoryById.get(String(threadId || '')) || null;
  }

  async function loadEarlierThreadHistory(threadId) {
    const tid = String(threadId || '').trim();
    const base = S.threadsCache[tid];
    if (!tid || !base || base.isHistoricalWindow) return false;
    const baseStart = Math.max(0, Number(base.historyStartOffset || 0) || 0);
    let st = earlierThreadHistoryById.get(tid) || null;
    if (st?.loading) return false;
    // `walked`: a page came back, so the walk goes on from where it reached (even when that page held only
    // messages already shown); before that it starts at the live view's first byte.
    const before = st?.walked ? Number(st.startOffset || 0) : baseStart;
    if (!(before > 0) || !(st?.walked ? st.hasEarlier : base.hasEarlier)) return false;
    if (!st) {
      st = { messages: [], startOffset: before, endOffset: baseStart, hasEarlier: true, walked: false, loading: false, error: '', version: 0 };
    } else if (!st.walked) {
      st.startOffset = before;
      st.endOffset = before;
    }
    st.loading = true;
    st.error = '';
    noteEarlierHistoryChanged(tid, st);
    const page = await fetchEarlierThreadPage(tid, base.provider || '', { beforeByteOffset: before });
    if (earlierThreadHistoryById.get(tid) !== st) return false;
    st.loading = false;
    if (!page) {
      st.error = S.isSurfaceOffline?.()
        ? 'Offline. Reconnect to load earlier messages.'
        : 'Could not load earlier messages. The PC that holds this session did not answer.';
      noteEarlierHistoryChanged(tid, st);
      return false;
    }
    const known = new Set([...st.messages, ...(base.messages || [])].flatMap(earlierMessageIds));
    const fresh = keepEarlierPageMessages(page, known);
    st.messages = [...fresh, ...st.messages];
    const nextStart = Math.max(0, Number(page.historyStartOffset || 0) || 0);
    // A page that moved no further back ends the walk (never a loop of empty pages).
    st.hasEarlier = Boolean(page.hasEarlier && nextStart > 0 && nextStart < before);
    st.startOffset = st.hasEarlier ? nextStart : 0;
    st.walked = true;
    noteEarlierHistoryChanged(tid, st);
    return true;
  }

  async function fillEarlierHistoryGap(tid, st, fromOffset, beforeOffset, provider) {
    st.gapFilling = beforeOffset;
    const page = await fetchEarlierThreadPage(tid, provider, { beforeByteOffset: beforeOffset, fromByteOffset: fromOffset });
    if (earlierThreadHistoryById.get(tid) !== st) return;
    st.gapFilling = 0;
    if (!page || page.hasEarlier) {
      // Not filled whole: the pages no longer join the view, so they go and the row comes back.
      earlierThreadHistoryById.delete(tid);
      noteEarlierHistoryChanged(tid, null);
      return;
    }
    const known = new Set(st.messages.flatMap(earlierMessageIds));
    const fresh = keepEarlierPageMessages(page, known);
    st.messages = [...st.messages, ...fresh];
    st.endOffset = beforeOffset;
    noteEarlierHistoryChanged(tid, st);
  }

  // The view a pane draws: earlier pages joined in front of the live view. Built fresh on every call, because the
  // page changes the live view in place (a sent prompt, the live reply, an edit's cut); only the filtered page list
  // is reused while the live view's messages and the pages are unchanged.
  function getThreadViewWithEarlierHistory(threadId, base) {
    const tid = String(threadId || '');
    if (!base || typeof base !== 'object' || base.isHistoricalWindow) return base;
    const st = earlierThreadHistoryById.get(tid);
    if (!st) return base;
    const baseMsgs = Array.isArray(base.messages) ? base.messages : [];
    const baseStart = Math.max(0, Number(base.historyStartOffset || 0) || 0);
    const endOffset = Number(st.endOffset || 0);
    if (baseMsgs.length && (!base.hasEarlier || !(baseStart > 0))) {
      // The live view reaches the session's start again: the pages are not needed.
      earlierThreadHistoryById.delete(tid);
      return base;
    }
    if (st.walked && baseStart > endOffset && st.gapFilling !== baseStart) {
      fillEarlierHistoryGap(tid, st, endOffset, baseStart, base.provider || '').catch(() => {});
    }
    // Page messages before the live view's first byte (a live view that now starts earlier covers the rest; a
    // rewritten tail never shows twice), and never one the live view holds.
    const baseSig = `${baseStart}|${baseMsgs.length}|${baseMsgs[0]?.id || ''}|${baseMsgs[baseMsgs.length - 1]?.id || ''}`;
    let earlierMsgs = st.filtered && st.filtered.arr === baseMsgs && st.filtered.sig === baseSig && st.filtered.version === st.version
      ? st.filtered.list
      : null;
    if (!earlierMsgs) {
      const baseIds = new Set(baseMsgs.flatMap(earlierMessageIds));
      earlierMsgs = st.messages.filter((m) => {
        const off = Number(m.pageOffset);
        if (Number.isFinite(off) && off >= 0 && off >= baseStart) return false;
        return !earlierMessageIds(m).some((id) => baseIds.has(id));
      });
      st.filtered = { arr: baseMsgs, sig: baseSig, version: st.version, list: earlierMsgs };
    }
    // While a gap between the pages and the live view is being filled, the row stays up in its loading state so the
    // hole is never shown unmarked.
    const gapFilling = Number(st.gapFilling || 0) > 0;
    const walkStart = st.walked ? Number(st.startOffset || 0) : baseStart;
    return {
      ...base,
      messages: earlierMsgs.length ? [...earlierMsgs, ...baseMsgs] : baseMsgs,
      hasEarlier: Boolean((st.walked ? st.hasEarlier : base.hasEarlier) || gapFilling),
      historyStartOffset: walkStart > 0 ? walkStart : gapFilling ? Number(st.gapFilling) : 0,
      earlierHistory: {
        loading: Boolean(st.loading || gapFilling),
        error: String(st.error || ''),
        loadedCount: earlierMsgs.length,
        // The pages reached the session's start (the row may still stand while a gap fills).
        reachedStart: Boolean(st.walked && !st.hasEarlier),
        version: Number(st.version || 0)
      }
    };
  }

  let transcriptSearchState = {
    query: '',
    includeOutput: false,
    loading: false,
    results: [],
    hitBySessionId: new Map(),
    offlineHosts: [],
    reqSeq: 0
  };
  let transcriptSearchTimer = null;

  function retryPartialSearch() {
    const ts = transcriptSearchState;
    if (transcriptSearchTimer || ts.loading || !ts.partial || !ts.query) return;
    const input = S.$('cmd-modal')?.hidden === false && S.$('cmd-input') ||
      [S.$('ide-sidebar-search'), S.$('sess-search-input')].find(el => el?.getClientRects().length);
    if (input?.value.trim().toLowerCase() === ts.query.toLowerCase()) scheduleTranscriptSearch(ts.query, { provider: ts.provider });
  }

  function buildClientSnippetParts(rawText, rawQuery, queryTokens) {
    const clean = String(rawText || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!clean) return { before: '', match: '', after: '' };
    const lower = clean.toLowerCase();
    const qLower = String(rawQuery || '').trim().toLowerCase();
    let idx = qLower.length >= 2 ? lower.indexOf(qLower) : -1;
    let len = idx >= 0 ? qLower.length : 0;
    if (idx < 0 && Array.isArray(queryTokens)) {
      for (const tok of queryTokens) {
        const tIdx = lower.indexOf(tok);
        if (tIdx >= 0 && (idx < 0 || tIdx < idx)) {
          idx = tIdx;
          len = tok.length;
        }
      }
    }
    if (idx < 0) return { before: clean.slice(0, 140), match: '', after: clean.length > 140 ? '…' : '' };
    const start = Math.max(0, idx - 46);
    const end = Math.min(clean.length, idx + len + 94);
    const prefix = start > 0 ? '…' : '';
    const suffix = end < clean.length ? '…' : '';
    return {
      before: prefix + clean.slice(start, idx),
      match: clean.slice(idx, idx + len),
      after: clean.slice(idx + len, end) + suffix
    };
  }

  function searchLocalCachedThreadsFallback(query, opts = {}) {
    const q = String(query || '').trim();
    const qLower = q.toLowerCase();
    const tokens = Array.from(new Set(qLower.split(/\s+/).filter((w) => w.length >= 2)));
    if (!q || (qLower.length < 3 && tokens.length === 0)) return [];
    const includeOutput = Boolean(opts.includeOutput);
    const provider = /*parity:session_content_search*/ ['claude', 'antigravity', 'codex'].includes(opts.provider) ? opts.provider : 'all';
    const deviceId = String(opts.deviceId || 'all').trim();
    const hideDesktop = Boolean(opts.hideClaudeDesktop);
    const rowsById = new Map((S.appState?.rows || []).filter((r) => r?.id).map((r) => [r.id, r]));
    const out = [];

    const threads = new Map(Object.entries(S.threadsCache || {}));
    // A synced list can contain the latest reply before its thread has ever been opened here.
    for (const [id, row] of rowsById) {
      if (!row.lastAssistantText || !String(row.lastAssistantText).toLowerCase().includes(qLower)) continue;
      const thread = threads.get(id);
      const messages = thread?.messages || [];
      // The Hub collapses whitespace and truncates long previews. Prefer real
      // message IDs and counts whenever the thread already contains the match.
      if (!Array.isArray(messages) || messages.some(m =>
        m?.role === 'assistant' && String(m.text || m.content || '').replace(/\s+/g, ' ').toLowerCase().includes(qLower)
      )) continue;
      threads.set(id, { ...thread, messages: [...messages, { role: 'assistant', text: row.lastAssistantText }] });
    }
    for (const [sid, thread] of threads) {
      if (!thread || !Array.isArray(thread.messages) || !thread.messages.length) continue;
      const row = rowsById.get(sid);
      const prov =
        /*parity:session_content_search*/ /*codex:own*/ thread.provider === 'claude' || row?.provider === 'claude'
          ? 'claude'
          : S.providerOfFeature(thread.provider || row?.provider, 'session_content_search');
      if (prov === S.REFUSED_PROVIDER) continue;
      if (provider !== 'all' && prov !== provider) continue;
      const devId = row?.deviceId || thread.deviceId || '';
      if (deviceId && deviceId !== 'all' && devId !== deviceId) continue;
      if (hideDesktop && (row ? S.isClaudeDesktopRow?.(row) : thread.claudeDesktop) && !row?.open) continue;

      let matchCount = 0;
      let hasUserHit = false;
      let hasExactHit = false;
      let bestScore = -1;
      let bestHit = null;
      const hits = [];

      thread.messages.forEach((m, idx) => {
        if (!m || !m.role || m.role === 'checkpoint') return;
        const text = String(m.text || m.content || '');
        const outText =
          includeOutput && Array.isArray(m.toolCalls)
            ? m.toolCalls.map((tc) => `${tc.name || ''} ${tc.command || ''} ${tc.snippet || tc.diff || tc.output || tc.result || ''}`).join(' ')
            : '';
        const textL = text.replace(/\s+/g, ' ').toLowerCase();
        const outL = outText.toLowerCase();
        let inOutput = false;
        let hay = text;
        let hayL = textL;
        const matchesHay = (sL) => sL.includes(qLower) || (tokens.length > 0 && tokens.every((t) => sL.includes(t)));
        if (!matchesHay(textL)) {
          if (includeOutput && outL && matchesHay(outL)) {
            inOutput = true;
            hay = outText;
            hayL = outL;
          } else {
            return;
          }
        }
        const exact = hayL.includes(qLower);
        const isUser = m.role === 'user';
        const score = (exact ? 100 : 20) + (isUser ? 40 : inOutput ? 5 : 20);
        matchCount += 1;
        if (isUser) hasUserHit = true;
        if (exact) hasExactHit = true;
        const h = {
          messageId: String(m.id || ''),
          role: m.role,
          turnOrd: idx,
          byteOffset: Number(m.byteOffset || 0),
          snippet: buildClientSnippetParts(hay, q, tokens),
          inOutput
        };
        if (hits.length < 24) hits.push(h);
        if (!bestHit || score > bestScore) {
          bestScore = score;
          bestHit = h;
        }
      });

      if (bestHit) {
        out.push({
          sessionId: sid,
          provider: prov,
          deviceId: devId || 'cached',
          deviceName: row?.deviceName || thread.deviceName || 'Cached',
          title: row?.title || thread.title || sid.slice(0, 8),
          folder: row?.folder || thread.folder || '',
          branch: row?.branch || '',
          model: row?.model || '',
          archived: Boolean(row?.archived),
          lastActivityMs: Number(thread.updatedAt || row?.at || 0),
          matchCount,
          hasUserHit,
          hasExactHit,
          bestScore,
          bestHit,
          hits
        });
      }
    }
    return out;
  }

  function refreshSearchSurfaces() {
    S.renderIdeSidebar?.();
    S.renderSessionsView?.();
    const cmdModal = S.$('cmd-modal');
    if (cmdModal && !cmdModal.hidden) {
      S.renderCommandPaletteResults?.(S.$('cmd-input')?.value || '');
    }
  }

  function applyTranscriptSearchResults(reqSeq, query, includeOutput, rawResults, offlineHosts, loading) {
    if (Number(reqSeq) !== Number(transcriptSearchState.reqSeq)) return;
    const rowsById = new Map((S.appState?.rows || []).filter((r) => r?.id).map((r) => [r.id, r]));
    const dedup = new Map();
    for (const item of Array.isArray(rawResults) ? rawResults : []) {
      if (!item || !item.sessionId) continue;
      const row = rowsById.get(item.sessionId);
      const hitProvider =
        /*parity:session_content_search*/ /*codex:own*/ item.provider === 'claude' || row?.provider === 'claude'
          ? 'claude'
          : S.providerOfFeature(item.provider || row?.provider, 'session_content_search');
      // A hit in a session of a provider this app does not run (a PC's saved copy may hold one) is not listed.
      if (hitProvider === S.REFUSED_PROVIDER) continue;
      const merged = {
        ...item,
        provider: hitProvider,
        title: row?.title || item.title || item.fallbackTitle || item.sessionId.slice(0, 8),
        folder: row?.folder || item.folder || '',
        branch: row?.branch || item.branch || '',
        model: row?.model || item.model || '',
        archived: typeof row?.archived === 'boolean' ? row.archived : Boolean(item.archived),
        claudeDesktop: row ? Boolean(S.isClaudeDesktopRow?.(row)) : Boolean(item.claudeDesktop),
        deviceId: item.deviceId || row?.deviceId || '',
        deviceName: item.deviceName || row?.deviceName || '',
        lastActivityMs: Math.max(
          Number(item.lastActivityMs || 0),
          Number(row?.at || 0) > 0 && Number(row?.at || 0) < 1e12 ? Number(row.at) * 1000 : Number(row?.at || 0)
        )
      };
      const prev = dedup.get(merged.sessionId);
      if (
        !prev ||
        Number(merged.bestScore || 0) > Number(prev.bestScore || 0) ||
        Number(merged.lastActivityMs || 0) > Number(prev.lastActivityMs || 0)
      ) {
        dedup.set(merged.sessionId, merged);
      }
    }
    const sorted = Array.from(dedup.values()).sort(
      (a, b) =>
        (b.hasExactHit ? 1 : 0) - (a.hasExactHit ? 1 : 0) ||
        (b.hasUserHit ? 1 : 0) - (a.hasUserHit ? 1 : 0) ||
        Number(b.bestScore || 0) - Number(a.bestScore || 0) ||
        Number(b.lastActivityMs || 0) - Number(a.lastActivityMs || 0)
    );
    const hitBySessionId = new Map(sorted.map((r) => [r.sessionId, r]));
    transcriptSearchState = {
      ...transcriptSearchState,
      query,
      includeOutput: Boolean(includeOutput),
      loading: Boolean(loading),
      results: sorted,
      hitBySessionId,
      offlineHosts: Array.isArray(offlineHosts) ? offlineHosts : [],
      reqSeq
    };
    refreshSearchSurfaces();
  }

  async function requestTranscriptSearch(rawQuery, opts = {}) {
    const query = String(rawQuery || '').trim();
    const includeOutput =
      typeof opts.includeOutput === 'boolean'
        ? opts.includeOutput
        : Boolean(transcriptSearchState.includeOutput);
    const reqSeq = Number(transcriptSearchState.reqSeq || 0) + 1;

    if (query.length < 3) {
      transcriptSearchState = {
        query: '',
        includeOutput: false,
        loading: false,
        results: [],
        hitBySessionId: new Map(),
        offlineHosts: [],
        reqSeq
      };
      refreshSearchSurfaces();
      return transcriptSearchState;
    }

    const cmdOpen = Boolean(S.$('cmd-modal') && !S.$('cmd-modal').hidden);
    const provider =
      opts.provider ||
      (cmdOpen ? 'all' : S.prefs.activeTab === 'sessions' ? S.prefs.sessProvider : S.prefs.sidebarProvider) ||
      'all';
    const deviceId = S.prefs.selectedDeviceFilter || 'all';
    const hideClaudeDesktop = Boolean(S.appState?.hideClaudeDesktop);

    transcriptSearchState = {
      query, provider,
      includeOutput,
      loading: true,
      results: transcriptSearchState.query.toLowerCase() === query.toLowerCase() ? transcriptSearchState.results : [],
      hitBySessionId:
        transcriptSearchState.query.toLowerCase() === query.toLowerCase()
          ? transcriptSearchState.hitBySessionId
          : new Map(),
      offlineHosts: [],
      reqSeq
    };
    refreshSearchSurfaces();

    let cached;
    let indexing = false;
    function publish(results, offline, loading, disconnected = false) {
      if (reqSeq !== transcriptSearchState.reqSeq) return;
      const partial = disconnected || indexing || Boolean(offline?.length);
      transcriptSearchState.partial = partial;
      transcriptSearchState.indexing = indexing;
      const live = Array.isArray(results) ? results : [];
      const ids = new Set(live.map(r => r?.sessionId));
      if (partial || (!loading && !live.length) || (loading && transcriptSearchState.results.length)) {
        cached ??= searchLocalCachedThreadsFallback(query, { includeOutput, provider, deviceId, hideClaudeDesktop });
      }
      applyTranscriptSearchResults(reqSeq, query, includeOutput,
        cached ? live.concat(cached.filter(r => !ids.has(r.sessionId))) : live, offline, loading);
    }

    const allowHeadlessMock = Boolean(
      window.__THEO_ALLOW_PROBE_MOCK_FETCH || window.__THEO_ALLOW_MOCK_WS
    );
    const effectiveLocalBase =
      connMode === 'local' && localBridgeBase
        ? localBridgeBase
        : S.prefs.customBridgeUrl && allowHeadlessMock
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';

    if (effectiveLocalBase && (!S.isHeadlessBrowser || allowHeadlessMock)) {
      try {
        const qs = new URLSearchParams();
        qs.set('q', query);
        qs.set('scope', 'fleet');
        if (includeOutput) qs.set('includeOutput', '1');
        if (provider && provider !== 'all') qs.set('provider', provider);
        if (deviceId && deviceId !== 'all') qs.set('deviceId', deviceId);
        if (hideClaudeDesktop) qs.set('hideClaudeDesktop', '1');
        const res = await authFetchLocal(`${effectiveLocalBase}/api/search-sessions?${qs.toString()}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok) {
            indexing = data.indexing?.backfillDone === false || data.indexing?.ready === false;
            publish(data.results, data.offlineHosts, false);
            return transcriptSearchState;
          }
        }
      } catch {}
    }

    if (reqSeq !== transcriptSearchState.reqSeq) return transcriptSearchState;
    if ((!S.isHeadlessBrowser || window.__THEO_ALLOW_MOCK_WS) && edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
      const fleetDevs = getUnifiedFleetDevices().filter((d) => d && d.id);
      const targets =
        deviceId && deviceId !== 'all'
          ? fleetDevs.filter((d) => d.id === deviceId)
          : fleetDevs;
      const rpcTargets = targets.length > 0 ? targets : [{ id: 'edge_cache', name: 'Cloud Cache' }];
      const accResults = [];
      const accOffline = [];
      let pending = rpcTargets.length;

      await Promise.all(
        rpcTargets.map(async (dev) => {
          try {
            const rpcOut = await sendWsRpc(
              edgeWs,
              {
                type: 'rpc_cmd',
                targetDeviceId: dev.id,
                cmd: {
                  type: 'searchSessions',
                  query,
                  includeOutput,
                  provider,
                  hideClaudeDesktop,
                  limit: 40
                }
              },
              9000
            );
            const payload = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
            if (payload && payload.ok) {
              indexing ||= payload.indexing?.backfillDone === false || payload.indexing?.ready === false;
              if (payload.offlineHost || payload.cached || rpcOut.cached || rpcOut.offlineHost) {
                if (dev.id !== 'edge_cache') {
                  accOffline.push({
                    deviceId: dev.id,
                    deviceName: dev.name || dev.id,
                    mode: 'recent_only'
                  });
                }
              }
              for (const r of payload.results || []) {
                accResults.push({
                  ...r,
                  deviceId: r.deviceId || (dev.id === 'edge_cache' ? '' : dev.id),
                  deviceName: r.deviceName || (dev.id === 'edge_cache' ? '' : dev.name || dev.id)
                });
              }
            } else if (dev.id !== 'edge_cache') {
              accOffline.push({
                deviceId: dev.id,
                deviceName: dev.name || dev.id,
                mode: 'names_only'
              });
            }
          } catch {
            if (dev.id !== 'edge_cache') {
              accOffline.push({
                deviceId: dev.id,
                deviceName: dev.name || dev.id,
                mode: 'names_only'
              });
            }
          } finally {
            pending -= 1;
            publish(accResults, accOffline.slice(), pending > 0, !targets.length);
          }
        })
      );
      return transcriptSearchState;
    }

    cached = searchLocalCachedThreadsFallback(query, {
      includeOutput,
      provider,
      deviceId,
      hideClaudeDesktop
    });
    const devs = getUnifiedFleetDevices().filter(
      (d) => d && d.id && (!deviceId || deviceId === 'all' || d.id === deviceId)
    );
    const cachedDevIds = new Set(cached.map((r) => r.deviceId).filter(Boolean));
    const offlineHosts = devs.map((d) => ({
      deviceId: d.id,
      deviceName: d.name || d.id,
      mode: cachedDevIds.has(d.id) || Object.keys(S.threadsCache || {}).length > 0 ? 'recent_only' : 'names_only'
    }));
    publish([], offlineHosts, false, true);
    return transcriptSearchState;
  }

  function scheduleTranscriptSearch(rawQuery, opts = {}) {
    if (transcriptSearchTimer) {
      clearTimeout(transcriptSearchTimer);
      transcriptSearchTimer = null;
    }
    const q = String(rawQuery || '').trim();
    if (q.length < 3 || opts.immediate) {
      requestTranscriptSearch(q, opts).catch(() => {});
      return;
    }
    transcriptSearchTimer = setTimeout(() => {
      transcriptSearchTimer = null;
      requestTranscriptSearch(q, opts).catch(() => {});
    }, 180);
  }

  const inlineImageUrlCache = new Map();
  const inlineImageInFlight = new Map();

  function canonicalizeInlinePreviewPathClient(rawInput) {
    let raw = String(rawInput || '').trim();
    if (!raw || raw.includes('\0')) return '';
    raw = raw.replace(/[?#].*$/, '');
    if (/^file:\/\//i.test(raw)) {
      raw = raw.replace(/^file:\/\/\/?/i, '');
    }
    try {
      raw = decodeURIComponent(raw);
    } catch {}
    let clean = raw.replace(/\\/g, '/').replace(/\/+/g, '/').trim();
    if (!clean) return '';
    if (clean.startsWith('/') && /^[A-Za-z]:\//.test(clean.slice(1))) {
      clean = clean.slice(1);
    }
    const parts = clean.split('/').filter(Boolean);
    if (parts.some((p) => p === '..')) return '';
    const homeSubMatch = clean.match(
      /^(?:[A-Za-z]:\/Users\/[^/]+|\/(?:Users|home)\/[^/]+|~)\/((?:\.theo\/task-previews|\.gemini\/antigravity\/brain|\.claude\/theo-uploads|bhfirms)\/.+)$/i
    );
    if (homeSubMatch && homeSubMatch[1]) {
      return `~/${homeSubMatch[1].toLowerCase()}`;
    }
    return clean.toLowerCase();
  }

  function computePreviewLookupKeyClient(rawInput) {
    const canonical = canonicalizeInlinePreviewPathClient(rawInput);
    if (!canonical || !/\.(png|jpe?g|webp|gif)$/i.test(canonical)) return '';
    return sha256HexSync(`theo-preview-v1:${canonical}`);
  }

  function getCachedInlineImageUrl(thumbIdOrPath) {
    const key = /^[0-9a-f]{64}$/i.test(String(thumbIdOrPath || ''))
      ? String(thumbIdOrPath).toLowerCase()
      : computePreviewLookupKeyClient(thumbIdOrPath);
    if (!key || !inlineImageUrlCache.has(key)) return '';
    const entry = inlineImageUrlCache.get(key);
    inlineImageUrlCache.delete(key);
    inlineImageUrlCache.set(key, entry);
    return entry?.url || '';
  }

  function setCachedInlineImageEntry(key, url, isObjectUrl = false, mime = '') {
    if (!key || !url) return '';
    const prev = inlineImageUrlCache.get(key);
    if (prev && prev.isObjectUrl && prev.url && prev.url !== url) {
      try { URL.revokeObjectURL(prev.url); } catch {}
    }
    if (inlineImageUrlCache.size >= 40 && !inlineImageUrlCache.has(key)) {
      const oldestKey = inlineImageUrlCache.keys().next().value;
      const oldestVal = oldestKey ? inlineImageUrlCache.get(oldestKey) : null;
      if (oldestKey) inlineImageUrlCache.delete(oldestKey);
      if (oldestVal && oldestVal.isObjectUrl && oldestVal.url) {
        try { URL.revokeObjectURL(oldestVal.url); } catch {}
      }
    }
    inlineImageUrlCache.delete(key);
    inlineImageUrlCache.set(key, { url, isObjectUrl, mime });
    return url;
  }

  function b64ToImageObjectUrl(dataB64, mime = 'image/jpeg') {
    const bin = atob(String(dataB64 || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: mime || 'image/jpeg' });
    return URL.createObjectURL(blob);
  }

  // A picture no route could hand over is not asked for again on every redraw (a user row redraws
  // when its age label changes): the miss is kept 90 s, or until a route that was down comes up.
  const INLINE_IMAGE_MISS_TTL_MS = 90 * 1000;
  const inlineImageMisses = new Map();

  function inlineImageRouteSig() {
    return [
      connMode === 'local' && localBridgeBase ? 'l' : '',
      S.prefs.customBridgeUrl ? 'c' : '',
      edgeWsAuthed && edgeWs && edgeWs.readyState === 1 ? 'e' : '',
      cloudCfg.url && cloudCfg.key ? 's' : ''
    ].join('');
  }

  async function fetchInlineImagePreview(rawSrc, sessionId = '', targetDeviceId = '') {
    const cleanSrc = String(rawSrc || '').trim();
    const thumbId = computePreviewLookupKeyClient(cleanSrc);
    if (!cleanSrc || !thumbId) return null;

    const cached = getCachedInlineImageUrl(thumbId);
    if (cached) return { ok: true, url: cached, thumbId, source: 'cache' };
    if (inlineImageInFlight.has(thumbId)) return inlineImageInFlight.get(thumbId);
    // A miss is the session's and the PC's: the same path may be there for another pane's PC.
    const missKey = `${thumbId}|${String(targetDeviceId || '')}|${String(sessionId || '')}`;
    const miss = inlineImageMisses.get(missKey);
    if (miss && Date.now() - miss.at < INLINE_IMAGE_MISS_TTL_MS && miss.routes === inlineImageRouteSig()) return null;

    const task = (async () => {
      refreshCloudConfig();
      const isRemote = Boolean(targetDeviceId && localWsDevice?.id && targetDeviceId !== localWsDevice.id);
      const effectiveLocalBase =
        connMode === 'local' && localBridgeBase && !isRemote
          ? localBridgeBase
          : !isRemote && S.prefs.customBridgeUrl
            ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
            : '';
      const allowProbeHttp =
        !S.isHeadlessBrowser ||
        Boolean(S.prefs.customBridgeUrl) ||
        Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH);

      // Tier 1: Local :4318 bridge HTTP
      if (effectiveLocalBase && allowProbeHttp) {
        try {
          const q = `path=${encodeURIComponent(cleanSrc)}&sessionId=${encodeURIComponent(String(sessionId || ''))}`;
          const res = await authFetchLocal(`${effectiveLocalBase}/api/image-preview?${q}`);
          const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
          if (res.ok && ct.startsWith('image/')) {
            const blob = await res.blob();
            if (blob && blob.size > 0) {
              const objUrl = URL.createObjectURL(blob);
              return { ok: true, url: setCachedInlineImageEntry(thumbId, objUrl, true, ct), thumbId, source: 'local' };
            }
          }
        } catch {}
      }

      // Tier 2: Live Edge WS RPC
      if ((!S.isHeadlessBrowser || window.__THEO_ALLOW_MOCK_WS) && edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
        try {
          const rpcOut = await sendWsRpc(
            edgeWs,
            {
              type: 'rpc_cmd',
              targetDeviceId: targetDeviceId || undefined,
              cmd: { type: 'getImagePreview', path: cleanSrc, sessionId: String(sessionId || ''), maxBytes: 200000 }
            },
            8500
          );
          const payload = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
          if (payload && payload.ok && payload.dataB64) {
            const objUrl = b64ToImageObjectUrl(payload.dataB64, payload.mime || 'image/jpeg');
            return { ok: true, url: setCachedInlineImageEntry(thumbId, objUrl, true, payload.mime || 'image/jpeg'), thumbId, source: 'edge_ws' };
          }
        } catch {}
      }

      // Tier 3: THEO Store persistent thumbnail (sleeping-PC fallback). A headless browser (test
      // runs) reaches only a loopback stand-in store, never the live one, like every other store call.
      const storeIsLoopback = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(String(cloudCfg.url || ''));
      if ((!S.isHeadlessBrowser || (allowProbeHttp && storeIsLoopback)) && cloudCfg.url && cloudCfg.key) {
        try {
          const res = await fetch(cloudCfg.url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ key: cloudCfg.key, op: 'get_preview_thumb', thumbId })
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data && data.ok && data.found && data.dataB64) {
            const objUrl = b64ToImageObjectUrl(data.dataB64, data.mime || 'image/jpeg');
            return { ok: true, url: setCachedInlineImageEntry(thumbId, objUrl, true, data.mime || 'image/jpeg'), thumbId, source: 'cloud_store' };
          }
        } catch {}
      }
      return null;
    })();

    inlineImageInFlight.set(thumbId, task);
    const routesAtStart = inlineImageRouteSig();
    try {
      const out = await task;
      if (out && out.ok) {
        inlineImageMisses.delete(missKey);
      } else {
        if (inlineImageMisses.size >= 200 && !inlineImageMisses.has(missKey)) {
          inlineImageMisses.delete(inlineImageMisses.keys().next().value);
        }
        inlineImageMisses.set(missKey, { at: Date.now(), routes: routesAtStart });
      }
      return out;
    } finally {
      inlineImageInFlight.delete(thumbId);
    }
  }

  const PROMPT_SUGGEST_STORAGE_KEY = 'theo_prompt_suggestions_v1';
  const PROMPT_SUGGEST_CACHE_MAX = 120;
  const PROMPT_SUGGEST_CACHE_TTL_MS = 7 * 86400 * 1000;
  const promptSuggestMemCache = new Map();
  const promptSuggestInFlight = new Map();
  const promptSuggestRetryAfter = new Map();
  const promptSuggestSettledKeys = new Set();
  let promptSuggestStorageLoaded = false;

  function markPromptSuggestSettled(cacheKey) {
    const cleanKey = String(cacheKey || '').trim();
    if (!cleanKey) return;
    promptSuggestSettledKeys.delete(cleanKey);
    promptSuggestSettledKeys.add(cleanKey);
    while (promptSuggestSettledKeys.size > 200) {
      const oldest = promptSuggestSettledKeys.values().next().value;
      if (!oldest) break;
      promptSuggestSettledKeys.delete(oldest);
    }
  }

  function isPromptSuggestSettled(cacheKey) {
    const cleanKey = String(cacheKey || '').trim();
    if (!cleanKey) return false;
    return promptSuggestSettledKeys.has(cleanKey) || (promptSuggestRetryAfter.get(cleanKey) || 0) > Date.now();
  }

  function loadPromptSuggestStorageOnce() {
    if (promptSuggestStorageLoaded) return;
    promptSuggestStorageLoaded = true;
    try {
      const raw = localStorage.getItem(PROMPT_SUGGEST_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const entries = parsed && typeof parsed === 'object' ? Object.entries(parsed) : [];
      const now = Date.now();
      for (const [k, v] of entries) {
        if (!k || !v || typeof v !== 'object') continue;
        if (now - Number(v.ts || 0) > PROMPT_SUGGEST_CACHE_TTL_MS) continue;
        promptSuggestMemCache.set(k, {
          primary: typeof v.primary === 'string' ? v.primary : '',
          chips: Array.isArray(v.chips) ? v.chips.filter((c) => typeof c === 'string').slice(0, 2) : [],
          skipped: typeof v.skipped === 'string' ? v.skipped : '',
          ts: Number(v.ts || now)
        });
      }
    } catch {}
  }

  function persistPromptSuggestStorage() {
    try {
      const out = {};
      for (const [k, v] of promptSuggestMemCache.entries()) {
        out[k] = v;
      }
      localStorage.setItem(PROMPT_SUGGEST_STORAGE_KEY, JSON.stringify(out));
    } catch {}
  }

  function getCachedPromptSuggestion(cacheKey) {
    const cleanKey = String(cacheKey || '').trim();
    if (!cleanKey) return null;
    loadPromptSuggestStorageOnce();
    const entry = promptSuggestMemCache.get(cleanKey);
    if (!entry) return null;
    if (Date.now() - Number(entry.ts || 0) > PROMPT_SUGGEST_CACHE_TTL_MS) {
      promptSuggestMemCache.delete(cleanKey);
      persistPromptSuggestStorage();
      return null;
    }
    return entry;
  }

  function setCachedPromptSuggestion(cacheKey, val) {
    const cleanKey = String(cacheKey || '').trim();
    if (!cleanKey || !val || typeof val !== 'object') return;
    loadPromptSuggestStorageOnce();
    promptSuggestMemCache.delete(cleanKey);
    promptSuggestMemCache.set(cleanKey, {
      primary: typeof val.primary === 'string' ? val.primary : '',
      chips: Array.isArray(val.chips) ? val.chips.filter((c) => typeof c === 'string').slice(0, 2) : [],
      skipped: typeof val.skipped === 'string' ? val.skipped : '',
      ts: Date.now()
    });
    while (promptSuggestMemCache.size > PROMPT_SUGGEST_CACHE_MAX) {
      const oldestKey = promptSuggestMemCache.keys().next().value;
      if (!oldestKey) break;
      promptSuggestMemCache.delete(oldestKey);
    }
    persistPromptSuggestStorage();
  }

  function isPrivatePromptTextClient(userText, assistantText) {
    const combined = `${String(userText || '')}\n${String(assistantText || '')}`;
    return /(?:^|[\\/\s'"`(])private[\\/]|bank-kyc-ali-bdeir|user-passports-antigua-lebanon|bhfpriv1:/i.test(
      combined
    );
  }

  function scrubPromptTextClient(text, maxChars) {
    let s = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (maxChars > 0 && s.length > maxChars) {
      s = s.slice(-maxChars);
    }
    return s
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]')
      .replace(/\bsk-ant-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]')
      .replace(/\bgh[pousr]_[A-Za-z0-9_]{12,}/g, '[REDACTED_GH]')
      .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API]')
      .replace(/([?&]sig=)[^&\s'"]+/gi, '$1[REDACTED]')
      .replace(/\b[0-9a-fA-F]{40,}\b/g, '[REDACTED_HEX]');
  }

  async function requestPromptSuggestion(params = {}) {
    const threadId = String(params.threadId || '').trim();
    const turnKey = String(params.turnKey || '').trim();
    const provider = S.liveProviderOf(params.provider);
    const cacheKey = `${threadId}::${turnKey}`;
    if (!threadId || !turnKey) return null;

    const cached = getCachedPromptSuggestion(cacheKey);
    if (cached) return cached;

    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) {
      return null;
    }

    if (isPrivatePromptTextClient(params.userText, params.assistantText)) {
      const privRes = { primary: '', chips: [], skipped: 'private' };
      setCachedPromptSuggestion(cacheKey, privRes);
      return privRes;
    }

    const cleanUser = scrubPromptTextClient(params.userText, 500);
    const cleanAssistant = scrubPromptTextClient(params.assistantText, 1200);
    if (cleanAssistant.length < 20) {
      return { primary: '', chips: [], skipped: 'short' };
    }

    if (promptSuggestInFlight.has(cacheKey)) {
      return promptSuggestInFlight.get(cacheKey);
    }

    const retryAt = promptSuggestRetryAfter.get(cacheKey) || 0;
    if (retryAt > Date.now()) {
      return null;
    }

    const notePromptSuggestBackoff = () => {
      promptSuggestRetryAfter.delete(cacheKey);
      promptSuggestRetryAfter.set(cacheKey, Date.now() + 60000);
      while (promptSuggestRetryAfter.size > 200) {
        const oldest = promptSuggestRetryAfter.keys().next().value;
        if (!oldest) break;
        promptSuggestRetryAfter.delete(oldest);
      }
    };

    const reqPromise = (async () => {
      refreshCloudConfig();
      const targetDeviceId = String(params.targetDeviceId || '').trim();
      const payloadBody = {
        threadId,
        turnKey,
        provider,
        userText: cleanUser,
        assistantText: cleanAssistant
      };
      const effectiveLocalBase =
        localBridgeBase ||
        (S.prefs.customBridgeUrl ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '') : '') ||
        (location.protocol === 'http:' &&
        (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
          ? location.origin.replace(/\/+$/, '')
          : '');
      let attemptedAny = false;

      // Tier A: Direct Cloudflare THEO Store Workers AI endpoint
      if (cloudCfg.url && cloudCfg.key && !S.isHeadlessBrowser && !String(threadId || '').startsWith('draft-')) {
        attemptedAny = true;
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
        try {
          const res = await fetch(cloudCfg.url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ key: cloudCfg.key, op: 'suggest_prompt', ...payloadBody }),
            ...(ctrl ? { signal: ctrl.signal } : {})
          });
          const data = await res.json().catch(() => null);
          if (res.status === 401) {
            await maybeHandleEdgeHttpAuthError(res, data);
            return null;
          }
          if (res.ok && data && data.ok) {
            if (!data.skipped || data.skipped === 'private' || data.skipped === 'short') {
              promptSuggestRetryAfter.delete(cacheKey);
              setCachedPromptSuggestion(cacheKey, data);
            } else {
              notePromptSuggestBackoff();
            }
            return data;
          }
        } catch {} finally {
          if (timer) clearTimeout(timer);
        }
      }

      // Tier B: Local :4318 bridge proxy
      const allowLocal = Boolean(
        effectiveLocalBase &&
          (!S.isHeadlessBrowser || window.__THEO_ALLOW_PROBE_MOCK_FETCH)
      );
      if (allowLocal) {
        attemptedAny = true;
        try {
          const res = await authFetchLocal(`${effectiveLocalBase}/api/suggest-prompt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payloadBody)
          });
          const data = await res.json().catch(() => null);
          if (res.status === 401) {
            await maybeHandleEdgeHttpAuthError(res, data);
            return null;
          }
          if (res.ok && data && data.ok) {
            if (!data.skipped || data.skipped === 'private' || data.skipped === 'short') {
              promptSuggestRetryAfter.delete(cacheKey);
              setCachedPromptSuggestion(cacheKey, data);
            } else {
              notePromptSuggestBackoff();
            }
            return data;
          }
        } catch {}
      }

      // Tier C: Edge WS RPC fallback
      if (
        (!S.isHeadlessBrowser || window.__THEO_ALLOW_MOCK_WS) &&
        edgeWsAuthed &&
        edgeWs &&
        edgeWs.readyState === 1
      ) {
        attemptedAny = true;
        try {
          const rpcOut = await sendWsRpc(
            edgeWs,
            {
              type: 'rpc_cmd',
              targetDeviceId: targetDeviceId || undefined,
              cmd: { type: 'suggestPrompt', ...payloadBody }
            },
            4500
          );
          const data = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
          if (data && data.ok) {
            if (!data.skipped || data.skipped === 'private' || data.skipped === 'short') {
              promptSuggestRetryAfter.delete(cacheKey);
              setCachedPromptSuggestion(cacheKey, data);
            } else {
              notePromptSuggestBackoff();
            }
            return data;
          }
        } catch {}
      }

      if (attemptedAny) notePromptSuggestBackoff();
      markPromptSuggestSettled(cacheKey);
      return null;
    })();

    promptSuggestInFlight.set(cacheKey, reqPromise);
    try {
      return await reqPromise;
    } finally {
      promptSuggestInFlight.delete(cacheKey);
    }
  }

  async function transcribeComposerVoiceAudio(params = {}) {
    refreshCloudConfig();
    const rawB64 = String(params.audioB64 || '')
      .trim()
      .replace(/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[^,]+)*;base64,/i, '')
      .replace(/\s+/g, '');
    if (!rawB64) return { ok: false, error: 'No audio captured' };
    if (rawB64.length > 2600000) {
      return { ok: false, error: 'Audio clip exceeds maximum size (1.8 MB)' };
    }
    const baseMime = String(params.mime || 'audio/webm').split(';')[0].trim().toLowerCase() || 'audio/webm';
    const langRaw = String(params.language || '').trim().toLowerCase();
    const langHint = langRaw === 'en' || langRaw === 'ar' || langRaw === 'fr' ? langRaw : '';
    const targetDeviceId = String(params.targetDeviceId || '').trim();
    const effectiveLocalBase =
      localBridgeBase ||
      (S.prefs.customBridgeUrl ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '') : '') ||
      (location.protocol === 'http:' &&
      (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
        ? location.origin.replace(/\/+$/, '')
        : '');
    let lastErr = '';

    // Tier A: Direct Cloudflare THEO Store Whisper endpoint
    if (cloudCfg.url && cloudCfg.key && (!S.isHeadlessBrowser || window.__THEO_ALLOW_PROBE_MOCK_FETCH)) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 18000) : null;
      try {
        const res = await fetch(cloudCfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({
            key: cloudCfg.key,
            op: 'transcribe_voice',
            mime: baseMime,
            audioB64: rawB64,
            ...(langHint ? { language: langHint } : {})
          }),
          ...(ctrl ? { signal: ctrl.signal } : {})
        });
        const data = await res.json().catch(() => null);
        if (res.status === 401) {
          await maybeHandleEdgeHttpAuthError(res, data);
        }
        if (res.ok && data && data.ok && data.transcript) {
          return {
            ok: true,
            transcript: String(data.transcript || ''),
            wordCount: Number(data.wordCount || 0)
          };
        }
        if (data?.emptySpeech) {
          return { ok: false, emptySpeech: true, error: data.error || 'No speech detected' };
        }
        if (data?.error) lastErr = String(data.error);
      } catch (err) {
        lastErr = String(err?.message || err || 'Voice transcription error');
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    // Tier B: Local :4318 bridge proxy
    const allowLocal = Boolean(
      effectiveLocalBase && (!S.isHeadlessBrowser || window.__THEO_ALLOW_PROBE_MOCK_FETCH)
    );
    if (allowLocal) {
      try {
        const res = await authFetchLocal(`${effectiveLocalBase}/api/transcribe-voice`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mime: baseMime,
            audioB64: rawB64,
            ...(langHint ? { language: langHint } : {})
          })
        });
        const data = await res.json().catch(() => null);
        if (res.status === 401) {
          await maybeHandleEdgeHttpAuthError(res, data);
        }
        if (res.ok && data && data.ok && data.transcript) {
          return {
            ok: true,
            transcript: String(data.transcript || ''),
            wordCount: Number(data.wordCount || 0)
          };
        }
        if (data?.emptySpeech) {
          return { ok: false, emptySpeech: true, error: data.error || 'No speech detected' };
        }
        if (data?.error) lastErr = String(data.error);
      } catch {}
    }

    // Tier C: Edge WS RPC fallback
    if (
      (!S.isHeadlessBrowser || window.__THEO_ALLOW_MOCK_WS) &&
      edgeWsAuthed &&
      edgeWs &&
      edgeWs.readyState === 1
    ) {
      try {
        const rpcOut = await sendWsRpc(
          edgeWs,
          {
            type: 'rpc_cmd',
            targetDeviceId: targetDeviceId || undefined,
            cmd: {
              type: 'transcribeVoice',
              mime: baseMime,
              audioB64: rawB64,
              ...(langHint ? { language: langHint } : {})
            }
          },
          18000
        );
        const data = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
        if (data && data.ok && data.transcript) {
          return {
            ok: true,
            transcript: String(data.transcript || ''),
            wordCount: Number(data.wordCount || 0)
          };
        }
        if (data?.emptySpeech) {
          return { ok: false, emptySpeech: true, error: data.error || 'No speech detected' };
        }
        if (data?.error) lastErr = String(data.error);
      } catch {}
    }

    return { ok: false, error: lastErr || 'Voice transcription unavailable' };
  }

  async function queueFollowUpPrompt(payload = {}) {
    return dispatchRemoteCommand({
      ...payload,
      type: 'queueFollowUp'
    });
  }

  async function cancelQueuedFollowUpPrompt(payload = {}) {
    return dispatchRemoteCommand({
      ...payload,
      type: 'cancelQueuedFollowUp'
    });
  }

  async function fetchWorkspaceDetail(repoId, fileRel = '') {
    if (S.isHeadlessBrowser || !repoId) {
      return { workspace: S.workspacesDetailCache[repoId] || null, file: null };
    }
    const wsEntry = (S.appState?.workspaces || []).find((w) => w && w.id === repoId);
    const targetDeviceId = wsEntry?.deviceId || '';
    const isRemoteWs = Boolean(targetDeviceId && localWsDevice?.id && targetDeviceId !== localWsDevice.id);

    if (connMode === 'local' && localBridgeBase && !isRemoteWs) {
      try {
        const q = `id=${encodeURIComponent(repoId)}${fileRel ? `&file=${encodeURIComponent(fileRel)}` : ''}`;
        const res = await authFetchLocal(`${localBridgeBase}/api/workspace?${q}`);
        if (res.ok) {
          const data = await res.json();
          if (data?.workspace) {
            S.workspacesDetailCache[repoId] = data.workspace;
            persistCache();
          }
          return data;
        }
      } catch {}
    }

    if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) {
      try {
        const rpcOut = await sendWsRpc(
          edgeWs,
          {
            type: 'rpc_cmd',
            targetDeviceId,
            cmd: { type: 'getWorkspace', id: repoId, file: fileRel || '' }
          },
          6500
        );
        const out = rpcOut?.result || rpcOut || {};
        if (out?.workspace) {
          S.workspacesDetailCache[repoId] = out.workspace;
          persistCache();
          return out;
        }
      } catch {}
    }

    return { workspace: S.workspacesDetailCache[repoId] || null, file: null };
  }

  let cloudCmdChain = Promise.resolve();

  function cleanTargetThreadId(val) {
    const s = String(val || '').trim();
    if (!s || s === '__new__' || s === '__home__' || s.startsWith('cmd-') || s.startsWith('draft-new-')) {
      return '';
    }
    return s;
  }

  const MAX_LIVE_WS_ATTACHMENT_BYTES = 8 * 1024 * 1024;
  const MAX_CLOUD_FALLBACK_CHARS = 360 * 1024;

  function hasLiveAttachmentTransport(targetDeviceId = '') {
    if (window.__THEO_TEST_FORCE_TRANSPORT_MODE === 'cloud') return false;
    const targetsOther = Boolean(
      targetDeviceId && localWsDevice?.id && targetDeviceId !== localWsDevice.id
    );
    if (localWsAuthed && localWs && localWs.readyState === 1 && !targetsOther) return true;
    if (edgeWsAuthed && edgeWs && edgeWs.readyState === 1) return true;
    if (connMode === 'local' && Boolean(localBridgeBase) && !targetsOther) return true;
    return false;
  }

  function calcAttachmentsPayloadChars(atts) {
    if (!Array.isArray(atts) || !atts.length) return 0;
    return atts.reduce(
      (sum, a) => sum + String(a?.dataUrl || '').length + String(a?.textContent || '').length,
      0
    );
  }

  function compactAttachmentsForCloudFallback(atts) {
    if (!Array.isArray(atts) || !atts.length) return [];
    return atts.map((a) => {
      if (!a) return a;
      if (a.textContent && String(a.dataUrl || '').length > 0) {
        return { ...a, dataUrl: '' };
      }
      return a;
    });
  }

  async function uploadLargeAttachmentsOverWs(wsConn, isEdge, targetDeviceId, attachments) {
    if (!Array.isArray(attachments) || attachments.length === 0) return attachments;
    const CHUNK_CHAR_SIZE = 240000;
    const out = [];
    for (const att of attachments) {
      if (!att) continue;
      const rawData = String(att.dataUrl || '');
      if (rawData.length <= 520000) {
        out.push(att);
        continue;
      }
      const uploadId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const totalChunks = Math.ceil(rawData.length / CHUNK_CHAR_SIZE);
      let okAll = true;
      // The PC stores chunks by index. Bound outstanding data to three
      // chunks and wait for every acknowledgement before sending the prompt.
      let next = 0;
      const upload = async () => {
        while (okAll && next < totalChunks) {
          const idx = next++;
          const data = rawData.slice(idx * CHUNK_CHAR_SIZE, (idx + 1) * CHUNK_CHAR_SIZE);
          const res = await sendWsRpc(wsConn, {
            type: isEdge ? 'rpc_cmd' : 'rpc',
            targetDeviceId: targetDeviceId || '',
            cmd: { type: 'uploadAttachmentChunk', uploadId, chunkIndex: idx, totalChunks, data }
          }, 9000).catch(() => null);
          if (!res || res.ok === false || res.result?.ok === false) okAll = false;
        }
      };
      await Promise.all([upload(), upload(), upload()]);
      if (okAll) {
        out.push({
          name: att.name,
          mime: att.mime,
          size: att.size,
          uploadId,
          totalChunks,
          textContent: att.textContent || ''
        });
      } else {
        out.push({
          name: att.name,
          mime: att.mime,
          size: att.size,
          textContent: att.textContent || '',
          chunkUploadFailed: true
        });
      }
    }
    return out;
  }

  // --- Delivery v1: the PC answers an ordinary prompt with a receipt, then reports its progress by lookup ---
  // A receipt names one command on one PC. Every lookup goes back to that PC by id and nowhere else, and a
  // lookup is only ever a read: nothing here sends a prompt.
  const DELIVERY_STATES = ['received', 'queued', 'starting', 'done', 'failed', 'cancelled', 'uncertain'];
  const DELIVERY_FINAL_STATES = ['done', 'failed', 'cancelled', 'uncertain'];
  const DELIVERY_WAIT_MS = 45000; // as long as a direct send has always waited for its outcome
  const DELIVERY_POLL_FIRST_MS = 200;
  const DELIVERY_POLL_MAX_MS = 3000;
  const DELIVERY_POLL_MISSES = 3; // lookups in a row with no answer before the wait is given up

  // A PC named by its own id: never empty, "all" or "auto".
  function concreteDeliveryDevice(id) {
    const value = typeof id === 'string' ? id.trim() : '';
    return value && value.length <= 128 && value !== 'all' && value !== 'auto' ? value : '';
  }

  // The PC a new session goes to when the owner chose none: the linked PC, else the PC whose sessions are on
  // screen, else the only PC online. With several online and none on screen there is no answer.
  function activeDeliveryDevice() {
    const linked = concreteDeliveryDevice(localWsDevice?.id);
    if (linked && (connMode === 'local' || (localWsAuthed && localWs?.readyState === 1))) return linked;
    const fleet = (getUnifiedFleetDevices() || []).filter((d) => d && d.id);
    const shown = concreteDeliveryDevice(S.appState?.device?.id);
    if (shown && fleet.find((d) => d.id === shown)?.online !== false) return shown;
    const online = fleet.filter((d) => d.online);
    return online.length === 1 ? concreteDeliveryDevice(online[0].id) : '';
  }

  // The receipt inside a reply, when it is a well-formed receipt for this command on this PC. Anything else
  // (another PC, another command, an unknown state) reads as no receipt.
  function deliveryReceiptOf(raw, deviceId, cmdId) {
    const receipt = raw?.result && typeof raw.result === 'object' ? raw.result : raw;
    if (!receipt || typeof receipt !== 'object' || raw.ok === false) return null;
    if (receipt.ok !== true || receipt.deliveryVersion !== 1) return null;
    if (!cmdId || receipt.cmdId !== cmdId || !deviceId || receipt.deviceId !== deviceId) return null;
    if (!Number.isSafeInteger(receipt.revision) || receipt.revision < 1) return null;
    return DELIVERY_STATES.includes(receipt.state) ? receipt : null;
  }

  // Ask the PC that holds a delivery about it ('deliveryStatus') or to cancel it ('deliveryCancel'). Returns the
  // PC's own answer (a receipt, or its "no record" refusal), or null when no live path answered.
  async function deliveryRpc(type, deviceId, cmdId, timeoutMs = 6000) {
    const target = concreteDeliveryDevice(deviceId);
    if (!target || !/^cmd-[\w.-]{1,120}$/.test(cmdId || '')) return null;
    const cmd = { type, targetDeviceId: target, deliveryId: cmdId };
    const linked = localWsDevice?.id === target;
    const paths = [];
    if (linked && localWsAuthed && localWs?.readyState === 1) {
      paths.push(() => sendWsRpc(localWs, { type: 'rpc', targetDeviceId: target, cmd }, timeoutMs));
    }
    if (edgeWsAuthed && edgeWs?.readyState === 1) {
      paths.push(() => sendWsRpc(edgeWs, { type: 'rpc_cmd', targetDeviceId: target, cmd }, timeoutMs));
    }
    if (linked && connMode === 'local' && localBridgeBase) {
      paths.push(async () => {
        const res = await authFetchLocal(
          `${localBridgeBase}/api/${type === 'deliveryCancel' ? 'delivery-cancel' : 'delivery-status'}`, {
            method: 'POST',
            ...(typeof globalThis.AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cmd)
          });
        return res.ok ? res.json() : null;
      });
    }
    for (const ask of paths) {
      try {
        const raw = await ask();
        const answer = raw?.result && typeof raw.result === 'object' ? raw.result : raw;
        if (!answer || typeof answer !== 'object') continue;
        if (answer.deliveryVersion === 1 || answer.blocked === 'delivery_unknown') return raw;
      } catch {}
    }
    return null;
  }

  // The current receipt for a command on a PC, or null (no record, another PC answered, or no live path).
  async function readDeliveryStatus(deviceId, cmdId) {
    const target = concreteDeliveryDevice(deviceId);
    const offer = deliveryOffers.get(cmdId);
    const receipt = deliveryReceiptOf(await deliveryRpc('deliveryStatus', target, cmdId), target, cmdId);
    // A manual check can finish the original wait too, including a terminal receipt.
    if (receipt && offer?.deviceId === target && deliveryOffers.get(cmdId) === offer) {
      offer.acceptFirst?.(receipt);
    }
    return receipt;
  }

  // Ask the PC to cancel. The receipt that comes back says what happened: cancelled, or how far it had got.
  async function cancelDelivery(deviceId, cmdId) {
    const target = concreteDeliveryDevice(deviceId);
    return deliveryReceiptOf(await deliveryRpc('deliveryCancel', target, cmdId, 9000), target, cmdId);
  }

  // A stream hint can shorten a poll. Only an authenticated lookup on
  // the original PC may advance a receipt or bind a session.
  const deliveryWaiters = new Map();
  // A revision hint can beat the first receipt or arrive during a status
  // lookup. Remember only hints for the lifetime of this PC's active offer.
  const deliveryOffers = new Map();
  function trackDeliveryOffer(cmdId, deviceId) {
    const offer = { deviceId, revision: 0, consumed: 0 };
    deliveryOffers.set(cmdId, offer);
    return () => {
      if (deliveryOffers.get(cmdId) === offer) deliveryOffers.delete(cmdId);
    };
  }
  // A written socket command may be running even if its reply is stuck. Ask
  // for the same durable record, never send again. A miss (e.g. slow upload
  // or an older Hub) leaves the original RPC and its timeout in charge.
  function watchFirstReceipt(cmdId, deviceId, accept) {
    const offer = deliveryOffers.get(cmdId);
    if (!offer || offer.deviceId !== deviceId) return;
    let timer;
    let reading = false;
    const active = () => deliveryOffers.get(cmdId) === offer && offer.acceptFirst === take;
    const take = receipt => {
      if (!active()) return;
      try { S.sendTimings?.noteHubTiming?.(cmdId, receipt.timing, { late: true }); } catch {}
      accept(receipt);
    };
    const check = async () => {
      if (!active() || reading) return;
      clearTimeout(timer);
      reading = true;
      await readDeliveryStatus(deviceId, cmdId).catch(() => null);
      reading = false;
      if (active()) timer = setTimeout(check, DELIVERY_POLL_MAX_MS);
    };
    offer.acceptFirst = take;
    offer.checkFirst = check;
    timer = setTimeout(check, 1250);
    return () => {
      clearTimeout(timer);
      delete offer.acceptFirst;
      delete offer.checkFirst;
    };
  }

  function wakeDeliveryLookup(delta) {
    const offer = deliveryOffers.get(delta.deliveryId);
    if (offer) {
      if (offer.deviceId !== delta.deviceId || !Number.isSafeInteger(delta.revision) ||
          delta.revision <= offer.revision) return;
      offer.revision = delta.revision;
      // Revision one normally travels beside the original reply. A later
      // transition already warrants a read if that reply is still missing.
      if (offer.revision > 1) offer.checkFirst?.();
    }
    const waiter = deliveryWaiters.get(delta.deliveryId);
    if (waiter && waiter.deviceId === delta.deviceId && Number.isSafeInteger(delta.revision) &&
        delta.revision > waiter.revision) waiter.wake();
  }
  function waitForDeliveryHint(cmdId, deviceId, revision, delay) {
    const offer = deliveryOffers.get(cmdId);
    if (offer && offer.deviceId === deviceId && offer.revision > Math.max(revision, offer.consumed)) {
      // Consume once. A stale read must fall back to the normal backoff.
      offer.consumed = offer.revision;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const wake = () => {
        if (offer) offer.consumed = offer.revision;
        if (deliveryWaiters.get(cmdId)?.wake === wake) deliveryWaiters.delete(cmdId);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(wake, delay);
      deliveryWaiters.set(cmdId, { deviceId, revision, wake });
    });
  }

  // Follow one delivery from its first receipt to a final state, looking it up at growing intervals. Returns
  // the final receipt, or null when the first reply is no receipt, the PC has no record, the link is gone or
  // the wait ran out: the caller then reports the delivery as unconfirmed and the chat's own watch resumes.
  async function waitForDelivery(cmdId, deviceId, firstReply, waitMs = DELIVERY_WAIT_MS) {
    let receipt = deliveryReceiptOf(firstReply, deviceId, cmdId);
    if (!receipt) return null;
    try {
      S.responseReporter?.receipt(cmdId,deviceId,receipt);
      if (receipt.responseGrant) delete receipt.responseGrant;
    } catch {}
    try { S.sendTimings?.mark(cmdId, 'receipt'); } catch {}
    // Stop may have reached this PC before the inbox transaction committed.
    // Once it acknowledges this exact prompt, carry the same cancellation
    // forward once. The durable revision still decides who won the race.
    if (S.cancelledSendIds?.has(cmdId) && !receipt.cancelRequested &&
        !DELIVERY_FINAL_STATES.includes(receipt.state)) {
      const stopped = await cancelDelivery(deviceId, cmdId).catch(() => null);
      if (stopped && stopped.revision > receipt.revision) receipt = stopped;
    }
    // A fault while the chat draws a status must not cost the outcome of the send.
    const note = () => { try { S.noteDeliveryProgress?.(cmdId, receipt); } catch {} };
    try {
      S.sendTimings?.noteHubTiming?.(cmdId, receipt.timing, { late: false });
      S.sendTimings?.noteStage?.(cmdId, receipt.state);
    } catch {}
    note();
    const startedAt = Date.now();
    let delay = DELIVERY_POLL_FIRST_MS;
    let misses = 0;
    while (!DELIVERY_FINAL_STATES.includes(receipt.state)) {
      const left = waitMs - (Date.now() - startedAt) - delay;
      if (left <= 0) return null;
      await waitForDeliveryHint(cmdId, deviceId, receipt.revision, delay);
      delay = Math.min(Math.round(delay * 1.5), DELIVERY_POLL_MAX_MS);
      const raw = await deliveryRpc('deliveryStatus', deviceId, cmdId, Math.max(1000, Math.min(6000, left)));
      const next = deliveryReceiptOf(raw, deviceId, cmdId);
      if (!next) {
        // "No record" from the PC that issued the receipt is final for this wait. Silence is retried a few times.
        if (raw || ++misses >= DELIVERY_POLL_MISSES) return null;
        continue;
      }
      misses = 0;
      // A revision only grows: an older or repeated receipt changes nothing.
      if (next.revision > receipt.revision) {
        receipt = next;
        try {
          S.sendTimings?.noteHubTiming?.(cmdId, receipt.timing, { late: false });
          S.sendTimings?.noteStage?.(cmdId, receipt.state);
        } catch {}
        note();
      }
    }
    return receipt;
  }

  // Live sockets can take over sync before a queued send has a receipt. Read only
  // the control document in that case. Never submit another send to check delivery.
  async function readCloudSendResult(id) {
    const cached = lastCloudQueue?.results?.[id];
    if (cached && !S.deliveryUncertain?.(cached)) return cached;
    if (!cloudCfg.url || !cloudCfg.key || S.isHeadlessBrowser) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(cloudCfg.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ key: cloudCfg.key, op: 'get_control' }),
        signal: controller.signal
      });
      if (!response.ok) return null;
      const data = await response.json();
      return (data?.docs || data)?.queue?.results?.[id] || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function dispatchRemoteCommand(cmdObj) {
    // The command door (js/models.js commandProviderRefusal): a command that names a provider this app does not run
    // is answered "do not retry" here; it is neither sent, queued nor put in the outbox.
    const providerRefused = S.commandProviderRefusal(cmdObj) || S.readOnlySessionCommandRefusal?.(cmdObj);
    if (providerRefused) return providerRefused;
    // Older clients can leave editor-only actions in the offline outbox. Never replay those on reconnect.
    const action = cmdObj?.type === 'sessionAction' ? cmdObj.subAction || cmdObj.action : cmdObj?.type;
    // A preview belongs to one live host. Do not put its names in the
    // durable outbox or silently repeat a write after a lost reply.
    const titleAction = cmdObj?.type === 'sessionAction' &&
      ['titlePreview', 'titleResume', 'titleApply', 'titleUndo'].includes(action);
    if (titleAction) cmdObj = { ...cmdObj, liveOnly: true };
    const titleUnconfirmed = () => ({ ok: false, noRetry: true, error: 'Check the latest session titles before trying again.' });
    if (['open', 'new', 'openNew', 'reload', 'reloadWindow', 'dismissAutoReloadFailure'].includes(action)) {
      return { ok: false, noRetry: true, error: 'This editor action has been retired.' };
    }
    refreshCloudConfig();
    const targetThreadId =
      cleanTargetThreadId(cmdObj?.threadId) ||
      cleanTargetThreadId(cmdObj?.id) ||
      cleanTargetThreadId(cmdObj?.sessionId);
    const matchedRow = targetThreadId
      ? (S.appState?.rows || []).find((r) => r && r.id === targetThreadId)
      : null;
    const activeFilterDev =
      S.prefs.selectedDeviceFilter && S.prefs.selectedDeviceFilter !== 'all'
        ? String(S.prefs.selectedDeviceFilter).trim()
        : '';
    const composerPrefDev =
      S.prefs.composerTargetDevice && S.prefs.composerTargetDevice !== 'auto'
        ? String(S.prefs.composerTargetDevice).trim()
        : '';
    // A session this page started on a PC of its own choosing (a Codex session on the PC that runs Codex), whose
    // row has not arrived yet: its commands go to that PC, not to the linked one.
    const startedHereDev = targetThreadId && !cmdObj?.newSession ? String(S.sessionStartDeviceOf?.(targetThreadId) || '') : '';
    // The PC a new session goes to when the owner chose none: for a provider only some PCs run (Codex), a connected
    // PC that runs it, named by its id: the linked one when it does (models.js stateStartDeviceFor).
    const newSessionStartDevice = () => {
      const prov = S.sessionProviderOf?.(cmdObj?.provider);
      if (!prov || prov === S.REFUSED_PROVIDER || (S.LIVE_PROVIDERS || []).includes(prov)) return '';
      return String(S.stateStartDeviceFor?.(S.appState, prov, '')?.deviceId || '');
    };
    const { deliveryVersion, ...legacyCommand } = cmdObj || {};
    // Delivery v1 (receipt first) is offered for an ordinary prompt only, and only in the shape the PC accepts.
    // Anything else travels exactly as before.
    const receiptEligible = deliveryVersion === 1 && cmdObj.type === 'send' &&
      !cmdObj.steer && !cmdObj.action && !cmdObj.subAction && !cmdObj.internal && !cmdObj.internalWork &&
      !cmdObj.liveOnly && !cmdObj.autoRole && !cmdObj._fromCloudQueue &&
      /^cmd-[\w.-]{1,120}$/.test(cmdObj.cmdId || '') &&
      (cmdObj.createdAt === undefined || (Number.isSafeInteger(cmdObj.createdAt) && cmdObj.createdAt > 0)) &&
      Boolean(cmdObj.provider) && cmdObj.provider !== 'all' &&
      Boolean((typeof cmdObj.prompt === 'string' && cmdObj.prompt.trim()) ||
        (Array.isArray(cmdObj.attachments) && cmdObj.attachments.length)) &&
      Boolean(cmdObj.newSession || targetThreadId);
    const isLinkedChatCmd = cmdObj?.linkedMode === 'chat';
    let resolvedTargetDevice = isLinkedChatCmd
      ? cmdObj?.newSession
        ? String(cmdObj?.targetDeviceId || '').trim()
        : String(
            cmdObj?.targetDeviceId ||
              matchedRow?.deviceId ||
              startedHereDev ||
              S.threadsCache?.[targetThreadId]?.deviceId ||
              lastRowDeviceIdById.get(targetThreadId) ||
              ''
          ).trim()
      : cmdObj?.targetDeviceId !== undefined
        ? String(cmdObj.targetDeviceId || '').trim()
        : matchedRow?.deviceId
          ? String(matchedRow.deviceId).trim()
          : startedHereDev
            ? startedHereDev
            : cmdObj?.newSession
              ? composerPrefDev || activeFilterDev || newSessionStartDevice()
              : activeFilterDev;
    if (isLinkedChatCmd && !resolvedTargetDevice) {
      return {
        id: cmdObj?.cmdId || cmdObj?.id || `cmd-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
        ok: false,
        noRetry: true,
        blocked: 'linked_chat',
        error: 'Connect to the computer that owns this conversation before sending in Linked chat.'
      };
    }
    // The one PC a v1 send is offered to. Pinned here, before files are staged, so a tab switch or a fleet
    // update cannot retarget it. With no concrete PC the send is not offered as v1 at all.
    let deliveryDevice = '';
    if (receiptEligible) {
      const chosen = concreteDeliveryDevice(cmdObj.targetDeviceId);
      if (isLinkedChatCmd) {
        deliveryDevice = concreteDeliveryDevice(resolvedTargetDevice);
      } else if (cmdObj.newSession) {
        // The owner's choice first, then the linked PC or the one on screen. The automatic pick applies to
        // the direct offer only: a queued copy keeps its original target, so any PC may still claim it.
        deliveryDevice = chosen || concreteDeliveryDevice(composerPrefDev) ||
          concreteDeliveryDevice(activeFilterDev) || concreteDeliveryDevice(newSessionStartDevice()) ||
          activeDeliveryDevice();
      } else {
        // A reply goes to the PC that holds the session, by every record this page has of it.
        deliveryDevice = chosen || concreteDeliveryDevice(matchedRow?.deviceId) ||
          concreteDeliveryDevice(startedHereDev) || concreteDeliveryDevice(S.threadsCache?.[targetThreadId]?.deviceId) ||
          concreteDeliveryDevice(lastRowDeviceIdById.get(targetThreadId)) || concreteDeliveryDevice(activeFilterDev);
        if (deliveryDevice) resolvedTargetDevice = deliveryDevice;
      }
    }
    const wantsReceipt = Boolean(deliveryDevice);
    const resolvedWorkspace =
      cmdObj?.workspace !== undefined
        ? String(cmdObj.workspace || '').trim()
        : String(S.prefs.composerRepoPrefix || '').trim();
    if (resolvedTargetDevice) S.recordFreqUsage('devices', resolvedTargetDevice);
    if (resolvedWorkspace) S.recordFreqUsage('repos', resolvedWorkspace);
    if (targetThreadId) S.recordFreqUsage('threads', targetThreadId);

    const cmd = {
      ...legacyCommand,
      id:
        cmdObj?.type === 'send' && /^cmd-[\w.-]{1,120}$/.test(cmdObj.cmdId || '')
          ? cmdObj.cmdId
          : cmdObj?.id && String(cmdObj.id).startsWith('cmd-')
          ? cmdObj.id
          : `cmd-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
      threadId: targetThreadId,
      targetDeviceId: resolvedTargetDevice || undefined,
      workspace: resolvedWorkspace || undefined,
      // Explicit for older hosts that can otherwise route a resumed turn through an open editor.
      executionMode: 'direct',
      createdAt: cmdObj?.createdAt || Date.now(),
      status: 'pending'
    };

    // Only the direct wire copy can opt in. Cloud and outbox always retain the v0 command.
    const directCmd = wantsReceipt ? { ...cmd, deliveryVersion: 1, targetDeviceId: deliveryDevice } : cmd;
    if (S.isHeadlessBrowser) {
      if (cmd.type === 'send') {
        try { S.sendTimings?.noteWrite?.(cmd.id, 'local', 0); } catch {}
      }
      try {
        window.__theoLastQuarantinedCmd = directCmd;
      } catch {}
      if (window.__THEO_TEST_QUARANTINE_RES && typeof window.__THEO_TEST_QUARANTINE_RES === 'object') {
        return { ...window.__THEO_TEST_QUARANTINE_RES, id: cmd.id };
      }
      // A function stands for a reply that takes time, so a check can act while the command is in flight.
      if (typeof window.__THEO_TEST_QUARANTINE_RES === 'function') {
        const slowRes = await window.__THEO_TEST_QUARANTINE_RES(directCmd);
        return { ...(slowRes && typeof slowRes === 'object' ? slowRes : { ok: true, mode: 'quarantined' }), id: cmd.id };
      }
      return { ok: true, mode: 'quarantined', id: cmd.id };
    }

    const wireDevice = deliveryDevice || resolvedTargetDevice;
    const targetsAnotherHost = Boolean(
      wireDevice &&
        (isLinkedChatCmd ? !localWsDevice?.id || wireDevice !== localWsDevice.id : localWsDevice?.id && wireDevice !== localWsDevice.id)
    );
    // The linked PC takes a v1 offer only when it is known to be the pinned PC. The relay delivers to the
    // pinned PC by id.
    const linkedIsPinned = wantsReceipt && localWsDevice?.id === deliveryDevice;

    const cancelled = () => cmd.type === 'send' && S.cancelledSendIds?.has(cmd.id);
    const stopped = { id: cmd.id, ok: false, noRetry: true, blocked: 'cancelled', error: 'Send cancelled.' };
    if (cancelled()) return stopped;
    const unconfirmedSend = () => ({
      id: cmd.id, ok: false, noRetry: true, blocked: 'delivery_unknown',
      ...(wantsReceipt ? { deviceId: deliveryDevice } : {}),
      error: 'Delivery unconfirmed. Check the session before resending.'
    });
    const unwrapTerminalHostFailure = (raw, modeName) => {
      const payload = raw?.result && typeof raw.result === 'object' ? raw.result : raw;
      const isFail = Boolean(payload?.ok === false || raw?.ok === false ||
        (cmd.type === 'send' && (raw?.started === false || payload?.started === false)));
      if (!isFail) return null;
      const errStr = String(payload?.error || raw?.error || '').trim();
      if (cmd.type === 'send' && /Peer device RPC timed out/i.test(errStr)) return unconfirmedSend();
      const isTransientRelayMiss =
        Boolean(payload?.deferCommand || payload?.wrongDevice || raw?.deferCommand || raw?.wrongDevice) ||
        /Peer device RPC timed out|Target device .* is offline|not reachable over a live link/i.test(errStr);
      if (!isTransientRelayMiss) {
        const effectiveOut =
          raw?.ok === false && payload?.ok !== false
            ? raw
            : {
                ...payload,
                ...(payload?.error ? {} : raw?.error ? { error: raw.error } : {}),
                ...(payload?.noRetry !== undefined ? {} : raw?.noRetry !== undefined ? { noRetry: raw.noRetry } : {})
              };
        return {
          ok: false,
          mode: modeName,
          id: cmd.id,
          error: errStr || 'Command rejected by host',
          out: effectiveOut,
          ...(effectiveOut?.noRetry ? { noRetry: true } : {}),
          ...(effectiveOut?.blocked ? { blocked: effectiveOut.blocked } : {}),
          ...(effectiveOut?.busy ? { busy: true, reason: effectiveOut.reason } : {})
        };
      }
      return null;
    };

    // One reading of a direct reply for all three direct paths. `offered` says this request carried the v1 offer.
    // A null answer means "this path did not deliver": only then may the next path be tried.
    const directResponse = async (raw, mode, offered) => {
      const routeTag = mode === 'edge_ws' ? 'relay' : mode === 'local_ws' ? 'local' : 'http';
      const payload = raw?.result && typeof raw.result === 'object' ? raw.result : raw;
      if (cmd.type === 'send' && payload && typeof payload === 'object' && payload.deliveryVersion !== undefined) {
        // A receipt: the PC has the prompt. From here the same PC is asked for the outcome; nothing is sent again.
        if (!offered) return unconfirmedSend();
        const last = await waitForDelivery(cmd.id, deliveryDevice, raw);
        if (!last || last.state === 'uncertain') {
          try { S.sendTimings?.noteOutcome?.(cmd.id, 'uncertain'); } catch {}
          return unconfirmedSend();
        }
        if (last.state === 'cancelled') {
          try { S.responseReporter?.outcome(cmd.id,'cancelled'); } catch {}
          try { S.sendTimings?.noteOutcome?.(cmd.id, 'cancelled'); } catch {}
          return { ...stopped, deviceId: deliveryDevice };
        }
        const out = last.outcome;
        if (!out || typeof out !== 'object') {
          try { S.sendTimings?.noteOutcome?.(cmd.id, 'uncertain'); } catch {}
          return unconfirmedSend();
        }
        if (last.state === 'done') {
          if (out.ok === true && out.started !== false) {
            try { S.sendTimings?.noteStarted?.(cmd.id, routeTag); } catch {}
            return { ok: true, mode, id: cmd.id, out };
          }
          const doneFail =
            out.ok === false && (out.blocked === 'linked_chat' || out.blocked === 'plan_verification')
              ? unwrapTerminalHostFailure(out, mode)
              : null;
          if (doneFail) {
            try { S.responseReporter?.outcome(cmd.id, 'failed'); } catch {}
            try { S.sendTimings?.noteOutcome?.(cmd.id, 'failed'); } catch {}
            return doneFail;
          }
          try { S.sendTimings?.noteOutcome?.(cmd.id, 'uncertain'); } catch {}
          return unconfirmedSend();
        }
        const termFail = unwrapTerminalHostFailure(out, mode);
        try { if (termFail) S.responseReporter?.outcome(cmd.id,'failed'); } catch {}
        try { S.sendTimings?.noteOutcome?.(cmd.id, termFail ? 'failed' : 'uncertain'); } catch {}
        return termFail || unconfirmedSend();
      }
      // An older Hub ignores the offer and answers the original request with the final outcome.
      const failure = unwrapTerminalHostFailure(raw, mode);
      if (failure) {
        if (cmd.type === 'send') {
          try { S.sendTimings?.noteOutcome?.(cmd.id, failure.blocked === 'delivery_unknown' ? 'uncertain' : 'failed'); } catch {}
        }
        return failure;
      }
      const delivered = Boolean(raw && raw.ok !== false && payload?.ok !== false);
      if (offered && delivered && (
        (raw.ok !== true && payload.ok !== true) ||
        (payload.deviceId && payload.deviceId !== deliveryDevice) ||
        (payload.cmdId && payload.cmdId !== cmd.id))) return unconfirmedSend();
      // An empty reply to a v1 offer says nothing either way, so it is never sent again on another path.
      if (offered && !raw) return unconfirmedSend();
      if (delivered && cmd.type === 'send') {
        try { S.sendTimings?.noteStarted?.(cmd.id, routeTag); } catch {}
      }
      return delivered ? { ok: true, mode, id: cmd.id, out: raw.result || raw } : null;
    };

    const subActionName = String(cmdObj?.subAction || cmd.subAction || '').trim();
    // The release line's Ship next and Check now (v155.28.0) run the PC's release tools against the release room before
    // answering: a 10 s wait read a slow but done change as "could not reach a PC". A sign-in code is answered once
    // the PC has it checked (Antigravity's waits on Google, up to 25 s on the PC). A Cut off Resume may wait on THEO's own
    // resume pass (its lock, up to 10 s) and then a window send (up to 8 s) before the PC answers.
    const wsTimeoutMs = cmd.type === 'send' ? 45000 :
      subActionName === 'editUserMessage' ||
      subActionName === 'releaseShipNext' ||
      subActionName === 'releaseEntryTicket' ||
      subActionName === 'accountSignInCode' ||
      subActionName === 'cutOffResume' ||
      subActionName === 'cutOffResolve'
        ? 30000
        : subActionName === 'accountRefresh'
          ? 20000
          : 10000;
    let wsTimedOut = false;
    // 1-2. Direct socket first (<5ms local), then the relay (to any online PC). Files are staged and the command
    // sent on the same socket.
    // (A sign-in code whose local link went quiet goes out again on the relay: the local socket may be dead while it
    // still reads open, and the PC refuses a second code while it checks one, so a resend is never taken twice.)
    for (const isEdge of [false, true]) {
      if (isEdge ? !edgeWsAuthed : !localWsAuthed || targetsAnotherHost) continue;
      const ws = isEdge ? edgeWs : localWs;
      if (ws?.readyState !== 1) continue;
      const offered = wantsReceipt && (isEdge || linkedIsPinned);
      const wire = offered ? directCmd : cmd;
      const wireTarget = offered ? deliveryDevice : resolvedTargetDevice;
      const releaseOffer = offered && trackDeliveryOffer(cmd.id, deliveryDevice);
      try {
        const attachments = Array.isArray(cmd.attachments) && cmd.attachments.length
          ? await uploadLargeAttachmentsOverWs(ws, isEdge, wireTarget, cmd.attachments)
          : cmd.attachments;
        if (Array.isArray(attachments) && attachments.some(a => a?.chunkUploadFailed)) {
          return {
            ok: false,
            blocked: 'attachment_chunk_failed',
            error: `Large attachment chunk upload failed over ${isEdge ? 'Edge' : 'Direct'} WS.`
          };
        }
        if (cancelled()) return stopped;
        const response = await sendWsRpc(ws, {
          type: isEdge ? 'rpc_cmd' : 'rpc',
          targetDeviceId: wireTarget || '',
          cmd: { ...wire, attachments, cmdId: cmd.id,
            id: cmd.newSession ? '' : targetThreadId, threadId: cmd.newSession ? '' : targetThreadId }
        }, wsTimeoutMs);
        const result = await directResponse(response, isEdge ? 'edge_ws' : 'local_ws', offered);
        if (result) return result;
        if (titleAction) return titleUnconfirmed();
      } catch (wsErr) {
        if (titleAction && wsErr?.message !== 'ws_not_open') return titleUnconfirmed();
        if (cmd.type === 'send' && wsErr?.message !== 'ws_not_open') return unconfirmedSend();
        if (/timeout/i.test(String(wsErr?.message || wsErr))) wsTimedOut = true;
      } finally {
        if (releaseOffer) releaseOffer();
      }
    }

    // 3. Direct Local HTTP Bridge (not for a live-only or pinned linked-chat command meant for another PC: the bridge
    // PC would have to pass it on, and it must never execute on an unintended host)
    if (connMode === 'local' && localBridgeBase && !((cmdObj?.liveOnly || isLinkedChatCmd) && targetsAnotherHost)) {
      if (cancelled()) return stopped;
      // The bridge PC takes the v1 offer only for itself. A prompt it must pass on keeps the original request.
      const offered = linkedIsPinned;
      const releaseOffer = offered && trackDeliveryOffer(cmd.id, deliveryDevice);
      try {
        const endpoint =
          cmd.type === 'send'
            ? '/api/send'
            : cmd.type === 'approve' || cmd.type === 'answerQuestion'
              ? '/api/approve'
              : cmd.type === 'queueFollowUp'
                ? '/api/queue-followup'
                : cmd.type === 'cancelQueuedFollowUp'
                  ? '/api/cancel-queued-followup'
                  : '/api/session-action';
        if (cmd.type === 'send') {
          try { S.sendTimings?.noteWrite?.(cmd.id, 'http', localWsReconnectAttempts); } catch {}
        }
        const res = await authFetchLocal(`${localBridgeBase}${endpoint}`, {
          method: 'POST',
          ...(cmd.type === 'send' && typeof globalThis.AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(wsTimeoutMs) } : {}),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(offered ? directCmd : cmd),
            cmdId: cmd.id,
            id: cmd.newSession ? '' : targetThreadId,
            threadId: cmd.newSession ? '' : targetThreadId
          })
        });
        if (cmd.type === 'send' && !res.ok && (res.status >= 500 || res.status === 408)) return unconfirmedSend();
        if (res.ok || cmd.type === 'send') {
          const out = await res.json();
          // A refused request (4xx) was not taken: only a stated failure is final, anything else moves on.
          const result = res.ok ? await directResponse(out, 'local', offered) : unwrapTerminalHostFailure(out, 'local');
          if (result?.ok) setTimeout(() => syncData(), 500);
          if (result) return result;
        }
      } catch {
        if (cmd.type === 'send') return unconfirmedSend();
      } finally {
        if (releaseOffer) releaseOffer();
      }
    }

    // A command marked `liveOnly` (an account sign-in step, which may carry a one-time code) reaches a PC over
    // a live link or not at all: it is never written to the cloud queue or kept in this device's outbox.
    if (cmdObj?.liveOnly) {
      if (wsTimedOut) {
        return {
          ok: false,
          mode: 'ws_timeout',
          timedOut: true,
          id: cmd.id,
          error: 'Live edit timed out waiting for confirmation from the PC; syncing latest state.'
        };
      }
      return { ok: false, mode: 'no_live_link', id: cmd.id };
    }

    if (Array.isArray(cmd.attachments) && cmd.attachments.length > 0) {
      const slimmedAtts = compactAttachmentsForCloudFallback(cmd.attachments);
      if (calcAttachmentsPayloadChars(slimmedAtts) > MAX_CLOUD_FALLBACK_CHARS) {
        return {
          ok: false,
          blocked: 'attachment_too_large_for_cloud',
          error: 'Attachment exceeds 250 KB Cloud Store fallback limit; connect live Edge WS for up to 8 MB.'
        };
      }
      cmd.attachments = slimmedAtts;
    }

    // 4. Cloud Relay Command Queue (serialized + fast get_control)
    if (cloudCfg.url && cloudCfg.key) {
      let posting = false;
      const runCloudWrite = async () => {
        if (cancelled()) return false;
        const ctrlGet = new AbortController();
        const tGet = setTimeout(() => ctrlGet.abort(), 12000);
        const curRes = await fetch(cloudCfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({ key: cloudCfg.key, op: 'get_control' }),
          signal: ctrlGet.signal
        }).finally(() => clearTimeout(tGet));
        if (curRes.status === 401) {
          await maybeHandleEdgeHttpAuthError(curRes);
          return null;
        }
        if (!curRes.ok) return false;
        const rawCur = await curRes.json();
        const curStore =
          rawCur?.docs && typeof rawCur.docs === 'object' ? rawCur.docs : rawCur || {};
        const commands = Array.isArray(curStore?.queue?.commands) ? curStore.queue.commands : [];
        if (cmd.type === 'send' && (curStore.queue?.results?.[cmd.id] || commands.some(c => c?.id === cmd.id))) {
          return true;
        }
        const others = commands.filter(c => c?.id && c.id !== cmd.id);
        // Never evict an outstanding prompt to make room for e.g. a transcript request.
        const pendingSend = c => c.status === 'pending' && (c.type === 'send' || c.type === 'sendPrompt');
        const pendingCount = others.filter(pendingSend).length;
        if (pendingCount > 14) return false;
        const keep = new Set(pendingCount === 14 ? [] : others.filter(c => !pendingSend(c)).slice(pendingCount - 14));
        const existingCmds = others.filter(c => pendingSend(c) || keep.has(c));
        existingCmds.push(cmd);

        const nextQueue = {
          ...(curStore.queue || {}),
          commands: existingCmds
        };
        if ((cmd.type === 'requestThread' || cmd.subAction === 'requestThread') && targetThreadId) {
          nextQueue.activeThreadId = targetThreadId;
        }

        if (cancelled()) return false;
        const ctrlPost = new AbortController();
        const tPost = setTimeout(() => ctrlPost.abort(), 15000);
        posting = true;
        if (cmd.type === 'send') {
          try { S.sendTimings?.noteWrite?.(cmd.id, 'cloud', Math.max(localWsReconnectAttempts, edgeReconnectAttempts)); } catch {}
        }
        const postRes = await fetch(cloudCfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: JSON.stringify({
            key: cloudCfg.key,
            op: 'patch',
            ackOnly: true,
            patch: {
              queue: nextQueue
            }
          }),
          signal: ctrlPost.signal
        }).finally(() => clearTimeout(tPost));
        if (postRes.status === 401) {
          await maybeHandleEdgeHttpAuthError(postRes);
          return false;
        }
        if (cmd.type === 'send' && !postRes.ok) throw new Error('Queue write unconfirmed');
        return Boolean(postRes.ok);
      };

      try {
        const p = cloudCmdChain.then(runCloudWrite, runCloudWrite);
        cloudCmdChain = p.catch(() => false);
        const ok = await p;
        if (ok) {
          return { ok: true, mode: 'cloud', id: cmd.id, createdAt: cmd.createdAt };
        }
      } catch {
        if (posting && cmd.type === 'send') return unconfirmedSend();
      }
    }

    // 5. Offline Outbox Queue
    if (cancelled()) return stopped;
    if (cmd.type === 'send') {
      try { S.sendTimings?.noteWrite?.(cmd.id, 'queued', Math.max(localWsReconnectAttempts, edgeReconnectAttempts)); } catch {}
    }
    S.outbox = S.outbox.filter((c) => c && c.id !== cmd.id);
    S.outbox.push(cmd);
    S.saveJson(S.STORAGE_KEYS.OUTBOX, S.outbox);
    renderOutboxBadge();
    return { ok: true, mode: 'queued', id: cmd.id };
  }

  async function flushOutbox() {
    if (!S.outbox.length || connMode === 'offline' || flushingOutbox) return;
    flushingOutbox = true;
    try {
      await flushPendingCommands();
    } finally {
      flushingOutbox = false;
      renderOutboxBadge();
    }
  }

  let flushingOutbox = false;
  async function flushPendingCommands() {
    const pending = [...S.outbox];
    for (const item of pending) {
      if (!S.outbox.includes(item)) continue;
      // Keep later commands durable while a slow command waits. A send has a separate
      // recovery record, so a crash in flight resumes the receipt check only.
      S.outbox = S.outbox.filter(c => c !== item);
      S.saveJson(S.STORAGE_KEYS.OUTBOX, S.outbox);
      // Never replay a retired fleet permission write from an older build.
      if (item?.type === 'setClaudePermissionMode') continue;
      if (item && item.type === 'setQuietHost' && item.targetDeviceId) {
        const itemTs = Number(item.createdAt || 0);
        const curQTs = Number(
          getEffectiveQuietHostInfo(fleetDevicesMap.get(item.targetDeviceId) || { id: item.targetDeviceId }).quietUpdatedAt || 0
        );
        if (itemTs > 0 && itemTs < curQTs) {
          continue;
        }
        // An on whose 2 h ran out while it sat in the outbox is dropped: storing it would show an old host Quiet ON.
        const itemEnd = Number(item.expiresAt || 0) || (itemTs > 0 ? itemTs + QUIET_HOST_DURATION_MS : 0);
        if (item.enabled && itemEnd > 0 && itemEnd <= Date.now()) {
          continue;
        }
        await S.setQuietHostRemote?.(item.targetDeviceId, item.enabled, {
          fromOutbox: true,
          silent: true,
          createdAt: itemTs,
          expiresAt: Number(item.expiresAt || 0)
        });
        continue;
      }
      // An offline rename can reconnect over a live socket without ever touching
      // the cloud queue. Let the Hub compare its original time with a later
      // rename or Resume while keeping fresh live edits independent of clock skew.
      const replay = item?.type === 'sessionAction' && (item.subAction || item.action) === 'rename'
        ? { ...item, _fromTitleOutbox: true }
        : item;
      const flushRes = await dispatchRemoteCommand(replay).catch(() => ({
        ok: false, blocked: 'delivery_unknown', error: 'Delivery unconfirmed. Check the session.'
      }));
      if (item?.type === 'send') S.noteSendFlushed?.(item, flushRes);
      // A new session sent offline from a grouping button: how it went out now (same command id), and the session id
      // when the answer names one (v155.19.0).
      if (item && item.type === 'send' && item.newSession && item.draftThreadId) {
        S.noteGroupingSendFlushed?.(item.draftThreadId, flushRes, item.provider);
        if (flushRes?.mode === 'cloud' && !S.threadsCache[item.draftThreadId]?.cloudSend)
          S.watchCloudDraft?.(item.draftThreadId, flushRes.id);
      }
    }
    renderOutboxBadge();
  }

  function syncPhoneDelivery() {
    const bar = S.$('phone-delivery');
    if (!bar) return;
    const offline = navigator.onLine === false || (S.isSurfaceOffline?.() && hasAnyPairingCredentials());
    const queued = S.outbox?.length || 0;
    bar.hidden = !offline && !queued;
    const text = [offline && 'Offline', queued && (queued + ' queued on this device'), offline ? 'Retry' : 'Sync now']
      .filter(Boolean).join(' · ');
    if (bar.textContent !== text) bar.textContent = text;
  }

  function renderOutboxBadge() {
    syncPhoneDelivery();
    const ind = S.$('outbox-indicator');
    if (!ind) return;
    if (S.outbox.length > 0) {
      ind.hidden = false;
      ind.textContent = `${S.outbox.length} queued`;
    } else {
      ind.hidden = true;
    }
  }

  function updateConnectionBanner(overrideState = '') {
    syncPhoneDelivery();
    const railBtn = S.$('rail-conn-btn');
    const dotRail = S.$('rail-conn-dot');
    const titleRail = S.$('rail-conn-title');
    const subRail = S.$('rail-conn-sub');
    const pillMob = S.$('mobile-conn-pill');
    const dotMob = S.$('mobile-conn-dot');
    const textMob = S.$('mobile-conn-text');
    const pillChat = S.$('chat-conn-pill');
    const dotChat = S.$('chat-conn-dot');
    const textChat = S.$('chat-conn-text');

    if (overrideState === 'syncing') {
      if (titleRail) titleRail.textContent = 'Syncing Bridge…';
      return;
    }

    const rowCount = (S.appState?.rows || []).length;
    const snapAge = S.appState?.generatedAt ? S.timeAgo(S.appState.generatedAt) : '';
    const fleetList = getUnifiedFleetDevices();
    const onlineHosts = fleetList.filter((d) => d.online).length;
    const hostLabel =
      localWsDevice?.name ||
      S.appState?.device?.name ||
      S.appState?.connection?.hostname ||
      'Local Host';

    if (connMode === 'local') {
      const wsBadge = localWsAuthed
        ? `WS${localWsRttMs > 0 ? ` ${localWsRttMs}ms` : ''}`
        : 'Live SSE';
      const isHeadlessDaemon = Boolean(S.appState?.connection?.standaloneMode);
      if (railBtn) railBtn.hidden = true;
      if (dotRail) dotRail.className = 'conn-dot live';
      if (titleRail) titleRail.textContent = `${hostLabel} · ${wsBadge}`;
      if (subRail) {
        subRail.textContent = `${fleetList.length > 1 ? `${fleetList.length} hosts · ` : ''}${rowCount} sess · ${isHeadlessDaemon ? 'Headless 24/7' : '24/7 Daemon'}`;
      }
      if (pillMob) pillMob.hidden = true;
      if (dotMob) dotMob.className = 'conn-dot live';
      if (textMob) textMob.textContent = localWsAuthed ? 'Direct WS' : 'Direct SSE';
      if (pillChat) pillChat.hidden = true;
      if (dotChat) dotChat.className = 'conn-dot live';
      if (textChat) textChat.textContent = localWsAuthed ? 'Direct WS' : 'Direct SSE';
    } else if (connMode === 'edge' || edgeWsAuthed) {
      const rttTxt = edgeWsRttMs > 0 ? ` · ${edgeWsRttMs}ms` : '';
      if (railBtn) railBtn.hidden = true;
      if (dotRail) dotRail.className = 'conn-dot live';
      if (titleRail) titleRail.textContent = `Edge WS · ${Math.max(1, onlineHosts)} Host${onlineHosts === 1 ? '' : 's'} Live`;
      if (subRail) subRail.textContent = `Cloudflare DO${rttTxt} · ${rowCount} sess · 24/7 Daemon`;
      if (pillMob) pillMob.hidden = true;
      if (dotMob) dotMob.className = 'conn-dot live';
      if (textMob) textMob.textContent = `Edge WS${rttTxt}`;
      if (pillChat) pillChat.hidden = true;
      if (dotChat) dotChat.className = 'conn-dot live';
      if (textChat) textChat.textContent = `Edge WS${rttTxt}`;
    } else if (connMode === 'cloud') {
      if (railBtn) railBtn.hidden = true;
      if (dotRail) dotRail.className = 'conn-dot cloud';
      if (titleRail) {
        titleRail.textContent =
          fleetList.length > 1 ? `Cloud Fleet · ${fleetList.length} Hosts` : 'Cloud Relay · Connected';
      }
      if (subRail) subRail.textContent = `Sync ${snapAge || 'live'} · ${rowCount} sess · 24/7 Daemon`;
      if (pillMob) pillMob.hidden = true;
      if (dotMob) dotMob.className = 'conn-dot cloud';
      if (textMob) textMob.textContent = snapAge ? `Live · ${snapAge.replace(' ago', '')}` : 'Cloud Live';
      if (pillChat) pillChat.hidden = true;
      if (dotChat) dotChat.className = 'conn-dot cloud';
      if (textChat) textChat.textContent = snapAge ? `Live · ${snapAge.replace(' ago', '')}` : 'Cloud Live';
    } else {
      const paired = hasAnyPairingCredentials();
      const hideWhileProbing = Boolean(paired && connMode === 'probing' && navigator.onLine !== false);
      if (railBtn) railBtn.hidden = hideWhileProbing;
      if (dotRail) dotRail.className = 'conn-dot';
      if (titleRail) titleRail.textContent = paired ? 'Offline Snapshot' : 'Pair This Device';
      if (subRail) {
        subRail.textContent = !paired
          ? 'Enter 6-digit code or pair link'
          : snapAge
            ? `Cached ${snapAge} · 24/7 Daemon`
            : 'Waiting · 24/7 Daemon';
      }
      if (pillMob) pillMob.hidden = hideWhileProbing;
      if (dotMob) dotMob.className = 'conn-dot';
      if (textMob) {
        textMob.textContent = !paired
          ? 'Pair Device'
          : S.outbox.length > 0
            ? `Offline · ${S.outbox.length}`
            : 'Offline';
      }
      if (pillChat) pillChat.hidden = hideWhileProbing;
      if (dotChat) dotChat.className = 'conn-dot';
      if (textChat) {
        textChat.textContent = !paired
          ? 'Pair Device'
          : S.outbox.length > 0
            ? `Offline · ${S.outbox.length}`
            : 'Offline';
      }
    }

    const pushDot = S.$('mobile-push-dot');
    const pushBtn = S.$('mobile-push-btn');
    const railPushDot = S.$('rail-push-dot');
    const railPushBtn = S.$('rail-push-btn');
    const nf = Object.assign({ ...S.DEFAULT_NOTIF }, S.prefs.notif || {});
    const pushActive = Boolean(nf.enabled && S.pushSub && S.notifPerm() === 'granted');
    if (pushDot) {
      pushDot.className = `conn-dot ${pushActive ? 'live' : ''}`;
    }
    if (railPushDot) {
      railPushDot.className = `conn-dot ${pushActive ? 'live' : ''}`;
    }
    const bellTitle = pushActive
      ? 'Notifications & Home Screen Badge (Web Push Active)'
      : 'Notifications & Home Screen Badge (Tap to enable Web Push)';
    if (pushBtn) {
      pushBtn.classList.toggle('is-push-active', pushActive);
      pushBtn.style.borderColor = '';
      pushBtn.style.color = '';
      pushBtn.setAttribute('aria-label', bellTitle);
    }
    if (railPushBtn) {
      railPushBtn.classList.toggle('is-push-active', pushActive);
      railPushBtn.style.borderColor = '';
      railPushBtn.style.color = '';
      railPushBtn.setAttribute('aria-label', bellTitle);
    }

    const connModal = S.$('conn-modal');
    if (connModal && !connModal.hidden) {
      renderConnModal();
    }
    S.syncAuthFirstGateUi?.();
    const notifModal = S.$('notif-modal');
    if (notifModal && !notifModal.hidden) {
      S.renderNotifModal();
    }
  }

  function openConnModal() {
    const modal = S.$('conn-modal');
    if (!modal) return;
    renderConnModal();
    const wasHidden = modal.hidden;
    modal.hidden = false;
    if (wasHidden) S.pushUiHistoryState('conn-modal');
  }

  function closeConnModal() {
    const modal = S.$('conn-modal');
    if (modal) modal.hidden = true;
  }

  function getEdgeHttpBaseUrl() {
    const raw = String(S.prefs.edgeRelayUrl || discoveredEdgeUrl || DEFAULT_EDGE_RELAY_URL).trim();
    if (!raw) return '';
    return raw
      .replace(/^wss:\/\//i, 'https://')
      .replace(/^ws:\/\//i, 'http://')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .replace(/\/ws$/i, '')
      .replace(/\/+$/, '');
  }

  function encodePairTokenString(payload) {
    try {
      return btoa(JSON.stringify({
        v: 1, u: payload.cloudUrl || '', k: payload.cloudKey || '',
        e: payload.edgeAccessKey || '', r: payload.edgeRelayUrl || '',
        p: Number(payload.port || 4318) || 4318
      })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch { return ''; }
  }

  function isDevicePaired() {
    const isLoopback = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
    if (isLoopback && S.isHeadlessBrowser && !window.__THEO_TEST_ENFORCE_AUTH_GATE) return true;
    return Boolean(hasAnyPairingCredentials());
  }

  let theoAuthGateBindingsReady = false;

  function formatSixDigitAuthDisplay(raw) {
    const d = String(raw || '').replace(/\D+/g, '').slice(0, 6);
    return d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
  }

  function applyTheoGateTouchMode(gate) {
    const inp = gate?.querySelector?.('[data-pair-code-input]');
    if (!inp) return;
    const isAutomation = Boolean(navigator.webdriver || S.isHeadlessBrowser);
    const isTouch = !isAutomation && (
      window.matchMedia?.('(pointer: coarse)')?.matches ||
      (Number(navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 1024)
    );
    if (isTouch) {
      inp.inputMode = 'none';
      inp.setAttribute('inputmode', 'none');
      inp.readOnly = true;
    } else {
      inp.inputMode = 'numeric';
      inp.setAttribute('inputmode', 'numeric');
      inp.readOnly = false;
    }
  }

  function syncTheoAuthViewport() {
    const root = document.documentElement;
    const gate = S.$('auth-first-gate');
    const gateOpen = Boolean(gate && !gate.hidden && root.classList.contains('auth-unpaired-boot'));
    const vv = window.visualViewport;
    if (!gateOpen || !vv) {
      root.classList.remove('auth-kb-open');
      root.style.removeProperty('--auth-vv-h');
      root.style.removeProperty('--auth-vv-top');
      return;
    }
    const kbOpen = (window.innerHeight - vv.height) > 100;
    root.classList.toggle('auth-kb-open', kbOpen);
    if (kbOpen) {
      root.style.setProperty('--auth-vv-h', `${Math.max(240, Math.round(vv.height))}px`);
      root.style.setProperty('--auth-vv-top', `${Math.max(0, Math.round(vv.offsetTop || 0))}px`);
    } else {
      root.style.removeProperty('--auth-vv-h');
      root.style.removeProperty('--auth-vv-top');
    }
  }

  function ensureTheoAuthGateBindings() {
    if (theoAuthGateBindingsReady) return;
    theoAuthGateBindingsReady = true;
    const updateCodeDigits = (mutateFn) => {
      const gate = S.$('auth-first-gate');
      const inp = gate?.querySelector?.('[data-pair-code-input]');
      if (!inp) return;
      const prev = String(inp.value || '').replace(/\D+/g, '').slice(0, 6);
      const next = mutateFn(prev);
      inp.value = formatSixDigitAuthDisplay(next);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    };
    document.addEventListener('pointerdown', (ev) => {
      if (ev.target?.closest?.('#theoGateNumpad button')) {
        ev.preventDefault();
      }
    });
    document.addEventListener('click', (ev) => {
      const gate = ev.target?.closest?.('#auth-first-gate');
      if (!gate) return;
      const digitBtn = ev.target.closest?.('#theoGateNumpad [data-numpad-digit]');
      if (digitBtn) {
        const d = String(digitBtn.getAttribute('data-numpad-digit') || '').replace(/\D+/g, '');
        if (d) updateCodeDigits((cur) => (cur.length >= 6 ? cur : `${cur}${d}`).slice(0, 6));
        return;
      }
      if (ev.target.closest?.('#theoGateNumpad [data-numpad-back]')) {
        updateCodeDigits((cur) => cur.slice(0, -1));
      }
    });
    document.addEventListener('keydown', (ev) => {
      const gate = S.$('auth-first-gate');
      if (!gate || gate.hidden) return;
      const inp = gate.querySelector('[data-pair-code-input]');
      if (!inp || !inp.readOnly) return;
      const ae = document.activeElement;
      if (ae && ae !== inp && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
      if (/^\d$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        updateCodeDigits((cur) => (cur.length >= 6 ? cur : `${cur}${ev.key}`).slice(0, 6));
      } else if (ev.key === 'Backspace') {
        ev.preventDefault();
        updateCodeDigits((cur) => cur.slice(0, -1));
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        claimSixDigitPairCode(inp.value || '');
      }
    });
    document.addEventListener('paste', (ev) => {
      const gate = S.$('auth-first-gate');
      if (!gate || gate.hidden) return;
      const inp = gate.querySelector('[data-pair-code-input]');
      const ae = document.activeElement;
      if (ae && ae !== inp && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
      const txt = ev.clipboardData?.getData('text') || '';
      const digits = txt.replace(/\D+/g, '');
      if (digits.length === 6 && /^[\d\s-]+$/.test(txt.trim())) {
        ev.preventDefault();
        updateCodeDigits(() => digits);
      }
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncTheoAuthViewport);
      window.visualViewport.addEventListener('scroll', syncTheoAuthViewport);
    }
    window.addEventListener('resize', syncTheoAuthViewport);
  }

  function syncAuthFirstGateUi() {
    ensureTheoAuthGateBindings();
    const gate = S.$('auth-first-gate');
    const pinOverlay = S.$('pin-overlay');
    const pinLocked = Boolean(pinOverlay && !pinOverlay.hidden);
    const paired = isDevicePaired();
    document.documentElement.classList.toggle('auth-unpaired-boot', !paired);
    if (gate) {
      gate.hidden = paired || pinLocked;
      applyTheoGateTouchMode(gate);
    }
    syncTheoAuthViewport();
    const appShell = S.$('app-shell');
    if (appShell && !pinLocked) {
      appShell.inert = !paired;
    }
  }

  function consumeHashAuthCodeIfPresent(triggerClaim = false) {
    try {
      const hash = String(location.hash || '');
      const m = hash.match(/(?:^#|&)auth_code=(\d{6})(?:&|$)/i);
      if (!m) return '';
      const stripped = hash
        .replace(/^#/, '')
        .split('&')
        .filter((part) => part && !/^auth_code=/i.test(part) && !/^auth_email=/i.test(part))
        .join('&');
      history.replaceState(history.state || null, '', location.pathname + (location.search || '') + (stripped ? '#' + stripped : ''));
      const code = m[1];
      if (triggerClaim && !isDevicePaired()) {
        const inp = S.$('auth-first-gate')?.querySelector('[data-pair-code-input]');
        if (inp) inp.value = code;
        claimSixDigitPairCode(code).catch(() => {});
      }
      return code;
    } catch {
      return '';
    }
  }

  async function finalizeInteractivePairSuccess(parsed) {
    stopPushPairChallenge();
    if (!S.applyPairPayloadToPrefs(parsed)) return false;
    refreshCloudConfig();
    resetTransportsForFreshPairing();
    const targetEdge = S.prefs.edgeRelayUrl || discoveredEdgeUrl || DEFAULT_EDGE_RELAY_URL;
    if (!S.isHeadlessBrowser && targetEdge) {
      connectEdgeWs(targetEdge).catch(() => {});
    }
    if (!S.isHeadlessBrowser) {
      await syncData({ force: true, toast: false });
    }
    closeConnModal();
    updateConnectionBanner();
    S.syncAuthFirstGateUi?.();
    S.renderAll();
    if (S.prefs.activeTab === 'analytics') openGoogleConnection();
    S.showToast('✓ Device paired & connected to THEO Fleet');
    return true;
  }

  async function claimSixDigitPairCode(rawCode) {
    if (pairClaimInFlight) return false;
    const gateErr = S.$('auth-first-gate-error');
    const setGateErr = (msg) => {
      if (!gateErr) return;
      if (msg) {
        gateErr.textContent = msg;
        gateErr.hidden = false;
      } else {
        gateErr.textContent = '';
        gateErr.hidden = true;
      }
    };
    const digits = String(rawCode || '').replace(/\D+/g, '');
    if (digits.length !== 6) {
      const msg = 'Enter the 6-digit Authenticator code';
      setGateErr(msg);
      S.showToast(msg);
      return false;
    }
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) {
      S.showToast('Headless quarantine active');
      return false;
    }
    const httpBase = getEdgeHttpBaseUrl();
    if (!httpBase) {
      S.showToast('Edge Relay URL is not configured');
      return false;
    }
    pairClaimInFlight = true;
    setGateErr('');
    let timer = null;
    try {
      const ctrl = new AbortController();
      timer = setTimeout(() => ctrl.abort(), 10000);
      const res = await fetch(`${httpBase}/pair/totp-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'theo', code: digits, strictTotp: true }),
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.bundle) {
        const msg = data?.error || 'Invalid or expired 6-digit code';
        setGateErr(msg);
        S.showToast(msg);
        return false;
      }
      const parsed = S.decodePairTokenString(data.bundle);
      if (!parsed) {
        const msg = 'Invalid pairing bundle returned by relay';
        setGateErr(msg);
        S.showToast(msg);
        return false;
      }
      setGateErr('');
      return await finalizeInteractivePairSuccess(parsed);
    } catch {
      const msg = 'Could not reach Edge Relay — check internet connection';
      setGateErr(msg);
      S.showToast(msg);
      return false;
    } finally {
      if (timer) clearTimeout(timer);
      pairClaimInFlight = false;
    }
  }

  let activePushPair = null;

  function renderPushPairBoxInCard(card) {
    if (!card) return;
    const box = card.querySelector('[data-pair-push-box]');
    if (!box) return;
    if (!activePushPair) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    const remSec = Math.max(0, Math.ceil((activePushPair.expiresAt - Date.now()) / 1000));
    box.hidden = false;
    box.innerHTML = `
      <div class="quick-pair-push-num tabular-nums">${S.esc(activePushPair.matchNumber)}</div>
      <div class="quick-pair-push-meta">
        <div><strong>Tap ${S.esc(activePushPair.matchNumber)} in Authenticator</strong></div>
        <div class="meta-timestamp">${remSec > 0 ? `Waiting for phone approval · ${remSec}s` : 'Request expired'}</div>
      </div>
      <button type="button" class="btn-ghost-sm" data-pair-push-cancel>Cancel</button>
    `;
  }

  function stopPushPairChallenge() {
    if (activePushPair) {
      if (activePushPair.pollTimer) clearTimeout(activePushPair.pollTimer);
      if (activePushPair.tickTimer) clearInterval(activePushPair.tickTimer);
    }
    activePushPair = null;
    for (const card of document.querySelectorAll('.quick-pair-card')) {
      renderPushPairBoxInCard(card);
    }
  }

  async function startPushPairChallenge(cardEl) {
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) {
      S.showToast('Headless quarantine active');
      return false;
    }
    const httpBase = getEdgeHttpBaseUrl();
    if (!httpBase) {
      S.showToast('Edge Relay URL is not configured');
      return false;
    }
    stopPushPairChallenge();
    const btn = cardEl?.querySelector('[data-pair-push-start]');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch(`${httpBase}/pair/push-start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'theo' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 404 || data?.noPushDevice) {
        for (const b of document.querySelectorAll('[data-pair-push-start]')) b.hidden = true;
        S.showToast(data?.error || 'Enable Push in Authenticator Settings or enter a 6-digit code.');
        return false;
      }
      if (!res.ok || !data?.ok || !data?.challengeId) {
        S.showToast(data?.error || 'Could not start phone approval');
        return false;
      }
      const state = {
        challengeId: String(data.challengeId),
        claimSecret: String(data.claimSecret || ''),
        matchNumber: String(data.matchNumber || ''),
        expiresAt: Number(data.expiresAt || Date.now() + 60000),
        pollTimer: null,
        tickTimer: null
      };
      activePushPair = state;
      const updateAll = () => {
        for (const c of document.querySelectorAll('.quick-pair-card')) renderPushPairBoxInCard(c);
      };
      updateAll();
      state.tickTimer = setInterval(() => {
        if (activePushPair !== state) return;
        updateAll();
        if (Date.now() >= state.expiresAt) {
          stopPushPairChallenge();
          S.showToast('Phone approval timed out');
        }
      }, 1000);
      const pollOnce = async () => {
        if (activePushPair !== state) return;
        try {
          const pRes = await fetch(`${httpBase}/pair/push-poll`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ app: 'theo', challengeId: state.challengeId, claimSecret: state.claimSecret })
          });
          const pJson = await pRes.json().catch(() => ({}));
          if (activePushPair !== state) return;
          if (pJson?.status === 'approved' && pJson?.bundle) {
            stopPushPairChallenge();
            const parsed = S.decodePairTokenString(pJson.bundle);
            if (parsed) await finalizeInteractivePairSuccess(parsed);
            return;
          }
          if (pJson?.status === 'denied' || pJson?.status === 'expired' || pJson?.status === 'claimed') {
            stopPushPairChallenge();
            S.showToast(pJson.status === 'denied' ? 'Approval denied on phone' : 'Phone approval expired');
            return;
          }
        } catch {}
        if (activePushPair === state && Date.now() < state.expiresAt) {
          state.pollTimer = setTimeout(pollOnce, 1500);
        }
      };
      state.pollTimer = setTimeout(pollOnce, 1500);
      return true;
    } catch {
      S.showToast('Could not reach Edge Relay');
      return false;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ---- Pure-JS ISO/IEC 18004 Byte-mode ECC-L QR SVG Encoder (Versions 1..15) + Encrypted Fleet Setup QR ----
  const QR_EC_L_TABLE = [
    null,
    [26, 19, 7, 1, 19, 0, 0],
    [44, 34, 10, 1, 34, 0, 0],
    [70, 55, 15, 1, 55, 0, 0],
    [100, 80, 20, 1, 80, 0, 0],
    [134, 108, 26, 1, 108, 0, 0],
    [172, 136, 18, 2, 68, 0, 0],
    [196, 156, 20, 2, 78, 0, 0],
    [242, 194, 24, 2, 97, 0, 0],
    [292, 232, 30, 2, 116, 0, 0],
    [346, 274, 18, 2, 68, 2, 69],
    [404, 324, 20, 4, 81, 0, 0],
    [466, 370, 24, 2, 92, 2, 93],
    [532, 428, 26, 4, 107, 0, 0],
    [581, 461, 30, 3, 115, 1, 116],
    [655, 523, 22, 5, 87, 1, 88]
  ];
  const QR_ALIGN_TABLE = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58],
    [6, 34, 62],
    [6, 26, 46, 66],
    [6, 26, 48, 70]
  ];
  const QR_GF_EXP = new Uint8Array(512);
  const QR_GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      QR_GF_EXP[i] = x;
      QR_GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) QR_GF_EXP[i] = QR_GF_EXP[i - 255];
  })();

  function qrGfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return QR_GF_EXP[QR_GF_LOG[a] + QR_GF_LOG[b]];
  }

  function qrRsComputeEc(dataBytes, ecLen) {
    let gen = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(gen.length + 1).fill(0);
      const root = QR_GF_EXP[i];
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= qrGfMul(gen[j], root);
      }
      gen = next;
    }
    const rem = new Array(dataBytes.length + ecLen).fill(0);
    for (let i = 0; i < dataBytes.length; i++) rem[i] = dataBytes[i];
    for (let i = 0; i < dataBytes.length; i++) {
      const factor = rem[i];
      if (factor !== 0) {
        for (let j = 1; j < gen.length; j++) {
          rem[i + j] ^= qrGfMul(gen[j], factor);
        }
      }
    }
    return rem.slice(dataBytes.length);
  }

  function qrBchDigit(val) {
    let d = 0;
    while (val !== 0) {
      d++;
      val >>>= 1;
    }
    return d;
  }

  function qrFormatBits(maskIdx) {
    const data = (0b01 << 3) | (maskIdx & 7); // ECC L = 01
    let rem = data << 10;
    const poly = 0x537;
    while (qrBchDigit(rem) >= 11) {
      rem ^= poly << (qrBchDigit(rem) - 11);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function qrVersionBits(ver) {
    let rem = ver << 12;
    const poly = 0x1f25;
    while (qrBchDigit(rem) >= 13) {
      rem ^= poly << (qrBchDigit(rem) - 13);
    }
    return (ver << 12) | rem;
  }

  function encodeQrCodeSvg(text) {
    const payload = new TextEncoder().encode(String(text || ''));
    let ver = 0;
    for (let v = 1; v < QR_EC_L_TABLE.length; v++) {
      const ccBytes = v <= 9 ? 2 : 3;
      if (payload.length + ccBytes <= QR_EC_L_TABLE[v][1]) {
        ver = v;
        break;
      }
    }
    if (!ver) throw new Error('Payload too large for QR SVG encoder.');
    const [, dataCap, ecPerBlock, g1Count, g1Data, g2Count, g2Data] = QR_EC_L_TABLE[ver];

    const bits = [];
    const pushBits = (val, n) => {
      for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(payload.length, ver <= 9 ? 8 : 16);
    for (let i = 0; i < payload.length; i++) pushBits(payload[i], 8);
    const maxBits = dataCap * 8;
    for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (bits.length < maxBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx++;
    }
    const rawData = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
      rawData.push(b);
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let off = 0;
    for (let i = 0; i < g1Count; i++) {
      const blk = rawData.slice(off, off + g1Data);
      off += g1Data;
      dataBlocks.push(blk);
      ecBlocks.push(qrRsComputeEc(blk, ecPerBlock));
    }
    for (let i = 0; i < g2Count; i++) {
      const blk = rawData.slice(off, off + g2Data);
      off += g2Data;
      dataBlocks.push(blk);
      ecBlocks.push(qrRsComputeEc(blk, ecPerBlock));
    }

    const allBits = [];
    const maxBlkLen = Math.max(g1Data, g2Data);
    for (let col = 0; col < maxBlkLen; col++) {
      for (const blk of dataBlocks) {
        if (col < blk.length) {
          for (let b = 7; b >= 0; b--) allBits.push((blk[col] >>> b) & 1);
        }
      }
    }
    for (let col = 0; col < ecPerBlock; col++) {
      for (const ec of ecBlocks) {
        for (let b = 7; b >= 0; b--) allBits.push((ec[col] >>> b) & 1);
      }
    }

    const size = ver * 4 + 17;
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const base = Array.from({ length: size }, () => new Uint8Array(size));
    const setF = (r, c, v) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      base[r][c] = v ? 1 : 0;
      isFunc[r][c] = 1;
    };
    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const dark =
            dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setF(r, c, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      setF(6, i, i % 2 === 0);
      setF(i, 6, i % 2 === 0);
    }
    setF(size - 8, 8, 1);

    const aligns = QR_ALIGN_TABLE[ver] || [];
    for (const cr of aligns) {
      for (const cc of aligns) {
        if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setF(cr + dr, cc + dc, dark);
          }
        }
      }
    }

    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        setF(8, i, 0);
        setF(i, 8, 0);
      }
    }
    for (let i = 0; i < 8; i++) setF(8, size - 1 - i, 0);
    for (let i = 0; i < 7; i++) setF(size - 1 - i, 8, 0);

    if (ver >= 7) {
      const vBits = qrVersionBits(ver);
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >>> i) & 1;
        const a = Math.floor(i / 3);
        const b = (i % 3) + size - 11;
        setF(a, b, bit);
        setF(b, a, bit);
      }
    }

    let bitIdx = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!isFunc[r][c]) {
            base[r][c] = bitIdx < allBits.length ? allBits[bitIdx] : 0;
            bitIdx++;
          }
        }
      }
      upward = !upward;
    }

    const applyMaskAndFormat = (mask) => {
      const g = base.map((row) => new Uint8Array(row));
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (isFunc[r][c]) continue;
          let inv = false;
          if (mask === 0) inv = (r + c) % 2 === 0;
          else if (mask === 1) inv = r % 2 === 0;
          else if (mask === 2) inv = c % 3 === 0;
          else if (mask === 3) inv = (r + c) % 3 === 0;
          else if (mask === 4) inv = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
          else if (mask === 5) inv = ((r * c) % 2 + (r * c) % 3) === 0;
          else if (mask === 6) inv = (((r * c) % 2 + (r * c) % 3) % 2) === 0;
          else inv = (((r + c) % 2 + (r * c) % 3) % 2) === 0;
          if (inv) g[r][c] ^= 1;
        }
      }
      const fBits = qrFormatBits(mask);
      for (let i = 0; i <= 5; i++) g[8][i] = (fBits >>> i) & 1;
      g[8][7] = (fBits >>> 6) & 1;
      g[8][8] = (fBits >>> 7) & 1;
      g[7][8] = (fBits >>> 8) & 1;
      for (let i = 9; i < 15; i++) g[14 - i][8] = (fBits >>> i) & 1;
      for (let i = 0; i < 8; i++) g[8][size - 1 - i] = (fBits >>> i) & 1;
      for (let i = 8; i < 15; i++) g[size - 15 + i][8] = (fBits >>> i) & 1;
      return g;
    };

    const penaltyScore = (g) => {
      let score = 0;
      for (let r = 0; r < size; r++) {
        let runColor = g[r][0];
        let runLen = 1;
        for (let c = 1; c < size; c++) {
          if (g[r][c] === runColor) {
            runLen++;
          } else {
            if (runLen >= 5) score += 3 + (runLen - 5);
            runColor = g[r][c];
            runLen = 1;
          }
        }
        if (runLen >= 5) score += 3 + (runLen - 5);
      }
      for (let c = 0; c < size; c++) {
        let runColor = g[0][c];
        let runLen = 1;
        for (let r = 1; r < size; r++) {
          if (g[r][c] === runColor) {
            runLen++;
          } else {
            if (runLen >= 5) score += 3 + (runLen - 5);
            runColor = g[r][c];
            runLen = 1;
          }
        }
        if (runLen >= 5) score += 3 + (runLen - 5);
      }
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const sum = g[r][c] + g[r + 1][c] + g[r][c + 1] + g[r + 1][c + 1];
          if (sum === 0 || sum === 4) score += 3;
        }
      }
      return score;
    };

    let bestGrid = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = applyMaskAndFormat(m);
      const s = penaltyScore(cand);
      if (s < bestScore) {
        bestScore = s;
        bestGrid = cand;
      }
    }

    const qz = 2;
    const dim = size + qz * 2;
    const paths = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (bestGrid[r][c]) paths.push(`M${c + qz},${r + qz}h1v1h-1z`);
      }
    }
    return `<svg viewBox="0 0 ${dim} ${dim}" role="img" aria-label="Encrypted Authenticator Fleet Setup QR Code"><rect width="100%" height="100%" fill="#FFFFFF"/><path d="${paths.join('')}" fill="#111111"/></svg>`;
  }

  function fleetB32DecodeBytes(b32) {
    const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const clean = String(b32 || '').toUpperCase().replace(/[\s=-]+/g, '');
    let bits = 0;
    let val = 0;
    const out = [];
    for (let i = 0; i < clean.length; i++) {
      const idx = alpha.indexOf(clean[i]);
      if (idx < 0) throw new Error('Invalid Base32 secret from relay.');
      val = (val << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((val >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return new Uint8Array(out);
  }

  function bytesToB64UrlSafe(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function encryptTheoFleetQrUri(entries, passcode) {
    const appCodes = { theo: 1, planner: 2, memory: 3, fitness: 4 };
    const enc = new TextEncoder();
    const parts = [];
    let totalLen = 2;
    const toZero = [];
    try {
      for (const e of entries) {
        const appKey = String(e.id || e.appKey || '').toLowerCase();
        const code = appCodes[appKey];
        if (!code) throw new Error(`Unsupported fleet app "${appKey}"`);
        const secBytes = fleetB32DecodeBytes(e.secret);
        toZero.push(secBytes);
        let e2eeBytes = null;
        if (/^[0-9a-f]{64}$/i.test(String(e.e2eeKeyHex || ''))) {
          e2eeBytes = new Uint8Array(32);
          const hex = String(e.e2eeKeyHex).toLowerCase();
          for (let i = 0; i < 32; i++) e2eeBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
          toZero.push(e2eeBytes);
        }
        parts.push({ code, secBytes, e2eeBytes });
        totalLen += 1 + 1 + secBytes.length + 1 + (e2eeBytes ? 32 : 0);
      }
      const plain = new Uint8Array(totalLen);
      toZero.push(plain);
      let off = 0;
      plain[off++] = 0x01;
      plain[off++] = parts.length;
      for (const p of parts) {
        plain[off++] = p.code;
        plain[off++] = p.secBytes.length;
        plain.set(p.secBytes, off);
        off += p.secBytes.length;
        plain[off++] = p.e2eeBytes ? 1 : 0;
        if (p.e2eeBytes) {
          plain.set(p.e2eeBytes, off);
          off += 32;
        }
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const baseKey = await crypto.subtle.importKey('raw', enc.encode(String(passcode)), 'PBKDF2', false, ['deriveKey']);
      const aesKey = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt']
      );
      const ctBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: enc.encode('bhf-auth-fleet-e1'), tagLength: 128 },
        aesKey,
        plain
      );
      const ctBytes = new Uint8Array(ctBuf);
      const outer = new Uint8Array(1 + 16 + 12 + ctBytes.length);
      outer[0] = 0x01;
      outer.set(salt, 1);
      outer.set(iv, 17);
      outer.set(ctBytes, 29);
      return `bhfauth://enroll?e=${bytesToB64UrlSafe(outer)}`;
    } finally {
      for (const b of toZero) b.fill(0);
    }
  }

  function randomSixDigitPasscode() {
    const limit = 4294000000;
    const arr = new Uint32Array(1);
    while (true) {
      crypto.getRandomValues(arr);
      if (arr[0] < limit) {
        return String(arr[0] % 1000000).padStart(6, '0');
      }
    }
  }

  async function fetchFleetTotpStatus(opts = {}) {
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) {
      fleetTotpStatus = { ...fleetTotpStatus, loaded: true, loading: false };
      return fleetTotpStatus;
    }
    const httpBase = getEdgeHttpBaseUrl();
    refreshCloudConfig();
    const edgeKey = String(cloudCfg.edgeAccessKey || S.prefs.edgeAccessKey || '').trim();
    const authToken = edgeKey ? getEdgeStoreKeyHex(edgeKey) : '';
    if (!httpBase || !authToken) {
      fleetTotpStatus = { loading: false, loaded: true, enrolled: false, allEnrolled: false, fitnessReady: false, apps: {}, error: '' };
      return fleetTotpStatus;
    }
    fleetTotpStatus = { ...fleetTotpStatus, loading: true, error: '' };
    try {
      const res = await fetch(`${httpBase}/pair/totp-status`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && await maybeHandleEdgeHttpAuthError(res, data)) {
        fleetTotpStatus = { ...fleetTotpStatus, loading: false, loaded: true, error: data?.error || 'Session revoked.' };
      } else if (!res.ok || !data?.ok) {
        fleetTotpStatus = { ...fleetTotpStatus, loading: false, loaded: true, error: data?.error || 'Could not read Authenticator status.' };
      } else {
        fleetTotpStatus = {
          loading: false,
          loaded: true,
          enrolled: Boolean(data.enrolled),
          allEnrolled: Boolean(data.allEnrolled),
          fitnessReady: Boolean(data.fitnessReady),
          browserEpoch: Math.max(1, Number(data.browserEpoch || 1) || 1),
          apps: data.apps && typeof data.apps === 'object' ? data.apps : {},
          error: ''
        };
      }
    } catch {
      fleetTotpStatus = { ...fleetTotpStatus, loading: false, loaded: false, error: 'Relay unreachable.' };
    }
    if (!opts.silent && typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') {
      S.renderAnalyticsView();
    }
    return fleetTotpStatus;
  }

  // ---------- Google connection (js/google-connection.js; relay contract: theo-hub docs/google-relay-contract.md) ----------
  const GOOGLE_APP_ORIGIN = 'https://theo.husseinbdeir.workers.dev';
  let googleConnection = null;

  function googleSession() {
    refreshCloudConfig();
    const key = String(cloudCfg.edgeAccessKey || '').trim();
    return {
      kind: !key ? 'none' : key.startsWith('bt1.') ? 'browser' : 'fleet',
      online: navigator.onLine !== false,
      locked: S.isPinLocked()
    };
  }

  // One request, one answer. Nothing here is retried, queued for later or kept.
  async function googleRequest(action, body = {}) {
    const refuse = (status, code) => ({ status, data: { ok: false, contract: 1, code } });
    // A test page asks only when its own check has put a stand-in for these paths in place.
    const standIn = Boolean(window.__THEO_GOOGLE_STAND_IN);
    if (S.isHeadlessBrowser && !standIn) return { status: 0, data: null };
    if (window.location.origin !== GOOGLE_APP_ORIGIN && !standIn) {
      return refuse(403, 'forbidden_origin');
    }
    refreshCloudConfig();
    const token = getEdgeStoreKeyHex(cloudCfg.edgeAccessKey);
    const base = getEdgeHttpBaseUrl();
    if (!token || !base) return refuse(401, 'unauthorized');
    const ctrl = new AbortController();
    // The relay gives Google 15 seconds for each call, and publishing the logo makes several.
    const timer = setTimeout(() => ctrl.abort(), action === 'publish' ? 150000 : 75000);
    try {
      const res = await fetch(`${base}/google/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) await maybeHandleEdgeHttpAuthError(res, data || {});
      return { status: res.status, data };
    } catch {
      return { status: 0, data: null };
    } finally {
      clearTimeout(timer);
    }
  }

  function openGoogleConnection() {
    const root = S.$('settings-google');
    if (!root || !window.TheoGoogleConnection) return;
    googleConnection ??= window.TheoGoogleConnection.mount(root, {
      request: googleRequest,
      session: googleSession,
      copyText: (text) => S.writeClipboardText(text),
      toast: (text) => S.showToast(text),
      now: () => Date.now(),
      logoUrl: 'brand/isabi-google-logo.png'
    });
    googleConnection.refresh();
  }

  async function enrollFleetAuthenticatorQr() {
    if (fleetTotpBusy) return null;
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) {
      S.showToast('Headless quarantine active');
      return null;
    }
    refreshCloudConfig();
    const httpBase = getEdgeHttpBaseUrl();
    const edgeKey = String(cloudCfg.edgeAccessKey || S.prefs.edgeAccessKey || '').trim();
    const authToken = edgeKey ? getEdgeStoreKeyHex(edgeKey) : '';
    if (!httpBase || !edgeKey || !authToken) {
      S.showToast('Pair THEO with your PC first before generating a Fleet Setup QR.');
      return null;
    }
    const theoBundle = typeof S.encodePairTokenString === 'function'
      ? S.encodePairTokenString({
          cloudUrl: S.prefs.cloudUrl || '',
          cloudKey: S.prefs.cloudKey || '',
          edgeAccessKey: edgeKey,
          edgeRelayUrl: S.prefs.edgeRelayUrl || DEFAULT_EDGE_RELAY_URL,
          port: cloudCfg.port || 4318
        })
      : '';
    if (!theoBundle) {
      S.showToast('Could not construct pairing bundle.');
      return null;
    }
    fleetTotpBusy = true;
    if (typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') S.renderAnalyticsView();
    try {
      const targetApps = ['theo', 'planner', 'memory'];
      if (fleetTotpStatus.fitnessReady !== false) targetApps.push('fitness');
      let res = await fetch(`${httpBase}/pair/totp-enroll`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ bundle: theoBundle, apps: targetApps, enrolledBy: 'theo-pwa' })
      });
      let data = await res.json().catch(() => ({}));
      if (res.status === 500 && targetApps.includes('fitness') && /FITNESS_KEY/i.test(String(data?.error || ''))) {
        res = await fetch(`${httpBase}/pair/totp-enroll`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${authToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ bundle: theoBundle, apps: ['theo', 'planner', 'memory'], enrolledBy: 'theo-pwa' })
        });
        data = await res.json().catch(() => ({}));
      }
      if (res.status === 401 && await maybeHandleEdgeHttpAuthError(res, data)) {
        return null;
      }
      if (!res.ok || !data?.ok || !Array.isArray(data.entries)) {
        S.showToast(data?.error || 'Authenticator enrollment failed.');
        return null;
      }
      const privKeyHex = edgeKey.startsWith('bt1.') ? '' : sha256HexSync(`theo-memory-priv-v1:${edgeKey}`);
      const enriched = data.entries.map((entry) =>
        String(entry.id || '').toLowerCase() === 'memory' && privKeyHex
          ? { ...entry, e2eeKeyHex: privKeyHex }
          : entry
      );
      const passcode = randomSixDigitPasscode();
      const passcodeFormatted = `${passcode.slice(0, 3)} ${passcode.slice(3)}`;
      const uri = await encryptTheoFleetQrUri(enriched, passcode);
      const svg = encodeQrCodeSvg(uri);
      clearActiveFleetSetupQr(true);
      const expiresAt = Date.now() + 120000;
      activeFleetSetupQr = {
        uri,
        svg,
        passcode,
        passcodeFormatted,
        createdAt: Date.now(),
        expiresAt,
        apps: data.entries.map((e) => e.id)
      };
      fleetSetupQrTimer = setTimeout(() => {
        clearActiveFleetSetupQr(false);
      }, 120000);
      await fetchFleetTotpStatus({ silent: true });
      if (typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') {
        S.renderAnalyticsView();
      }
      S.showToast('Encrypted Fleet Setup QR ready (auto-hides in 2m)');
      return activeFleetSetupQr;
    } catch {
      S.showToast('Could not enroll Authenticator secrets on Edge Relay.');
      return null;
    } finally {
      fleetTotpBusy = false;
      if (typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') S.renderAnalyticsView();
    }
  }

  async function revokeFleetAuthenticator(targetApp = 'all') {
    if (fleetTotpBusy) return false;
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) return false;
    refreshCloudConfig();
    const httpBase = getEdgeHttpBaseUrl();
    const edgeKey = String(cloudCfg.edgeAccessKey || S.prefs.edgeAccessKey || '').trim();
    const authToken = edgeKey ? getEdgeStoreKeyHex(edgeKey) : '';
    if (!httpBase || !authToken) return false;
    fleetTotpBusy = true;
    try {
      const res = await fetch(`${httpBase}/pair/totp-revoke`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ app: targetApp })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && await maybeHandleEdgeHttpAuthError(res, data)) {
        return false;
      }
      if (!res.ok || !data?.ok) {
        S.showToast(data?.error || 'Could not revoke Authenticator secrets.');
        return false;
      }
      clearActiveFleetSetupQr(true);
      await fetchFleetTotpStatus({ silent: true });
      if (typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') {
        S.renderAnalyticsView();
      }
      S.showToast('Revoked Authenticator secrets across relay');
      return true;
    } catch {
      S.showToast('Could not reach Edge Relay to revoke.');
      return false;
    } finally {
      fleetTotpBusy = false;
    }
  }

  async function revokeFleetTrustedBrowsers() {
    if (fleetTotpBusy) return false;
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) return false;
    refreshCloudConfig();
    const httpBase = getEdgeHttpBaseUrl();
    const edgeKey = String(cloudCfg.edgeAccessKey || S.prefs.edgeAccessKey || '').trim();
    const authToken = edgeKey ? getEdgeStoreKeyHex(edgeKey) : '';
    if (!httpBase || !authToken) {
      S.showToast('Pair THEO first before revoking trusted browsers.');
      return false;
    }
    if (
      typeof confirm === 'function' &&
      !confirm('Sign out all paired browsers across THEO, Planner, Memory Vault, and Fitness? PCs stay connected.')
    ) {
      return false;
    }
    fleetTotpBusy = true;
    try {
      const res = await fetch(`${httpBase}/pair/browser-revoke`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ reason: 'Revoked from THEO Settings' })
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        await maybeHandleEdgeHttpAuthError(res, data);
        return false;
      }
      if (!res.ok || !data?.ok) {
        S.showToast(data?.error || 'Could not revoke trusted browsers.');
        return false;
      }
      const nextEpoch = Math.max(1, Number(data.epoch || 1) || 1);
      fleetTotpStatus = { ...fleetTotpStatus, browserEpoch: nextEpoch };
      if (edgeKey.startsWith('bt1.')) {
        handleBrowserTrustRevoked(`Revoked all trusted browsers (epoch v${nextEpoch}) — re-verify to reconnect.`);
      } else {
        await fetchFleetTotpStatus({ silent: true });
        if (typeof S.renderAnalyticsView === 'function' && S.prefs?.activeTab === 'analytics') {
          S.renderAnalyticsView();
        }
        S.showToast(`Revoked all trusted browsers (epoch v${nextEpoch})`);
      }
      return true;
    } catch {
      S.showToast('Could not reach Edge Relay to revoke browsers.');
      return false;
    } finally {
      fleetTotpBusy = false;
    }
  }

  async function generateSixDigitPairCode(opts = {}) {
    const silentToast = Boolean(opts && opts.silentToast);
    if (pairCodeGenInFlight) return null;
    if (S.isHeadlessBrowser && !window.__THEO_ALLOW_PAIR_MOCK_FETCH) return null;
    pairCodeGenInFlight = true;
    let timer = null;
    try {
      if (localBridgeBase) {
        const res = await authFetchLocal(`${localBridgeBase}/api/pair-code`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok && data?.code) {
          activeGeneratedPairCode = {
            code: data.code,
            formatted: data.formatted || `${data.code.slice(0, 3)}-${data.code.slice(3)}`,
            expiresAt: Number(data.expiresAt || Date.now() + 600000)
          };
          S.renderAnalyticsView();
          renderConnModal();
          if (!silentToast) {
            S.showToast(`🔢 6-Digit Phone Code: ${activeGeneratedPairCode.formatted} (valid 10m)`, null, { keep: false });
          }
          return activeGeneratedPairCode;
        }
      }
      refreshCloudConfig();
      const bearer = await getBridgeAuthTokenHex();
      const bundle = S.encodePairTokenString({
        cloudUrl: cloudCfg.url,
        cloudKey: cloudCfg.key,
        edgeAccessKey: cloudCfg.edgeAccessKey,
        edgeRelayUrl: S.prefs.edgeRelayUrl || discoveredEdgeUrl || DEFAULT_EDGE_RELAY_URL,
        port: cloudCfg.port
      });
      const httpBase = getEdgeHttpBaseUrl();
      if (!bearer || !bundle || !httpBase) {
        S.showToast('Open Settings on your paired PC (http://127.0.0.1:4318) to generate a 6-digit code');
        return null;
      }
      const ctrl = new AbortController();
      timer = setTimeout(() => ctrl.abort(), 10000);
      const res = await fetch(`${httpBase}/pair/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearer}`
        },
        body: JSON.stringify({ bundle, ttlSec: 600 }),
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && await maybeHandleEdgeHttpAuthError(res, data)) {
        return null;
      }
      if (!res.ok || !data?.ok || !data?.code) {
        S.showToast(data?.error || 'Could not generate 6-digit code');
        return null;
      }
      activeGeneratedPairCode = {
        code: data.code,
        formatted: data.formatted || `${data.code.slice(0, 3)}-${data.code.slice(3)}`,
        expiresAt: Number(data.expiresAt || Date.now() + 600000)
      };
      S.renderAnalyticsView();
      renderConnModal();
      if (!silentToast) {
        S.showToast(`🔢 6-Digit Phone Code: ${activeGeneratedPairCode.formatted} (valid 10m)`, null, { keep: false });
      }
      return activeGeneratedPairCode;
    } catch {
      if (!silentToast) {
        S.showToast('Failed to contact Edge Relay to mint 6-digit code');
      }
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      pairCodeGenInFlight = false;
    }
  }

  function buildPcSetupLauncherCmd(sixDigitCode = '') {
    const cleanDigits = String(sixDigitCode || '').replace(/\D+/g, '').slice(0, 6);
    const codeLine =
      cleanDigits.length === 6
        ? `set "THEO_PAIR_CODE=${cleanDigits}"`
        : 'rem Unpaired launcher (enter 6-digit code in the setup window if pairing a new PC)';
    const psOneLiner = [
      "$ErrorActionPreference='Stop'",
      'try {',
      "  $ps1=Join-Path $HOME 'bhfirms\\memory\\Admin\\Setup-THEO-PC.ps1'",
      "  if(Test-Path -LiteralPath $ps1){& $ps1 -Gui}else{[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;$tmp=Join-Path $env:TEMP ('theo-install-'+$PID+'.ps1');Invoke-WebRequest -Uri 'https://theo.husseinbdeir.workers.dev/install.ps1' -OutFile $tmp -UseBasicParsing;try{& $tmp -Gui}finally{Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue}}",
      "} catch { try { Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'THEO PC Setup', 'OK', 'Error') } catch {}; exit 1 }"
    ].join(';');
    return [
      '@echo off',
      'setlocal',
      ':: THEO PC Setup — Double-click on Windows to open the visual checklist & fleet setup window.',
      ':: Carries at most a single-use 10-minute 6-digit pairing code (zero permanent secrets).',
      codeLine,
      `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -Command "${psOneLiner}"`,
      'endlocal',
      ''
    ].join('\r\n');
  }

  let downloadPcSetupInFlight = false;
  let lastLauncherMintedCode = null;

  async function downloadPcSetupLauncher() {
    if (downloadPcSetupInFlight) return;
    downloadPcSetupInFlight = true;
    const dlButtons = Array.from(document.querySelectorAll('[data-download-pc-setup]'));
    for (const b of dlButtons) b.disabled = true;
    try {
      let minted = null;
      if (hasAnyPairingCredentials()) {
        const now = Date.now();
        if (
          lastLauncherMintedCode &&
          now - Number(lastLauncherMintedCode.mintedAt || 0) < 15000 &&
          Number(lastLauncherMintedCode.expiresAt || 0) - now > 60000
        ) {
          minted = lastLauncherMintedCode;
        } else {
          const fresh = await generateSixDigitPairCode({ silentToast: true });
          if (fresh && fresh.code) {
            lastLauncherMintedCode = { ...fresh, mintedAt: now };
            minted = lastLauncherMintedCode;
          }
        }
      }
      const cmdText = buildPcSetupLauncherCmd(minted?.code || '');
      const fileName = 'Set-Up-THEO-PC.cmd';
      if (typeof window !== 'undefined' && window.__THEO_CAPTURE_PC_SETUP_CMD) {
        window.__THEO_CAPTURED_PC_SETUP = {
          fileName,
          hasPairCode: Boolean(minted?.code),
          cmdText
        };
        S.showToast(
          minted?.formatted
            ? `⬇ Downloaded Set-Up-THEO-PC.cmd (10m code ${minted.formatted})`
            : '⬇ Downloaded Set-Up-THEO-PC.cmd'
        );
        return;
      }
      const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
      const isIosStandalone =
        /iPhone|iPad|iPod/i.test(ua) &&
        document.documentElement.classList.contains('ios-standalone');
      if (isIosStandalone) {
        try {
          const f = new File([cmdText], fileName, { type: 'text/plain' });
          if (navigator.canShare && navigator.canShare({ files: [f] })) {
            await navigator.share({ files: [f], title: fileName });
            return;
          }
        } catch {}
        S.showToast(
          minted?.formatted
            ? `🔢 6-Digit PC Code: ${minted.formatted} — open THEO on your PC or enter in Set Up This PC`
            : 'Open THEO in your PC browser and click Download PC Setup'
        );
        return;
      }
      const blob = new Blob([cmdText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1800);
      S.showToast(
        minted?.formatted
          ? `Downloaded Set-Up-THEO-PC.cmd (code ${minted.formatted})`
          : 'Downloaded Set-Up-THEO-PC.cmd'
      );
    } finally {
      downloadPcSetupInFlight = false;
      for (const b of document.querySelectorAll('[data-download-pc-setup]')) {
        b.disabled = false;
      }
    }
  }

  function renderQuickPairOnboardingCardHtml(surfaceKey = 'main') {
    return `
      <div class="quick-pair-card" data-quick-pair-surface="${S.esc(surfaceKey)}">
        <div class="quick-pair-head">
          <div>
            <div class="quick-pair-title">Pair This Device</div>
          </div>
          <span class="pill-count amber">One-Time Setup</span>
        </div>
        <p class="meta-timestamp quick-pair-desc">
          Enter your <strong>Authenticator</strong> 6-digit <strong>THEO Remote</strong> code (or a temporary 6-digit PC pairing code), or paste a <code>#pair=</code> link.
        </p>
        <div class="quick-pair-row">
          <input
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="24"
            class="input-field mono quick-pair-code-input"
            data-pair-code-input
            placeholder="6-digit code (e.g. 482 917)"
            aria-label="6-digit Authenticator or device pairing code"
          >
          <button type="button" class="btn-ghost-sm quick-pair-btn" data-pair-paste-code>Paste Code</button>
          <button type="button" class="btn-brass-sm quick-pair-btn" data-pair-code-submit>Connect</button>
        </div>
        <div class="quick-pair-subrow">
          <button type="button" class="btn-brass-sm" data-pair-push-start>Approve on Phone</button>
          <button type="button" class="btn-ghost-sm" data-pair-paste-clipboard>Paste Pair Link</button>
          <button type="button" class="btn-ghost-sm" data-pair-toggle-link-box>${showQuickPairLinkFallback ? 'Hide Link Box' : 'Type / Paste Manually'}</button>
          <button type="button" class="btn-ghost-sm" data-download-pc-setup="1">⬇ Download PC Setup</button>
        </div>
        <div class="quick-pair-push-box" data-pair-push-box hidden></div>
        <div class="quick-pair-manual" data-pair-manual-wrap ${showQuickPairLinkFallback ? '' : 'hidden'}>
          <input
            type="text"
            class="input-field mono pin-masked"
            data-pair-link-input
            placeholder="Paste https://.../#pair=... or 64-hex key"
            autocomplete="off"
            spellcheck="false"
            aria-label="Paste pairing URL or access key"
          >
          <button type="button" class="btn-brass-sm" data-pair-link-submit>Apply Link</button>
        </div>
      </div>
    `;
  }

  function renderConnModal() {
    const dotEl = S.$('conn-modal-dot');
    const titleEl = S.$('conn-modal-title');
    const bodyEl = S.$('conn-modal-body');
    if (!bodyEl || S.isFocusInsideContainerInputs(bodyEl)) return;

    const conn = S.appState?.connection || {};
    const lanUrl = conn.lanUrl || '';
    const hostName = conn.hostname || 'Paired Host';
    const activeCount = (S.appState?.rows || []).filter((r) => !r.archived).length;
    const runningCount = (S.appState?.rows || []).filter((r) => !r.archived && r.status === 'working').length;
    const snapTime = S.appState?.generatedAt ? S.timeAgo(S.appState.generatedAt) : '—';
    const nf = Object.assign({ ...S.DEFAULT_NOTIF }, S.prefs.notif || {});
    const pushActive = Boolean(nf.enabled && S.pushSub && S.notifPerm() === 'granted');

    const fleetList = getUnifiedFleetDevices();
    if (dotEl) {
      dotEl.className = `conn-dot ${connMode === 'local' || connMode === 'edge' || edgeWsAuthed ? 'live' : connMode === 'cloud' ? 'cloud' : ''}`;
    }
    const isPairedNow = hasAnyPairingCredentials();
    if (titleEl) {
      titleEl.textContent =
        connMode === 'local'
          ? `Connected · Direct Host (${localWsRttMs ? `${localWsRttMs}ms` : 'Live'})`
          : connMode === 'edge' || edgeWsAuthed
            ? `Connected · Edge WebSocket (${edgeWsRttMs ? `${edgeWsRttMs}ms` : 'Live'})`
            : connMode === 'cloud'
              ? 'Connected · Cloud Relay'
              : isPairedNow
                ? 'Offline · Local Snapshot Cache'
                : 'Pair This Device';
    }

    const fleetRowsHtml = fleetList.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">
          ${fleetList
            .map(
              (d) =>
                `<span class="sess-device-badge ${d.online ? 'is-online' : ''}">${d.online ? '●' : '◐'} ${S.esc(d.name || d.id)}${d.sessionCount ? ` · ${d.sessionCount}` : ''}${renderFleetPcSetupPillHtml(d)}${renderFleetStalledWtPillHtml(d)}</span>`
            )
            .join('')}
        </div>`
      : '';

    bodyEl.innerHTML = `
      ${!isPairedNow ? renderQuickPairOnboardingCardHtml('conn-modal') : ''}
      <div class="conn-stat-grid tabular">
        <div class="conn-stat-box">
          <span class="conn-stat-lbl">Active Host</span>
          <span class="conn-stat-val">${S.esc(localWsDevice?.name || hostName)}</span>
        </div>
        <div class="conn-stat-box">
          <span class="conn-stat-lbl">Transport</span>
          <span class="conn-stat-val">${localWsAuthed ? `Local WS (${localWsRttMs || 2}ms)` : edgeWsAuthed ? `Edge WS (${edgeWsRttMs || 18}ms)` : S.esc(snapTime)}</span>
        </div>
        <div class="conn-stat-box">
          <span class="conn-stat-lbl">Fleet Sessions</span>
          <span class="conn-stat-val">${runningCount} running · ${activeCount} sessions</span>
        </div>
        <div class="conn-stat-box">
          <span class="conn-stat-lbl">Web Push Alerts</span>
          <span class="conn-stat-val" style="color:${pushActive ? 'var(--emerald)' : 'var(--amber)'}">${pushActive ? 'Active' : 'Off'}</span>
        </div>
      </div>
      ${fleetRowsHtml}
      <div class="meta-timestamp" style="line-height:1.45">
        ${
          connMode === 'local'
            ? `Streaming directly from this PC on <code>${S.esc(localBridgeBase)}</code>.`
            : `Synced via <strong>THEO Edge Relay</strong>. Prompts, approvals, and session actions go straight to your PC.`
        }
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
        <button type="button" class="btn-brass-sm" id="conn-modal-sync-btn" style="flex:1">↻ Sync Now</button>
        <button type="button" class="btn-ghost-sm" id="conn-modal-pulse-btn" data-goto-tab="pulse">Pulse &amp; Accounts</button>
        <button type="button" class="btn-ghost-sm" id="conn-modal-sessions-btn" data-goto-tab="sessions">All Sessions</button>
        <button type="button" class="btn-ghost-sm" id="conn-modal-settings-btn" data-goto-tab="analytics">Settings &amp; Usage</button>
        <button type="button" class="btn-ghost-sm" id="conn-modal-auth-btn" data-goto-tab="analytics" data-focus-fleet-qr="1">Setup Authenticator</button>
        <button type="button" class="btn-ghost-sm" data-download-pc-setup="1">⬇ Download PC Setup</button>
        ${
          pushActive
            ? `<button type="button" class="btn-ghost-sm" data-push-act="test">Test Push</button><button type="button" class="btn-ghost-sm" data-push-act="reset" aria-label="Mint a fresh iOS APNs / Web Push subscription">Re-Pair Push</button>`
            : `<button type="button" class="btn-ghost-sm" data-push-act="enable">${S.pushBusy ? 'Enabling…' : 'Enable Push'}</button>`
        }
        ${
          lanUrl && /^https?:\/\//i.test(lanUrl) && connMode !== 'local'
            ? `<a href="${S.esc(lanUrl)}" class="btn-ghost-sm" style="text-decoration:none;display:inline-flex;align-items:center">Open Wi-Fi Direct (${S.esc(lanUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''))})</a>`
            : ''
        }
      </div>
    `;
  }

  function renderFleetPcSetupSettingsHtml() {
    const pendingHosts = getUnifiedFleetDevices().filter(
      (d) => d && d.pcSetup && Number(d.pcSetup.pendingCount || 0) > 0
    );
    if (pendingHosts.length === 0) return '';
    const summaryText = pendingHosts
      .map((d) => {
        const ps = d.pcSetup;
        const stepHint =
          Array.isArray(ps.pendingTitles) && ps.pendingTitles.length > 0
            ? `: ${ps.pendingTitles.slice(0, 2).join(', ')}${ps.pendingTitles.length > 2 ? ` +${ps.pendingTitles.length - 2}` : ''}`
            : '';
        return `${S.esc(d.name || d.id)} (${ps.okCount}/${ps.totalCount}${S.esc(stepHint)})`;
      })
      .join(' · ');
    // A PC that is online and reports phone-only readiness runs a build that takes the setup request itself.
    const applyButtons = pendingHosts
      .filter((d) => d.online && d.pwaReady)
      .slice(0, 4)
      .map((d) => renderApplyPcSetupButtonHtml(d, 'btn-brass-sm'))
      .join('');
    const recheckButtons = pendingHosts
      .filter((d) => d.online)
      .map((d) => `<button type="button" class="btn-ghost-sm" data-host-act="checkPcSetup" data-device-id="${S.esc(d.id)}">Recheck ${S.esc(d.name || d.id)}</button>`)
      .join('');
    return `
      <div class="pc-setup-settings-card" id="settings-pc-setup-card">
        <div class="pc-setup-settings-main">
          <div class="pc-setup-settings-title">${pendingHosts.length === 1 ? '1 PC has pending setup updates' : `${pendingHosts.length} PCs have pending setup updates`}</div>
          <div class="meta-timestamp">${summaryText}. ${applyButtons ? 'Tap <strong>Apply</strong> to run the setup on that PC from here.' : 'Open <strong>Set Up This PC</strong> on that computer.'}</div>
        </div>
        ${applyButtons || recheckButtons ? `<div class="pc-setup-settings-actions">${applyButtons}${recheckButtons}</div>` : ''}
      </div>
    `;
  }

  // PCs whose setup run was started from this phone, so the button reads "Applying" until the PC reports back.
  const pcSetupApplyStartedAt = new Map();
  const PC_SETUP_APPLY_SHOW_MS = 4 * 60 * 1000;

  // True while a setup run started from this phone is taken to be in progress on that PC: until the PC reports a
  // check made after the tap (its pill then shows the outcome), or four minutes at most.
  function isPcSetupApplyShown(d) {
    const startedAt = pcSetupApplyStartedAt.get(d && d.id) || 0;
    if (!startedAt) return false;
    const reportedAfter = Number(d?.pcSetup?.checkedAt || 0) > startedAt;
    if (reportedAfter || Date.now() - startedAt >= PC_SETUP_APPLY_SHOW_MS) {
      pcSetupApplyStartedAt.delete(d.id);
      return false;
    }
    return true;
  }

  function renderApplyPcSetupButtonHtml(d, cls) {
    const busy = isPcSetupApplyShown(d);
    const name = String(d.name || d.id || 'PC').slice(0, 24);
    return `<button type="button" class="${cls}" data-apply-pc-setup="${S.esc(d.id)}" ${busy ? 'disabled' : ''}>${busy ? `Applying on ${S.esc(name)}…` : `Apply on ${S.esc(name)}`}</button>`;
  }

  async function applyPcSetupOnDevice(devId) {
    const cleanId = String(devId || '').trim();
    const dev = cleanId ? fleetDevicesMap.get(cleanId) : null;
    if (!dev) return;
    const name = String(dev.name || dev.id || 'that PC');
    if (isPcSetupApplyShown(dev)) return;
    if (!dev.online) {
      S.showToast(`${name} is offline. Switch it on, then apply the setup.`);
      return;
    }
    pcSetupApplyStartedAt.set(cleanId, Date.now());
    S.renderPulseView();
    if (S.prefs.activeTab === 'analytics') S.renderAnalyticsView();
    const res = await dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'applyPcSetup',
      subAction: 'applyPcSetup',
      targetDeviceId: cleanId
    }).catch(() => null);
    const { toast, inProgress } = describePcSetupReply(name, res);
    if (!inProgress) pcSetupApplyStartedAt.delete(cleanId);
    S.showToast(toast);
    S.renderPulseView();
    if (S.prefs.activeTab === 'analytics') S.renderAnalyticsView();
  }

  // The reply of a command sent to one PC: the PC's own answer, or {} when the command is still on its way.
  // A reply that came through another PC and was queued there (`queued`) is not the PC's own answer.
  function readDirectPcReply(res) {
    const mode = String(res?.mode || '');
    const out = res && res.out && typeof res.out === 'object' ? res.out : {};
    const reply = out.result && typeof out.result === 'object' ? out.result : out;
    const direct = mode === 'local_ws' || mode === 'edge_ws' || mode === 'local';
    return { mode, reply, answered: direct && !reply.queued, queuedOnAnotherPc: direct && Boolean(reply.queued) };
  }
  // What to tell the user about an Apply PC setup tap. "Started" is said only when that PC answered that it
  // started; a request still on its way, refused, or unconfirmed is said as that.
  function describePcSetupReply(name, res) {
    if (!res) return { toast: `Could not send the setup request to ${name}.`, inProgress: false };
    const { mode, reply, answered, queuedOnAnotherPc } = readDirectPcReply(res);
    if (mode === 'quarantined') {
      return { toast: `Setup started on ${name}. Its pill updates when it finishes.`, inProgress: true };
    }
    if (mode === 'cloud' || queuedOnAnotherPc) {
      return {
        toast: `${name} did not answer directly. The request is queued and starts if the PC picks it up within 15 minutes.`,
        inProgress: false
      };
    }
    if (!answered) {
      return {
        toast: 'The phone is offline. The request goes out when it reconnects, and is dropped after 15 minutes.',
        inProgress: false
      };
    }
    if (reply.reason === 'sessions_running') {
      return { toast: `${name} has sessions running. Apply the setup when they finish.`, inProgress: false };
    }
    if (reply.busy) return { toast: `${name} is already applying its setup.`, inProgress: true };
    if (reply.skipped === 'stale_request') {
      return {
        toast: `${name} dropped the request: it was more than 15 minutes old. Tap Apply again.`,
        inProgress: false
      };
    }
    if (reply.started === true) {
      return { toast: `Setup started on ${name}. Its pill updates when it finishes.`, inProgress: true };
    }
    if (reply.started === false || reply.refused) {
      return { toast: `${name} could not start its setup. Use Apply Setup on that PC.`, inProgress: false };
    }
    return {
      toast: `${name} did not confirm that the setup started. Watch its setup pill, or use Apply Setup on that PC.`,
      inProgress: false
    };
  }

  // ---- Add an account from THEO, with no VS Code window on the PC ----
  // The PC's background service runs the sign-in; this sheet shows its link and takes its code. Every step
  // goes over a live link only (`liveOnly`): a sign-in link or code is never queued in the cloud store.
  //   A sign-in that takes a code (the PC says `needsCode`): open the link on any device, sign in, type the code
  //   the page shows. Claude always; Antigravity through the engine's code sign-in.
  //   Otherwise (an Antigravity engine without the code sign-in): Google returns to the PC itself to finish, so
  //   the link is opened in a browser on that PC.
  let acctSignIn = null;

  function isSafeHttpsLink(url) {
    return /^https:\/\/[^\s"'<>]+$/i.test(String(url || ''));
  }

  // The page a device code is typed into (Codex: OpenAI's own). The PC checks it too; this is the second line: plain
  // https, no user or password, a host of openai.com or chatgpt.com or one under them. Anything else is no link.
  function isDeviceCodeLink(url) {
    if (!isSafeHttpsLink(url)) return false;
    try {
      const u = new URL(String(url));
      if (u.protocol !== 'https:' || u.username || u.password) return false;
      const h = u.hostname.toLowerCase();
      return h === 'openai.com' || h.endsWith('.openai.com') || h === 'chatgpt.com' || h.endsWith('.chatgpt.com');
    } catch {
      return false;
    }
  }

  // A sign-in the PC reports for another provider (another sheet or another phone started one there) is never drawn
  // under this sheet's title: the sheet ends, and closing it cancels nothing on the PC. True when it ended.
  // The sheet follows one sign-in. Another provider's ends it. A device-code sign-in keeps one start time for its
  // whole life, so a new start time there is a new sign-in from another device (the PC cancels the first): that ends
  // the sheet too, which never shows another device's code as its own. (Antigravity's sign-in restarts its clock at
  // Google's verification step, so the start-time rule is for device-code sign-ins only.)
  function endIfAnotherSignIn(session) {
    const p = session?.progress?.pending;
    if (!session || session.phase !== 'pending' || !p || !p.provider) return false;
    const startedAt = p.deviceCode === true ? Number(p.startedAt || 0) : 0;
    if (p.provider === session.provider) {
      if (!session.followedStartedAt && startedAt) session.followedStartedAt = startedAt;
      if (!startedAt || !session.followedStartedAt || startedAt === session.followedStartedAt) return false;
    }
    if (session.pollTimer) {
      clearInterval(session.pollTimer);
      session.pollTimer = null;
    }
    session.phase = 'failed';
    session.error = 'Another sign-in started on that PC. Start again stops it.';
    return true;
  }

  function accountSignInProviderName(provider) {
    return S.providerLabel(provider) || 'THEO';
  }

  async function sendAccountSignInStep(subAction, extra = {}) {
    if (!acctSignIn) return null;
    const res = await dispatchRemoteCommand({
      type: 'sessionAction',
      action: subAction,
      subAction,
      targetDeviceId: acctSignIn.hostId,
      liveOnly: true,
      ...extra
    }).catch(() => null);
    const info = readDirectPcReply(res);
    if (info.mode === 'quarantined') return { quarantined: true };
    if (info.answered) return info.reply;
    // A code that went out but got no answer in time may still be checked: say so, never "not sent".
    if (subAction === 'accountSignInCode' && res?.timedOut) return { timedOut: true };
    return null;
  }

  function applyAccountSignInReply(reply) {
    if (!acctSignIn) return;
    if (!reply) {
      acctSignIn.linkLost = true;
      return;
    }
    acctSignIn.linkLost = false;
    if (reply.progress && typeof reply.progress === 'object') {
      acctSignIn.progress = reply.progress;
    }
    endIfAnotherSignIn(acctSignIn);
  }

  // Why a PC cannot start this sign-in (a provider not every build adds, Codex, on a PC whose state does not list it:
  // an older PC would start an Antigravity sign-in), else ''. Every start passes here: the add form, Start again, a
  // resumed sign-in.
  function signInHostRefusal(provider, host) {
    if (!host || !host.id) return 'A PC has to be online to add an account. Nothing was sent.';
    if (S.LIVE_PROVIDERS.includes(provider) || S.hostOffersAccountProvider?.(host, provider)) return '';
    return `${host.name || host.id} cannot add a ${S.providerLabel(provider) || 'new'} account yet. Nothing was sent.`;
  }

  async function startAccountSignIn(provider, label, host, switchOnComplete = true) {
    // The sign-in door: nothing is started for a provider this app does not add accounts for (never Antigravity's
    // sign-in). Codex passes since Phase 3 of the Codex plan; its sheet shows a device code.
    const providerRefused = S.commandProviderRefusal({ type: 'sessionAction', action: 'accountAdd', subAction: 'accountAdd', provider });
    if (providerRefused) {
      S.showToast?.(providerRefused.error);
      return;
    }
    const hostRefused = signInHostRefusal(S.accountProviderOf(provider), host);
    if (hostRefused) {
      S.showToast?.(hostRefused);
      return;
    }
    stopAccountSignInPolling();
    acctSignIn = {
      provider: S.accountProviderOf(provider),
      switchOnComplete,
      label: String(label || ''),
      hostId: host.id,
      hostName: host.name || 'the PC',
      phase: 'starting',
      progress: null,
      error: '',
      note: '',
      linkLost: false,
      pollTimer: null
    };
    const modal = S.$('acct-signin-modal');
    if (modal) {
      const wasHidden = modal.hidden;
      modal.hidden = false;
      if (wasHidden) S.pushUiHistoryState('acct-signin-modal');
    }
    renderAccountSignInModal();
    const session = acctSignIn;
    const reply = await sendAccountSignInStep('accountAdd', {
      provider: session.provider,
      label: session.label,
      switchOnComplete: session.switchOnComplete,
      // This sheet takes the code a sign-in page shows: the PC may use Antigravity's code sign-in.
      codeSignIn: true
    });
    if (acctSignIn !== session) return;
    if (!reply) {
      session.phase = 'failed';
      session.error = `THEO is not linked live to ${session.hostName} right now. A sign-in is only started over a live link.`;
      renderAccountSignInModal();
      return;
    }
    if (reply.quarantined) {
      session.phase = 'pending';
      renderAccountSignInModal();
      return;
    }
    if (reply.started === false) {
      session.phase = 'failed';
      session.error = String(reply.error || `${session.hostName} could not start the sign-in.`);
      renderAccountSignInModal();
      return;
    }
    // Older hosts may hand off sign-in locally without returning a link. Keep polling the same attempt.
    session.finishOnHost = reply.started !== true;
    session.phase = 'pending';
    applyAccountSignInReply(reply);
    renderAccountSignInModal();
    if (session.phase !== 'pending') return;
    session.pollTimer = setInterval(() => pollAccountSignIn(session), 2000);
    pollAccountSignIn(session);
  }

  // The pending-login banner's Open Sign-In follows the sign-in on the PC it waits on (pl.hostId), never another PC:
  // another PC's status reads "ended", and its Start again would start the sign-in there. That PC offline: say so and
  // ask nothing of any PC. A sign-in that names no PC (an older build): the PC accounts are added on, as before.
  function resumeAccountSignIn(pl) {
    if (acctSignIn) {
      const modal = S.$('acct-signin-modal');
      if (modal) modal.hidden = false;
      renderAccountSignInModal();
      return;
    }
    if (!pl) {
      S.openAddAccountTray?.('', { preferModal: true });
      return;
    }
    const provider = S.accountProviderOf(pl.provider);
    const hostId = String(pl.hostId || '').trim();
    const fleet = getUnifiedFleetDevices();
    const host = hostId
      ? fleet.find((d) => d && d.id === hostId && d.online) || null
      : S.resolveLiveAccountHostForAdd?.() || null;
    if (!host && hostId) {
      const named = fleet.find((d) => d && d.id === hostId);
      S.showToast(
        `${named?.name || pl.hostName || 'The PC this sign-in waits on'} is offline, so its sign-in cannot be followed from here. Nothing was asked of another PC.`
      );
      return;
    }
    const hostRefused = signInHostRefusal(provider, host);
    if (hostRefused) {
      S.showToast(hostRefused);
      return;
    }
    acctSignIn = {
      provider,
      switchOnComplete: pl.switchOnComplete !== false,
      label: String(pl.label || ''),
      hostId: host.id,
      hostName: host.name || 'the PC',
      phase: 'pending',
      progress: { pending: { ...pl } },
      error: '',
      note: '',
      linkLost: false,
      pollTimer: null
    };
    const modal = S.$('acct-signin-modal');
    if (modal) {
      const wasHidden = modal.hidden;
      modal.hidden = false;
      if (wasHidden) S.pushUiHistoryState('acct-signin-modal');
    }
    renderAccountSignInModal();
    const session = acctSignIn;
    if (session.phase !== 'pending') return;
    session.pollTimer = setInterval(() => pollAccountSignIn(session), 2000);
    pollAccountSignIn(session);
  }

  function stopAccountSignInPolling() {
    if (acctSignIn?.pollTimer) {
      clearInterval(acctSignIn.pollTimer);
      acctSignIn.pollTimer = null;
    }
  }

  async function pollAccountSignIn(session) {
    if (acctSignIn !== session || session.phase !== 'pending' || session.polling) return;
    session.polling = true;
    try {
      const reply = await sendAccountSignInStep('accountSignInStatus');
      if (acctSignIn !== session) return;
      applyAccountSignInReply(reply);
      const progress = session.progress || {};
      if (reply && !reply.quarantined && !progress.pending) {
        stopAccountSignInPolling();
        if (progress.lastSuccess && progress.lastSuccess.provider === session.provider) {
          session.phase = 'done';
          S.showToast(
            `Signed in to ${accountSignInProviderName(session.provider)} on ${session.hostName} as ${progress.lastSuccess.email || 'the new account'}`
          );
          closeAccountSignInModal();
          setTimeout(() => syncData(), 400);
          return;
        }
        // Another provider's success on that PC is not this sign-in's (both times are the PC's own clock).
        const fail = progress.lastFailure;
        const win = progress.lastSuccess;
        const otherWin = Boolean(win && win.provider && win.provider !== session.provider && (!fail || Number(win.at || 0) >= Number(fail.at || 0)));
        session.phase = 'failed';
        session.error = otherWin ? 'Another sign-in finished on that PC.' : String(fail?.message || 'The sign-in ended before it finished.');
      }
      // Do not redraw under the user's fingers while the code is being typed.
      const codeInput = S.$('acct-signin-code');
      if (!(codeInput && document.activeElement === codeInput && session.phase === 'pending')) {
        renderAccountSignInModal();
      } else {
        const status = S.$('acct-signin-status');
        if (status) status.textContent = accountSignInStatusLine(session);
      }
    } finally {
      session.polling = false;
    }
  }

  function accountSignInStatusLine(session) {
    if (session.linkLost) return `Lost the live link to ${session.hostName}. Trying again…`;
    return String(session.progress?.pending?.message || session.note || '');
  }

  function closeAccountSignInModal() {
    const modal = S.$('acct-signin-modal');
    if (modal) modal.hidden = true;
    const session = acctSignIn;
    stopAccountSignInPolling();
    acctSignIn = null;
    // Closing the sheet while a sign-in still runs stops it on the PC: nothing is left waiting unseen.
    if (session && session.phase === 'pending') {
      dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'accountSignInCancel',
        subAction: 'accountSignInCancel',
        targetDeviceId: session.hostId,
        liveOnly: true
      }).catch(() => {});
    }
  }

  function renderAccountSignInModal() {
    const body = S.$('acct-signin-body');
    const title = S.$('acct-signin-title');
    const dot = S.$('acct-signin-dot');
    if (!body) return;
    const s = acctSignIn;
    if (!s) {
      body.innerHTML = '';
      return;
    }
    endIfAnotherSignIn(s);
    const provName = accountSignInProviderName(s.provider);
    const host = S.esc(s.hostName);
    if (title) title.textContent = `Add a ${provName} account on ${s.hostName}`;
    if (dot) {
      dot.className = `conn-dot ${s.phase === 'failed' ? 'offline' : s.phase === 'pending' ? 'online' : ''}`.trim();
    }
    if (s.phase === 'starting') {
      body.innerHTML = `<div class="acct-signin-wait">Starting the sign-in on ${host}…</div>`;
      return;
    }
    if (s.phase === 'failed') {
      body.innerHTML = `
        <div class="acct-signin-error">${S.esc(s.error || 'The sign-in did not finish.')}</div>
        <div class="acct-signin-actions">
          <button type="button" class="btn-brass-sm" data-acct-signin-act="retry">Start again</button>
          <button type="button" class="btn-ghost-sm" data-acct-signin-act="close">Close</button>
        </div>
      `;
      return;
    }
    const pending = s.progress?.pending || {};
    const authUrl = isSafeHttpsLink(pending.authUrl) ? pending.authUrl : '';
    const verifyUrl = isSafeHttpsLink(pending.verificationUrl) ? pending.verificationUrl : '';
    const onThatPc = Boolean(localWsDevice?.id && localWsDevice.id === s.hostId);
    const statusLine = `<div class="acct-signin-status" id="acct-signin-status">${S.esc(accountSignInStatusLine(s))}</div>`;
    const cancelRow = `
      <div class="acct-signin-actions acct-signin-foot">
        <button type="button" class="btn-ghost-sm" data-acct-signin-act="cancel">Cancel sign-in</button>
      </div>`;
    // Codex signs in with a device code, the reverse of Claude's: the owner opens OpenAI's page on any device, signs in
    // to ChatGPT and types there the code this sheet shows. Nothing is typed here and nothing opens on the PC. The code
    // runs out after about 15 minutes; the PC then ends the sign-in and its words come back as the failure.
    if (pending.deviceCode) {
      const userCode = String(pending.userCode || '').trim().slice(0, 64);
      const deviceLink = isDeviceCodeLink(pending.verificationUrl) ? pending.verificationUrl : '';
      const html = userCode
        ? `
        <div class="acct-signin-step">
          <span class="acct-signin-n">1</span>
          <div class="acct-signin-copy">
            <div>Open the ChatGPT sign-in page and sign in. Any device works.</div>
            ${
              deviceLink
                ? `<div class="acct-signin-actions">
              <a class="btn-brass-sm" href="${S.esc(deviceLink)}" target="_blank" rel="noopener noreferrer">Open sign-in page</a>
              <button type="button" class="btn-ghost-sm" data-acct-signin-act="copy-link">Copy link</button>
            </div>`
                : `<div class="acct-signin-wait">The link ${host} sent is not one THEO opens. Cancel the sign-in and start again.</div>`
            }
          </div>
        </div>
        <div class="acct-signin-step">
          <span class="acct-signin-n">2</span>
          <div class="acct-signin-copy">
            <div>Enter this code on that page. This sheet closes by itself when the account is added.</div>
            <div class="acct-signin-code-row is-device">
              <span class="acct-signin-device-code" id="acct-signin-device-code">${S.esc(userCode)}</span>
              <button type="button" class="btn-ghost-sm" data-acct-signin-act="copy-code">Copy code</button>
            </div>
          </div>
        </div>
        ${statusLine}${cancelRow}
      `
        : `<div class="acct-signin-wait">Preparing the sign-in code on ${host}…</div>${statusLine}${cancelRow}`;
      // The status poll redraws every 2 s: the same sheet is left in place, so a press on Copy code is never lost.
      if (body.__deviceCodeHtml === html && body.querySelector('#acct-signin-device-code')) return;
      body.__deviceCodeHtml = html;
      body.innerHTML = html;
      return;
    }
    if (!authUrl && !verifyUrl) {
      body.innerHTML = s.finishOnHost
        ? `<div class="acct-signin-wait">Check ${host} for the sign-in prompt. This sheet closes when the account is added.</div>${statusLine}${cancelRow}`
        : `<div class="acct-signin-wait">Preparing the sign-in link on ${host}…</div>${statusLine}${cancelRow}`;
      return;
    }
    // Google's one-time verification comes first: the code of the attempt it interrupted is spent.
    if (pending.awaitingVerification && verifyUrl) {
      body.innerHTML = `
        <div class="acct-signin-step">
          <span class="acct-signin-n">!</span>
          <div class="acct-signin-copy">
            <div>Google asked for a one-time check on this account. Complete it, then continue.</div>
            <div class="acct-signin-actions">
              <a class="btn-brass-sm" href="${S.esc(verifyUrl)}" target="_blank" rel="noopener noreferrer">Open verification page</a>
              <button type="button" class="btn-ghost-sm" data-acct-signin-act="verified">Verified, continue</button>
            </div>
          </div>
        </div>
        ${statusLine}${cancelRow}
      `;
      return;
    }
    // The PC decides whether this sign-in takes a code: Claude's always does, Antigravity's when its engine
    // switched to the code sign-in. Any device then opens the page, and the code comes back here.
    if (pending.needsCode) {
      const keptCode = String(S.$('acct-signin-code')?.value || '');
      const checking = Boolean(pending.codeSubmitted || s.codeSending);
      const pageName = /*parity:provider_ui_label*/ s.provider === 'claude' ? 'Anthropic' : s.provider === 'codex' ? 'OpenAI' : 'Google';
      // Claude's sign-in command also finishes by itself when its page is opened on that PC; Google's code page
      // only shows the code, so Antigravity offers its link to copy (another browser, another profile) instead.
      // Codex never takes a code here: its device-code sheet is drawn above.
      const finishesOnPc = /*parity:account_signin_from_phone*/ /*codex:own*/ s.provider === 'claude';
      const secondAction = finishesOnPc
        ? `<button type="button" class="btn-ghost-sm" data-acct-signin-act="open-on-pc">Open on ${host}</button>`
        : '<button type="button" class="btn-ghost-sm" data-acct-signin-act="copy-link">Copy link</button>';
      const pcNote = finishesOnPc
        ? ` If it was opened on ${host} and shows no code, it finishes by itself.`
        : ' The page has a button that copies it.';
      body.innerHTML = `
        <div class="acct-signin-step">
          <span class="acct-signin-n">1</span>
          <div class="acct-signin-copy">
            <div>Open the ${pageName} sign-in page and sign in. Any device works.</div>
            <div class="acct-signin-actions">
              <a class="btn-brass-sm" href="${S.esc(authUrl)}" target="_blank" rel="noopener noreferrer">Open sign-in page</a>
              ${secondAction}
            </div>
          </div>
        </div>
        <div class="acct-signin-step">
          <span class="acct-signin-n">2</span>
          <div class="acct-signin-copy">
            <div>Enter the code the page shows when you finish.${pcNote}</div>
            <div class="acct-signin-code-row">
              <input type="text" id="acct-signin-code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste the code" ${checking ? 'disabled' : ''}>
              <button type="button" class="btn-brass-sm" data-acct-signin-act="submit-code" ${checking ? 'disabled' : ''}>${checking ? 'Checking…' : 'Finish'}</button>
            </div>
          </div>
        </div>
        ${statusLine}${cancelRow}
      `;
      // A redraw while the code is checked keeps it on screen (greyed), so a refused code can be corrected.
      const codeInput = S.$('acct-signin-code');
      if (codeInput && keptCode) codeInput.value = keptCode;
      return;
    }
    body.innerHTML = `
      <div class="acct-signin-step">
        <span class="acct-signin-n">1</span>
        <div class="acct-signin-copy">
          <div>Open the Google sign-in page in a browser on ${host} and choose the account. Google finishes this sign-in on the PC itself, so the page has to be opened there.</div>
          <div class="acct-signin-actions">
            ${
              onThatPc
                ? `<a class="btn-brass-sm" href="${S.esc(authUrl)}" target="_blank" rel="noopener noreferrer">Open sign-in page</a>`
                : `<button type="button" class="btn-brass-sm" data-acct-signin-act="open-on-pc">Open on ${host}</button>`
            }
            <button type="button" class="btn-ghost-sm" data-acct-signin-act="copy-link">Copy link</button>
          </div>
        </div>
      </div>
      <div class="acct-signin-step">
        <span class="acct-signin-n">2</span>
        <div class="acct-signin-copy">This sheet closes by itself when the account is added.</div>
      </div>
      ${statusLine}${cancelRow}
    `;
  }

  async function handleAccountSignInAct(act) {
    const s = acctSignIn;
    if (!s) return;
    if (act === 'close') {
      closeAccountSignInModal();
      return;
    }
    if (act === 'retry') {
      startAccountSignIn(s.provider, s.label, { id: s.hostId, name: s.hostName }, s.switchOnComplete);
      return;
    }
    if (act === 'cancel') {
      closeAccountSignInModal();
      S.showToast('Sign-in cancelled');
      return;
    }
    if (act === 'copy-code') {
      const code = String(s.progress?.pending?.userCode || '').trim().slice(0, 64);
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        S.showToast('Sign-in code copied');
      } catch {
        S.showToast('Could not copy the code on this device');
      }
      return;
    }
    if (act === 'copy-link') {
      // A device-code sign-in (Codex) copies the page the code is typed into.
      const pendingNow = s.progress?.pending || {};
      const link = pendingNow.deviceCode
        ? isDeviceCodeLink(pendingNow.verificationUrl) ? pendingNow.verificationUrl : ''
        : pendingNow.authUrl;
      if (!isSafeHttpsLink(link)) return;
      try {
        await navigator.clipboard.writeText(link);
        S.showToast('Sign-in link copied');
      } catch {
        S.showToast('Could not copy the link on this device');
      }
      return;
    }
    if (act === 'open-on-pc') {
      const reply = await sendAccountSignInStep('accountSignInOpenOnPc');
      if (acctSignIn !== s) return;
      S.showToast(
        reply && reply.accepted
          ? `Sign-in page opened in the browser on ${s.hostName}`
          : String(reply?.error || `${s.hostName} did not answer. Try again.`)
      );
      return;
    }
    if (act === 'verified') {
      const reply = await sendAccountSignInStep('accountVerifyContinue');
      if (acctSignIn !== s) return;
      applyAccountSignInReply(reply);
      if (reply && !reply.accepted) S.showToast(String(reply.error || 'That did not go through.'));
      renderAccountSignInModal();
      return;
    }
    if (act === 'submit-code') {
      if (s.codeSending) return;
      const input = S.$('acct-signin-code');
      const code = String(input?.value || '').trim();
      if (!code) {
        S.showToast('Paste the code from the sign-in page first');
        return;
      }
      // The PC answers once the code is checked (Google's check takes a few seconds): one code out at a time.
      s.codeSending = true;
      renderAccountSignInModal();
      let reply = null;
      try {
        reply = await sendAccountSignInStep('accountSignInCode', { code });
      } finally {
        s.codeSending = false;
      }
      if (acctSignIn !== s) return;
      if (!reply) {
        S.showToast(`Lost the live link to ${s.hostName}. The code was not sent.`);
        renderAccountSignInModal();
        return;
      }
      if (reply.timedOut) {
        S.showToast(`${s.hostName} has not answered about the code yet. The sheet updates when it has checked it.`);
        renderAccountSignInModal();
        return;
      }
      applyAccountSignInReply(reply);
      if (reply.accepted) {
        // The sheet was redrawn while the code was out: clear the field that is on screen now.
        const shown = S.$('acct-signin-code');
        if (shown) shown.value = '';
      } else if (reply.progress?.pending?.codeSubmitted) {
        // Refused only because a code is already with the PC (an earlier send that went quiet, then resent).
        S.showToast(`${s.hostName} is still checking the code.`);
      } else {
        S.showToast(String(reply.error || 'That code was not accepted.'));
      }
      renderAccountSignInModal();
    }
  }

  // Phone-only readiness: can THEO be driven from here alone, with VS Code closed on every PC?
  // null = follow the state (open while something needs attention); true/false = the user's own choice.
  let pwaReadyCardOpen = null;
  let pulseReleaseCardOpen = null;
  let pulseSpeedCardOpen = null;
  let pulseTiersCardOpen = null;

  Object.assign(S, {
    isOpenInOtherWindow: id => otherWindowTabs.has(id),
    DEFAULT_EDGE_RELAY_URL,
    MAX_CLOUD_FALLBACK_CHARS,
    MAX_LIVE_WS_ATTACHMENT_BYTES,
    UNSAVED_WORK_OLD_AFTER_MS,
    applyPcSetupOnDevice,
    async loadSessionStorage(deviceId, query, provider, offset) {
      const hideClaudeDesktop = Boolean(S.isClaudeDesktopHidden());
      if (connMode === 'local' && localBridgeBase) {
        const params = new URLSearchParams({ storagePage:'1', deviceId, q:query, provider, offset,
          hideClaudeDesktop:hideClaudeDesktop ? '1' : '0' });
        const res = await authFetchLocal(localBridgeBase + '/api/search-sessions?' + params);
        if (!res.ok) throw Error('Storage unavailable');
        return res.json();
      }
      if (!deviceId || !edgeWsAuthed || edgeWs?.readyState !== 1) throw Error('Offline');
      const rpc = await sendWsRpc(edgeWs, { type:'rpc_cmd', targetDeviceId:deviceId, cmd:{
        type:'searchSessions', storagePage:true, query, provider, offset, hideClaudeDesktop
      } }, 8000);
      return rpc?.result || rpc;
    },
    async loadHistoryPage(query, provider, deviceId, cursor) {
      const hideClaudeDesktop = Boolean(S.isClaudeDesktopHidden());
      const historyBase = connMode === 'local' && localBridgeBase ||
        (S.isHeadlessBrowser && window.__THEO_ALLOW_PROBE_MOCK_FETCH && S.prefs.customBridgeUrl);
      if (historyBase) {
        const params = new URLSearchParams({ historyPage: '1', scope: 'fleet', q: query, provider, deviceId,
          cursor: cursor.local || '', hideClaudeDesktop: hideClaudeDesktop ? '1' : '0' });
        const res = await authFetchLocal(historyBase + '/api/search-sessions?' + params);
        if (!res.ok) throw Error('History unavailable');
        return [['local', await res.json()]];
      }
      if (!edgeWsAuthed || edgeWs?.readyState !== 1) throw Error('Offline');
      const devices = getUnifiedFleetDevices().filter(d => d.id && (deviceId === 'all' || deviceId === d.id));
      if (!devices.length) throw Error('No connected PCs');
      return Promise.all(devices.map(async d => {
        if (cursor[d.id] === '') return [d.id, { historyPage: 1, results: [] }];
        try {
          const rpc = await sendWsRpc(edgeWs, { type: 'rpc_cmd', targetDeviceId: d.id, cmd: {
            type: 'searchSessions', historyPage: true, query, provider, hideClaudeDesktop, cursor: cursor[d.id] || ''
          } }, 6000);
          return [d.id, rpc?.result || rpc];
        } catch { return [d.id, null]; }
      }));
    },
    authFetchLocal,
    buildTheoMigrationUrl,
    cancelQueuedFollowUpPrompt,
    calcAttachmentsPayloadChars,
    queueFollowUpPrompt,
    transcribeComposerVoiceAudio,
    canonicalizeInlinePreviewPathClient,
    claimSixDigitPairCode,
    startPushPairChallenge,
    stopPushPairChallenge,
    handleQuickPairPushAction(el) {
      if (el?.closest?.('[data-pair-push-cancel]')) { stopPushPairChallenge(); return true; }
      const startBtn = el?.closest?.('[data-pair-push-start]');
      if (startBtn) { startPushPairChallenge(startBtn.closest('.quick-pair-card')); return true; }
      return false;
    },
    cleanTargetThreadId,
    clearActiveFleetSetupQr,
    consumeHashAuthCodeIfPresent,
    isDevicePaired,
    syncAuthFirstGateUi,
    closeAccountSignInModal,
    closeConnModal,
    cloudCfg,
    compactAttachmentsForCloudFallback,
    computePreviewLookupKeyClient,
    connectEdgeWs,
    connectLocalWs,
    dispatchRemoteCommand,
    lastKnownDeviceOfRow: (tid) => String(lastRowDeviceIdById.get(String(tid || '').trim()) || '').trim(),
    readCloudSendResult,
    readDeliveryStatus,
    cancelDelivery,
    downloadPcSetupLauncher,
    emitPrewarmHint,
    encodePairTokenString,
    encodeQrCodeSvg,
    encryptTheoFleetQrUri,
    enrollFleetAuthenticatorQr,
    fetchFleetTotpStatus,
    openGoogleConnection,
    handleBrowserTrustRevoked,
    revokeFleetTrustedBrowsers,
    fetchInlineImagePreview,
    fetchPairingInfoFromBridge,
    fetchThreadDetail,
    getEarlierThreadHistoryState,
    getThreadViewWithEarlierHistory,
    loadEarlierThreadHistory,
    refreshRowlessOpenThreads,
    fetchWorkspaceDetail,
    getCachedPromptSuggestion,
    setCachedPromptSuggestion,
    requestPromptSuggestion,
    isPromptSuggestSettled,
    finalizeInteractivePairSuccess,
    fleetDevicesMap,
    formatHostPowerBadge,
    generateSixDigitPairCode,
    getCachedInlineImageUrl,
    getEdgeStoreKeyHex,
    getEffectiveQuietHostInfo,
    quietPillLabel,
    quietPillAria,
    quietSidebarTip,
    quietHostLeftText,
    refreshQuietHostPills,
    getFleetStalledWtCount,
    getLiveStreamForThread: (tid) =>
      liveStreamsByThreadId.get(cleanTargetThreadId(tid) || String(tid || '').trim()) || null,
    getUnifiedFleetDevices,
    requestAutoJob, requestAutoQueue, requestPwaAudit, requestBrowserWork,
    autoQueueConnected: () => edgeWsAuthed && edgeWs?.readyState === 1,
    handleAccountSignInAct,
    hasAnyPairingCredentials,
    hasLiveAttachmentTransport,
    historicalThreadWindowById,
    hostSnapshotsByDevice,
    readReleaseProgress,
    ingestQuietHostsDoc,
    callGroupingStartsStore,
    initialNoSse,
    lastPrewarmHintById,
    lastThreadDetailFetchAtById,
    lastThreadDetailReceivedAtById,
    liveStreamsByThreadId,
    maybePollCloudClaudeModeBackstop,
    openConnModal,
    pendingThreadRequests,
    persistCache,
    pollAccountSignIn,
    readDirectPcReply,
    refreshCloudConfig,
    renderAccountSignInModal,
    resumeAccountSignIn,
    renderApplyPcSetupButtonHtml,
    renderFleetPcSetupPillHtml,
    renderFleetPcSetupSettingsHtml,
    renderFleetStalledWtPillHtml,
    renderOutboxBadge,
    renderQuickPairOnboardingCardHtml,
    renderTheoMigrationBannerHtml,
    requestTranscriptSearch,
    resetTransportsForFreshPairing,
    revokeFleetAuthenticator,
    applyProbedProvidersSnapshot,
    sanitizeFleetPcSetup,
    sanitizeFleetUnsavedWork,
    sanitizeReleaseContinuityText,
    sanitizeReleaseContinuityVersion,
    parseReleaseContinuityTokenMs,
    normalizeReleaseContinuity,
    pickWinningReleaseContinuity,
    saveEdgeRelayConfig,
    handleStreamDelta,
    scheduleTranscriptSearch,
    sendWsRpc,
    setQuietHostRemote,
    sha256HexSync,
    startAccountSignIn,
    storeHostSnapshotEntry,
    syncData,
    toggleQuietHostButton,
    toggleQuietHostFromPalette,
    updateConnectionBanner,
    updateFleetDevices,
    wsBaselineBySocket
  });
  Object.defineProperties(S, {
    acctSignIn: { get: () => acctSignIn, set: (v) => { acctSignIn = v; }, enumerable: true, configurable: true },
    activeFleetSetupQr: { get: () => activeFleetSetupQr, set: (v) => { activeFleetSetupQr = v; }, enumerable: true, configurable: true },
    activeGeneratedPairCode: { get: () => activeGeneratedPairCode, set: (v) => { activeGeneratedPairCode = v; }, enumerable: true, configurable: true },
    cachedPairingInfo: { get: () => cachedPairingInfo, set: (v) => { cachedPairingInfo = v; }, enumerable: true, configurable: true },
    connMode: { get: () => connMode, set: (v) => { connMode = v; }, enumerable: true, configurable: true },
    discoveredEdgeUrl: { get: () => discoveredEdgeUrl, set: (v) => { discoveredEdgeUrl = v; }, enumerable: true, configurable: true },
    edgeWs: { get: () => edgeWs, set: (v) => { edgeWs = v; }, enumerable: true, configurable: true },
    edgeWsAuthed: { get: () => edgeWsAuthed, set: (v) => { edgeWsAuthed = v; }, enumerable: true, configurable: true },
    edgeWsReconnectTimer: { get: () => edgeWsReconnectTimer, set: (v) => { edgeWsReconnectTimer = v; }, enumerable: true, configurable: true },
    edgeWsRttMs: { get: () => edgeWsRttMs, set: (v) => { edgeWsRttMs = v; }, enumerable: true, configurable: true },
    fleetTotpBusy: { get: () => fleetTotpBusy, set: (v) => { fleetTotpBusy = v; }, enumerable: true, configurable: true },
    fleetTotpStatus: { get: () => fleetTotpStatus, set: (v) => { fleetTotpStatus = v; }, enumerable: true, configurable: true },
    hasProvidersHydrated: { get: () => hasProvidersHydrated, set: (v) => { hasProvidersHydrated = v; }, enumerable: true, configurable: true },
    lastCloudQueue: { get: () => lastCloudQueue, set: (v) => { lastCloudQueue = v; }, enumerable: true, configurable: true },
    localBridgeBase: { get: () => localBridgeBase, set: (v) => { localBridgeBase = v; }, enumerable: true, configurable: true },
    localBridgeWsPath: { get: () => localBridgeWsPath, set: (v) => { localBridgeWsPath = v; }, enumerable: true, configurable: true },
    localWs: { get: () => localWs, set: (v) => { localWs = v; }, enumerable: true, configurable: true },
    localWsAuthed: { get: () => localWsAuthed, set: (v) => { localWsAuthed = v; }, enumerable: true, configurable: true },
    localWsDevice: { get: () => localWsDevice, set: (v) => { localWsDevice = v; }, enumerable: true, configurable: true },
    localWsReconnectTimer: { get: () => localWsReconnectTimer, set: (v) => { localWsReconnectTimer = v; }, enumerable: true, configurable: true },
    localWsRttMs: { get: () => localWsRttMs, set: (v) => { localWsRttMs = v; }, enumerable: true, configurable: true },
    pwaReadyCardOpen: { get: () => pwaReadyCardOpen, set: (v) => { pwaReadyCardOpen = v; }, enumerable: true, configurable: true },
    pulseReleaseCardOpen: { get: () => pulseReleaseCardOpen, set: (v) => { pulseReleaseCardOpen = v; }, enumerable: true, configurable: true },
    pulseSpeedCardOpen: { get: () => pulseSpeedCardOpen, set: (v) => { pulseSpeedCardOpen = v; }, enumerable: true, configurable: true },
    pulseTiersCardOpen: { get: () => pulseTiersCardOpen, set: (v) => { pulseTiersCardOpen = v; }, enumerable: true, configurable: true },
    showQuickPairLinkFallback: { get: () => showQuickPairLinkFallback, set: (v) => { showQuickPairLinkFallback = v; }, enumerable: true, configurable: true },
    transcriptSearchState: { get: () => transcriptSearchState, set: (v) => { transcriptSearchState = v; }, enumerable: true, configurable: true },
    wsRenderSeq: { get: () => wsRenderSeq, set: (v) => { wsRenderSeq = v; }, enumerable: true, configurable: true }
  });

  refreshCloudConfig();
  startPwaOpenTabsReporter();
  window.__theoWsDeltaStats = wsDeltaStats;
  if (S.isHeadlessBrowser) {
    try {
      // Open tabs reported to the PCs' auto-archive (#93).
      window.__theoPwaOpenTabs = {
        collect: collectPwaOpenTabIds,
        collectDevice: collectDevicePwaTabIds,
        windowId: pwaTabsWindowId,
        plan: planPwaTabsPublish,
        publish: publishPwaOpenTabs,
        flush: flushPwaOpenTabs,
        leave: leavePwaTabsWindows,
        resetRetry: () => {
          pwaTabsRetryAt = 0;
        }
      };
    } catch {}
  }
  // The automated browser check reads the wording for each kind of reply without a PC behind it.
  if (S.isHeadlessBrowser) {
    try {
      window.__theoDescribePcSetupReply = describePcSetupReply;
      window.__theoPickFleetReleaseHolds = pickFleetReleaseHolds;
      window.__theoPickFleetReleaseTiers = pickFleetReleaseTiers;
      window.__theoPickFleetReleaseMarkSource = pickFleetReleaseMarkSource;
      window.__theoNoteFleetReleaseMarkView = (devId, snap) => {
        const views = new Map();
        const saved = new Map(fleetReleaseMarkViews);
        fleetReleaseMarkViews.clear();
        try {
          noteFleetReleaseMarkView(devId, snap, Array.isArray(snap?.rows) ? snap.rows : []);
          for (const [k, v] of fleetReleaseMarkViews) views.set(k, v);
        } finally {
          fleetReleaseMarkViews.clear();
          for (const [k, v] of saved) fleetReleaseMarkViews.set(k, v);
        }
        return views;
      };
      window.__theoIngestHostState = ingestIncomingHostState;
      // The newest copy per PC and per session (#109): a PC's answer for a session as a link delivers it, copies of
      // a session's history as the store or the relay hands them over, and the relay's saved copy of a PC's list.
      window.__theoIngestThreadDetailFrame = ingestIncomingThreadDetailFrame;
      window.__theoMergeRemoteThreads = mergeRemoteThreads;
      window.__theoIngestSavedHostState = (snap, devId) => recordWsFullState(null, snap, devId, null, 'edge', { saved: true });
      window.__theoFleetDevice = (devId) => fleetDevicesMap.get(devId) || null;
      window.__theoHeldHostCopy = (devId) => {
        const held = hostSnapshotsByDevice.get(devId);
        return held ? { ...held, rows: (held.rows || []).map((r) => r.id) } : null;
      };
      window.__theoComputePreviewLookupKey = computePreviewLookupKeyClient;
      // Sent-screenshot checks (#36): the image lookup's miss memory and the 40-picture cache.
      window.__theoFetchInlineImagePreview = fetchInlineImagePreview;
      window.__theoGetCachedInlineImageUrl = getCachedInlineImageUrl;
      // A stream frame as a PC link delivers it (grouping starts, v155.19.0).
      window.__theoHandleStreamDelta = handleStreamDelta;
    } catch {}
  }
  if (S.isHeadlessBrowser) {
    try {
      window.__theoAccountSignIn = {
        start: startAccountSignIn,
        render: renderAccountSignInModal,
        get: () => acctSignIn,
        set: (v) => {
          acctSignIn = v;
        },
        close: closeAccountSignInModal,
        // Check #118: the account door (Codex accounts pass, Codex sessions do not) and the account-id reader.
        door: (cmd) => S.commandProviderRefusal(cmd),
        providerOfAccountId: (id) => S.providerOfAccountId(id),
        accountProviderOf: (v) => S.accountProviderOf(v)
      };
    } catch {}
  }
  });
})();
