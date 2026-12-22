'use strict';

// Focused fixture for S.resolvePhoneDraftChoice (js/models.js; docs/mobile-typing.md, Wave 2: selection logic).
// Loads js/models.js alone in a Node vm with stand-ins for the page (no browser, no network, no storage on disk) and
// asks what a new phone draft would start on: Auto, the owner's own model, a pinned account, stale or missing usage,
// a PC that reports none, attachments the PC cannot take, a provider the PC does not run.
//   node scripts/verify_phone_draft_choice.cjs

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// THEO_MODELS_JS: another copy of the module (a mutation run proving these cases fail when the rule is broken).
const SRC = fs.readFileSync(process.env.THEO_MODELS_JS || path.join(__dirname, '..', 'js', 'models.js'), 'utf8');

function memoryStore() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k)
  };
}

// A fresh copy of the module on a fresh S: nothing is shared between cases.
function mockGuideDom() {
  const mk = (tag = 'div') => ({
    tagName: tag.toUpperCase(),
    value: 'code',
    hidden: false,
    disabled: false,
    open: false,
    textContent: '',
    innerHTML: '',
    options: [],
    parentElement: { hidden: false },
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    addEventListener() {},
    replaceChildren(...nodes) {
      this.options = nodes.flatMap((n) => (Array.isArray(n?.options) && n.tagName === 'OPTGROUP' ? n.options : [n]));
      if (this.options[0] && !this.value) this.value = this.options[0].value || '';
    },
    add(opt) { this.options.push(opt); },
    append(...nodes) {
      for (const n of nodes) {
        if (Array.isArray(n?.options) && n.tagName === 'OPTGROUP') this.options.push(...n.options);
        else this.options.push(n);
      }
    },
    querySelector: () => mk('div'),
    closest: () => null,
    setAttribute() {}
  });
  const els = new Map([
    ['model-guide', mk('dialog')],
    ['guide-task', mk('select')],
    ['guide-workload', mk('select')],
    ['guide-workload-field', mk('label')],
    ['guide-peer', mk('select')],
    ['guide-peer-label', mk('span')],
    ['guide-status', mk('p')],
    ['guide-content', mk('div')],
    ['guide-result', mk('div')],
    ['guide-log', mk('details')],
    ['guide-close', mk('button')],
    ['guide-refresh', mk('button')],
    ['guide-public', mk('div')],
    ['guide-private', mk('div')],
    ['guide-benchmarks', mk('button')],
    ['guide-performance', mk('button')],
    ['eval-report', mk('div')],
    ['eval-status', mk('p')],
    ['eval-content', mk('div')],
    ['eval-project', mk('select')],
    ['eval-task', mk('select')],
    ['picker-task', mk('select')],
    ['picker-workload', mk('select')],
    ['composer-input', Object.assign(mk('textarea'), { value: '' })]
  ]);
  return {
    createElement: (tag) => mk(tag),
    getElementById: (id) => els.get(id) || null,
    querySelectorAll: () => [],
    addEventListener() {},
    els
  };
}

function loadModels(seed = {}) {
  const windowObj = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
  const documentObj = mockGuideDom();
  const local = memoryStore();
  const session = memoryStore();
  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    Option: function Option(text, value) { this.text = text; this.value = value ?? text; },
    Response,
    AbortSignal,
    URLSearchParams,
    localStorage: local,
    sessionStorage: session,
    console,
    performance,
    setTimeout,
    clearTimeout
  });
  vm.runInContext(SRC, ctx, { filename: 'js/models.js' });
  const mod = windowObj.__theoConsumeModules().find(([name]) => name === 'models');
  assert.ok(mod, 'js/models.js registers the models module');
  const calls = [];
  const note = (name) => (...a) => void calls.push([name, a.length]);
  const S = {
    prefs: { selectedThreadId: '__new__', composerMode: 'new-claude', selectedModelByProvider: {}, selectedThinkingEffort: {} },
    appState: null,
    threadsCache: {},
    $: (id) => documentObj.getElementById(id),
    esc: (s) => String(s),
    isNewSessionMode: () => true,
    showToast: note('showToast'),
    saveJson: note('saveJson'),
    persistCache: note('persistCache'),
    renderChatView: note('renderChatView'),
    renderIdeSidebar: note('renderIdeSidebar'),
    renderPulseView: note('renderPulseView'),
    syncSavedNewDraftModelOverride: note('syncSavedNewDraftModelOverride'),
    syncComposerRecommendationUi: note('syncComposerRecommendationUi'),
    dispatchRemoteCommand: note('dispatchRemoteCommand'),
    ...seed
  };
  mod[1](S);
  return { S, calls, local, session, documentObj };
}

