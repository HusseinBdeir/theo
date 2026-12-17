'use strict';
// node scripts/verify_delivery_burst_browser.cjs (Edge/Chrome and sibling theo-hub).
// Like run_delivery_outbox_browser_check, reuse the suite's private loopback
// harness and the outbox fixture. Keep the narrowed runner entirely in memory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { compileFunction } = require('node:vm');
const { setTimeout: sleep } = require('node:timers/promises');

async function burst({ evalJs, sendNew, waitCond, PREFS_JS, note, receipt }) {
  const sent = [];
  for (let i = 0; i < 20; i++) {
    const c = await sendNew('burst draft ' + i);
    assert.equal(c.deliveryVersion, 1);
    assert.ok(c.savedFirst && c.savedPrompt === c.prompt);
    assert.match(c.draft, /^draft-new-/);
    sent.push(c);
  }
  const ids = sent.map(c => c.id);
  assert.equal(new Set(ids).size, 20);
  assert.equal(new Set(sent.map(c => c.draft)).size, 20);
  const pending = () => evalJs('window.__theoDelivery.pending().map(b => b.cmdId).sort()');
  assert.deepEqual(await pending(), ids.slice().sort());

  await evalJs(`document.querySelector('#ide-sidebar-tree [data-ide-open-session="dlv-open"]').click()`);
  await waitCond(`${PREFS_JS}.selectedThreadId === 'dlv-open'`, 'switched away');
  assert.equal(await evalJs("document.getElementById('composer-input').disabled"), false);
  for (const id of ids) await note(receipt(id, 'received', 1));
  assert.deepEqual(await pending(), ids.slice().sort(), 'receipt must not bind a draft');
  for (let i = sent.length - 1; i >= 0; i--) {
    const id = JSON.stringify(sent[i].id);
    await evalJs(`window.__dlvRelease[${id}]({ok:true, mode:'local_ws',
      out:{ok:true, id:'burst-real-${i}', provider:'claude'}})`);
    await waitCond(`window.__theoDelivery.threadOf(${id}) === ''`, 'settled ' + i);
    assert.equal(await evalJs(`${PREFS_JS}.selectedThreadId`), 'dlv-open');
  }
  const bound = await evalJs(`(() => {
    const threads = JSON.parse(localStorage.getItem('theo_remote_cache_v3')).threads;
    return Array.from({length:20}, (_,i) => threads['burst-real-'+i]?.messages
      .filter(m => m.role === 'user').map(m => m.text));
  })()`);
  assert.deepEqual(bound, sent.map(c => [c.prompt]));
  assert.deepEqual(await pending(), []);
  await waitCond('window.__dlvOutbox().then(rows => rows.length === 0)', 'outbox drained');
  assert.deepEqual(await evalJs('window.__dlvSent.map(c => c.id)'), ids);
  const times = await evalJs('window.__theoDelivery.timings()');
  assert.equal(times.length, 20);
  assert.ok(times.every(t => t.rendered >= 0 && t.saved >= 0 && t.transit >= t.saved && t.received >= t.transit));
  const pair = key => {
    const ms = times.map(t => t[key]).sort((a,b) => a-b);
    return [ms[9], ms[18]];
  };
  console.log('Tap ms [p50,p95]', { rendered:pair('rendered'), saved:pair('saved'), transit:pair('transit') });
  console.log('[PASS] 20 saved drafts, 20 sends, 20 reverse bindings, unchanged selection, empty outbox');
}

function splice(src, first, last, body) {
  const start = src.indexOf(first);
  const end = src.indexOf(last, start + first.length);
  assert.ok(start >= 0 && end > start, 'Update browser fixture boundaries for ' + first);
  return src.slice(0, start) + body + src.slice(end);
}

const outbox = require('./delivery_outbox_browser_check.cjs').run.toString();
const fixture = splice(outbox, 'await boot();', '} finally {',
  'await boot(); await burst({ evalJs, sendNew, waitCond, PREFS_JS, note, receipt });\n');
let src = fs.readFileSync(require.resolve('./verify_theo_pwa.cjs'), 'utf8');
src = splice(src, 'const pwaChecks =', 'const solidPngCache', '');
src = splice(src, 'async function main() {', 'const edgeExe =', 'async function main() {\n');
src = splice(src, "'--headless=new'", '`--remote-debugging-port', `
  '--headless=new', '--disable-background-networking', '--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',\n`);
src = splice(src, "await cdp.send('Page.navigate'", '// Final error & network quarantine', `
    await ({${fixture}}).run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep });
    `);
src = src.replace('ALL_THEO_PWA_CDP_CHECKS_PASSED', 'DELIVERY_BURST_BROWSER_PASSED');
compileFunction(src, ['require', '__dirname', 'burst', 'sleep'])(require, __dirname, burst, sleep);
