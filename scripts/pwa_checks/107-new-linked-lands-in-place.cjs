'use strict';

// Adversarial #107: a new linked session lands under its plan on the first frame that shows it (owner 2026-12-11:
// "when i start a new linked session it goes down instead of instantly being linked i want it to instantly be
// linked"). Started from the row menu's New Linked Session:
//   1. The PC's frame shows the new row before its answer to the send, without the link yet, with a row time the
//      provider-and-time guess rejects: its run list (`activeDirectRuns`, draft id + real id) binds it, so it is never
//      drawn in Ungrouped. A run naming another draft, or this draft without a real id yet, binds nothing. The late
//      answer changes nothing (a tab closed in between stays closed).
//   2. With the pointer resting on the session list (the list holds its order there), the new linked session still
//      takes the top of its family at once, and keeps it after the 2-minute mark while the pointer stays.
//   3. A child linked by anyone else while the pointer rests there still waits at the end until the pointer leaves.
//   4. A plain new session started in a group with the pointer resting there shows at its live place at once too.
//   5. A listed run that dies before its first message (the send fails): the early bind is undone, nothing is left
//      under the plan, the text goes back to the still-linked draft.
//   6. A press held on the list when the frame lands: the new session waits at the end of its family until release.
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState107 = srv.mockStatePayload;
    const now107 = Date.now();
    const DEV = 'host-107';
    const TOP = 'a1070001-0000-4000-8000-000000000001';
    const PLAN = 'b1070001-0000-4000-8000-000000000001';
    const KID = 'b1070002-0000-4000-8000-000000000002';
    const OTHER = 'b1070003-0000-4000-8000-000000000003';
    const LOOSE = 'c1070001-0000-4000-8000-000000000001';
    const NEW1 = 'd1070001-0000-4000-8000-00000000000d';
    const NEW2 = 'd1070002-0000-4000-8000-00000000000d';
    const NEW3 = 'd1070003-0000-4000-8000-00000000000d';
    const NEW4 = 'd1070004-0000-4000-8000-00000000000d';
    const NEW5 = 'd1070005-0000-4000-8000-00000000000d';
    const STRANGER = 'f1070001-0000-4000-8000-00000000000f';
    const ELSEWHERE = 'e1070001-0000-4000-8000-00000000000e';
    const short = (id) => id.slice(0, 8);
    const baseRows107 = [
      { id: TOP, title: 'Top 107', provider: 'claude', group: 'g107-top', at: now107 - 20000, deviceId: DEV, status: 'completed', category: 'completed' },
      { id: PLAN, title: 'Plan 107', provider: 'claude', group: 'g107-plan', at: now107 - 60000, deviceId: DEV, status: 'completed', category: 'completed', open: true },
      { id: KID, title: 'Kid 107', provider: 'claude', group: 'g107-plan', parentId: PLAN, parentUpdatedAt: now107 - 55000, at: now107 - 50000, deviceId: DEV, status: 'completed', category: 'completed' },
      { id: OTHER, title: 'Other 107', provider: 'claude', group: 'g107-plan', at: now107 - 30000, deviceId: DEV, status: 'completed', category: 'completed' },
      { id: LOOSE, title: 'Loose 107', provider: 'claude', at: now107 - 40000, deviceId: DEV, status: 'completed', category: 'completed', open: true }
    ];
    const mkState107 = (rows, runs) => ({
      generatedAt: new Date().toISOString(),
      device: { id: DEV, name: 'Build PC 107', online: true },
      providers: {
        antigravity: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'antigravity:default', email: 'dev@example.com', active: true }] },
        claude: { signedIn: true, email: 'dev@example.com', active: true, accounts: [{ id: 'claude:default', email: 'dev@example.com', active: true }] }
      },
      groups: [{ id: 'g107-top', name: 'Top 107' }, { id: 'g107-plan', name: 'Plan group 107' }],
      rows,
      ...(runs ? { activeDirectRuns: runs } : {})
    });
    srv.mockStatePayload = mkState107(baseRows107);
    const waitCond107 = async (expr, label, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await evalJs(expr)) return true;
        await sleep(50);
      }
      const diag = await evalJs(`({ log: (window.__l107Log || []).slice(-6), sel: (JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId || '') })`).catch(() => null);
      throw new Error(`Adversarial #107 timeout: ${label} ${JSON.stringify(diag)}`);
    };
    // Every layout the session list shows, as "group:[ids]" with linked rows marked ">".
    const layout107 = `Array.from(document.querySelectorAll('#ide-sidebar-tree [data-ide-group]')).map((g) => g.dataset.ideGroup + ':[' + Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || '').slice(0, 8)).join(',') + ']').join(' ')`;
    const groupOf107 = (gid) => evalJs(`(() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="${gid}"]'); return g ? Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.classList.contains('is-sub-row') ? '>' : '') + (r.dataset.ideOpenSession || '').slice(0, 8)) : null; })()`);
    const prefs107 = () => evalJs(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}')`);
    const mouse107 = async (type, x, y, button = 'none') => {
      await cdp.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: button === 'none' ? 0 : 1 }, sessionId);
    };
    const pointAt107 = (sel) =>
      evalJs(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(40, r.width / 2)), y: Math.round(r.top + r.height / 2) }; })()`);
    const restOnRow107 = async (id) => {
      const pt = await pointAt107(`.ide-tree-row[data-ide-open-session="${id}"]`);
      assert.ok(pt, `#107 row ${short(id)} is drawn to rest the pointer on`);
      await mouse107('mouseMoved', pt.x, pt.y);
    };
    // Row menu of the plan, then New Linked Session, by real mouse presses (the pointer then rests over the list).
    const startLinked107 = async () => {
      const rowPt = await pointAt107(`.ide-tree-row[data-ide-open-session="${PLAN}"]`);
      assert.ok(rowPt, '#107 the plan row is drawn');
      await mouse107('mouseMoved', rowPt.x, rowPt.y);
      await mouse107('mousePressed', rowPt.x, rowPt.y, 'right');
      await mouse107('mouseReleased', rowPt.x, rowPt.y, 'right');
      await waitCond107(`Boolean(document.querySelector('[data-ctx-menu-act="new-linked"]'))`, 'New Linked Session in the row menu');
      const itemPt = await pointAt107('[data-ctx-menu-act="new-linked"]');
      await mouse107('mouseMoved', itemPt.x, itemPt.y);
      await mouse107('mousePressed', itemPt.x, itemPt.y, 'left');
      await mouse107('mouseReleased', itemPt.x, itemPt.y, 'left');
      await waitCond107(
        `(() => { const p = JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}'); return p.selectedThreadId === '__new__' && p.newSessionParentId === '${PLAN}'; })()`,
        'new linked draft open'
      );
    };
    // The send waits for the test to answer it, so frames can land first. An empty answer is a failed send.
    const send107 = (text) =>
      evalJs(`((text) => {
        window.__l107Gate = null;
        window.__l107Send = null;
        window.__THEO_TEST_QUARANTINE_RES = async (cmd) => {
          if (!cmd || cmd.type !== 'send') return { ok: true, mode: 'quarantined' };
          window.__l107Send = { draft: cmd.draftThreadId || '', parentId: cmd.parentId || '', group: cmd.group || '', provider: cmd.provider || '' };
          const realId = await new Promise((r) => { window.__l107Gate = r; });
          if (!realId) return { ok: false, mode: 'edge_ws', noRetry: true, error: 'Check #107 ended' };
          return { ok: true, mode: 'edge_ws', out: { ok: true, id: realId, threadId: realId, draftId: cmd.draftThreadId, streaming: true } };
        };
        const inp = document.getElementById('composer-input');
        inp.value = (inp.value || '') + text;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        document.getElementById('composer-send-btn').click();
        return true;
      })(${JSON.stringify(text)})`);
    const answer107 = (realId) => evalJs(`(() => { const g = window.__l107Gate; window.__l107Gate = null; if (g) g(${JSON.stringify(realId)}); return Boolean(g); })()`);
    const frame107 = (rows, runs) =>
      evalJs(`((st) => { window.__theoIngestHostState(st, ${JSON.stringify(DEV)}); return true; })(${JSON.stringify(mkState107(rows, runs))})`);
    const strays107 = async (id, wantPrefix) => {
      const log = await evalJs('window.__l107Log.slice()');
      return log.filter((s) => s.includes(short(id)) && !s.includes(wantPrefix));
    };

    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId);
      await cdp.send('Page.navigate', { url: `${baseUrl}/manifest.json` }, sessionId);
      await sleep(250);
      await evalJs(`((snap) => {
        sessionStorage.removeItem('theo_pinned_nav_v1');
        localStorage.removeItem('theo_remote_outbox_v1');
        localStorage.removeItem('theo_composer_drafts_v1');
        localStorage.setItem('theo_remote_prefs_v1', JSON.stringify({
          activeTab: 'chat',
          composerMode: 'reply',
          selectedThreadId: '${LOOSE}',
          openEditorTabs: ['${LOOSE}', '${PLAN}'],
          sidebarFilter: 'all',
          theme: 'dark',
          themeUserSet: true
        }));
        localStorage.setItem('theo_remote_cache_v3', JSON.stringify({ state: snap, snapshot: snap, threads: {}, updatedAt: Date.now() }));
      })(${JSON.stringify(srv.mockStatePayload)})`);
      await cdp.send('Page.navigate', { url: `${baseUrl}/?nosse=1&allowprobe=1` }, sessionId);
      await waitCond107(`document.querySelectorAll('#ide-sidebar-tree .ide-tree-row').length >= 5`, 'boot list');
      assert.deepStrictEqual(await groupOf107('g107-plan'), [short(PLAN), `>${short(KID)}`, short(OTHER)], '#107 plan group at boot');
      await evalJs(`(() => {
        window.__l107Log = [];
        let last = '';
        const rec = () => { const s = ${layout107}; if (s !== last) { last = s; window.__l107Log.push(s); } };
        window.__l107Obs = new MutationObserver(rec);
        window.__l107Obs.observe(document.getElementById('ide-sidebar-tree'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'data-ide-open-session'] });
        rec();
        return true;
      })()`);

      // 1. The PC's frame comes before its answer: unlinked, an old row time, and the run that names the draft.
      await startLinked107();
      await mouse107('mouseMoved', 900, 650); // pointer off the list for part 1
      await send107('Build the next unit');
      await waitCond107(`Boolean(window.__l107Send && window.__l107Send.draft)`, 'send dispatched');
      const sent1 = await evalJs('window.__l107Send');
      assert.strictEqual(sent1.parentId, PLAN, '#107 the send carries the plan as parent');
      assert.strictEqual(sent1.group, 'g107-plan', '#107 the send carries the plan group');
      const new1Unlinked = { id: NEW1, title: 'Build the next unit', provider: 'claude', at: now107 - 90000, deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
      // 1a. Runs that must bind nothing: one started from another draft (its row is new and unlinked), and this draft's
      //     run before its real id is known.
      const strangerRow = { id: STRANGER, title: 'Started elsewhere', provider: 'claude', at: now107 - 90000, deviceId: DEV, status: 'working', dot: 'running', category: 'working' };
      await frame107([...baseRows107, strangerRow], [
        { runKey: 'rk107-x', id: STRANGER, threadId: STRANGER, draftId: 'draft-new-1', provider: 'claude', deviceId: DEV, status: 'working', newSession: true },
        { runKey: 'rk107-1', id: sent1.draft, threadId: '', draftId: sent1.draft, provider: 'claude', deviceId: DEV, status: 'working', newSession: true }
      ]);
      await waitCond107(`(${layout107}).includes('${short(STRANGER)}')`, 'stranger row drawn');
      assert.ok(String((await prefs107()).selectedThreadId || '').startsWith('draft-new-'), '#107 a run of another draft, or of this one without an id, binds nothing');
      assert.deepStrictEqual([...((await groupOf107('ungrouped')) || [])].sort(), [short(LOOSE), short(STRANGER)].sort(), '#107 the stranger row stays in Ungrouped, unlinked, never under the plan');
      assert.deepStrictEqual(await groupOf107('g107-plan'), [short(PLAN), `>${short(KID)}`, short(OTHER)], '#107 nothing joined the plan family yet');
      // 1b. The run with this draft's real id binds on the first frame that shows the row.
      await frame107([...baseRows107, new1Unlinked], [
        { runKey: 'rk107-1', id: NEW1, threadId: NEW1, draftId: sent1.draft, provider: 'claude', deviceId: DEV, status: 'working', newSession: true }
      ]);
      await waitCond107(`(${layout107}).includes('>${short(NEW1)}')`, 'new session drawn linked');
      assert.deepStrictEqual(
        await groupOf107('g107-plan'),
        [short(PLAN), `>${short(NEW1)}`, `>${short(KID)}`, short(OTHER)],
        '#107 the new session is the plan family\'s first child on the PC\'s first frame'
      );
      assert.strictEqual((await prefs107()).selectedThreadId, NEW1, '#107 the open draft became the real session from the run list');
      assert.deepStrictEqual(await strays107(NEW1, `g107-plan:[${short(PLAN)},>${short(NEW1)},`), [], '#107 the new session was never drawn outside its plan family');
      // 1c. Running work returns in the background. Once complete, a second
      // close must stick even if the send acknowledgement arrives late.
      await evalJs(`(() => { const b = document.querySelector('[data-close-editor-tab="${NEW1}"]'); b && b.click(); return Boolean(b); })()`);
      const restored = await prefs107();
      assert.ok(restored.openEditorTabs.includes(NEW1), '#107 working linked session recovered');
      assert.strictEqual(await evalJs(`localStorage.getItem('theo_tab_decision_v1:' + '${NEW1}')`), null,
        '#107 recovery writes no close for other windows');
      assert.notStrictEqual(restored.selectedThreadId, NEW1, '#107 recovery leaves the next tab active');
      assert.ok(await answer107(NEW1), '#107 the send was still waiting for its answer');
      await sleep(300);
      assert.strictEqual((await prefs107()).selectedThreadId, restored.selectedThreadId, '#107 late acknowledgement preserves focus');
      // Only a list snapshot arrives. The Hub's updatedAt is in seconds.
      await frame107([...baseRows107, { ...new1Unlinked, at:Date.now(), updatedAt:Math.floor(Date.now()/1000)+2,
        status:'completed', category:'completed', dot:'idle', turnComplete:true }], []);
      await sleep(250);
      await evalJs(`document.querySelector('[data-close-editor-tab="${NEW1}"]').click()`);
      await waitCond107(`!(JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').openEditorTabs || []).includes('${NEW1}')`, 'completed session tab closed');
      await evalJs(`window.__theoComposerDrafts.bindDraftToReal('${sent1.draft}', '${NEW1}'); window.__theoTestWs.renderAll()`);
      assert.ok(!((await prefs107()).openEditorTabs || []).includes(NEW1), '#107 the late answer did not reopen the tab the owner closed');
      // The PC's own link time: now (never ahead of the next send, or the live order would rank this one first).
      const linkedRow1 = { ...new1Unlinked, group: 'g107-plan', parentId: PLAN, parentUpdatedAt: Date.now() };
      await frame107([...baseRows107, linkedRow1], []);
      await sleep(250);

      // 2. The pointer rests on the list while the next one is sent (the menu item sat over it).
      await evalJs(`(() => { window.__l107Log = []; return true; })()`);
      await startLinked107();
      await restOnRow107(OTHER);
      await send107('Build the unit after');
      await waitCond107(`Boolean(window.__l107Send && window.__l107Send.draft)`, 'second send dispatched');
      assert.ok(await answer107(NEW2), '#107 second send answered');
      await sleep(200);
      const new2Row = { id: NEW2, title: 'Build the unit after', provider: 'claude', at: Date.now(), deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
      await frame107([...baseRows107, linkedRow1, new2Row], []);
      await waitCond107(`(${layout107}).includes('${short(NEW2)}')`, 'second new session drawn');
      const family2 = [short(PLAN), `>${short(NEW2)}`, `>${short(NEW1)}`, `>${short(KID)}`, short(OTHER)];
      assert.deepStrictEqual(await groupOf107('g107-plan'), family2, '#107 with the pointer on the list the new session still takes the top of its family at once');
      assert.deepStrictEqual(await strays107(NEW2, `g107-plan:[${short(PLAN)},>${short(NEW2)},`), [], '#107 the second new session never waited at the end of its family');
      // 2b. Past the 2-minute mark, pointer still resting: it keeps its place (it joined the hold).
      const linkedRow2 = { ...new2Row, group: 'g107-plan', parentId: PLAN, parentUpdatedAt: Date.now() };
      await evalJs(`(() => { window.__l107RealNow = window.__l107RealNow || Date.now; const real = window.__l107RealNow; Date.now = () => real() + 121000; return true; })()`);
      await frame107([...baseRows107, linkedRow1, linkedRow2], []);
      await sleep(250);
      assert.deepStrictEqual(await groupOf107('g107-plan'), family2, '#107 two minutes on, with the pointer still on the list, the new session has not dropped');
      await evalJs(`(() => { if (window.__l107RealNow) { Date.now = window.__l107RealNow; delete window.__l107RealNow; } return true; })()`);

      // 3. A child linked elsewhere while the pointer rests there still waits at the end of the family.
      const elsewhereRow = { id: ELSEWHERE, title: 'Linked on the other PC', provider: 'claude', group: 'g107-plan', parentId: PLAN, parentUpdatedAt: Date.now() + 5000, at: Date.now() + 5000, deviceId: DEV, status: 'completed', category: 'completed' };
      await frame107([...baseRows107, linkedRow1, linkedRow2, elsewhereRow], []);
      await waitCond107(`(${layout107}).includes('${short(ELSEWHERE)}')`, 'child linked elsewhere drawn');
      assert.deepStrictEqual(
        await groupOf107('g107-plan'),
        [short(PLAN), `>${short(NEW2)}`, `>${short(NEW1)}`, `>${short(KID)}`, `>${short(ELSEWHERE)}`, short(OTHER)],
        '#107 a child this page did not start keeps the hold: it waits at the end while the pointer rests on the list'
      );
      await mouse107('mouseMoved', 900, 650);
      const famLive = JSON.stringify([short(PLAN), short(ELSEWHERE), short(NEW2), short(NEW1), short(KID), short(OTHER)]);
      await waitCond107(
        `JSON.stringify((() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="g107-plan"]'); return g ? Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.dataset.ideOpenSession || '').slice(0, 8)) : []; })()) === ${JSON.stringify(famLive)}`,
        'the held child takes its place once the pointer leaves'
      );

      // 4. A plain new session started in a group with the pointer resting on the list: its live place at once.
      const rowsNow = [...baseRows107, linkedRow1, linkedRow2, elsewhereRow];
      await frame107(rowsNow, []);
      await sleep(200);
      assert.deepStrictEqual(await groupOf107('g107-top'), [short(TOP)], '#107 top group before the plain session');
      await restOnRow107(TOP);
      await evalJs(`(() => { const b = document.querySelector('[data-group-act="new-in-group"][data-group-id="g107-top"]'); b && b.click(); return Boolean(b); })()`);
      await waitCond107(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionGroupId === 'g107-top'`, 'new session in the top group open');
      await send107('A plain one in the top group');
      await waitCond107(`Boolean(window.__l107Send && window.__l107Send.draft)`, 'plain send dispatched');
      const sent4 = await evalJs('window.__l107Send');
      assert.strictEqual(sent4.group, 'g107-top', '#107 the plain send carries its group');
      assert.ok(await answer107(NEW3), '#107 plain send answered');
      await sleep(200);
      const new3Row = { id: NEW3, title: 'A plain one in the top group', provider: sent4.provider === 'claude' ? 'claude' : 'antigravity', at: Date.now(), deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
      await frame107([...rowsNow, new3Row], []);
      await waitCond107(`(${layout107}).includes('${short(NEW3)}')`, 'plain new session drawn');
      const heldTop = await groupOf107('g107-top');
      await mouse107('mouseMoved', 900, 650);
      await sleep(300);
      const liveTop = await groupOf107('g107-top');
      assert.deepStrictEqual(liveTop, [short(NEW3), short(TOP)], '#107 the plain new session is first in its group once the list is let go');
      assert.deepStrictEqual(heldTop, liveTop, '#107 with the pointer on the list the plain new session already showed at its live place');

      // 5. The run is listed, then dies before its first message (the send fails): the early bind is undone.
      const rows5 = [...rowsNow, { ...new3Row, group: 'g107-top' }];
      await frame107(rows5, []);
      await sleep(200);
      const planBefore5 = await groupOf107('g107-plan');
      await startLinked107();
      await mouse107('mouseMoved', 900, 650);
      await send107('Dies at once');
      await waitCond107(`Boolean(window.__l107Send && window.__l107Send.draft)`, 'dying send dispatched');
      const sent5 = await evalJs('window.__l107Send');
      const new4Unlinked = { id: NEW4, title: 'Dies at once', provider: 'claude', at: now107 - 90000, deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
      await frame107([...rows5, new4Unlinked], [
        { runKey: 'rk107-4', id: NEW4, threadId: NEW4, draftId: sent5.draft, provider: 'claude', deviceId: DEV, status: 'working', newSession: true }
      ]);
      await waitCond107(`(${layout107}).includes('>${short(NEW4)}')`, 'dying session drawn linked');
      assert.strictEqual((await prefs107()).selectedThreadId, NEW4, '#107 the dying session was bound from the run list');
      assert.ok(await answer107(''), '#107 the dying send was still waiting');
      await waitCond107(`JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').selectedThreadId === '__new__'`, 'failed send back to the new draft');
      const after5 = await evalJs(`(() => ({
        tabs: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').openEditorTabs || [],
        box: document.getElementById('composer-input')?.value || '',
        parent: JSON.parse(localStorage.getItem('theo_remote_prefs_v1') || '{}').newSessionParentId || ''
      }))()`);
      assert.ok(!after5.tabs.includes(NEW4), '#107 a failed send leaves no tab for the dead session');
      assert.ok(after5.box.includes('Dies at once'), '#107 a failed send gives the text back');
      assert.strictEqual(after5.parent, PLAN, '#107 a failed send keeps the new draft linked to its plan');
      await frame107([...rows5, new4Unlinked], []);
      await waitCond107(`(() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="ungrouped"]'); return Boolean(g && g.querySelector('.ide-tree-row[data-ide-open-session="${NEW4}"]')); })()`, 'dead session back in Ungrouped');
      assert.deepStrictEqual(
        await groupOf107('g107-plan'),
        [planBefore5[0], '>__new__', ...planBefore5.slice(1)],
        '#107 after the failed send the plan family holds only the restored linked draft beneath its plan (no override left on the dead id)'
      );

      // 6. A press held on the list when the new session's frame lands: it waits, and takes its place after release.
      await frame107(rows5, []);
      await sleep(200);
      const planBefore6 = planBefore5;
      await send107('');
      await waitCond107(`Boolean(window.__l107Send && window.__l107Send.draft)`, 'resent draft dispatched');
      assert.ok(await answer107(NEW5), '#107 resend answered');
      await sleep(200);
      const topPt = await pointAt107(`.ide-tree-row[data-ide-open-session="${TOP}"]`);
      await mouse107('mouseMoved', topPt.x, topPt.y);
      await mouse107('mousePressed', topPt.x, topPt.y, 'left');
      const new5Row = { id: NEW5, title: 'Dies at once, sent again', provider: 'claude', group: 'g107-plan', parentId: PLAN, parentUpdatedAt: Date.now() + 60000, at: Date.now(), deviceId: DEV, status: 'working', dot: 'running', category: 'working', open: true };
      await frame107([...rows5, new5Row], []);
      await waitCond107(`(${layout107}).includes('${short(NEW5)}')`, 'resent session drawn under a press');
      const planHeld6 = planBefore6.slice();
      planHeld6.splice(planHeld6.length - 1, 0, `>${short(NEW5)}`);
      assert.deepStrictEqual(await groupOf107('g107-plan'), planHeld6, '#107 while a press is held on the list the new session waits at the end of its family');
      await mouse107('mouseReleased', topPt.x, topPt.y, 'left');
      await waitCond107(
        `(() => { const g = document.querySelector('#ide-sidebar-tree [data-ide-group="g107-plan"]'); const ids = g ? Array.from(g.querySelectorAll('.ide-tree-row')).map((r) => (r.dataset.ideOpenSession || '').slice(0, 8)) : []; return ids[0] === '${short(PLAN)}' && ids[1] === '${short(NEW5)}'; })()`,
        'after the release the new session takes the top of its family (pointer still on the list)'
      );
      console.log('[PASS] Adversarial #107: a new linked session lands under its plan on the first frame (run list bind, other drafts and id-less runs bind nothing, a closed tab stays closed, pointer on the list incl. the 2-minute mark, a plain session in a group, a run that dies is undone, a held press waits); other rows keep the hold');
    } finally {
      srv.mockStatePayload = prevState107;
      await evalJs(`(() => {
        try { window.__l107Obs && window.__l107Obs.disconnect(); } catch {}
        if (window.__l107RealNow) { Date.now = window.__l107RealNow; delete window.__l107RealNow; }
        const g = window.__l107Gate; window.__l107Gate = null; if (g) g('');
        return true;
      })()`).catch(() => {});
      await sleep(150);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 650, button: 'none' }, sessionId).catch(() => {});
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }, sessionId).catch(() => {});
      await evalJs(`(() => {
        window.__THEO_TEST_QUARANTINE_RES = null;
        window.__theoLastQuarantinedCmd = null;
        try { sessionStorage.removeItem('theo_pinned_nav_v1'); } catch {}
        localStorage.removeItem('theo_remote_prefs_v1');
        localStorage.removeItem('theo_remote_cache_v3');
        localStorage.removeItem('theo_composer_drafts_v1');
        return true;
      })()`).catch(() => {});
    }
  }
};