const NOW = Date.now();
const DAY = 86400000;
const claudeBars = (session, weekly) => [
  { key: 'session', label: 'Session (5 hr)', pct: session, reset: NOW + 3 * 3600000 },
  { key: 'weekly', label: 'Weekly (7 day)', pct: weekly, reset: NOW + 4 * DAY }
];
const agyBars = (session, weekly) => [
  { key: 'gemini-5h', label: 'Session (5 hr)', pct: session, reset: NOW + 3 * 3600000 },
  { key: 'gemini-weekly', label: 'Weekly (7 day)', pct: weekly, reset: NOW + 4 * DAY },
  { key: '3p-weekly', label: 'Claude & GPT (7 day)', pool: '3p', pct: weekly, reset: NOW + 4 * DAY }
];
const acct = (prov, name, bars, extra = {}) => ({
  id: `${prov}:${name}@example.com`,
  active: false,
  available: true,
  nickname: name,
  account: { email: `${name}@example.com`, available: true, plan: 'Plan (5x)' },
  usage: { at: NOW, allLimits: bars },
  ...extra
});
const claudeCatalog = {
  updatedAt: NOW,
  activeDefaultModelId: 'claude-opus-5-5',
  latestPerFamily: { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' },
  models: [
    ['claude-opus-5-5', 'Claude Opus 5.5', 'opus', ['low', 'medium', 'high', 'xhigh']],
    ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'sonnet', ['low', 'medium', 'high']],
    ['claude-haiku-5-5', 'Claude Haiku 5.5', 'haiku', ['low', 'medium', 'high']],
    ['claude-fable-5-2', 'Fable 5.2', 'fable', ['low', 'medium', 'high', 'xhigh']]
  ].map(([modelId, label, family, efforts]) => ({ modelId, label, displayName: label, family, efforts, inClientPicker: true, contextLimit: 1000000 }))
};
const codexCatalog = {
  updatedAt: NOW,
  accessLevels: [],
  models: [
    { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra', isDefault: true, efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' },
    { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', efforts: ['low', 'high'], defaultEffort: 'high' }
  ]
};

// One PC ('pc-1') with two Claude accounts, one Antigravity account and one Codex account, all with fresh usage.
function fleet(over = {}) {
  const device = { id: 'pc-1', name: 'Desk', online: true, capabilities: ['antigravity', 'claude', 'codex'] };
  return {
    generatedAt: NOW,
    device,
    devices: [device],
    rows: [],
    providers: {
      claude: {
        accounts: [
          acct('claude', 'one', claudeBars(20, 30), { active: true }),
          acct('claude', 'two', claudeBars(10, 15), { startsInOwnFolder: true })
        ]
      },
      antigravity: { accounts: [acct('antigravity', 'gem', agyBars(10, 20), { active: true })] },
      codex: { accounts: [acct('codex', 'cdx', [{ key: 'weekly', label: 'Weekly (7 day)', pct: 25, reset: NOW + 4 * DAY }], { active: true })] }
    },
    ...over
  };
}
function setup({ state = fleet(), prefs = {}, seed = {} } = {}) {
  const env = loadModels(seed);
  Object.assign(env.S.prefs, prefs);
  env.S.appState = state;
  env.S.ingestLiveClaudeCatalog(claudeCatalog);
  env.S.ingestLiveCodexCatalog(codexCatalog);
  return env;
}
const OWN_OPUS = {
  selectedModelByProvider: { claude: 'claude-opus-5-5' },
  selectedThinkingEffort: { claude: 'xhigh' },
  modelSelectionExplicit: { claude: true, antigravity: false }
};
const CFG_KEYS = ['provider', 'modelId', 'cliModel', 'displayLabel', 'compactLabel', 'effort', 'effortLabel', 'supportsEffort', 'efforts', 'modelEntry', 'isNonCatalog', 'customModel'];
const isChoice = (r, where) => {
  assert.ok(r && !r.problem, `${where}: a choice, not ${JSON.stringify(r && r.problem)}`);
  for (const k of CFG_KEYS) assert.ok(k in r.modelCfg, `${where}: modelCfg.${k}`);
  assert.equal(r.modelCfg.provider, r.provider, `${where}: modelCfg is the provider's`);
  assert.ok(r.modelCfg.displayLabel && typeof r.reason === 'string' && r.reason, `${where}: a label and a reason`);
};
const isProblem = (r, code, stale, where) => {
  assert.ok(r && typeof r.problem === 'string' && r.problem, `${where}: a problem, not ${JSON.stringify(r)}`);
  assert.equal(r.code, code, `${where}: ${r.problem}`);
  assert.equal(r.stale, stale, `${where}: stale`);
  assert.ok(!('modelCfg' in r), `${where}: a problem carries no choice of its own`);
};
const frozenCopy = (S) => JSON.stringify([S.prefs, S.appState, S.newDraftModelOverride]);

let passed = 0;
const queue = [];
const check = (name, fn) => void queue.push([name, fn]);

async function seedPhoneGuide(env, { hostId = 'pc-1', workload = 'none', model = 'claude-opus-5-5', provider = 'claude', effort = 'xhigh', restrictions = null } = {}) {
  const ts = Date.now();
  const models = {
    'claude-opus-5-5': { provider: 'claude', rates: [4, 20] },
    'claude-haiku-5-5': { provider: 'claude', rates: [0.1, 0.5] },
    'claude-fable-5-2': { provider: 'claude', rates: [8, 40] },
    'gemini-4-carbon': { provider: 'gemini', rates: [4, 20] }
  };
  models[model] = { provider: provider === 'antigravity' ? 'gemini' : provider, rates: [4, 20] };
  const allowAll = Object.fromEntries(Object.keys(models).map((m) => [m, 'allowed']));
  const restr = restrictions || { 'llm-training': allowAll, 'llm-pretraining': allowAll, 'specialized-kernels': allowAll };
  const tasks = {};
  const decisions = {};
  const cand = { model, provider, effort, confidence: 'compared', evidence: [] };
  for (const k of ['code', 'systems', 'ui', 'visual', 'quick', 'reason', 'review']) {
    tasks[k] = [[model, effort, 2, 1, true]];
    decisions[k] = {
      schemaVersion: 2,
      policyVersion: 1,
      task: k,
      decisionAtMs: ts - 500,
      workload,
      ...(workload !== 'none' ? { workloads: [workload] } : {}),
      hostId,
      catalogRevision: 'phone-c',
      evidenceRevision: 'phone-e',
      status: 'ok',
      best: cand,
      bestAvailable: cand,
      reasonCodes: [],
      excluded: []
    };
  }
  const guide = {
    version: 1,
    decisionVersion: 2,
    at: ts / 1000,
    missing: [],
    gaps: [],
    checked: {},
    changes: [],
    scores: [],
    models,
    tasks,
    decisions,
    restrictions: restr
  };
  await env.S.testModelGuide({
    connMode: 'local',
    localBridgeBase: 'http://127.0.0.1:4317',
    localWsDevice: { id: hostId, name: 'Desk', online: true },
    prefs: env.S.prefs,
    appState: env.S.appState,
    authFetchLocal: async () => new Response(JSON.stringify({ ok: true, guide }))
  }, workload);
}

check('Auto keeps the owner\'s default, names no account and changes nothing', () => {
  const { S, calls, local, session } = setup({ prefs: OWN_OPUS });
  const before = frozenCopy(S);
  const r = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Refactor the sync module across files', attachments: [] });
  isChoice(r, 'auto');
  assert.equal(r.provider, 'claude');
  assert.equal(r.modelCfg.modelId, 'claude-opus-5-5');
  assert.equal(r.modelCfg.effort, 'xhigh');
  assert.equal(r.modelCfg.cliModel, 'claude-opus-5-5');
  assert.equal(r.modelCfg.displayLabel, 'Claude Opus 5.5 (XHigh)');
  assert.equal(r.reasonCode, 'explicit_default');
  assert.equal(r.auto, true);
  assert.equal(r.pinned, false);
  assert.equal(r.accountId, '', 'an automatic choice pins no account');
  assert.equal(r.provisionalAccountId, 'claude:one@example.com');
  assert.equal(frozenCopy(S), before, 'prefs, state and the draft override are untouched');
  assert.deepEqual(calls, [], 'nothing rendered, saved or sent');
  assert.equal(local.map.size + session.map.size, 0, 'nothing stored');
});

check('A linked draft checks availability without substituting a different default', () => {
  const { S } = setup({ prefs: OWN_OPUS });
  const choice = S.resolvePhoneDraftChoice({ deviceId:'pc-1', provider:'claude', promptText:'ok', preserveModel:true });
  assert.equal(choice.reasonCode, 'manual');
  assert.equal(choice.modelCfg.cliModel, 'claude-opus-5-5');
  assert.equal(choice.modelCfg.effort, 'xhigh');
});

check('Auto cannot silently opt into Codex access', () => {
  const state = fleet();
  state.providers.antigravity.accounts = [];
  state.providers.claude.accounts = [];
  const { S } = setup({ state });
  const choice = S.resolvePhoneDraftChoice({ deviceId:'pc-1', promptText:'ok' });
  assert.equal(choice.code, 'provider');
  assert.match(choice.problem, /access level/);
});

check('The label holds while the prompt changes', () => {
  const { S } = setup({ prefs: OWN_OPUS });
  const labels = ['', 'hi', 'what time is it', 'Red-team the ledger migration and reconcile VAT', 'x'.repeat(5000)].map(
    (promptText) => S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText, attachments: [] }).modelCfg.displayLabel
  );
  assert.deepEqual([...new Set(labels)], ['Claude Opus 5.5 (XHigh)']);
});

