'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cases = require('./turn-fixtures/cases.json');

// Use the app's module registry. No DOM rendering, network or browser in this gate.
function loadModules() {
  const scope = vm.createContext({
    window: { addEventListener() {} },
    document: { addEventListener() {}, getElementById() { return null; } }
  });
  for (const file of ['models.js', 'chat.js']) {
    const filename = path.join(__dirname, '../js', file);
    vm.runInContext(fs.readFileSync(filename, 'utf8'), scope, { filename });
  }
  const shared = { STORAGE_KEYS: {}, prefs: {}, $() {}, loadJson: (_, fallback) => fallback };
  for (const [, register] of scope.window.__theoConsumeModules()) register(shared);
  return shared;
}

const app = loadModules();
const providers = [...app.PROVIDERS, 'future-test'];
const scenarios = [...new Set(cases.map(f => f.name))];

test('automatic checks preserve the user role and a pasted copy has no origin', () => {
  const text='[THEO planning correction] Verify the proposed phases.';
  const automaticCheck={turn:'fixture',candidate:'test',reason:'multi'};
  for(const provider of providers){
    const messages=[
      {id:'a',provider,text,role:'user',automaticCheck},
      {id:'b',provider,text:'Checked',role:'assistant'},
      {id:'c',provider,text,role:'user'}
    ];
    const turns=app.coalesceThreadMessages(messages);
    assert.equal(turns[0].role,'user');
    assert.deepEqual(structuredClone(turns[0].automaticCheck),automaticCheck);
    assert.equal(turns[2].role,'user');
    assert.equal(turns[2].automaticCheck,undefined);
  }
});

test('only an exact publicErrorText suffix separated from the answer is excluded', () => {
  const answer = 'Partial result';
  const error = 'The workspace is offline.';
  const project = text => {
    const [turn] = app.coalesceThreadMessages([{
      role: 'assistant', turnStatus: 'failed', text, publicErrorText: error
    }]);
    return app.projectPublicTurn(turn).answer;
  };
  assert.equal(project(answer + '\n\n' + error), answer);
  for (const text of [answer + '\n\n' + error + ' More text', answer + ' ' + error, answer + '\n\nAnother error']) {
    assert.equal(project(text), text);
  }
});

test('every registered provider (including read-only) and one unknown have the full fixture matrix', () => {
  assert(!app.PROVIDERS.includes('future-test'));
  assert(scenarios.includes('progress-tools-final'));
  assert.equal(cases.length, providers.length * scenarios.length);
  for (const provider of providers) {
    for (const name of scenarios) {
      const matches = cases.filter(f => f.provider === provider && f.name === name);
      const label = provider + '/' + name;
      assert.equal(matches.length, 1, label);
      const { capabilities, expected } = matches[0];
      assert.deepEqual(capabilities, {
        known: app.PROVIDERS.includes(provider),
        send: app.SESSION_PROVIDERS.includes(provider),
        segments: expected.source === 'segments'
      }, label);
      assert(['text', 'segments'].includes(expected.source), label);
      assert.equal(typeof expected.answer, 'string', label);
      assert(Array.isArray(expected.progress) && expected.progress.every(p => typeof p === 'string'), label);
    }
  }
});

test('real coalescer and public projection match the frozen cases', async t => {
  assert.equal(typeof app.coalesceThreadMessages, 'function');
  assert.equal(typeof app.projectPublicTurn, 'function');
  for (const { name, provider, messages, expected } of cases) {
    await t.test(provider + '/' + name, () => {
      const input = structuredClone(messages);
      const merged = app.coalesceThreadMessages(input);
      assert.deepEqual(Array.from(merged, m => m.role), ['user', 'assistant']);
      const turn = merged[1];
      const before = structuredClone(turn);
      const { answer, progress, source } = expected;
      for (let i = 0; i < 2; i++) {
        assert.deepEqual(structuredClone(app.projectPublicTurn(turn)), { answer, progress, source });
      }
      assert.deepEqual(structuredClone(turn), before, 'projection mutated the message');
      assert.deepEqual(input, messages, 'coalescing mutated the transcript');
      const tools = messages.flatMap(m => m.toolCalls || []).map(tool => tool.id);
      assert.deepEqual(Array.from(turn.toolCalls || [], tool => tool.id), expected.history.filter(id => tools.includes(id)));
      if (expected.durationSec) assert.equal(turn.turnDurationSec, expected.durationSec);
      if (expected.artifacts) assert.deepEqual(Array.from(turn.artifacts, a => a.file), expected.artifacts);
      if (expected.attachments) assert.deepEqual(Array.from(merged[0].attachments, a => a.name), expected.attachments);
      if (expected.questions) assert.deepEqual(Array.from(turn.questions, q => q.question), expected.questions);
    });
  }
});

test('session prefixes in prose, lists and tables link by title in both chat renderers', () => {
  const chat = loadModules();
  chat.esc = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const id = '7700bbbb-0000-4000-8000-000000000001';
  const row = prefix => ({ id: prefix + id.slice(8), title: 'Review changes' });
  chat.appState = { rows: [row('7700bbbb'),row('20261224'),row('deadbeef'),
    { ...row('deadbeef'), id: 'deadbeef-0000-4000-8000-000000000002' }] };
  for (const render of [chat.formatTurnMarkdown, chat.formatUserTurnMarkdown]) {
    for (const sample of ['This session is `7700bbbb`', '**Session:** `7700bbbb`', 'Peer `7700bbbb`',
      'Codex sessions:\n- `7700bbbb`', '| Name |\n| --- |\n| `7700bbbb` |', '@7700bbbb', 'session 7700bbbb']) {
      const html = render(sample);
      assert.equal(html.split('data-open-conv="' + id + '"').length, 2, sample);
      assert.match(html, /@Review changes/);
    }
    assert.match(render('Session 20261224'), /data-open-conv="20261224-/);
    for (const sample of ['commit 7700bbbb', 'Revision: `7700bbbb`', 'SHA 7700bbbb', '20261224',
      'session deadbeef', 'session abcdef00', 'https://example.org/7700bbbb', '`run 7700bbbb`',
      '```txt\n7700bbbb\n```']) assert.doesNotMatch(render(sample), /data-open-conv/, sample);
  }
});
