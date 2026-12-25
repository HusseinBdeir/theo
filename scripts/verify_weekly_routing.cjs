'use strict';
// Run just the toast formatter, without a browser, DOM or application startup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../js/sidebar.js'), 'utf8');
const start = source.indexOf('  const shownRenewals');
const end = source.indexOf('  function applyPendingNewSessionLinkToRow', start);
assert.ok(start >= 0 && end > start, 'locate the standalone renewal formatter');

function toast(reason, wire) {
  const messages = [];
  const S = { showToast: text => messages.push(text) };
  class FixedDate extends Date { static now() { return 1800000000000; } }
  vm.runInNewContext(source.slice(start, end), { S, Date: FixedDate });
  S.showRenewalDecision(wire ? { id: 'demo', renewalReason: reason }
    : { result: { sessionId: 'demo', quotaDecision: { policy: 'renewal', reason } } });
  assert.equal(messages.length, 1);
  const [text] = messages;
  assert.equal(typeof text, 'string');
  assert.ok(text.trim().split(/\s+/).length >= 4, text);
  assert.doesNotMatch(text, /undefined|null|NaN|\[object|@|weekly_|unknown_/i);
  return text;
}

for (const wire of [false, true]) {
  const format = wire ? 'compact receipt' : 'nested decision';
  test(format + ' explains spending the weekly allowance that expires first', () => {
    const text = toast('weekly_priority', wire);
    assert.match(text, /week/i);
    assert.match(text, /renew|reset|expir/i);
    assert.match(text, /earl|soon|first|next|before|nearest|closest/i);
  });
  test(format + ' explains passing over the earlier low balance', () => {
    const text = toast('weekly_overflow', wire);
    assert.match(text, /protect|preserv|save|reserv|keep|low\b|little|insufficient|safe|headroom|running|enough|avoid/i);
    assert.match(text, /quota|balance|week|capacity|allowance|limit|work|turn|room/i);
  });
  test(format + ' gives a generic account explanation for an unknown reason', () => {
    const text = toast('unknown_private@example.invalid', wire);
    assert.match(text, /account|quota|capacity|available|allowance/i);
    assert.doesNotMatch(text, /weekly|reset|renew|expir|low balance/i);
  });
}