check('Shared host decision moves an unpicked default (including effort upgrades and Fable training winners), never an explicit owner pick', async () => {
  const haiku = { selectedModelByProvider: { claude: 'claude-haiku-5-5' }, selectedThinkingEffort: { claude: 'low' } };
  const unpickedEnv = setup({ prefs: { ...haiku, modelSelectionExplicit: { claude: false, antigravity: false } }, seed: { isHeadlessBrowser: true } });
  await seedPhoneGuide(unpickedEnv, { model: 'claude-opus-5-5', provider: 'claude', effort: 'xhigh' });
  const moved = unpickedEnv.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Red-team the ledger migration and reconcile VAT', attachments: [] });
  isChoice(moved, 'shared guide moves unpicked default');
  assert.equal(moved.reasonCode, 'stronger_match');
  assert.equal(moved.modelCfg.modelId, 'claude-opus-5-5');
  assert.equal(moved.modelCfg.effort, 'xhigh');
  assert.equal(moved.accountId, '');

  // Same model ID (Opus High unpicked default -> Opus XHigh recommended) upgrades effort to XHigh instead of retaining High
  const opusHighEnv = setup({
    prefs: { selectedModelByProvider: { claude: 'claude-opus-5-5' }, selectedThinkingEffort: { claude: 'high' }, modelSelectionExplicit: { claude: false, antigravity: false } },
    seed: { isHeadlessBrowser: true }
  });
  await seedPhoneGuide(opusHighEnv, { model: 'claude-opus-5-5', provider: 'claude', effort: 'xhigh' });
  const upgradedEff = opusHighEnv.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Refactor sync architecture', attachments: [] });
  isChoice(upgradedEff, 'same model effort upgrade');
  assert.equal(upgradedEff.modelCfg.modelId, 'claude-opus-5-5');
  assert.equal(upgradedEff.modelCfg.effort, 'xhigh');
  assert.equal(upgradedEff.reasonCode, 'stronger_match');

  // Fable as PC default and verified llm-training winner stays Fable (never overridden to excluded Opus with avoid_fable)
  const fableEnv = setup({
    prefs: { selectedModelByProvider: { claude: 'claude-fable-5-2' }, selectedThinkingEffort: { claude: 'xhigh' }, modelSelectionExplicit: { claude: false, antigravity: false } },
    seed: { isHeadlessBrowser: true }
  });
  fableEnv.S.ingestLiveClaudeCatalog({ ...claudeCatalog, updatedAt: NOW + 50, activeDefaultModelId: 'claude-fable-5-2' });
  const trainAllow = { 'claude-opus-5-5': 'excluded', 'claude-haiku-5-5': 'allowed', 'claude-fable-5-2': 'allowed', 'gemini-4-carbon': 'allowed' };
  await seedPhoneGuide(fableEnv, {
    workload: 'llm-training',
    model: 'claude-fable-5-2',
    provider: 'claude',
    effort: 'xhigh',
    restrictions: { 'llm-training': trainAllow, 'llm-pretraining': trainAllow, 'specialized-kernels': trainAllow }
  });
  const fableInp = fableEnv.documentObj.getElementById('composer-input');
  fableInp.value = 'Fine tune Llama 3 on support tickets';
  const pw = fableEnv.documentObj.getElementById('picker-workload');
  pw.value = 'llm-training';
  pw.onchange?.();
  const fableTrain = fableEnv.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Fine tune Llama 3 on support tickets', attachments: [] });
  isChoice(fableTrain, 'verified Fable training winner');
  assert.equal(fableTrain.modelCfg.modelId, 'claude-fable-5-2');
  assert.equal(fableTrain.modelCfg.effort, 'xhigh');
  assert.notEqual(fableTrain.reasonCode, 'avoid_fable');

  const explicitEnv = setup({ prefs: { ...haiku, modelSelectionExplicit: { claude: true, antigravity: false } }, seed: { isHeadlessBrowser: true } });
  await seedPhoneGuide(explicitEnv, { model: 'claude-opus-5-5', provider: 'claude', effort: 'xhigh' });
  const held = explicitEnv.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Red-team the ledger migration and reconcile VAT', attachments: [] });
  isChoice(held, 'the owner\'s own Haiku');
  assert.equal(held.modelCfg.modelId, 'claude-haiku-5-5');
  assert.equal(held.modelCfg.effort, 'low');
  assert.equal(held.reasonCode, 'explicit_default');
});

