'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const panelPath = require.resolve('../js/orchestration-panel.js');
require(panelPath);
let panelAction;
require.cache[panelPath].exports = { mountPanel(target, props, callback) { panelAction = callback; target.props = props; return () => {}; } };
const { mount } = require('../js/orchestration-controls.js');
function fixture() {
  function node() { return { hidden: false, disabled: false, textContent: '', listeners: {}, addEventListener(k, f) { this.listeners[k] = f; }, removeEventListener(k) { delete this.listeners[k]; }, replaceChildren() {}, querySelectorAll() { return []; } }; }
  const root = node(), form = node(), button = node(), message = node(), panel = node(), resume = node();
  form.elements = { prompt: { value: 'hello' }, cwd: { value: 'C:\\repo' }, role: { value: 'build' }, review: { checked: true }, visual: { checked: false }, previewUrl: { value: '' } };
  form.querySelector = () => button;
  root.querySelector = s => ({ form, '.orchestration-controls__message': message, '.orchestration-controls__panel': panel, '[data-resume]': resume })[s];
  const element = node(); element.ownerDocument = {}; Object.defineProperty(element, 'innerHTML', { set(markup) { root.markup = markup; element.firstElementChild = root; } });
  return { element, root, form, button, message, panel, resume };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
test('ignores a malformed unchecked preview and guards unsupported, offline and pending starts', async () => {
  const f = fixture(), calls = []; let finish;
  const controls = mount(f.element, { onCommand: x => { calls.push(x); return new Promise(r => { finish = r; }); }, onInspect() {}, onSteer() {} });
  const submit = () => f.form.listeners.submit({ preventDefault() {} });
  assert.equal(f.root.hidden, true);
  submit();
  controls.update({ supported: true, job: null, busy: true });
  assert.equal(f.button.disabled, true);
  submit();
  assert.deepEqual(calls, []);

  controls.update({ supported: true, job: null });
  assert.match(f.root.markup, /<form\b[^>]*\bnovalidate\b/);
  f.form.elements.previewUrl.value = 'unfinished URL';
  f.form.elements.review.checked = false;
  f.form.elements.cwd.value = 'relative/repo';
  submit();
  assert.match(f.message.textContent, /absolute workspace path/);
  assert.deepEqual(calls, []);

  f.form.elements.cwd.value = 'C:\\repo';
  submit();
  submit();
  assert.deepEqual(calls, [{ action: 'start', prompt: 'hello', cwd: 'C:\\repo', role: 'build', review: false, visual: false, previewUrl: '' }]);
  assert.equal(f.button.disabled, true);
  controls.update({ supported: true, job: null }); assert.equal(f.form.elements.prompt.value, 'hello');
  finish(); await tick(); assert.equal(f.button.disabled, false);
  controls.update({ supported: false }); assert.equal(f.root.hidden, true);
  controls.dispose(); assert.equal(f.form.listeners.submit, undefined);
});
test('validates and forwards the preview URL only while visual review is checked', async () => {
  const f = fixture(), calls = [];
  const controls = mount(f.element, { onCommand: x => calls.push(x), onInspect() {}, onSteer() {} });
  controls.update({ supported: true, job: null });
  const submit = () => f.form.listeners.submit({ preventDefault() {} });
  const { visual, previewUrl } = f.form.elements;
  visual.checked = true;
  for (const url of ['unfinished URL', 'http://example.com', 'https://localhost', 'http://user@localhost']) {
    previewUrl.value = url;
    submit();
    assert.match(f.message.textContent, /loopback HTTP URL/, url);
    assert.deepEqual(calls, []);
  }
  previewUrl.value = 'http://localhost:3000';
  submit();
  await tick();
  assert.deepEqual(calls, [{ action: 'start', prompt: 'hello', cwd: 'C:\\repo', role: 'build', review: true, visual: true, previewUrl: 'http://localhost:3000' }]);

  visual.checked = false;
  submit();
  await tick();
  assert.deepEqual(calls[1], { ...calls[0], visual: false, previewUrl: '' });
  controls.dispose();
});
test('routes task and lifecycle actions and permits a new request after terminal', async () => {
  const f = fixture(), calls = [];
  const controls = mount(f.element, { onCommand: x => calls.push(x), onInspect: x => calls.push(['inspect', x]), onSteer: x => calls.push(['steer', x]) });
  const job = { jobId: 'j', status: 'running', tasks: [], paused: true, terminal: false };
  const submit = () => f.form.listeners.submit({ preventDefault() {} });
  controls.update({ supported: true, job }); assert.equal(f.form.hidden, true); assert.equal(f.resume.hidden, false);
  submit();
  panelAction({ action: 'inspect', jobId: 'j', taskId: 't' }); panelAction({ action: 'steer', jobId: 'j', taskId: 't' });
  f.resume.listeners.click(); await tick();
  assert.deepEqual(calls, [['inspect', { jobId: 'j', taskId: 't' }], ['steer', { jobId: 'j', taskId: 't' }], { action: 'resume', jobId: 'j' }]);
  const terminal = { ...job, terminal: true };
  controls.update({ supported: true, job: terminal, reason: 'Previous job stopped.' });
  assert.equal(f.form.hidden, false);
  assert.equal(f.resume.hidden, true);
  assert.equal(f.root.hidden, false);
  assert.equal(f.message.textContent, 'Previous job stopped.');
  assert.equal(f.panel.props.job, terminal);
  assert.match(f.root.markup, /<p class="orchestration-controls__message" role="status"[^>]*><\/p>\s*<div class="orchestration-controls__panel"><\/div>\s*<form\b/);

  panelAction({ action: 'inspect', jobId: 'j', taskId: 't' });
  submit();
  await tick();
  assert.deepEqual(calls.slice(3), [
    ['inspect', { jobId: 'j', taskId: 't' }],
    { action: 'start', prompt: 'hello', cwd: 'C:\\repo', role: 'build', review: true, visual: false, previewUrl: '' },
  ]);
  controls.dispose();
});

test('rejects overlong prompts and static preview query strings or fragments before dispatch', async () => {
  const f = fixture(), calls = [];
  const controls = mount(f.element, { onCommand: x => calls.push(x), onInspect() {}, onSteer() {} });
  controls.update({ supported: true, job: null });
  const fields = f.form.elements;
  fields.visual.checked = true;
  const submit = () => f.form.listeners.submit({ preventDefault() {} });
  for (const suffix of ['?q=value', '#section']) {
    fields.previewUrl.value = 'http://localhost:3000/' + suffix;
    submit();
    assert.match(f.message.textContent, /loopback/i);
  }
  fields.previewUrl.value = '';
  fields.prompt.value = 'X'.repeat(16001);
  submit();
  assert.match(f.message.textContent, /16,000/);
  assert.equal(calls.length, 0);
  fields.prompt.value = 'X'.repeat(16000);
  submit();
  await tick();
  assert.equal(calls.length, 1);
  controls.dispose();
});
