'use strict';

// Adversarial #109: the newest copy per PC and per session is kept (owner 2026-12-12: "the side bar is lagging a bit
// ... the linked session moved randomly, also inside the session part of the texts disappear for a few seconds then
// appear again"). A PC's session list and a session's history come over a live link and, every 60 s, from the store,
// whose copy was written earlier and covers other ground (js/transport.js, "The newest copy per PC and per
// session"). The PC's clock here runs an hour behind this device's: only the PC's own times are compared.
//   0. The state saved before the page was closed is shown at start; a PC's first copy then replaces it whole.
//   1. Older store copies (the shared list, the PC's own entry with its time as text, the session's last 14 messages
//      with long text cut): the running linked session stays under its plan and the open chat keeps every message
//      and all of its text. The store still supplies a field the live list does not carry, and replaces none it does.
//   2. Store copies of the same time change nothing.
//   3. A store copy dated later while the live list is live (a PC stamps it seconds after it reads its rows): the
//      live list keeps its word on the sessions it lists (the running session's plan and name) unless the store's
//      row shows later activity; the store's new session is added, the session only the live list has stays, a
//      field the live list carries is not replaced, and the open chat (a PC answered within two minutes) is left
//      alone.
//   4. Two minutes without a live list: the later store copy speaks (a session the PC's later list does not have
//      goes, its fields are taken) and the later stored history is taken.
//   5. Stored after stored: an older copy only fills a missing field, a copy that carries no time and a history
//      with no messages change nothing, a fuller history of the same time is taken. A history with the finished
//      answer is taken though its time is earlier than the copy made while the run went on; one from before the
//      run is not; one with a later message is.
//   6. A store copy fills gaps: a session with no history here, a PC this page holds no list for.
//   7. A live list dated before the store copy held leaves that copy's sessions in; a later live list is the last
//      word. A PC's answer is always taken.
//   8. The relay's saved copies: an older saved list changes nothing, a later one is used, a PC with no list gets
//      its saved one; a saved history replaces no answer a PC gave in the last two minutes. An older shared list
//      still brings the release pills its PC decided for another PC's sessions.
//   9. A stand-in row drawn from a stream keeps the name and place the list last gave the session (under its plan);
//      a newer stored history never replaces one that is streaming; a session the owner unlinked stays unlinked; a
//      session no list showed is drawn as before; a name the owner just gave it comes first.
//  10. Behind a live list the store supplies what that list does not carry: a session below its last row (kept when
//      the next live list comes), a field no live frame has (kept current, never taken back by an older copy). A
//      session the PC no longer lists, a draft, and a value for a field the live list says is empty stay out; a
//      field the store says is empty is cleared. A store copy dated later drops no session of a live list; two
//      minutes after the last live list, of that list's own sessions only the archived one and the one below the
//      store's cut stay.
//  11. A PC whose clock was set back leaves a store copy dated after everything it sends next: the live list still
//      speaks for its sessions, and store copies stamped by the corrected clock are used again; the same for a PC
//      seen only through the store.
//  12. Over the Edge socket, a list the relay replays from its saved copies (`cached`) is a saved copy, not a live
//      one; a live frame after it is taken.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState109 = srv.mockStatePayload;
    const pc0 = Date.now() - 3600000;
    const t = (ms) => pc0 + ms;
    const DEV = 'host-109';
    const DEV2 = 'host-109-b';
    const DEV3 = 'host-109-c';
    const PLAN = 'b1090001-0000-4000-8000-000000000001';
    const KID = 'b1090002-0000-4000-8000-000000000002';
    const OTHER = 'c1090001-0000-4000-8000-000000000001';
    const LATE = 'd1090001-0000-4000-8000-00000000000d';
    const PEER = 'e1090001-0000-4000-8000-00000000000e';
    const SAVED = 'e1090002-0000-4000-8000-00000000000e';
    const FRESH = 'f1090001-0000-4000-8000-00000000000f';
    const TAILROW = 'a1090001-0000-4000-8000-00000000000a';
    const OLD = 'a1090002-0000-4000-8000-00000000000a';
    const GONE = 'a1090003-0000-4000-8000-00000000000a';
    const ARCH = 'a1090004-0000-4000-8000-00000000000a';
    const RUN = 'a1090005-0000-4000-8000-00000000000a';
    const PINNED = 'a1090006-0000-4000-8000-00000000000a';
    const DEEP = 'a1090007-0000-4000-8000-00000000000a';
    const PINOLD = 'a1090008-0000-4000-8000-00000000000a';
    const RUN2 = 'a1090009-0000-4000-8000-00000000000a';
    const STALEPIN = 'a109000a-0000-4000-8000-00000000000a';
    const PEER2 = 'e1090003-0000-4000-8000-00000000000e';
    const KID_TITLE = 'Context: [Plan: Plan 109] build the first unit';
    const TAIL = 'TAIL-MARK-109';
    const short = (id) => id.slice(0, 8);
    const ids = (...list) => list.map(short).sort();
    const done = { status: 'completed', category: 'completed' };
    const planRow = { id: PLAN, title: 'Plan 109', provider: 'claude', group: 'g109', at: t(-60000), deviceId: DEV, open: true, ...done };
    const kidRow = { id: KID, title: KID_TITLE, provider: 'claude', group: 'g109', parentId: PLAN, parentUpdatedAt: t(-50000), at: t(-1000), deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
    const otherRow = { id: OTHER, title: 'Other 109', provider: 'claude', at: t(-40000), deviceId: DEV, open: true, ...done };
    const lateRow = { id: LATE, title: 'Late 109', provider: 'claude', at: t(29000), deviceId: DEV, open: true, ...done };
    const peerRow = { id: PEER, title: 'Peer 109', provider: 'claude', at: t(-30000), deviceId: DEV2, open: true, ...done };
    const savedRow = { id: SAVED, title: 'Saved 109', provider: 'claude', at: t(-30000), deviceId: DEV3, open: true, ...done };
    // The last row of the PC's list as its live link carries it (unpinned rows go by last activity).
    const tailRow = { id: TAILROW, title: 'Tail 109', provider: 'claude', at: t(-100000), deviceId: DEV, ...done };
    const oldRow = { id: OLD, title: 'Old grouped 109', provider: 'claude', group: 'g109', at: t(-900000), deviceId: DEV, ...done };
    const goneRow = { id: GONE, title: 'Gone 109', provider: 'claude', at: t(-50000), deviceId: DEV, ...done };
    const draftRow = { id: 'draft-new-109', draft: true, title: 'Draft 109', provider: 'claude', at: t(-950000), deviceId: DEV, ...done };
    const liveDraftRow = { id: 'draft-direct-109', draft: true, title: 'Starting 109', provider: 'claude', at: t(103000), deviceId: DEV, status: 'working', dot: 'running', category: 'working' };
    const storeDraftRow = { id: 'draft-queued-109', draft: true, title: 'Queued 109', provider: 'claude', at: t(104500), deviceId: DEV, status: 'working', dot: 'running', category: 'working' };
    // Ungrouped and not open, older than Tail: below the store's own cut when the store keeps Tail as its last row.
    const deepRow = { id: DEEP, title: 'Deep 109', provider: 'claude', at: t(-150000), deviceId: DEV, ...done };
    const peer2Row = { id: PEER2, title: 'Peer two 109', provider: 'claude', at: t(-20000), deviceId: DEV2, open: true, ...done };
    const archRow = { id: ARCH, title: 'Archived 109', provider: 'claude', archived: true, at: t(-60000), deviceId: DEV, ...done };
    const baseRows = [planRow, kidRow, otherRow];
    // Pinned long ago: a PC lists its pinned sessions first, so this one says nothing of where the list ends.
    const pinnedOldRow = { id: PINOLD, title: 'Pinned long ago 109', provider: 'claude', pinned: true, pinnedAt: t(-3000000), pinUpdatedAt: t(-3000000), at: t(-3000000), deviceId: DEV, ...done };
    // Pinned when an older store copy was written, unpinned since: the live list (which has every pinned session)
    // no longer has it.
    const stalePinnedRow = { id: STALEPIN, title: 'Unpinned since 109', provider: 'claude', pinned: true, pinnedAt: t(-960000), pinUpdatedAt: t(-960000), at: t(-950000), deviceId: DEV, ...done };
    const topRows = [planRow, kidRow, otherRow, tailRow, pinnedOldRow];
    const TOP = [PLAN, KID, OTHER, TAILROW, PINOLD];
    const mkState = (rows, at, dev = DEV, extra = {}) => ({
      ...(at === null ? {} : { generatedAt: at }),
      device: { id: dev, name: `Build PC ${dev}`, online: true },
      providers: {
        antigravity: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'antigravity:default', email: 'dev@example.com', active: true }] },
        claude: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'claude:default', email: 'dev@example.com', active: true }] }
      },
      groups: [{ id: 'g109', name: 'Plan group 109' }],
      rows,
      ...extra
    });
    // The session's history as its PC answers: 30 messages, the last one long, its end past every stored cut.
    const fullMsgs = Array.from({ length: 30 }, (_, i) => ({
      id: `m109-${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      createdAt: new Date(t(-(30 - i) * 60000)).toISOString(),
      text: i === 0 ? 'HEAD-MARK-109 the first prompt' : i === 29 ? `Long answer 109 ${'lorem ipsum '.repeat(740)}${TAIL}` : `Message ${i} of the session`,
      toolCalls: []
    }));
    const threadOf = (messages, updatedAt, extra = {}) => ({
      id: KID,
      provider: 'claude',
      deviceId: DEV,
      title: KID_TITLE,
      status: 'working',
      ...(updatedAt === null ? {} : { updatedAt }),
      messages,
      ...extra
    });
    const U0 = t(-500);
    const fullThread = (updatedAt = U0) => threadOf(fullMsgs, updatedAt);
    // As the store holds it: the last `keep` messages, text cut at 4000.
    const cutMsgs = (msgs, keep = 14) => msgs.slice(-keep).map((m) => ({ ...m, text: String(m.text).slice(0, 4000) }));
    const newerMsgs = [...fullMsgs, { id: 'm109-30', role: 'user', createdAt: new Date(t(29000)).toISOString(), text: 'NEWER-109 a follow-up', toolCalls: [] }];

    const waitCond = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(`({ log: (window.__l109Log || []).slice(-6), calls: (window.__s109 || {}).calls, ws: window.__theoWsDeltaStats, rows: ((window.__theoTestWs.getState() || {}).rows || []).map((r) => r.id.slice(0, 8)) })`).catch(() => null);
      throw new Error(`Adversarial #109 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    // Every layout the session list shows, as "group:[ids]" with linked rows marked ">".
    const layoutJs = `Array.from(document.querySelectorAll('#ide-sidebar-tree [data-ide-group]')).map((g) => g.dataset.ideGroup + ':[' + Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || '').slice(0, 8)).join(',') + ']').join(' ')`;
    const groupOf = (gid) => evalJs(`(() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="${gid}"]'); return g ? Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || '').slice(0, 8)) : null; })()`);
    const rowTitle = (id) => evalJs(`(() => { const r = document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${id}"]'); return r ? (r.textContent || '').replace(/\\s+/g, ' ').trim() : null; })()`);
    const rowDrawn = (id) => `Boolean(document.querySelector('#ide-sidebar-tree .ide-tree-row[data-ide-open-session="${id}"]'))`;
    const liveList = (rows, at, dev = DEV, extra = {}) =>
      evalJs(`((st, dev) => { window.__theoIngestHostState(st, dev); return true; })(${JSON.stringify(mkState(rows, at, dev, extra))}, ${JSON.stringify(dev)})`);
    const liveThread = (threadObj) =>
      evalJs(`((t) => { window.__theoIngestThreadDetailFrame({ type: 'thread_detail', threadId: t.id, thread: t }); return true; })(${JSON.stringify(threadObj)})`);
    const storedThread = (id, threadObj, opts = {}) =>
      evalJs(`((id, t, opts) => { window.__theoMergeRemoteThreads({ [id]: t }, opts); return true; })(${JSON.stringify(id)}, ${JSON.stringify(threadObj)}, ${JSON.stringify(opts)})`);
    // This device's clock, moved on for the page (the two minutes without a live copy).
    const advance = (ms) =>
      evalJs(`((ms) => { if (!window.__l109RealNow) { window.__l109RealNow = Date.now; window.__l109Skew = 0; Date.now = () => window.__l109RealNow() + window.__l109Skew; } window.__l109Skew += ms; return true; })(${ms})`);
    // One read of the store, as the 60 s read and a forced sync make it.
    const storeRead = async (docs, label) => {
      const before = await evalJs(`((docs) => { window.__s109.docs = docs; return window.__s109.calls; })(${JSON.stringify(docs)})`);
      await evalJs(`window.__theoTestWs.syncData({ force: true }).then(() => true)`);
      await waitCond(`window.__s109.calls > ${before}`, `store read: ${label}`);
      await sleep(120);
    };
    const history = (id) =>
      evalJs(`((id) => {
        const t = window.__theoTestWs.getThreadsCache()[id] || {};
        const msgs = (t.messages || []).filter((m) => m && !m.isStreaming && !m.optimistic);
        return {
          count: msgs.length,
          first: msgs.length ? String(msgs[0].text || '').slice(0, 13) : '',
          last: msgs.length ? String(msgs[msgs.length - 1].text || '').slice(0, 60) : '',
          tail: msgs.some((m) => String(m.text || '').endsWith(${JSON.stringify(TAIL)})),
          newer: msgs.some((m) => String(m.text || '').startsWith('NEWER-109')),
          shown: (document.getElementById('chat-stream')?.textContent || '').includes(${JSON.stringify(TAIL)}),
          dropped: window.__c109 ? window.__c109.dropped : -1
        };
      })(${JSON.stringify(id)})`);
    const kidHistory = async () => {
      const { last: _last, ...rest } = await history(KID);
      return rest;
    };
    // The list held for the PC itself (before the lists of every PC are joined): one field of it, and its row ids.
    const held = (key) => evalJs(`((dev, key) => { const c = window.__theoHeldHostCopy(dev); return c ? { has: Object.prototype.hasOwnProperty.call(c, key), value: c[key] === undefined ? null : c[key], rows: c.rows.map((id) => id.slice(0, 8)).sort() } : null; })(${JSON.stringify(DEV)}, ${JSON.stringify(key)})`);
    const heldRows = async () => (await held('rows')).rows;
    const tokens = async () => Number((await held('summary')).value?.week?.tokens || 0);
    const listIds = () => evalJs(`((window.__theoTestWs.getState() || {}).rows || []).map((r) => r.id.slice(0, 8)).sort()`);
    const kept = { count: 30, first: 'HEAD-MARK-109', tail: true, newer: false, shown: true, dropped: 0 };
    const planFamily = [short(PLAN), `>${short(KID)}`];
    const strays = async () => (await evalJs('window.__l109Log.slice()')).filter((s) => !s.includes(`g109:[${short(PLAN)},>${short(KID)}`));
    const storeDocs = ({ shared, own, thread, extra = {} }) => ({
      ...(shared ? { state: { snapshot: shared } } : {}),
      device_states: { ...(own ? { [DEV]: { updatedAt: Date.now(), device: { id: DEV, name: `Build PC ${DEV}` }, snapshot: own } } : {}), ...(extra.device_states || {}) },
      threads: { ...(thread ? { [KID]: thread } : {}), ...(extra.threads || {}) }
    });

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      // The state this page saved before it was closed: every PC's sessions in one list.
      srv.mockStatePayload = mkState([...baseRows, peerRow], t(-600000), DEV, { bootProbe109: 'saved' });
      await evalJs(`((snap, storeUrl) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_remote_outbox_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: '${KID}',
          openEditorTabs: ['${PLAN}', '${KID}', '${OTHER}'],
          sidebarFilter: 'all',
          theme: 'dark',
          themeUserSet: true,
          cloudUrl: storeUrl,
          cloudKey: 'mock-cloud-key-109'
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)}, ${JSON.stringify(`${baseUrl}/mock-store-109`)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length >= 4 && Boolean(window.__theoIngestThreadDetailFrame)`, 'boot list');
      // The store: an in-page stand-in that hands over the documents the check sets. No PC answers on a local link.
      await evalJs(`(() => {
        window.__s109 = { docs: {}, calls: 0 };
        window.__origFetch109 = window.fetch;
        window.fetch = async (url, init) => {
          const u = String(url || '');
          const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
          if (u.includes('/mock-store-109')) {
            let b = {};
            try { b = JSON.parse(String(init?.body || '{}')); } catch {}
            if (b.op !== 'get_theo') return json({ ok: true, docs: {} });
            window.__s109.calls += 1;
            return json({ ok: true, serverTime: new Date().toISOString(), docs: JSON.parse(JSON.stringify(window.__s109.docs)) });
          }
          if (u.includes('/api/ping') || u.includes('/api/state')) return json({}, 404);
          return window.__origFetch109(url, init);
        };
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = true;
        window.__theoTestWs.disconnectAll?.();
        return true;
      })()`);

      // 0. The saved state is shown until a PC's first copy comes; that copy is then used whole: nothing of the saved
      //    state (another PC's session, an old field) stands in its way.
      assert.ok((await listIds()).includes(short(PEER)), '#109 the saved state is shown at start');
      await storeRead(storeDocs({ own: mkState(baseRows, t(-90000), DEV, { bootProbe109: 'store' }) }), 'the first copy after start');
      assert.deepStrictEqual([await heldRows(), (await held('bootProbe109')).value], [ids(PLAN, KID, OTHER), 'store'], '#109 a first copy after start replaces the saved state whole');

      // The live link: the PC's list, and its answer for the open session.
      await liveList(baseRows, t(0), DEV, { summary: { week: { tokens: 1090 } } });
      await liveThread(fullThread());
      await waitCond(`(document.getElementById('chat-stream')?.textContent || '').includes(${JSON.stringify(TAIL)})`, 'the open chat shows the whole last answer');
      assert.deepStrictEqual(await groupOf('g109'), planFamily, '#109 the running session sits under its plan');
      await evalJs(`(() => {
        window.__l109Log = [];
        let last = '';
        const rec = () => { const s = ${layoutJs}; if (s !== last) { last = s; window.__l109Log.push(s); } };
        window.__l109Obs = new MutationObserver(rec);
        window.__l109Obs.observe(document.getElementById('ide-sidebar-tree'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-ide-open-session'] });
        rec();
        // The open chat: counts every change that left it without the end of the last answer.
        window.__c109 = { dropped: 0 };
        const stream = document.getElementById('chat-stream');
        window.__c109Obs = new MutationObserver(() => { if (!(stream.textContent || '').includes(${JSON.stringify(TAIL)})) window.__c109.dropped += 1; });
        window.__c109Obs.observe(stream, { subtree: true, childList: true, characterData: true });
        return true;
      })()`);
      assert.deepStrictEqual(await kidHistory(), kept, '#109 the PC\'s answer is held whole');

      // 1. Older store copies: the shared list and the PC's own entry (its time as text) do not have the running
      //    session yet; the stored history is the last 14 messages with the long answer cut.
      await storeRead(
        storeDocs({
          shared: mkState([planRow, otherRow], t(-45000)),
          own: mkState([planRow, otherRow], new Date(t(-40000)).toISOString(), DEV, { fillProbe109: 'filled', summary: { week: { tokens: 5 } } }),
          thread: threadOf(cutMsgs(fullMsgs), U0 - 30000)
        }),
        'older copies'
      );
      assert.deepStrictEqual(await strays(), [], '#109 an older store copy never moved the running session out from under its plan');
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER), '#109 the live list is kept over an older store copy');
      assert.deepStrictEqual(await kidHistory(), kept, '#109 an older stored history left the open chat whole: every message, all of its text, never out of view');
      assert.deepStrictEqual([(await held('fillProbe109')).value, await tokens()], ['filled', 1090], '#109 the store copy supplies a field the live list does not carry and replaces none it does');

      // 2. Store copies of the same time.
      await storeRead(
        storeDocs({ shared: mkState([planRow, otherRow], t(0)), own: mkState([planRow, otherRow], t(0)), thread: threadOf(cutMsgs(fullMsgs), U0) }),
        'same-time copies'
      );
      assert.deepStrictEqual(await strays(), [], '#109 a store copy of the same time changed nothing in the list');
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER), '#109 a store copy of the same time leaves the live list as it is');
      assert.deepStrictEqual(await kidHistory(), kept, '#109 a cut-down stored history of the same time changed nothing');

      // 3. A store copy dated later while the live list is live. A PC stamps a store copy some seconds after it reads
      //    its rows, so this one still has the running session's earlier name and no plan; it shows later activity on
      //    the plan, has a new session, lacks one of the live list's, and has another value for a field the live list
      //    carries.
      const staleKid = { ...kidRow, title: 'An earlier name 109', parentId: '', parentUpdatedAt: t(-55000) };
      const planMoved = { ...planRow, title: 'Plan 109, moved on', at: t(25000) };
      const laterDocs = storeDocs({
        shared: mkState([planMoved, staleKid, lateRow], t(29500)),
        own: mkState([planMoved, staleKid, lateRow], t(30000), DEV, { summary: { week: { tokens: 7 } } }),
        thread: threadOf(cutMsgs(newerMsgs), U0 + 30000)
      });
      await storeRead(laterDocs, 'later copies behind a live list');
      await waitCond(rowDrawn(LATE), 'the later store copy\'s new session is drawn');
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER, LATE), '#109 a later store copy adds its sessions and drops none of a live list');
      assert.deepStrictEqual(await strays(), [], '#109 the running session stayed under its plan while the store copy dated later came in');
      assert.ok((await rowTitle(KID)).includes('build the first unit'), '#109 a live list keeps its word on a session over a store copy dated later');
      assert.ok((await rowTitle(PLAN)).includes('moved on'), '#109 the store copy\'s row is used where it shows later activity');
      assert.strictEqual(await tokens(), 1090, '#109 a field the live list carries is not replaced within two minutes of that list');
      assert.deepStrictEqual(await kidHistory(), kept, '#109 a later stored history waits while the PC answered in the last two minutes');

      // 4. Two minutes without a live list or a PC's answer: the later store copy is the newest word there is.
      await evalJs(`(() => { try { window.__c109Obs.disconnect(); } catch {} return true; })()`);
      await advance(121000);
      await storeRead(laterDocs, 'later copies two minutes on');
      await waitCond(`!${rowDrawn(OTHER)}`, 'the session the later list does not have leaves');
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, LATE), '#109 two minutes after the last live list, a session the PC\'s later list does not have is gone');
      assert.deepStrictEqual([...(await groupOf('g109'))].sort(), [short(PLAN), short(KID)].sort(), '#109 two minutes after the last live list the later store copy speaks for the sessions it lists (here: no plan link)');
      assert.strictEqual(await tokens(), 7, '#109 two minutes after the last live list the later store copy\'s fields are taken');
      const taken4 = await kidHistory();
      assert.deepStrictEqual({ count: taken4.count, newer: taken4.newer }, { count: 14, newer: true }, `#109 the later stored history is taken: ${JSON.stringify(taken4)}`);
      await storeRead(storeDocs({ own: mkState([planRow, kidRow, otherRow, lateRow], t(31000)) }), 'a still later store copy');
      await waitCond(rowDrawn(OTHER), 'the session is back with the still later store copy');
      assert.deepStrictEqual(await groupOf('g109'), planFamily, '#109 a later store copy puts the session back under its plan');

      // 5. Stored after stored: older, then without any time, then no messages, then a fuller copy of the same time.
      await storeRead(
        storeDocs({ shared: mkState([planRow, otherRow], t(9000)), own: mkState([planRow, otherRow], t(10000), DEV, { fillOld109: 'filled', fillProbe109: 'older' }), thread: threadOf(cutMsgs(fullMsgs), U0 + 10000) }),
        'an older store copy after a later one'
      );
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER, LATE), '#109 an older store copy does not replace a later one');
      assert.deepStrictEqual([(await held('fillOld109')).value, (await held('fillProbe109')).value], ['filled', 'filled'], '#109 an older store copy only fills a field that is missing');
      assert.strictEqual((await kidHistory()).newer, true, '#109 an older stored history does not replace a later stored one');
      const timelessDocs = storeDocs({ own: mkState([planRow, otherRow], null), thread: threadOf(cutMsgs(fullMsgs), null) });
      delete timelessDocs.device_states[DEV].updatedAt;
      await storeRead(timelessDocs, 'store copies with no time at all');
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER, LATE), '#109 a store copy that carries no time replaces nothing held');
      assert.strictEqual((await kidHistory()).newer, true, '#109 a stored history that carries no time replaces nothing held');
      await storeRead(storeDocs({ thread: threadOf([], U0 + 200000) }), 'a later stored history with no messages');
      assert.deepStrictEqual({ count: (await kidHistory()).count, newer: (await kidHistory()).newer }, { count: 14, newer: true }, '#109 a stored copy with no messages never empties the history held');
      await storeRead(storeDocs({ thread: threadOf(cutMsgs(newerMsgs, 22), U0 + 30000) }), 'a fuller stored history of the same time');
      assert.strictEqual((await kidHistory()).count, 22, '#109 a fuller stored copy of the same time is taken (the PC wrote it for a session asked through the store)');
      // 5b. A session seen only through the store. A PC dates a running session's history by its run and an idle
      //     one by its transcript, so the copy with the finished answer carries an earlier time.
      const runAt = t(40000);
      const ask = { id: 'r109-u', role: 'user', createdAt: new Date(runAt - 1000).toISOString(), text: 'Is it live?', toolCalls: [] };
      const answer = (text) => ({ id: 'r109-a', role: 'assistant', createdAt: new Date(runAt).toISOString(), text, toolCalls: [] });
      const before = { id: 'r109-p', role: 'assistant', createdAt: new Date(runAt - 60000).toISOString(), text: 'The turn before', toolCalls: [] };
      const runThread = (msgs, status, updatedAt) => ({ id: RUN, provider: 'claude', deviceId: DEV, title: 'Run 109', status, updatedAt, messages: msgs });
      await storedThread(RUN, runThread([before, ask, answer('Yes, the release')], 'working', runAt + 5400));
      await storedThread(RUN, runThread([before], 'completed', runAt - 60000));
      assert.strictEqual((await history(RUN)).last, 'Yes, the release', '#109 a stored history from before the run does not replace the running one');
      await storedThread(RUN, runThread([before, ask, answer('Yes, the release is live and its checks passed')], 'completed', runAt + 5000));
      assert.strictEqual((await history(RUN)).last, 'Yes, the release is live and its checks passed', '#109 the stored history with the finished answer is taken though it is dated before the copy made while the run went on');
      await storedThread(RUN, runThread([before, ask, answer('Yes, the release')], 'working', runAt + 4000));
      assert.strictEqual((await history(RUN)).last, 'Yes, the release is live and its checks passed', '#109 an earlier copy of the run does not come back over the finished answer');
      // The same finished answer in a shorter copy with an earlier time (a PC's time for an idle session steps back
      // when its run record goes): not later, so the fuller copy stays.
      await storedThread(RUN, runThread([ask, answer('Yes, the release is live and its checks passed')], 'completed', runAt + 3000));
      assert.strictEqual((await history(RUN)).count, 3, '#109 a shorter copy of the same finished answer, dated earlier, replaces nothing');
      const next = { id: 'r109-n', role: 'user', createdAt: new Date(runAt + 9000).toISOString(), text: 'And the next one?', toolCalls: [] };
      await storedThread(RUN, runThread([before, ask, answer('Yes, the release is live and its checks passed'), next], 'working', runAt + 4500));
      assert.strictEqual((await history(RUN)).last, 'And the next one?', '#109 a stored history with a later message is taken whatever its own time says');

      // A stream's own bubble is this page's, dated by this device's clock (an hour ahead of the PC's here): it is
      // not the newest message a PC wrote, so the stored copy with the PC's later message is taken.
      await evalJs(`((id, thread) => { window.__theoTestWs.getThreadsCache()[id] = { ...thread, messages: [...thread.messages, { id: 'stream-rk109', role: 'assistant', createdAt: new Date().toISOString(), text: 'Yes, the release is live and its checks passed, as far as this page heard', isStreaming: false }] }; return true; })(${JSON.stringify(RUN2)}, ${JSON.stringify({ ...runThread([ask], 'working', runAt), id: RUN2 })})`);
      await storedThread(RUN2, { ...runThread([ask, answer('Yes.')], 'completed', runAt), id: RUN2 });
      assert.strictEqual((await history(RUN2)).last, 'Yes.', '#109 an ended stream bubble of this page, dated by this device, does not hold back the PC\'s later message');

      // 6. Gaps: a session with no history here, and a PC this page holds no list for (its entry carries no time).
      await storeRead(
        storeDocs({
          extra: {
            threads: { [OTHER]: { id: OTHER, provider: 'claude', deviceId: DEV, title: 'Other 109', updatedAt: t(-40000), messages: [{ id: 'o109-0', role: 'user', text: 'GAP-109 other session', toolCalls: [] }] } },
            device_states: { [DEV2]: { device: { id: DEV2, name: 'Peer PC 109' }, snapshot: mkState([peerRow], null, DEV2) } }
          }
        }),
        'gaps'
      );
      const gaps = await evalJs(`(() => ({
        other: ((window.__theoTestWs.getThreadsCache()[${JSON.stringify(OTHER)}] || {}).messages || []).map((m) => m.text),
        peer: ((window.__theoTestWs.getState() || {}).rows || []).some((r) => r.id === ${JSON.stringify(PEER)})
      }))()`);
      assert.deepStrictEqual(gaps, { other: ['GAP-109 other session'], peer: true }, '#109 a store copy fills what this page does not hold: a session\'s history and another PC\'s list');

      // 7. Live again. A live list dated before the store copy held (t+31 s) leaves that copy's sessions in; a later
      //    live list is the last word. A PC's answer is always taken.
      await liveList(baseRows, t(20000));
      assert.deepStrictEqual(await heldRows(), ids(PLAN, KID, OTHER, LATE), '#109 a live list dated before the store copy held leaves that copy\'s sessions in');
      await liveList(baseRows, t(40000));
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER, PEER), '#109 a later live list is the last word on the PC\'s sessions');
      await liveThread(fullThread(U0 + 1000));
      const live7 = await kidHistory();
      assert.deepStrictEqual({ count: live7.count, tail: live7.tail, newer: live7.newer }, { count: 30, tail: true, newer: false }, '#109 a PC\'s answer replaces the stored history held, whatever its time');

      // 8. The relay's saved copies.
      await evalJs(`(() => { window.__l109Log.length = 0; return true; })()`);
      await evalJs(`((older, other, dev, dev3) => {
        window.__theoIngestSavedHostState(older, dev);
        window.__theoIngestSavedHostState(other, dev3);
        return true;
      })(${JSON.stringify(mkState([planRow, otherRow], t(5000)))}, ${JSON.stringify(mkState([savedRow], t(-90000), DEV3))}, ${JSON.stringify(DEV)}, ${JSON.stringify(DEV3)})`);
      await sleep(150);
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER, PEER, SAVED), '#109 the relay\'s older saved list changes nothing, and a PC with no list here gets its saved one');
      assert.deepStrictEqual(await strays(), [], '#109 the relay\'s older saved list never moved the running session');
      await storedThread(KID, threadOf(cutMsgs(fullMsgs), U0 - 60000), { markFresh: true, cached: true });
      await storedThread(KID, threadOf(cutMsgs(newerMsgs), U0 + 90000), { markFresh: true, cached: true });
      const saved8 = await kidHistory();
      assert.deepStrictEqual({ count: saved8.count, tail: saved8.tail, newer: saved8.newer }, { count: 30, tail: true, newer: false }, '#109 the relay\'s saved history replaces no answer the PC gave in the last two minutes');
      // Two minutes after the last live list, the relay's later saved list is used, and it is not a live one: a
      // store copy later still speaks alone at once, its fields too.
      await advance(121000);
      await evalJs(`((later, dev) => { window.__theoIngestSavedHostState(later, dev); return true; })(${JSON.stringify(mkState([planRow, kidRow, otherRow, lateRow], t(60000)))}, ${JSON.stringify(DEV)})`);
      await waitCond(rowDrawn(LATE), 'the relay\'s later saved list is drawn');
      assert.deepStrictEqual(await heldRows(), ids(PLAN, KID, OTHER, LATE), '#109 the relay\'s saved list is used when it is later than the list held');
      await storeRead(storeDocs({ own: mkState([planRow, otherRow], t(60500), DEV, { summary: { week: { tokens: 9 } } }) }), 'a store copy later than the saved list');
      assert.deepStrictEqual([await heldRows(), await tokens()], [ids(PLAN, OTHER), 9], '#109 behind the relay\'s saved list a later store copy speaks alone at once, its fields too');
      await liveList(baseRows, t(61000));
      // An older shared list from the store changes no row, but the release pills its PC decided for another PC's
      // sessions still come from it (a live link may carry a PC's own sessions only).
      await storeRead(
        storeDocs({
          shared: mkState(
            [planRow, otherRow, { ...peerRow, releaseMark: { cls: 'rel-live', glyph: 'live', text: 'Live 109', tip: 'Decided by the other PC' } }],
            t(15000),
            DEV,
            { rowReleaseMarks: 1 }
          )
        }),
        'an older shared list that carries release pills'
      );
      assert.deepStrictEqual(await listIds(), ids(PLAN, KID, OTHER, PEER, SAVED), '#109 the older shared list changes no row');
      const peerMark = await evalJs(`(((window.__theoTestWs.getState() || {}).rows || []).find((r) => r.id === ${JSON.stringify(PEER)}) || {}).releaseMark || null`);
      assert.strictEqual(peerMark && peerMark.text, 'Live 109', `#109 the release pill the shared list decided for another PC's session is still shown: ${JSON.stringify(peerMark)}`);
      await storeRead(
        storeDocs({
          shared: mkState(
            [planRow, otherRow, { ...peerRow, releaseMark: { cls: 'rel-stale', glyph: 'stale', text: 'Stale 109', tip: 'An earlier view' } }],
            t(14000),
            DEV,
            { rowReleaseMarks: 1 }
          )
        }),
        'a still older shared list with another pill'
      );
      const peerMarkAfter = await evalJs(`(((window.__theoTestWs.getState() || {}).rows || []).find((r) => r.id === ${JSON.stringify(PEER)}) || {}).releaseMark || null`);
      assert.strictEqual(peerMarkAfter && peerMarkAfter.text, 'Live 109', '#109 an older view of the release pills never replaces the one kept');

      // 9. The PC's own list drops the running session; its stream draws a stand-in.
      const stream = (id, prompt, placement = {}) =>
        evalJs(`((d) => { window.__theoHandleStreamDelta(d); return true; })(${JSON.stringify({ provider: 'claude', threadId: id, runKey: `rk109-${short(id)}`, status: 'working', prompt, deviceId: DEV, fullText: 'Working on it', ...placement })})`);
      const firstChild = 'b1090099-0000-4000-8000-000000000099';
      const launchLink = { parentId: PLAN, parentUpdatedAt: t(61000) };
      await stream(firstChild, 'New linked worker', launchLink);
      const firstParent = await evalJs(`window.__theoTestWs.getState().rows.find(r => r.id === '${firstChild}')?.parentId`);
      assert.strictEqual(firstParent, PLAN, '#109 the first stream frame already links a new worker');
      const dropAndStream = async (at, label) => {
        await liveList([planRow, otherRow], at);
        await waitCond(`!${rowDrawn(KID)}`, `the session leaves the list the PC sent (${label})`);
        await stream(KID, 'typed words 109', launchLink);
        await waitCond(rowDrawn(KID), `stand-in row drawn (${label})`);
      };
      await dropAndStream(t(62000), 'linked');
      assert.deepStrictEqual(await groupOf('g109'), planFamily, '#109 the stand-in row sits under the session\'s plan, where the list last had it');
      const standInTitle = await rowTitle(KID);
      assert.ok(standInTitle.includes('build the first unit') && !standInTitle.includes('typed words 109'), `#109 the stand-in row keeps the name the list gave the session: ${standInTitle}`);
      // A newer stored history while the session streams, the PC's last answer more than two minutes old: left out.
      await advance(121000);
      await evalJs(`((id) => { window.__theoTestWs.getLiveStreams().get(id).receivedAt = Date.now(); return true; })(${JSON.stringify(KID)})`);
      await storedThread(KID, threadOf(cutMsgs(newerMsgs), U0 + 120000));
      assert.strictEqual((await kidHistory()).count, 30, '#109 a newer stored history never replaces one that is streaming');
      // Unlinked by the owner, then dropped again: the stand-in is not put back under the plan.
      await liveList([planRow, { ...kidRow, parentId: '', parentUpdatedAt: t(62500) }, otherRow], t(63000));
      await waitCond(`JSON.stringify((() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="g109"]'); return g ? Array.from(g.querySelectorAll('.ide-tree-row')).filter((r) => r.classList.contains('is-sub-row')).length : -1; })()) === '0'`, 'the unlinked session is drawn unlinked');
      await dropAndStream(t(64000), 'unlinked');
      const unlinkedFamily = await groupOf('g109');
      assert.ok(unlinkedFamily.includes(short(KID)) && !unlinkedFamily.includes(`>${short(KID)}`), `#109 a session the owner unlinked comes back unlinked, in its group: ${JSON.stringify(unlinkedFamily)}`);
      // A session no list ever showed: drawn as before, by what the stream says.
      await stream(FRESH, 'never listed 109');
      await waitCond(rowDrawn(FRESH), 'unlisted session drawn');
      assert.ok(((await groupOf('ungrouped')) || []).includes(short(FRESH)), '#109 a session no list showed is drawn ungrouped');
      assert.ok((await rowTitle(FRESH)).includes('never listed 109'), '#109 a session no list showed is named by its stream');
      // A name the owner gave the session a moment ago, not yet confirmed by its PC, comes first.
      await evalJs(`((id) => { window.__theoTestWs.noteRowOverride(id, { title: 'Renamed 109' }); return true; })(${JSON.stringify(KID)})`);
      await dropAndStream(t(65000), 'renamed');
      assert.ok((await rowTitle(KID)).includes('Renamed 109'), '#109 the stand-in row takes the name the owner just gave the session');
      // A pinned session keeps its pin and group on the stand-in; an unpin, then an archive, the owner just made
      // come first (an archived session takes nothing from its old row).
      const pinRow = { id: PINNED, title: 'Pinned 109', provider: 'claude', group: 'g109', pinned: true, pinnedAt: t(-5000), pinUpdatedAt: t(-5000), at: t(-3000), deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
      const standIn = (id) => evalJs(`((id) => { const r = ((window.__theoTestWs.getState() || {}).rows || []).find((x) => x.id === id); return r ? { title: r.title, group: r.group || '', pinned: Boolean(r.pinned) } : null; })(${JSON.stringify(id)})`);
      const override = (id, patch) => evalJs(`((id, patch) => { window.__theoTestWs.noteRowOverride(id, patch); return true; })(${JSON.stringify(id)}, ${JSON.stringify(patch)})`);
      const dropPinned = async (at) => {
        await liveList([planRow, otherRow], at);
        assert.strictEqual(await standIn(PINNED), null, '#109 the pinned session is not in the list the PC sent');
        await stream(PINNED, 'typed pinned 109');
        return standIn(PINNED);
      };
      await liveList([planRow, otherRow, pinRow], t(66000));
      assert.deepStrictEqual(await dropPinned(t(67000)), { title: 'Pinned 109', group: 'g109', pinned: true }, '#109 the stand-in row keeps the session\'s pin and group');
      await override(PINNED, { pinned: false, pinnedAt: 0, pinUpdatedAt: t(67500) });
      assert.deepStrictEqual(await dropPinned(t(68000)), { title: 'Pinned 109', group: 'g109', pinned: false }, '#109 an unpin the owner just made comes first on the stand-in row');
      await override(PINNED, { archived: true });
      assert.deepStrictEqual(await dropPinned(t(69000)), { title: 'typed pinned 109', group: '', pinned: false }, '#109 a session the owner just archived takes nothing from its old row');
      await evalJs(`(() => { window.__theoTestWs.getLiveStreams().clear(); return true; })()`);

      // 10. What the live list does not carry still comes from the store. The live list is the top of the PC's list
      //     (its last row here: Tail); the store copy, older than it, also holds an old grouped session below that
      //     row, a session newer than that row which the PC no longer lists, a draft, a field no live frame has, and
      //     a value for a field the live list says is empty.
      await liveList(topRows, t(100000), DEV, { liveSays109: null });
      await storeRead(
        storeDocs({
          shared: mkState([planRow, otherRow], t(97500), DEV, { releaseLine109: 'one', signIn109: { active: true } }),
          own: mkState([planRow, otherRow, tailRow, oldRow, goneRow, draftRow, stalePinnedRow], t(98000), DEV, { liveSays109: 'stored' })
        }),
        'a store copy behind a live list'
      );
      await waitCond(rowDrawn(OLD), 'the session below the live list is drawn');
      assert.deepStrictEqual(await heldRows(), ids(...TOP, OLD), '#109 behind a live list the store copy adds the session below its last unpinned row, never one the PC no longer lists, never a draft, never a pinned one the live list lacks');
      assert.strictEqual((await held('releaseLine109')).value, 'one', '#109 a field no live frame carries comes from the store\'s shared list');
      assert.deepStrictEqual((await held('signIn109')).value, { active: true }, '#109 so does a sign-in in progress');
      const says = await held('liveSays109');
      assert.deepStrictEqual([says.has, says.value], [true, null], '#109 a field the live list says is empty is not replaced by a stored value');
      await evalJs(`(() => { window.__l109Log.length = 0; return true; })()`);
      await liveList(topRows, t(102000), DEV, { liveSays109: null });
      await sleep(150);
      assert.ok((await heldRows()).includes(short(OLD)), '#109 the next live list keeps the session below it');
      assert.deepStrictEqual((await evalJs('window.__l109Log.slice()')).filter((s) => !s.includes(short(OLD))), [], '#109 the session below the live list never left the sidebar when the next live list came');
      // The shared list is the coordinator's whole view: another PC's session, and the fleet's PCs (a third PC is
      // off now). Its own entry follows it in the same read.
      assert.strictEqual((await evalJs(`(window.__theoFleetDevice(${JSON.stringify(DEV3)}) || {}).online`)), true, '#109 the other PC is online before the shared list says otherwise');
      await storeRead(
        storeDocs({
          shared: mkState([planRow, otherRow, peerRow], t(101000), DEV, { releaseLine109: 'two', signIn109: null, devices: [{ id: DEV, name: `Build PC ${DEV}`, online: true }, { id: DEV3, name: 'Saved PC 109', online: false }] }),
          own: mkState([planRow, otherRow, tailRow, oldRow], t(101500))
        }),
        'a later store copy behind the live list'
      );
      assert.strictEqual((await held('releaseLine109')).value, 'two', '#109 a later store copy keeps that field current');
      const signIn = await held('signIn109');
      assert.deepStrictEqual([signIn.has, signIn.value], [true, null], '#109 a later store copy clears a field it says is empty (a sign-in that ended)');
      assert.deepStrictEqual(await heldRows(), ids(...TOP, OLD), '#109 another PC\'s session on the shared list is not left in this PC\'s list');
      const fleet = await evalJs(`((dev, dev2) => ({ off: (window.__theoFleetDevice(dev2) || {}).online, listed: ((window.__theoHeldHostCopy(dev) || {}).devices || []).map((d) => d.id + ':' + d.online).join(',') }))(${JSON.stringify(DEV)}, ${JSON.stringify(DEV3)})`);
      assert.deepStrictEqual(fleet, { off: false, listed: `${DEV}:true,${DEV3}:false` }, '#109 behind a live list the store\'s shared list still says which PCs are on');
      await storeRead(storeDocs({ shared: mkState([planRow, otherRow], t(99000), DEV, { releaseLine109: 'three', signIn109: { active: true }, devices: [{ id: DEV3, name: 'Saved PC 109', online: true }] }) }), 'an older store copy behind the live list');
      assert.deepStrictEqual([(await held('releaseLine109')).value, (await held('signIn109')).value], ['two', null], '#109 an older store copy takes no field back, a cleared one included');
      assert.strictEqual((await evalJs(`(window.__theoFleetDevice(${JSON.stringify(DEV3)}) || {}).online`)), false, '#109 an older store copy\'s fleet list is left out');
      // A shared list left in the store long ago (its PC stopped writing it): never taken for a clock set back.
      await storeRead(storeDocs({ shared: mkState([planRow, otherRow], t(-500000), DEV, { releaseLine109: 'four', devices: [{ id: DEV3, name: 'Saved PC 109', online: true }] }) }), 'a shared list from long ago');
      assert.deepStrictEqual([(await held('releaseLine109')).value, (await evalJs(`(window.__theoFleetDevice(${JSON.stringify(DEV3)}) || {}).online`))], ['two', false], '#109 a shared list from long ago changes nothing');
      // The store keeps its own choice of sessions: the ones it always keeps (grouped, pinned, open, running), the
      // newest of the rest (here down to Tail) and at most 20 archived ones. A store copy dated later drops no row
      // of a live list, its draft included, and adds no draft of its own. Two minutes after the last live list the
      // live list's sessions that the store would hold if the PC still listed them are gone (a running one, a pinned
      // one, one newer than Tail) with its draft; the archived one and the one below the store's cut stay.
      await liveList([...topRows, archRow, liveDraftRow, deepRow, goneRow], t(104000));
      const afterLive = storeDocs({ own: mkState([planRow, otherRow, tailRow, oldRow, storeDraftRow], t(105000)) });
      await storeRead(afterLive, 'a store copy dated later, without six of the live list\'s rows');
      assert.deepStrictEqual(await heldRows(), ids(...TOP, OLD, ARCH, DEEP, GONE, liveDraftRow.id), '#109 a store copy dated later drops no row of a live list, its draft included, and adds no draft');
      await advance(121000);
      await storeRead(afterLive, 'the same store copy two minutes on');
      assert.deepStrictEqual(await heldRows(), ids(PLAN, OTHER, TAILROW, OLD, ARCH, DEEP, storeDraftRow.id), '#109 two minutes after the last live list its archived session and the one below the store\'s cut stay; the running one, the pinned one, the one the store would hold and the draft are gone');

      // 11. The PC's clock was set back after it wrote a store copy: the live list that comes next is dated long
      //     before that copy and still speaks for its sessions; store copies by the corrected clock follow.
      await storeRead(storeDocs({ own: mkState([planRow, otherRow], t(900000)) }), 'a store copy stamped by a clock later set back');
      assert.deepStrictEqual(await heldRows(), ids(PLAN, OTHER, TAILROW, ARCH, DEEP, GONE), '#109 the store copy dated latest speaks for the sessions it lists (it shows no cut, so the others stay)');
      await liveList(topRows, t(106000));
      assert.deepStrictEqual(await heldRows(), ids(...TOP), '#109 a live list speaks for its sessions under a store copy dated long after it');
      await storeRead(storeDocs({ own: mkState([planRow, kidRow, otherRow, tailRow, oldRow], t(107000)) }), 'a store copy stamped by the corrected clock');
      assert.deepStrictEqual(await heldRows(), ids(...TOP, OLD), '#109 store copies stamped by the corrected clock are used again');
      // The same for a PC seen only through the store: a copy dated more than two minutes before the last one is its
      // newest; one a second older is just an older copy.
      const peerEntry = (rows, at) => ({ extra: { device_states: { [DEV2]: { device: { id: DEV2, name: 'Peer PC 109' }, snapshot: mkState(rows, at, DEV2) } } } });
      await storeRead(storeDocs(peerEntry([peerRow], t(900000))), 'a store-only PC, before its clock was set back');
      await storeRead(storeDocs(peerEntry([peerRow, peer2Row], t(200000))), 'a store-only PC, after its clock was set back');
      assert.ok((await listIds()).includes(short(PEER2)), '#109 a store-only PC whose clock was set back is not stuck on its last copy');
      await storeRead(storeDocs(peerEntry([peerRow], t(199000))), 'a store-only PC, a copy one second older');
      assert.ok((await listIds()).includes(short(PEER2)), '#109 a copy one second older is not taken for a clock set back');

      await liveList(topRows, t(110000));
      assert.deepStrictEqual(await heldRows(), ids(...TOP, OLD), '#109 the live list with the store copy\'s session below it, before the Edge socket');
      // 12. The Edge socket. The relay replays each PC's saved list as a `cached` frame when the page connects: a
      //     saved copy, never a live one. An older one changes nothing; a later one is the PC's later list, and the
      //     two minutes of the live list before it go on (a store copy dated later does not drop its running
      //     session). A frame the PC sends after it is live.
      await evalJs(`(() => {
        window.__ws109 = null;
        window.__RealWs109 = window.WebSocket;
        window.WebSocket = class {
          constructor(url) {
            this.url = url;
            this.readyState = 0;
            this.sent = [];
            this.handlers = {};
            window.__ws109 = this;
            setTimeout(() => { this.readyState = 1; this.emit('open', {}); }, 0);
          }
          addEventListener(type, fn) { (this.handlers[type] = this.handlers[type] || []).push(fn); }
          send(data) { this.sent.push(String(data)); }
          close() { if (this.readyState !== 3) { this.readyState = 3; this.emit('close', { code: 1000 }); } }
          emit(type, ev) { (this.handlers[type] || []).forEach((fn) => fn(ev)); }
          deliver(frame) { this.emit('message', { data: JSON.stringify(frame) }); }
        };
        window.__THEO_MOCK_BRIDGE_TOKEN = 'token-109';
        window.__THEO_ALLOW_MOCK_WS = true;
        // The page's own relay address, so a store read in between finds the link up and leaves it alone. The
        // stand-in class above takes the place of the socket: nothing leaves this page.
        window.__theoTestWs.connectEdgeWs();
        return true;
      })()`);
      await waitCond(`Boolean(window.__ws109 && window.__ws109.sent.some((s) => s.includes('auth_client')))`, 'the page signs in on the Edge socket');
      const cachedFrame = (rows, at, seq) =>
        evalJs(`((saved, dev, seq) => { window.__ws109.deliver({ type: 'host_state', deviceId: dev, seq, snapshot: saved, cached: true, ts: Date.now() }); return true; })(${JSON.stringify(mkState(rows, at))}, ${JSON.stringify(DEV)}, ${seq})`);
      await evalJs(`(() => { window.__ws109.deliver({ type: 'auth_ok', role: 'client', devices: [], cachedSnapshots: {} }); return true; })()`);
      await cachedFrame([planRow, otherRow], t(109000), 4);
      await sleep(150);
      assert.deepStrictEqual(await heldRows(), ids(...TOP, OLD), '#109 a list the relay replays from its saved copies does not replace a later live list');
      await cachedFrame(baseRows, t(111000), 7);
      await sleep(150);
      assert.deepStrictEqual(await heldRows(), ids(PLAN, KID, OTHER, TAILROW, OLD), '#109 the relay\'s later saved list is the PC\'s later list (the store\'s sessions below it)');
      await storeRead(storeDocs({ own: mkState([planRow, otherRow], t(111500)) }), 'a store copy dated after the relay\'s saved list, inside the live list\'s two minutes');
      assert.deepStrictEqual(await heldRows(), ids(PLAN, KID, OTHER), '#109 a saved list that follows a live one leaves its two minutes running: the running session stays');
      // The PC's next frame is a row patch on top of the list the relay replayed: a live list.
      await evalJs(`((row, dev, at) => { window.__ws109.deliver({ type: 'host_row_patch', deviceId: dev, seq: 8, generatedAt: at, upserts: [row], removedIds: [], removedKeys: [], ts: Date.now() }); return true; })(${JSON.stringify(lateRow)}, ${JSON.stringify(DEV)}, ${t(111800)})`);
      await waitCond(rowDrawn(LATE), 'the row patch over the Edge socket is drawn');
      assert.deepStrictEqual(await heldRows(), ids(PLAN, KID, OTHER, LATE), '#109 a row patch on top of the relay\'s replayed list is a live list');
      await evalJs(`((live, dev) => { window.__ws109.deliver({ type: 'host_state', deviceId: dev, seq: 9, snapshot: live, ts: Date.now() }); return true; })(${JSON.stringify(mkState([planRow, otherRow, lateRow], t(112000)))}, ${JSON.stringify(DEV)})`);
      await waitCond(`!${rowDrawn(KID)}`, 'the live frame over the Edge socket is drawn');
      assert.deepStrictEqual(await heldRows(), ids(PLAN, OTHER, LATE), '#109 a live frame over the Edge socket is the last word on the PC\'s sessions');

      console.log('[PASS] Adversarial #109: the newest copy per PC and per session is kept (older and same-time store copies change nothing, the open chat keeps all its text; a later store copy adds its sessions and drops none of a live list, and speaks alone two minutes after the last live list; stored after stored: older and timeless left out, a fuller same-time history and the finished answer taken; gaps filled; a later live list and a PC\'s answer are the last word; the relay\'s saved copies, by frame too; a stand-in row keeps the session\'s name and plan, an unlinked one stays unlinked, a new name comes first; behind a live list the store supplies the sessions below it and the fields it does not carry; a clock set back)');
    } finally {
      srv.mockStatePayload = prevState109;
      await evalJs(`(() => {
        try { window.__l109Obs && window.__l109Obs.disconnect(); } catch {}
        try { window.__c109Obs && window.__c109Obs.disconnect(); } catch {}
        window.__THEO_ALLOW_MOCK_WS = false;
        try { window.__theoTestWs.disconnectAll?.(); } catch {}
        if (window.__RealWs109) { window.WebSocket = window.__RealWs109; delete window.__RealWs109; }
        delete window.__THEO_MOCK_BRIDGE_TOKEN;
        if (window.__l109RealNow) { Date.now = window.__l109RealNow; delete window.__l109RealNow; }
        if (window.__origFetch109) { window.fetch = window.__origFetch109; delete window.__origFetch109; }
        window.__THEO_ALLOW_PROBE_MOCK_FETCH = false;
        try { window.__theoTestWs.getLiveStreams().clear(); } catch {}
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
      await sleep(150);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
    }
  }
};