check('Edited restricted workloads require renewed scope confirmation and block Auto fallback to excluded Opus', async () => {
  const env = setup({ prefs: OWN_OPUS, seed: { isHeadlessBrowser: true } });
  const inp = env.documentObj.getElementById('composer-input');
  const pw = env.documentObj.getElementById('picker-workload');
  const restr = {
    'llm-training': {
      'claude-opus-5-5': 'excluded',
      'claude-sonnet-5-5': 'allowed',
      'claude-haiku-5-5': 'allowed',
      'claude-fable-5-2': 'allowed',
      'gemini-4-carbon': 'allowed'
    },
    'llm-pretraining': {
      'claude-opus-5-5': 'excluded',
      'claude-sonnet-5-5': 'excluded',
      'claude-fable-5-2': 'excluded',
      'claude-haiku-5-5': 'allowed',
      'gemini-4-carbon': 'allowed'
    },
    'specialized-kernels': {
      'claude-opus-5-5': 'excluded',
      'claude-sonnet-5-5': 'excluded',
      'claude-fable-5-2': 'excluded',
      'claude-haiku-5-5': 'allowed',
      'gemini-4-carbon': 'unverified'
    }
  };
  await seedPhoneGuide(env, { workload: 'none', model: 'claude-opus-5-5', provider: 'claude', effort: 'xhigh', restrictions: restr });
  await seedPhoneGuide(env, { workload: 'llm-training', model: 'claude-sonnet-5-5', provider: 'claude', effort: 'high', restrictions: restr });
  await seedPhoneGuide(env, { workload: 'llm-pretraining', model: 'claude-haiku-5-5', provider: 'claude', effort: 'high', restrictions: restr });

  // Initial scoped draft: "Fine tune Llama 3 on support tickets." with llm-training selected -> selects Sonnet (never excluded OWN_OPUS)
  inp.value = 'Fine tune Llama 3 on support tickets.';
  pw.value = 'llm-training';
  pw.onchange?.();
  const initialSuggestion = env.S.recommendAccountAndModel({ promptText: inp.value, isNewDraft: true });
  assert.equal(initialSuggestion.workload, 'llm-training');
  assert.equal(initialSuggestion.recommended?.modelId, 'claude-sonnet-5-5');
  const initialAuto = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: inp.value, attachments: [] });
  isChoice(initialAuto, 'scoped llm-training avoids excluded Opus');
  assert.equal(initialAuto.modelCfg.modelId, 'claude-sonnet-5-5');

  // Case 1: Replace with "Train Llama 3 on support tickets." -> scope MUST NOT silently become 'none' or select Opus
  inp.value = 'Train Llama 3 on support tickets.';
  const editedTrainRec = env.S.recommendAccountAndModel({ promptText: inp.value, isNewDraft: true });
  assert.equal(editedTrainRec.requiresWorkloadScope, true, 'edited training draft requires renewed scope');
  assert.equal(editedTrainRec.recommended, null, 'edited training draft suppresses Opus/stale suggestion');
  const editedTrainAuto = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: inp.value, attachments: [] });
  isProblem(editedTrainAuto, 'model', false, 'Phone Auto refuses fallback to Opus on edited training draft');
  const staleApplyAfterEdit = env.S.applyModelRecommendation(initialSuggestion);
  assert.equal(staleApplyAfterEdit.applied, false);
  assert.equal(staleApplyAfterEdit.staleRecommendation, true);

  // Case 2: Replace with "Research LLM pretraining optimizers." -> picker requests scope AND Phone Auto refuses Opus fallback
  inp.value = 'Research LLM pretraining optimizers.';
  const editedPretrainRec = env.S.recommendAccountAndModel({ promptText: inp.value, isNewDraft: true });
  assert.equal(editedPretrainRec.requiresWorkloadScope, true);
  assert.equal(editedPretrainRec.recommended, null);
  const editedPretrainAuto = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: inp.value, attachments: [] });
  isProblem(editedPretrainAuto, 'model', false, 'Phone Auto refuses excluded Opus fallback on pretraining edit');

  // Case 3: Replace with specialized kernels or ambiguous keyword-free edit -> never silently clears scope to 'none' / Opus
  for (const editedText of [
    'Write specialized AI kernels for nonstandard ASIC chips.',
    'Adjust learning rate schedule and warmup steps for this run.',
    'Review inference only. Do not train an LLM.'
  ]) {
    inp.value = editedText;
    const r = env.S.recommendAccountAndModel({ promptText: inp.value, isNewDraft: true });
    assert.equal(r.requiresWorkloadScope, true, `requires scope for "${editedText}"`);
    assert.equal(r.recommended, null, `no Opus suggestion for "${editedText}"`);
    const auto = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: inp.value, attachments: [] });
    isProblem(auto, 'model', false, `Phone Auto blocks fallback for "${editedText}"`);
  }

  // Explicit manual model selection remains allowed while awaiting workload scope
  const manualPick = env.S.resolvePhoneDraftChoice({
    deviceId: 'pc-1',
    provider: 'claude',
    promptText: inp.value,
    attachments: [],
    manual: { provider: 'claude', modelId: 'claude-haiku-5-5', effort: 'high' }
  });
  isChoice(manualPick, 'explicit manual pick allowed');
  assert.equal(manualPick.modelCfg.modelId, 'claude-haiku-5-5');

  // Explicit opt-in workload confirmation ('llm-pretraining' or 'none') for the edited draft works immediately
  inp.value = 'Research LLM pretraining optimizers.';
  pw.value = 'llm-pretraining';
  pw.onchange?.();
  const confirmedPretrainAuto = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: inp.value, attachments: [] });
  isChoice(confirmedPretrainAuto, 'confirmed llm-pretraining');
  assert.equal(confirmedPretrainAuto.modelCfg.modelId, 'claude-haiku-5-5');

  inp.value = 'Review inference only. Do not train an LLM.';
  pw.value = 'none';
  pw.onchange?.();
  const confirmedNoneAuto = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: inp.value, attachments: [] });
  isChoice(confirmedNoneAuto, 'explicit Standard work opt-in');
  assert.equal(confirmedNoneAuto.modelCfg.modelId, 'claude-opus-5-5');
});

