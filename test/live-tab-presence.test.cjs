'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../js/transport.js'), 'utf8');
const code = src.slice(src.indexOf('  // Archive protection includes sleeping'), src.indexOf("  // The device's list:"));

function browser() {
  const channels = new Set();
  const timers = new Set();
  let now = 10000;
  class Channel {
    constructor(name) { assert.equal(name, 'theo-live-tabs-v2'); channels.add(this); }
    close() { channels.delete(this); }
    postMessage(data) {
      for (const other of channels) if (other !== this) other.onmessage({ data });
    }
  }
  function page(id, ids, supported = true, hidden = false) {
    const window = new EventTarget();
    const document = new EventTarget();
    document.hidden = hidden;
    let timer;
    const visible = vm.runInNewContext(code + '(() => [...otherWindowTabs].sort())', {
      window, document, S: {}, BroadcastChannel: supported ? Channel : undefined,
      pwaTabsWindowId: id, PWA_TABS_ID_RE: /^[a-z0-9]+$/, PWA_TABS_MAX_IDS: 200,
      collectPwaOpenTabIds: () => [...ids], Date: { now: () => now },
      setInterval(fn, ms) { assert.equal(ms, 1500); timer = fn; timers.add(fn); return fn; },
      clearInterval(fn) { timers.delete(fn); }
    });
    return {
      freeze: () => timers.delete(timer),
      tabs: () => Array.from(visible()),
      hide: () => window.dispatchEvent(new Event('pagehide')),
      show: () => window.dispatchEvent(new Event('pageshow')),
      background(hidden) {
        document.hidden = hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      }
    };
  }
  return { page, timers, channels, tick() { now += 1500; for (const fn of [...timers]) fn(); } };
}

test('live windows exchange tabs, preserve shared ids and rejoin after page restore', () => {
  const b = browser();
  const a = b.page('a', ['local']);
  const ids = ['remote', 'shared'];
  const peer = b.page('b', ids);
  const third = b.page('c', ['shared']);
  assert.deepEqual(a.tabs(), ['remote', 'shared']);
  assert.deepEqual(peer.tabs(), ['local', 'shared']);
  ids.shift();
  b.tick();
  assert.deepEqual(a.tabs(), ['shared']);
  peer.hide();
  assert.deepEqual(a.tabs(), ['shared']);
  third.hide();
  assert.deepEqual(a.tabs(), []);
  assert.equal(b.timers.size, 0);
  peer.show();
  assert.deepEqual(a.tabs(), ['shared']);
});

test('abrupt exit expires without a leave message and stops polling', () => {
  const b = browser();
  const a = b.page('a', []);
  b.page('b', ['remote']).freeze();
  [...b.channels].at(-1).close();
  b.tick();
  b.tick();
  assert.deepEqual(a.tabs(), ['remote']);
  b.tick();
  assert.deepEqual(a.tabs(), []);
  assert.equal(b.timers.size, 0);
});

test('a lone page or unavailable channel cannot light a peer badge', () => {
  const b = browser();
  assert.deepEqual(b.page('a', ['local']).tabs(), []);
  assert.deepEqual(b.page('b', ['remote'], false).tabs(), []);
  assert.equal(b.timers.size, 0);
});

test('showing a page after both were hidden rediscovers its peer', () => {
  const b = browser();
  const a = b.page('a', ['local']);
  const peer = b.page('b', ['remote']);
  a.background(true);
  peer.background(true);
  assert.equal(b.timers.size, 0);
  for (let i = 0; i < 5; i++) b.tick();
  a.background(false);
  assert.deepEqual(a.tabs(), []);
  peer.background(false);
  assert.deepEqual(a.tabs(), ['remote']);
});

test('a stalled peer answers queued queries once without restoring stale ids', () => {
  const b = browser();
  const a = b.page('a', ['local']);
  const peer = b.page('b', ['remote']);
  peer.freeze();
  const channel = [...b.channels].at(-1);
  const deliver = channel.onmessage;
  const backlog = [];
  channel.onmessage = event => backlog.push(event);
  for (let i = 0; i < 8; i++) b.tick();
  assert.deepEqual(a.tabs(), []);
  assert.equal(b.timers.size, 0);
  const replies = [];
  const post = channel.postMessage.bind(channel);
  channel.postMessage = msg => { replies.push(msg.type); post(msg); };
  backlog.forEach(deliver);
  assert.deepEqual(replies, ['reply']);
  assert.deepEqual(peer.tabs(), []);
  assert.deepEqual(a.tabs(), ['remote']);
});

test('hidden pages cannot announce tabs, renew them or retain a badge while hidden', () => {
  const b = browser();
  const a = b.page('a', ['local']);
  const peer = b.page('b', ['remote'], true, true);
  peer.show(); // pageshow can fire in a background tab
  assert.deepEqual(a.tabs(), []);
  assert.equal(b.channels.size, 1);
  peer.background(false);
  assert.deepEqual(a.tabs(), ['remote']);
  const old = [...b.channels].at(-1);
  peer.background(true);
  assert.deepEqual(a.tabs(), []);
  assert.deepEqual(peer.tabs(), []);
  for (let i = 0; i < 8; i++) b.tick();
  assert.equal(b.timers.size, 0);
  peer.background(false);
  old.onmessage?.({data:{type:'query',wid:'ghost',at:22000,ids:['stale']}});
  assert.deepEqual(peer.tabs(), ['local']);
  assert.deepEqual(a.tabs(), ['remote']);
});
