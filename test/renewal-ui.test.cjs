'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const now = 1797301000000;
const hour = 3600000;
const weekly = { key: 'primary', pct: 60, windowKind: 'weekly', reset: now + 48 * hour, durationMs: 168 * hour };
const short = { key: 'secondary', pct: 25, windowKind: 'short', reset: now + hour / 2, durationMs: 10 * hour };

function fixture(limits) {
  const window = { addEventListener() {} };
  const document = { getElementById: () => null, addEventListener() {}, querySelector: () => null };
  const account = { id: 'codex:test', account: { available: true }, usage: { at: now, limits } };
  const S = {
    $: () => ({ addEventListener() {} }), esc: String, UI_ICONS: {}, PROVIDER_ICONS: {}, prefs: {}, isQuotaCardCollapsed: () => false,
    phoneAccount: account, appState: { providers: { codex: { accounts: [account] } } }
  };
  for (const [file, render] of [['models', 'renderAutoAccountButton'], ['views', 'renderQuotaCardHtml']]) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8');
    // Expose the private renderers only in this offline sandbox.
    vm.runInNewContext(src.replace('Object.assign(S, {', 'Object.assign(S, {' + render + ','), {
      window, document, matchMedia: () => ({ matches: false, addEventListener() {} }), Date: class extends Date { static now() { return now; } }
    }, { filename: file });
  }
  for (const [, init] of window.__theoConsumeModules()) init(S);
  return {
    S, account,
    card: (phone = false) => S.renderQuotaCardHtml(account, 'codex', 1, { phone }),
    picker: (pin = '') => S.renderAutoAccountButton('codex', pin, S.getSignedInCodexPreviewAccounts())
  };
}

test('Pulse details show typed balances on desktop and phone, without assuming a five-hour window', () => {
  const { card, picker } = fixture([short, weekly]);
  for (const html of [card(), card(true)]) {
    assert.match(html, /Weekly · 40% left · Resets in 2d/);
    assert.match(html, /Short · 75% left · Resets in 30m/);
    assert.match(html, /weekly first/);
    assert.doesNotMatch(html, /5h/);
  }
  assert.match(picker(), /Keep this model/);
  assert.match(picker('codex:test'), /aria-pressed="false"/);
});

test('unverified or ineligible readings do not advertise a renewal balance', () => {
  const { account, card, S } = fixture([weekly]);
  for (const change of [{ known: false }, { stale: true }, { pct: null }, { reset: now }, { eligible: false }, { windowKind: 'other' }]) {
    account.usage.limits = [{ ...weekly, ...change }];
    assert.doesNotMatch(card(), /% left/);
  }
  account.usage.limits = [weekly];
  account.usage.at = now - 301000;
  assert.doesNotMatch(card(), /% left/);
  account.usage.at = now;
  account.quotaStatus = { state: 'refresh_failed' };
  assert.doesNotMatch(card(), /% left/);
  delete account.quotaStatus;
  S.getUsageRefresh = () => ({ failed: true });
  assert.doesNotMatch(card(true), /% left/);
});

test('weekly-only, unknown clocks and older hosts retain their own semantics', () => {
  const { account, card, picker } = fixture([{ ...weekly, reset: 0 }]);
  assert.match(card(), /Weekly · 40% left · Reset time unknown/);
  assert.doesNotMatch(card(), /Auto compares|Short/);
  account.usage.limits = [{ pct: 60, label: 'Weekly', reset: weekly.reset }];
  assert.match(card(), /60% used/);
  assert.doesNotMatch(card(), /% left/);
  assert.match(picker(), /Automatically choose an eligible account based on remaining quota/);
});