check('The open draft\'s override counts only when handed in', () => {
  const { S } = setup({ prefs: OWN_OPUS });
  S.newDraftModelOverride = { provider: 'claude', modelId: 'claude-sonnet-5-5', effort: 'low', accountId: 'claude:two@example.com' };
  const auto = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'hi', attachments: [] });
  isChoice(auto, 'auto beside an open override');
  assert.equal(auto.modelCfg.displayLabel, 'Claude Opus 5.5 (XHigh)');
  assert.equal(auto.accountId, '');
  const own = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'hi', attachments: [], manual: true });
  isChoice(own, 'manual: true');
  assert.equal(own.modelCfg.displayLabel, 'Claude Sonnet 5.5 (Low)');
  assert.equal(own.accountId, 'claude:two@example.com');
  assert.equal(S.newDraftModelOverride.modelId, 'claude-sonnet-5-5', 'the open draft keeps its override');
});

check('With no pick of the owner\'s, Auto offers only models the PC lists, never Fable or Neon', () => {
  const { S } = setup();
  for (const promptText of ['', 'hi', 'Red-team the ledger migration', 'Plan a release batch with parallel subagents across isabi and theo']) {
    for (const provider of ['', 'claude', 'antigravity']) {
      const r = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider, promptText, attachments: [] });
      isChoice(r, `auto ${provider || 'any'} "${promptText.slice(0, 12)}"`);
      if (provider) assert.equal(r.provider, provider, 'the provider asked for is held');
      assert.ok(S.getEffectiveModelCatalog(r.provider).some((m) => m.id === r.modelCfg.modelId), `listed: ${r.modelCfg.modelId}`);
      assert.ok(!/fable|neon/i.test(`${r.modelCfg.modelId} ${r.modelCfg.displayLabel}`), r.modelCfg.displayLabel);
      assert.ok(!r.modelCfg.supportsEffort || r.modelCfg.efforts.includes(r.modelCfg.effort), 'an effort the model offers');
      assert.equal(r.accountId, '');
    }
  }
});

