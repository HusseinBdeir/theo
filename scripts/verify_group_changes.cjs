'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../js/views.js'), 'utf8');
const wire = fs.readFileSync(path.join(__dirname, '../js/transport.js'), 'utf8');
const readDirectPcReply = new Function(wire.slice(wire.indexOf('  function readDirectPcReply('), wire.indexOf('  function describePcSetupReply(')) + 'return readDirectPcReply;')();
const make = new Function('S', source.slice(source.indexOf('  function bucketRowsByPc'), source.indexOf('  async function applyBulkGroupChoice')) + 'return changeSessionGroups;');
const sidebar = fs.readFileSync(path.join(__dirname, '../js/sidebar.js'), 'utf8');
const makeAlign = new Function('getLinkedChildrenForParent', 'noteRowOverride',
  sidebar.slice(sidebar.indexOf('  function alignLinkedChildrenGroup('), sidebar.indexOf('  function handleSubSessionClick(')) +
  'return alignLinkedChildrenGroup;');
function fixture(dispatch) {
  const children = [{ id: 'k1', deviceId: 'pc1', group: 'old' }, { id: 'k2', deviceId: 'pc2', group: 'old' }];
  const aligned = [], childOverrides = [];
  const align = makeAlign(id => id === 'a' ? children : [], id => childOverrides.push(id));
  const messages = [], changes = [];
  const rows = [{ id: 'a', deviceId: 'pc1', group: 'old' }, { id: 'b', deviceId: 'pc2', group: 'old' }];
  const state = { rows, groups: [{ id: 'g', name: 'Issues' }] };
  const change = make({
    appState: state, readDirectPcReply, prefs: {}, dispatchRemoteCommand: dispatch,
    alignLinkedChildrenGroup: (...args) => { aligned.push(args); align(...args); },
    noteRowOverride: id => changes.push(id), showToast: msg => messages.push(msg),
    noteGroupOverride() {}, recordCreatedGroupOrder() {}, persistCache() {}
  });
  return { state, rows, change, messages, changes, children, aligned, childOverrides };
}
process.exitCode = 1;
(async () => {
  for (const [reply, expected] of [
    [{ ok: false }, /unconfirmed/], [{ ok: true, out: { ok: false } }, /unconfirmed/],
    [{ ok: true, mode: 'local', out: { ok: true, queued: true } }, /queued/],
    [{ ok: true, mode: 'local_ws', out: { ok: true, queued: true } }, /queued/],
    [{ ok: true, mode: 'edge_ws', out: { result: { ok: true, queued: true } } }, /queued/],
    [{ ok: true, mode: 'local', out: { ok: true, duplicate: true } }, /unconfirmed/],
    [null, /unconfirmed/], [{ ok: true, mode: 'cloud' }, /queued/], [{ ok: true, mode: 'queued' }, /queued/]
  ]) {
    for (const args of [['g'], [''], ['new', 'New']]) {
      const f = fixture(async () => { if (!reply) throw Error('offline'); return reply; });
      await f.change(f.rows, ...args);
      assert.match(f.messages[0], expected);
      assert.deepEqual(f.changes, []);
      assert.deepEqual(f.aligned, []);
      assert.deepEqual(f.childOverrides, []);
      assert.deepEqual(f.rows.map(r => r.group), ['old', 'old']);
      assert.equal(f.state.groups.length, 1);
    }
  }
  const mixed = fixture(async cmd => ({ ok: cmd.targetDeviceId === 'pc1', mode: 'local', out: { ok: true, subAction: cmd.action } }));
  await mixed.change(mixed.rows, 'g');
  assert.deepEqual(mixed.changes, ['a']);
  assert.deepEqual(mixed.aligned, [['a', 'g', 'pc1']]);
  assert.deepEqual(mixed.children.map(r => r.group), ['g', 'old']);
  assert.deepEqual(mixed.childOverrides, ['k1']);
  assert.match(mixed.messages[0], /1 saved, 1 unconfirmed/);
  const stalled = fixture(() => new Promise(() => {}));
  const originalTimer = global.setTimeout;
  let timeoutMs;
  try {
    global.setTimeout = (cb, ms) => { timeoutMs = ms; cb(); };
    await stalled.change([stalled.rows[0]], 'g');
    assert.equal(timeoutMs, 45000);
    assert.match(stalled.messages[0], /unconfirmed/);
    assert.deepEqual(stalled.changes, []);
    assert.deepEqual(stalled.aligned, []);
  } finally { global.setTimeout = originalTimer; }
  let resolve;
  const f = fixture(() => new Promise(done => { resolve = done; }));
  const pending = f.change([f.rows[0]], 'g');
  assert.equal(f.rows[0].group, 'old');
  await f.change([f.rows[0]], '');
  assert.match(f.messages[0], /waiting/);
  f.state.rows = f.rows.map(r => ({ ...r }));
  resolve({ ok: true, mode: 'edge_ws', out: { ok: true, subAction: 'groupAdd' } });
  await pending;
  assert.equal(f.state.rows[0].group, 'g');
  assert.equal(f.rows[0].group, 'old');
  assert.match(f.messages[1], /Moved to "Issues"/);
  const direct = fixture(async cmd => ({ ok: true, mode: 'local_ws', out: { ok: true, subAction: cmd.action } }));
  await direct.change(direct.rows, 'new', 'New');
  assert.equal(direct.state.groups.length, 2);
  assert.equal(direct.rows[1].group, 'new');
  await direct.change(direct.rows, '');
  assert.equal(direct.rows[0].group, '');
  console.log('PASS session group acknowledgements');
  process.exitCode = 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