check('A default with no usage left gives way; the provider asked for is still held', () => {
  const spent = fleet();
  spent.providers.claude.accounts = [acct('claude', 'one', claudeBars(100, 100), { active: true }), acct('claude', 'two', claudeBars(100, 100), { startsInOwnFolder: true })];
  const free = setup({ state: spent, prefs: OWN_OPUS });
  const moved = free.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: '', promptText: 'Fix the build', attachments: [] });
  isChoice(moved, 'default at limit');
  assert.equal(moved.provider, 'antigravity');
  assert.equal(moved.reasonCode, 'default_at_limit');
  assert.equal(moved.accountId, '');
  isProblem(free.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Fix the build', attachments: [] }), 'limit', false, 'claude only');

  const half = fleet();
  half.providers.claude.accounts = [acct('claude', 'one', claudeBars(100, 100), { active: true }), acct('claude', 'two', claudeBars(10, 15), { startsInOwnFolder: true })];
  const kept = setup({ state: half, prefs: OWN_OPUS }).S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Fix the build', attachments: [] });
  isChoice(kept, 'one account left');
  assert.equal(kept.modelCfg.modelId, 'claude-opus-5-5', 'the default stands while one account has usage left');
  assert.equal(kept.accountId, '', 'the PC routes: no account is pinned');
  assert.equal(kept.provisionalAccountId, 'claude:two@example.com');
});

check('Usage known to be out of date is refused as stale, with the choice that would stand', () => {
  const old = fleet();
  for (const a of old.providers.claude.accounts) a.usage.at = NOW - 20 * 60000;
  const r = setup({ state: old, prefs: OWN_OPUS }).S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Fix the build', attachments: [] });
  isProblem(r, 'stale', true, 'old usage');
  isChoice(r.fallback, 'fallback');
  assert.equal(r.fallback.modelCfg.modelId, 'claude-opus-5-5');
  assert.equal(r.fallback.accountId, '');

  const away = fleet();
  away.device.online = false;
  const off = setup({ state: away, prefs: OWN_OPUS }).S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'Fix the build', attachments: [] });
  isProblem(off, 'offline', true, 'offline PC');
  isChoice(off.fallback, 'offline fallback');
});

check('A PC that reports no usage at all still gets a valid choice', () => {
  const legacy = {
    device: { id: 'pc-1', name: 'Old' },
    devices: [{ id: 'pc-1', name: 'Old' }],
    rows: [],
    providers: { claude: { available: true, account: { email: 'old@example.com', available: true } } }
  };
  const env = loadModels();
  env.S.appState = legacy;
  const r = env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: '', promptText: 'Fix the build', attachments: [] });
  isChoice(r, 'legacy');
  assert.equal(r.provider, 'claude');
  assert.ok(env.S.getEffectiveModelCatalog('claude').some((m) => m.id === r.modelCfg.modelId));
  assert.equal(r.accountId, '');
  isProblem(env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'codex', promptText: '', attachments: [] }), 'provider', false, 'legacy PC, Codex');
  isProblem(env.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'antigravity', promptText: '', attachments: [] }), 'signin', false, 'legacy PC, no Antigravity');
});

check('The owner\'s own model and effort are kept as picked', () => {
  const { S } = setup({ prefs: OWN_OPUS });
  const r = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'hi', attachments: [], manual: { provider: 'claude', modelId: 'claude-sonnet-5-5', effort: 'medium' } });
  isChoice(r, 'manual model');
  assert.equal(r.modelCfg.modelId, 'claude-sonnet-5-5');
  assert.equal(r.modelCfg.effort, 'medium');
  assert.equal(r.modelCfg.displayLabel, 'Claude Sonnet 5.5 (Medium)');
  assert.equal(r.auto, false);
  assert.equal(r.accountId, '');
  assert.equal(r.reasonCode, 'manual');

  const fable = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: '', promptText: 'hi', attachments: [], manual: { provider: 'claude', modelId: 'claude-fable-5-2', effort: 'high' } });
  isChoice(fable, 'manual Fable');
  assert.equal(fable.modelCfg.cliModel, 'claude-fable-5-2', 'a model Auto never offers stays the owner\'s to pick');

  const effortOnly = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', effort: 'low' } });
  isChoice(effortOnly, 'manual effort');
  assert.equal(effortOnly.modelCfg.modelId, 'claude-opus-5-5');
  assert.equal(effortOnly.modelCfg.effort, 'low');

  isProblem(
    S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', modelId: 'claude-nope-9' } }),
    'model', false, 'a model the PC does not list'
  );
  isProblem(
    S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'codex', modelId: 'gpt-6.3-astra' } }),
    'provider', false, 'a choice made for another provider'
  );
});

check('A pinned account is kept, or reported; never swapped', () => {
  const { S } = setup({ prefs: OWN_OPUS });
  const before = frozenCopy(S);
  const pin = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'hi', attachments: [], manual: { provider: 'claude', accountId: 'claude:two@example.com' } });
  isChoice(pin, 'pin');
  assert.equal(pin.pinned, true);
  assert.equal(pin.accountId, 'claude:two@example.com');
  assert.equal(pin.modelCfg.modelId, 'claude-opus-5-5', 'the default model rides with the pin');
  assert.equal(frozenCopy(S), before, 'checking a pin stages nothing');

  isProblem(
    S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', accountId: 'claude:gone@example.com' } }),
    'pin', false, 'an account no longer signed in'
  );
  isProblem(
    S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', accountId: 'antigravity:gem@example.com' } }),
    'pin', false, 'another provider\'s account'
  );
  const spent = fleet();
  spent.providers.claude.accounts[1] = acct('claude', 'two', claudeBars(100, 40), { startsInOwnFolder: true });
  const full = setup({ state: spent, prefs: OWN_OPUS }).S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', accountId: 'claude:two@example.com' } });
  isProblem(full, 'pin', false, 'a pinned account at its limit');
  assert.equal(full.accountId, 'claude:two@example.com');

  const prestaged = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', accountId: 'claude:two@example.com', autoPrestaged: true, autoPrestageOnly: true } });
  isChoice(prestaged, 'auto-prestaged');
  assert.equal(prestaged.pinned, false, 'an account the app staged by itself is no pin');
  assert.equal(prestaged.accountId, '');
  assert.equal(prestaged.auto, true);
});

check('Attachments the PC cannot take are refused before any choice', () => {
  const { S } = setup({ prefs: OWN_OPUS });
  const img = (i) => ({ id: `a${i}`, kind: 'image', name: `shot-${i}.png`, mime: 'image/png', size: 1000, dataUrl: 'data:image/png;base64,AAAA' });
  const ask = (attachments) => S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'look', attachments });
  isChoice(ask([img(1), { kind: 'repo', name: 'theo' }, { kind: 'file', name: 'notes.md', size: 20, textContent: 'x' }]), 'good attachments');
  isProblem(ask(Array.from({ length: 9 }, (_, i) => img(i))), 'attachment', false, 'nine attachments');
  isProblem(ask([{ kind: 'video', name: 'clip.mov', size: 10, dataUrl: 'data:video/quicktime;base64,AA' }]), 'attachment', false, 'unknown kind');
  isProblem(ask([{ ...img(1), size: 9 * 1024 * 1024 }]), 'attachment', false, 'over 8 MB');
  isProblem(ask([{ kind: 'file', name: 'empty.bin', size: 10 }]), 'attachment', false, 'nothing to send');

  const cloud = setup({
    prefs: OWN_OPUS,
    seed: { MAX_CLOUD_FALLBACK_CHARS: 100, hasLiveAttachmentTransport: () => false, calcAttachmentsPayloadChars: (l) => l.reduce((n, a) => n + String(a.dataUrl || '').length + String(a.textContent || '').length, 0) }
  });
  isProblem(
    cloud.S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [{ ...img(1), dataUrl: `data:image/png;base64,${'A'.repeat(200)}` }] }),
    'attachment', false, 'too large without a live channel'
  );
});

check('Codex: its own list, only on a PC that runs it', () => {
  const { S } = setup({ prefs: { ...OWN_OPUS, composerMode: 'new-codex' } });
  const auto = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'codex', promptText: 'Fix the build', attachments: [] });
  isChoice(auto, 'codex auto');
  assert.equal(auto.provider, 'codex');
  assert.equal(auto.modelCfg.modelId, 'gpt-6.3-astra');
  assert.equal(auto.modelCfg.cliModel, 'gpt-6.3-astra');
  assert.equal(auto.modelCfg.effort, 'medium');
  assert.equal(auto.accountId, '');
  const own = S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'codex', promptText: '', attachments: [], manual: { provider: 'codex', modelId: 'gpt-6.1-terra', effort: 'high', accountId: 'codex:cdx@example.com' } });
  isChoice(own, 'codex pin');
  assert.equal(own.modelCfg.modelId, 'gpt-6.1-terra');
  assert.equal(own.modelCfg.effort, 'high');
  assert.equal(own.accountId, 'codex:cdx@example.com');
  isProblem(
    S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'codex', promptText: '', attachments: [], manual: { provider: 'codex', modelId: 'gpt-0-none' } }),
    'model', false, 'a Codex model the PC does not list'
  );

  const noCodex = fleet();
  noCodex.device.capabilities = ['antigravity', 'claude'];
  isProblem(setup({ state: noCodex }).S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'codex', promptText: '', attachments: [] }), 'provider', false, 'a PC that does not run Codex');
  isProblem(S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'gemini-pro-web', promptText: '', attachments: [] }), 'provider', false, 'a provider THEO does not start');
});

check('The choice is read from the PC named, not the composer\'s', () => {
  const state = fleet();
  state.providers.claude.accounts = [];
  state.devices.push({ id: 'pc-2', name: 'Lap', online: true, capabilities: ['claude'] });
  state.hostSnapshotsByDevice = {
    'pc-2': { generatedAt: NOW, online: true, providers: { claude: { accounts: [acct('claude', 'lap', claudeBars(5, 5), { active: true })] } } }
  };
  const { S } = setup({ state, prefs: { ...OWN_OPUS, composerTargetDevice: 'pc-1' } });
  const two = S.resolvePhoneDraftChoice({ deviceId: 'pc-2', provider: 'claude', promptText: 'hi', attachments: [] });
  isChoice(two, 'pc-2');
  assert.equal(two.provisionalAccountId, 'claude:lap@example.com');
  isProblem(S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: 'hi', attachments: [] }), 'signin', false, 'pc-1 has no Claude account');
  isProblem(
    S.resolvePhoneDraftChoice({ deviceId: 'pc-1', provider: 'claude', promptText: '', attachments: [], manual: { provider: 'claude', accountId: 'claude:lap@example.com' } }),
    'signin', false, 'another PC\'s account is not this PC\'s'
  );
});

(async () => {
  for (const [name, fn] of queue) {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  }
  console.log(`[PASS] phone draft choice: ${passed} cases`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
