(() => {
  'use strict';
  const theoModuleQueue = [];
  Object.defineProperties(window, {
    __theoRegisterModule: {
      configurable: true,
      enumerable: false,
      writable: false,
      value: (name, fn) => { theoModuleQueue.push([name, fn]); }
    },
    __theoConsumeModules: {
      configurable: true,
      enumerable: false,
      writable: false,
      value: () => {
        delete window.__theoRegisterModule;
        delete window.__theoConsumeModules;
        return theoModuleQueue.slice();
      }
    }
  });

  window.__theoRegisterModule('models', (S) => {
  // The picker and the guide read the scheduled comparison over the same authenticated
  // host channels as the Inspector. Keep the report out of the public PWA and storage.
  const guideTasks = {
    code: ['Coding', 'Implementation, debugging and tests'],
    systems: ['Systems engineering', 'Changes spanning services, data and sync'],
    ui: ['Interface design', 'Layouts, interactions and visual detail'],
    visual: ['Visual analysis', 'Understanding screenshots and using a computer'],
    quick: ['Quick tasks', 'Short, routine work with a low token cost'],
    reason: ['Deep reasoning', 'Complex problems and multi-step decisions'],
    review: ['Code review', 'Independent checks for defects and regressions']
  };
  const guide = document.getElementById('model-guide');
  const guideTask = document.getElementById('guide-task');
  const guideWorkloadSel = document.getElementById('guide-workload');
  const guidePeer = document.getElementById('guide-peer');
  let guideVersion = 0;
  let guideData = null;
  let guideMeta = { host: '', hostId: '', live: false, limited: true, workload: 'none', transport: null };
  const LIVE_GUIDE_MAX_AGE = 120 * 1000;
  const HOURLY_REPORT_MAX_AGE = 2 * 60 * 60 * 1000;
  const WORKLOAD_SCOPE_KEYS = Object.freeze(['none', 'llm-training', 'llm-pretraining', 'specialized-kernels']);
  const VALID_DECISION_EFFORTS = Object.freeze({ low: 1, medium: 1, high: 1, xhigh: 1, fixed: 1 });
  const KNOWN_DECISION_EFFORTS = Object.freeze({
    fixed: 1, none: 1, minimal: 1, low: 1, medium: 1, high: 1, xhigh: 1, max: 1, ultra: 1, persistent: 1
  });
  const RANKED_DECISION_EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh']);
  const V2_DECISION_PROVIDERS = Object.freeze({
    antigravity: 'Antigravity',
    claude: 'Claude Code',
    codex: 'Codex'
  });
  const GUIDE_PROVIDER_OF = Object.freeze({
    antigravity: 'antigravity',
    gemini: 'antigravity',
    claude: 'claude',
    codex: 'codex'
  });
  const GUIDE_PROVIDER_LABELS = Object.freeze({ ...V2_DECISION_PROVIDERS, gemini: 'Antigravity' });
  const REASON_LABELS = Object.freeze({
    quota: 'Quota exhausted on higher-ranked route',
    login: 'Account sign-in required on host',
    sign_in_required: 'Account sign-in required on host',
    unverified: 'Live host availability unverified',
    unverified_model: 'Unverified model or alias',
    restricted: 'Restricted by workload policy',
    'llm-training': 'Excluded for LLM training',
    'llm-pretraining': 'Excluded for LLM pretraining research',
    'specialized-kernels': 'Excluded for specialized AI kernels',
    prohibited: 'Prohibited by owner policy',
    prohibited_model: 'Prohibited by owner policy',
    pin_conflict: 'Pinned model conflicts with policy',
    effort_conflict: 'Requested efforts conflict',
    effort_fallback: 'Adjusted to highest supported effort',
    effort_host_limited: 'Adjusted to highest host-supported effort',
    effort_highest_supported: 'Using highest supported effort',
    highest_supported_effort: 'Using highest supported effort',
    unsupported_effort: 'Requested effort not supported by route',
    fixed_effort: 'Model runs at fixed effort',
    fixed_job: 'Mandatory job model',
    owner_pin: 'Pinned by owner',
    pilot_active: 'Active low-risk project pilot',
    project_outcomes: 'Verified project outcomes applied',
    lower_task_fit: 'Fallback uses a lower task-fit tier',
    evidence_incomplete: 'Some benchmark sources are incomplete',
    provider_unverified: 'One or more provider catalogs unverified',
    stale_catalog: 'Provider catalog snapshot expired (>24h)',
    deprecated_model: 'Deprecated model excluded',
    min_context: 'Below required context window',
    missing_tool: 'Missing required tool capability',
    ambiguous_model: 'Ambiguous model alias',
    no_verified_fit: 'No verified task match',
    frontier_unverified: 'Uncertain frontier tier (using Extra high)',
    role_only: 'Role-based guidance',
    role_only_evidence: 'Role-based guidance',
    insufficient_evidence: 'Insufficient direct benchmark evidence',
    stale_host_facts: 'Host availability check expired (>2m)',
    host_offline: 'Host disconnected or offline',
    limited_legacy_host: 'Limited file snapshot without live host check',
    no_verified_match: 'No verified task match',
    quality_order: 'Shared quality ranking order'
  });
  const EXPLAIN_DECISIVE_SET = new Set(['fit', 'project', 'price4to1', 'rate_coverage', 'net', 'family', 'version', 'id', 'benchmark', 'pin']);
  const EXPLAIN_BASIS_SET = new Set(['family_rule', 'provider_speed', 'provider_guidance', 'shared_tests', 'family_guided', 'no_match']);
  const EXPLAIN_PROJECT_SET = new Set(['not_requested', 'insufficient', 'applied', 'pilot_active']);
  const EXPLAIN_CONFIDENCE_SET = new Set(['limited', 'compared', 'local']);
  const EXPLAIN_MISSING_SET = new Set(['quick_time', 'corrections', 'subscription_use', 'rates', 'shared_tests', 'project_outcomes']);
  const EXPLAIN_FRESH_SET = new Set(['current', 'stale', 'unknown']);
  const RATE_FRACTION_WORDS = Object.freeze({
    2: 'half', 3: 'one third', 4: 'one quarter', 5: 'one fifth', 6: 'one sixth',
    8: 'one eighth', 10: 'one tenth', 12: 'one twelfth', 15: 'one fifteenth', 20: 'one twentieth'
  });
  const PRETRAINING_DRAFT_RE = /\b(?:pre[- ]?train(?:ed|ing)?|from\s+scratch|scaling\s+laws?|tokenizer\s+training|pretraining)\b/i;
  const KERNELS_DRAFT_RE = /\b(?:specialized[- ](?:ai[- ]|ml[- ])?kernels?|nonstandard[- ](?:chips?|accelerators?|hardware)|(?:custom|ai|ml|accelerator|asic|npu|tpu)[- ]kernels?)\b|\bkernels?\b[\w\s,-]{0,32}\b(?:nonstandard|accelerators?|chips?|asic|npu|tpu)\b/i;
  const TRAINING_DRAFT_RE = /\b(?:fine[- ]?tun(?:e|ed|ing)|post[- ]?train(?:ed|ing)?|rlhf|rlaif|qlora|lora|dpo|grpo|ppo|sft|distill(?:ation|ing)?|llm[- ]train(?:ing)?|model[- ]train(?:ing)?)\b|\btrain(?:ing|ed)?\b(?!\s+(?:station|schedule|ride|platform)\b)/i;
  const NEGATED_RESTRICTED_DRAFT_RE = /\b(?:do\s+not|don't|never|without|no|not)\b[\w\s,-]{0,20}\b(?:train(?:ing|ed)?|fine[- ]?tun(?:e|ed|ing)|pre[- ]?train(?:ed|ing)?|kernels?)\b/i;
  function detectDraftWorkloadSignals(rawText) {
    const sample = String(rawText || '').slice(0, 8000);
    const hasPretraining = PRETRAINING_DRAFT_RE.test(sample);
    const hasKernels = KERNELS_DRAFT_RE.test(sample);
    const hasTraining = TRAINING_DRAFT_RE.test(sample);
    const hasAnyRestricted = hasPretraining || hasKernels || hasTraining;
    const hasNegation = hasAnyRestricted && NEGATED_RESTRICTED_DRAFT_RE.test(sample);
    return { hasPretraining, hasKernels, hasTraining, hasAnyRestricted, hasNegation };
  }
  function detectRestrictedDraftSignal(text) {
    return detectDraftWorkloadSignals(text).hasAnyRestricted;
  }
  function normalizeWorkloadScope(raw, fallback = '') {
    const s = String(raw ?? '').trim().toLowerCase();
    return WORKLOAD_SCOPE_KEYS.includes(s) ? s : fallback;
  }
  function parseRequestedWorkload(raw) {
    if (raw === undefined || raw === null || raw === '') return 'none';
    const clean = normalizeWorkloadScope(raw, '');
    if (!clean) throw Object.assign(new Error('Invalid workload scope'), { kind: 'malformed' });
    return clean;
  }
  function canonicalGuideProvider(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return Object.hasOwn(GUIDE_PROVIDER_OF, key) ? GUIDE_PROVIDER_OF[key] : '';
  }
  function guideProviderName(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return Object.hasOwn(GUIDE_PROVIDER_LABELS, key) ? GUIDE_PROVIDER_LABELS[key] : '';
  }
  function modelLabel(key) {
    return String(key || '')
      .replace(/^claude-([a-z]+)-(\d+)-(\d+)$/, 'Claude $1 $2.$3')
      .replace(/^(gpt|gemini)-(\d+)-(\d+)(?=-|$)/i, '$1-$2.$3')
      .replace(/^gemini-/i, 'Gemini ')
      .replace(/^gpt-/i, 'GPT~')
      .replace(/-/g, ' ')
      .replace(/\b[a-z]/g, c => c.toUpperCase())
      .replace('~', '-');
  }
  function formatGuideEffort(level) {
    const low = String(level || '').trim().toLowerCase();
    if (low === 'xhigh') return 'Extra high';
    if (low === 'fixed') return 'Fixed';
    return low ? low.replace(/^./, c => c.toUpperCase()) : 'Default';
  }
  function formatReasonCode(code) {
    const raw = String(code || '').trim();
    if (!raw) return '';
    const low = raw.toLowerCase();
    return Object.hasOwn(REASON_LABELS, low)
      ? REASON_LABELS[low]
      : raw.replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
  }
  function formatReasonList(codes) {
    const seen = new Set();
    const out = [];
    for (const c of Array.isArray(codes) ? codes : []) {
      const text = formatReasonCode(c);
      if (text && !seen.has(text)) {
        seen.add(text);
        out.push(text);
      }
    }
    return out;
  }
  function formatConfidenceLabel(conf) {
    if (typeof conf === 'number' && Number.isFinite(conf)) {
      return `${Math.round(conf <= 1 ? conf * 100 : conf)}% confidence`;
    }
    const low = String(conf || '').trim().toLowerCase();
    if (!low) return '';
    if (low === 'compared' || low === 'benchmark_and_fit') return 'Compared benchmarks';
    if (low === 'high') return 'High confidence';
    if (low === 'medium' || low === 'moderate') return 'Moderate confidence';
    if (low === 'low') return 'Low confidence';
    if (low === 'role_only' || low === 'role-only') return 'Role-based fit';
    if (low === 'insufficient' || low === 'insufficient_evidence') return 'Insufficient benchmark evidence';
    return low.replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
  }
  function isMkaBenchmarkSlug(name) {
    const base = String(name || '').trim().toLowerCase().replace(/-(?:openai|anthropic|google)$/, '');
    return /^(?:mka(?:[-_ ]climb(?:[-_ ]wsr)?)?|climb[-_ ]wsr)(?:$|[-_ ]v?\d)/.test(base);
  }
  function hasVisualProxyBenchmark(names) {
    return (Array.isArray(names) ? names : []).some(n => {
      const base = String(n || '').trim().toLowerCase();
      return isMkaBenchmarkSlug(base) || /^(?:video[-_ ]mme|chartography|mmmu)(?:$|[-_ ])/.test(base);
    });
  }
  const VISUAL_PROXY_SCOPE_CAVEAT = 'MKA (Climb WSR) and Video-MME test multimodal and video understanding. Neither measures how accurately a model spots defects in your screenshots.';
  function formatTestTitle(name) {
    const stripped = String(name || '').replace(/-(?:openai|anthropic|google)$/, '');
    if (isMkaBenchmarkSlug(stripped)) {
      const ver = stripped
        .replace(/^(?:mka(?:[-_ ]climb(?:[-_ ]wsr)?)?|climb[-_ ]wsr)/i, '')
        .replace(/^[-_ ]+/, '')
        .replace(/(\d)-(\d)/g, '$1.$2')
        .replace(/[_-]+/g, ' ')
        .trim();
      return ver ? `MKA (Climb WSR) ${ver}` : 'MKA (Climb WSR)';
    }
    return stripped.replace(/(\d)-(\d)/g, '$1.$2')
      .replace(/[_-]+/g, ' ').replace('frontiercode', 'FrontierCode').replace('frontierswe', 'FrontierSWE')
      .replace('terminal bench', 'Terminal-Bench').replace(' aa', ' AA').replace('osworld', 'OSWorld')
      .replace('hle diamond', 'HLE Diamond').replace('automationbench', 'AutomationBench')
      .replace('graphwalks', 'GraphWalks').replace('video mme', 'Video-MME').replace('vals index', 'Vals Index')
      .replace('agents last exam', "Agents' Last Exam").replace(/^./, c => c.toUpperCase());
  }
  function formatEvidenceMetric(name) {
    const low = String(name || '').trim().toLowerCase();
    if (!low) return '';
    if (low === 'role_fit' || low === 'role-only' || low === 'role_only') return 'Role guidance';
    if (low === 'rates' || low === 'cost' || low === 'reference_cost') return 'Reference rates';
    return formatTestTitle(name);
  }
  const guideDate = at => at ? new Date(at * 1000).toLocaleString([], {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  }) : 'Unknown';
  const HEALTH_SOURCE_STATUS_SET = new Set(['current', 'overdue', 'expired', 'failed', 'unknown', 'review']);
  const HEALTH_SCHED_STATUS_SET = new Set(['current', 'overdue', 'failed', 'unknown']);
  const HEALTH_SOURCE_MODE_SET = new Set(['static', 'download']);
  const HEALTH_SOURCE_META = Object.freeze({
    google: ['Google rates', 'https://ai.google.dev/gemini-api/docs/pricing'],
    rates: ['LiteLLM rates', 'https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json'],
    tests: ['Google tests', 'https://deepmind.google/models/gemini/'],
    astra: ['OpenAI Astra snapshot', 'https://openai.com/index/introducing-gpt-6-3-astra/'],
    openai: ['OpenAI snapshot', 'https://openai.com/index/introducing-gpt-6-3-astra/'],
    anthropic: ['Anthropic snapshot', 'https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6']
  });
  const HEALTH_SOURCE_STATUS_LABELS = Object.freeze({
    current: 'Current',
    overdue: 'Overdue (>24h)',
    expired: 'Expired (>48h)',
    failed: 'Refresh failed',
    review: 'Needs review',
    unknown: 'Status unknown'
  });
  const HEALTH_SCHED_STATUS_LABELS = Object.freeze({
    current: 'Current',
    overdue: 'Overdue',
    failed: 'Failed',
    unknown: 'Status unknown'
  });
  function formatHealthSourceName(key) {
    if (Object.hasOwn(HEALTH_SOURCE_META, key)) return HEALTH_SOURCE_META[key][0];
    return String(key || '').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
  }
  function sanitizeGuideHealth(raw, { live = false } = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (raw.v !== undefined && raw.v !== 1) return null;
    const validEpoch = v => Number.isFinite(v) && v > 0 && (Date.now() - v * 1000 >= -LIVE_GUIDE_MAX_AGE) ? v : null;
    const validNonNegInt = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
    const outSources = {};
    if (raw.sources && typeof raw.sources === 'object' && !Array.isArray(raw.sources)) {
      for (const [k, src] of Object.entries(raw.sources)) {
        if (Object.keys(outSources).length >= 12) break;
        if (!/^[a-z][a-z0-9_-]{0,31}$/.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
        outSources[k] = {
          at: validEpoch(src.at),
          mode: HEALTH_SOURCE_MODE_SET.has(src.mode) ? src.mode : null,
          status: HEALTH_SOURCE_STATUS_SET.has(src.status) ? src.status : 'unknown',
          rows: validNonNegInt(src.rows),
          unknown: validNonNegInt(src.unknown),
          failures: validNonNegInt(src.failures)
        };
      }
    }
    let scheduler = null;
    if (raw.scheduler && typeof raw.scheduler === 'object' && !Array.isArray(raw.scheduler)) {
      const s = raw.scheduler;
      scheduler = {
        lastRun: validEpoch(s.lastRun),
        lastScan: live ? validEpoch(s.lastScan) : null,
        status: HEALTH_SCHED_STATUS_SET.has(s.status) ? s.status : 'unknown'
      };
    }
    const pair = p => p === null || (Array.isArray(p) && p.length === 2 &&
      typeof p[0] === 'string' && /^(claude|gemini|gpt)-[a-z0-9.-]{1,77}$/.test(p[0]) &&
      !/argon/i.test(p[0]) && ['low','medium','high','xhigh','fixed'].includes(p[1]));
    const outRoutes = {};
    if (raw.routes && typeof raw.routes === 'object' && !Array.isArray(raw.routes)) {
      for (const [taskKey, r] of Object.entries(raw.routes)) {
        if (!Object.hasOwn(guideTasks, taskKey) || !r || typeof r !== 'object' || Array.isArray(r)) continue;
        outRoutes[taskKey] = {
          ...(validEpoch(r.changedAt) && pair(r.leader) && pair(r.previous) &&
            {changedAt:r.changedAt, leader:r.leader, previous:r.previous}),
          missedRunAt: live && validEpoch(r.missedRunAt),
          disagreementAt: live && validEpoch(r.disagreementAt),
          directPeers: validNonNegInt(r.directPeers),
          families: validNonNegInt(r.families),
          sensitive: r.sensitive === true,
          presetOnly: r.presetOnly === true,
          presetSensitive: r.presetSensitive === true,
          narrow: r.narrow === true,
          indirect: r.indirect === true
        };
      }
    }
    if (!Object.keys(outSources).length && !scheduler && !Object.keys(outRoutes).length && raw.v !== 1) return null;
    return { v: 1, sources: outSources, scheduler, routes: outRoutes };
  }
  function summarizeGuideHealthSignals(health) {
    if (!health) return { degraded: false, totalUnknown: 0, hasUnknown: false, statusNotes: [] };
    const srcEntries = Object.entries(health.sources || {});
    let totalUnknown = 0;
    let hasUnknown = false;
    const attention = [];
    for (const [k, s] of srcEntries) {
      if (s.unknown !== null) {
        hasUnknown = true;
        totalUnknown += s.unknown;
      }
      if (s.status !== 'current' || (s.failures !== null && s.failures > 0)) {
        attention.push(`${formatHealthSourceName(k)} (${HEALTH_SOURCE_STATUS_LABELS[s.status] || 'Status unknown'})`);
      }
    }
    const schedBad = Boolean(health.scheduler && ['overdue', 'failed'].includes(health.scheduler.status));
    const notes = [];
    if (schedBad) notes.push(`Refresh job ${HEALTH_SCHED_STATUS_LABELS[health.scheduler.status].toLowerCase()}`);
    if (attention.length) notes.push(`Check ${attention.join(', ')}`);
    if (totalUnknown > 0) notes.push(`${totalUnknown} unknown source ${totalUnknown === 1 ? 'row' : 'rows'}`);
    return {
      degraded: Boolean(schedBad || attention.length > 0 || totalUnknown > 0),
      totalUnknown,
      hasUnknown,
      statusNotes: notes
    };
  }
  function renderGuideHealthBar(health, checked = {}) {
    const bar = S.$('guide-health-bar');
    if (!bar) return;
    const srcEntries = health ? Object.entries(health.sources || {}) : [];
    const sch = health?.scheduler || null;
    if (!srcEntries.length && !sch) {
      bar.hidden = true;
      bar.classList.remove('is-warn');
      setPickerHtml(bar, '');
      return;
    }
    const sig = summarizeGuideHealthSignals(health);
    const topParts = [];
    if (sch) {
      const schBits = [
        `Hourly job · ${HEALTH_SCHED_STATUS_LABELS[sch.status] || 'Status unknown'}`,
        sch.lastRun ? `last run ${guideDate(sch.lastRun)}` : '',
        sch.lastScan ? `local scan ${guideDate(sch.lastScan)}` : ''
      ].filter(Boolean);
      topParts.push(schBits.join(' · '));
    }
    if (sig.hasUnknown) {
      topParts.push(`${sig.totalUnknown} unknown ${sig.totalUnknown === 1 ? 'row' : 'rows'}`);
    }
    const flagged = [];
    const healthy = [];
    for (const [k, s] of srcEntries) {
      const name = formatHealthSourceName(k);
      const stamp = s.at || (Number.isFinite(checked[k]) ? checked[k] : null);
      const when = stamp ? guideDate(stamp) : 'date unknown';
      const modeTxt = s.mode === 'static' ? 'static' : s.mode === 'download' ? 'download' : '';
      const extra = [
        modeTxt,
        HEALTH_SOURCE_STATUS_LABELS[s.status] || 'Status unknown',
        when,
        s.unknown > 0 ? `${s.unknown} unknown` : '',
        s.failures > 0 ? `${s.failures} ${s.failures === 1 ? 'failure' : 'failures'}` : ''
      ].filter(Boolean).join(', ');
      if (s.status !== 'current' || (s.unknown !== null && s.unknown > 0) || (s.failures !== null && s.failures > 0)) {
        flagged.push(`${name} (${extra})`);
      } else {
        healthy.push(stamp ? `${name} (${when})` : name);
      }
    }
    const lines = [];
    if (topParts.length) lines.push(`<p><strong>Source freshness</strong> &middot; ${S.esc(topParts.join(' · '))}</p>`);
    if (flagged.length) lines.push(`<p><strong>Needs attention</strong> &middot; ${S.esc(flagged.join(' · '))}</p>`);
    if (healthy.length) lines.push(`<p>${flagged.length ? 'Current · ' : 'Sources current · '}${S.esc(healthy.join(' · '))}</p>`);
    bar.classList.toggle('is-warn', sig.degraded);
    bar.hidden = false;
    const expanded = bar.querySelector('details')?.open;
    const summary = sig.degraded ? 'Source dates and warnings' : 'Source dates and refresh history';
    setPickerHtml(bar, `<details${expanded ? ' open' : ''}><summary>${summary}</summary>${lines.join('')}</details>`);
  }
  function renderGuideSourceLogHtml(health, checked = {}) {
    const srcMap = health?.sources || null;
    if (!srcMap || !Object.keys(srcMap).length) {
      return `<p><a href="https://ai.google.dev/gemini-api/docs/pricing" target="_blank" rel="noopener noreferrer">Google rates</a> · ${guideDate(checked.google)}<br>
      <a href="https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json" target="_blank" rel="noopener noreferrer">LiteLLM rates</a> · ${guideDate(checked.rates)}<br>
      <a href="https://deepmind.google/models/gemini/" target="_blank" rel="noopener noreferrer">Google tests</a> · ${guideDate(checked.tests)}<br>
      <a href="https://openai.com/index/introducing-gpt-6-3-astra/" target="_blank" rel="noopener noreferrer">OpenAI tests</a> · GPT-6.3 Astra release<br>
      <a href="https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6" target="_blank" rel="noopener noreferrer">Anthropic tests and safeguards</a> &middot; Opus and Sonnet 5.6 release</p>`;
    }
    const orderedKeys = [...new Set([...Object.keys(HEALTH_SOURCE_META).filter(k => Object.hasOwn(srcMap, k)), ...Object.keys(srcMap)])];
    const rowsHtml = orderedKeys.map(k => {
      const s = srcMap[k];
      const meta = Object.hasOwn(HEALTH_SOURCE_META, k) ? HEALTH_SOURCE_META[k] : null;
      const titleHtml = meta
        ? `<a href="${S.esc(meta[1])}" target="_blank" rel="noopener noreferrer">${S.esc(meta[0])}</a>`
        : `<strong>${S.esc(formatHealthSourceName(k))}</strong>`;
      const stamp = s.at || (Number.isFinite(checked[k]) ? checked[k] : null);
      const modeLbl = s.mode === 'static' ? 'Static snapshot' : s.mode === 'download' ? 'Downloaded' : '';
      const statusLbl = HEALTH_SOURCE_STATUS_LABELS[s.status] || 'Status unknown';
      const counts = [
        s.rows !== null ? `${s.rows} ${s.rows === 1 ? 'row' : 'rows'}` : '',
        s.unknown !== null ? `${s.unknown} unknown` : '',
        s.failures > 0 ? `${s.failures} ${s.failures === 1 ? 'failure' : 'failures'}` : ''
      ].filter(Boolean).join(' · ');
      const detail = [modeLbl, statusLbl, stamp ? guideDate(stamp) : 'Date unknown', counts].filter(Boolean).join(' · ');
      const tone = s.status === 'failed' || s.status === 'expired'
        ? ' is-err'
        : (s.status !== 'current' || (s.unknown !== null && s.unknown > 0) || (s.failures !== null && s.failures > 0))
          ? ' is-warn'
          : '';
      return `<div class="guide-source-row${tone}" data-guide-source="${S.esc(k)}"><span>${titleHtml}</span><span>${S.esc(detail)}</span></div>`;
    }).join('');
    const sch = health?.scheduler;
    const schHtml = sch
      ? `<p><b>Refresh schedule:</b> ${S.esc([
          HEALTH_SCHED_STATUS_LABELS[sch.status] || 'Status unknown',
          sch.lastRun ? `Last run ${guideDate(sch.lastRun)}` : 'Last run unknown',
          sch.lastScan ? `Last local scan ${guideDate(sch.lastScan)}` : ''
        ].filter(Boolean).join(' · '))}</p>`
      : '';
    return `${schHtml}<div class="guide-source-list">${rowsHtml}</div>`;
  }
  function renderRouteHealthHtml(taskKey, routeHealth) {
    if (!routeHealth || typeof routeHealth !== 'object') return '';
    const parts = [];
    const routeName = p => p ? modelLabel(p[0]) + ' (' + formatGuideEffort(p[1]) + ')' : 'no eligible model';
    const observed = at => new Date(at * 1000).toLocaleString([], {dateStyle:'medium',timeStyle:'short'});
    if (routeHealth.changedAt) {
      parts.push('Default changed ' + observed(routeHealth.changedAt) + ' from ' +
        routeName(routeHealth.previous) + ' to ' + routeName(routeHealth.leader) + '.');
    }
    if (routeHealth.missedRunAt) parts.push('Hourly gap detected ' + observed(routeHealth.missedRunAt) + '.');
    if (routeHealth.disagreementAt) parts.push('Guide disagreement detected ' + observed(routeHealth.disagreementAt) + '.');
    if (routeHealth.directPeers !== null || routeHealth.families !== null) {
      const pTxt = routeHealth.directPeers === null
        ? ''
        : routeHealth.directPeers === 0
          ? '0 direct peers'
          : `${routeHealth.directPeers} direct ${routeHealth.directPeers === 1 ? 'peer' : 'peers'}`;
      const fTxt = routeHealth.families === null
        ? ''
        : `${routeHealth.families} benchmark ${routeHealth.families === 1 ? 'family' : 'families'}`;
      parts.push(`${[pTxt, fTxt].filter(Boolean).join(' · ')}.`);
    }
    if (routeHealth.presetOnly) {
      parts.push('A task preset sets the order because no direct scores are available.');
    }
    if (routeHealth.presetSensitive) {
      parts.push('Benchmark scores alone would put a different model first.');
    }
    if (routeHealth.sensitive) {
      parts.push('Removing one benchmark family changes the winner.');
    } else if (routeHealth.families !== null && routeHealth.families >= 2 && !routeHealth.presetOnly) {
      parts.push('The same model leads after removing any one benchmark family.');
    }
    if (routeHealth.narrow && routeHealth.indirect) {
      parts.push('The scores are close, and the top two lack a direct comparison.');
    } else if (routeHealth.narrow) {
      parts.push('The scores are close. Treat this lead as uncertain.');
    } else if (routeHealth.indirect && !routeHealth.presetOnly) {
      parts.push('The two leading models have no head-to-head score for this task.');
    }
    if (!parts.length) return '';
    const warn = Boolean(
      routeHealth.presetOnly || routeHealth.presetSensitive || routeHealth.sensitive ||
      routeHealth.narrow || routeHealth.indirect || routeHealth.directPeers === 0
    );
    return `<div class="guide-route-health${warn ? ' is-warn' : ''}" data-guide-route-health="${S.esc(taskKey)}"><p><strong>Route evidence</strong> &middot; ${S.esc(parts.join(' '))}</p></div>`;
  }
  function describeAvailabilityDifference(view) {
    const availReasons = formatReasonList((view?.reasonCodes || []).filter(c => c.toLowerCase() !== 'quality_order'));
    const skippedBest = view?.best ? view.skipped?.find(s => s.model === view.best.model)?.reasonText : '';
    return [...new Set([view?.explanation?.change, skippedBest, ...availReasons].filter(Boolean))].join(' · ') || 'Account constraint';
  }
  // These views describe published evidence and policy. Never feed them into
  // routing or local session ratings, which use the seven stable task keys.
  const testTasks = [
    ['terminal-bench-science','Scientific research'],
    ['terminal-bench','Terminal work'],
    ['frontiercode','Agentic coding'],
    ['automationbench','Workflow automation'],
    ['agents-last-exam','Knowledge work'],
    ['vals-index','Professional tasks'],
    ['hle-diamond','Expert reasoning'],
    ['graphwalks','Long-context reasoning'],
    ['mka','Multimodal understanding (MKA · Climb WSR)'],
    ['chartography','Chart interpretation'],
    ['video-mme','Video understanding'],
    ['osworld','Computer use'],
    ['other','Other published tests']
  ];
  const workloadTasks = {
    'llm-training':'LLM training',
    'llm-pretraining':'LLM pretraining research',
    'specialized-kernels':'Specialized AI kernels'
  };
  const workloadDescriptions = Object.freeze({
    'llm-training': 'Applies to LLM fine-tuning, post-training and training runs. Use the pretraining view when training from scratch.',
    'llm-pretraining': 'Applies to pretraining data, tokenizers, architectures, optimizers and scaling laws.',
    'specialized-kernels': 'Applies to specialized AI kernels targeting nonstandard accelerator chips.'
  });
  const workloadLabelOf = key => Object.hasOwn(workloadTasks, key)
    ? workloadTasks[key]
    : String(key || '').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
  function activeWorkloadKeys(data) {
    const keys = new Set(Object.keys(workloadTasks));
    if (data?.restrictions && typeof data.restrictions === 'object' && !Array.isArray(data.restrictions)) {
      for (const k of Object.keys(data.restrictions)) if (k && k !== 'none') keys.add(k);
    }
    return [...keys];
  }
  const isWorkloadKey = (data, key) => Boolean(key && key !== 'none' && (
    Object.hasOwn(workloadTasks, key) ||
    (data?.restrictions && typeof data.restrictions === 'object' && Object.hasOwn(data.restrictions, key))
  ));
  let testGroups = new Map();
  function groupTests(data) {
    const groups = new Map();
    for (const row of data.scores) {
      if (!Array.isArray(row)) continue;
      const [name, values] = row;
      if (typeof name !== 'string' || !values || typeof values !== 'object') continue;
      const results = Object.entries(values).filter(([k, v]) =>
        Object.hasOwn(data.models, k) && Number.isFinite(v) && v >= 0 && v <= 100);
      if (results.length < 2) continue;
      const key = isMkaBenchmarkSlug(name)
        ? 'mka'
        : (testTasks.find(([prefix]) => name === prefix || name.startsWith(prefix + '-'))?.[0] || 'other');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([name, results.sort((a, b) => b[1] - a[1])]);
    }
    return groups;
  }
  function testHeading(name) {
    const source = name.endsWith('-anthropic') ? 'Anthropic' : name.endsWith('-openai') ? 'OpenAI' : 'Google';
    return S.esc(formatTestTitle(name)) + '<small>' + source + '</small>';
  }
  function guideTests(tests, out) {
    const model = guidePeer.value;
    const visible = tests.filter(([, rows]) => !model || rows.some(([id]) => id === model));
    const showVisualCaveat = hasVisualProxyBenchmark(tests.map(([name]) => name));
    const caveatHtml = showVisualCaveat
      ? `<p class="guide-scope-caveat" data-guide-caveat="visual">${S.esc(VISUAL_PROXY_SCOPE_CAVEAT)}</p>`
      : '';
    setPickerHtml(out, '<p class="guide-scope-note" data-guide-scope="informational"><b>Informational benchmark view</b> &middot; Viewing scores leaves your task choice and labels unchanged.</p><p>Compare scores within each test. Publishers can use different tools, settings and model versions.</p>' + caveatHtml +
      visible.map(([name, rows]) => '<section class="guide-test"><h3>' + testHeading(name) + '</h3>' +
        rows.map(([id, value]) => '<div class="guide-score' + (id === model ? ' selected' : '') + '"><span>' +
          S.esc(modelLabel(id)) + '</span><strong>' + value + '%</strong></div>').join('') + '</section>').join(''));
  }
  function guideWorkload(task, out) {
    const table = guideData?.decisionVersion === 2 && typeof guideData.restrictions?.[task] === 'object'
      ? guideData.restrictions[task] : null;
    const desc = Object.hasOwn(workloadDescriptions, task)
      ? workloadDescriptions[task]
      : `Workload restriction policy for ${workloadLabelOf(task)}.`;
    const note = table
      ? 'Shared planner policy constrains any task for this workload before ranking. Verify account access before launch.'
      : 'Limited legacy snapshot — live restriction table requires an updated Hub. Verify provider policy and account access before assignment.';
    const modelIds = [...new Set([...Object.keys(guideData?.models || {}), ...Object.keys(table || {})])].sort();
    setPickerHtml(out, `<p class="guide-scope-note" data-guide-scope="policy"><b>Informational policy view</b> &middot; Eligibility matrix only; choose an actionable task under Recommendations with this Workload selected to see ranked routes.</p><p>${S.esc(desc)}</p><p>${S.esc(note)}</p>` + modelIds.map(id => {
      const state = table && Object.hasOwn(table, id) ? table[id] : 'unverified';
      const cls = state === 'excluded' ? ' is-excluded' : state === 'allowed' ? ' is-allowed' : '';
      const word = state === 'excluded' ? 'Excluded' : state === 'allowed' ? 'Allowed' : 'Check support';
      return `<div class="guide-score${cls}" data-restriction-model="${S.esc(id)}"><span>${S.esc(modelLabel(id))}</span><strong>${word}</strong></div>`;
    }).join(''));
  }
  const wsInstanceIds = new WeakMap();
  const closedWsInstances = new WeakSet();
  const watchedWsInstances = new WeakSet();
  let nextWsInstanceSeq = 1;
  function trackEdgeSocket(ws) {
    if (!ws || typeof ws !== 'object') return '';
    let id = wsInstanceIds.get(ws);
    if (!id) {
      id = `ws${nextWsInstanceSeq++}`;
      wsInstanceIds.set(ws, id);
    }
    if (ws.readyState !== undefined && ws.readyState !== 1 && ws.readyState !== 0) {
      closedWsInstances.add(ws);
    }
    if (!watchedWsInstances.has(ws) && typeof ws.addEventListener === 'function') {
      watchedWsInstances.add(ws);
      ws.addEventListener('close', () => {
        closedWsInstances.add(ws);
        for (const [wl, entry] of rankingsByWorkload.entries()) {
          if (entry.edgeWsRef === ws) {
            entry.disconnected = true;
            rankingsByWorkload.delete(wl);
          }
        }
        if (guideMeta?.edgeWsRef === ws) guideMeta.disconnected = true;
      }, { once: true });
    }
    return id;
  }
  function resolveTaskDecisionView(data, task, meta = {}) {
    const rows = Array.isArray(data?.tasks?.[task]) ? data.tasks[task] : [];
    const wsBroken = Boolean(
      meta.disconnected ||
        ((meta.via === 'ws' || meta.edgeWsRef) &&
          (!meta.edgeWsRef ||
            meta.transport?.edgeWs !== meta.edgeWsRef ||
            meta.edgeWsRef.readyState !== 1 ||
            !meta.transport?.edgeWsAuthed ||
            closedWsInstances.has(meta.edgeWsRef)))
    );
    const localBroken = Boolean(
      meta.via === 'local' &&
        meta.transport &&
        (meta.transport.connMode !== 'local' ||
          !meta.transport.localBridgeBase ||
          String(meta.transport.localBridgeBase || 'local') !== meta.localBaseRef ||
          (meta.localDeviceId && cleanGuideHostId(meta.transport.localWsDevice?.id) !== meta.localDeviceId) ||
          meta.transport.localWsDevice?.online === false)
    );
    if (wsBroken || localBroken) meta.disconnected = true;
    const routeStillLive = !meta.transport || (
      meta.via === 'ws'
        ? resolveGuideTarget(meta.transport).canWs
        : meta.via === 'local'
          ? resolveGuideTarget(meta.transport).canLocal
          : true
    );
    const hostLive = !meta.live || (
      !wsBroken &&
      !localBroken &&
      routeStillLive &&
      (!meta.transport || isGuideHostLive(meta.transport, meta.hostId)) &&
      !(meta.hostId && typeof isDeviceKnownOffline === 'function' && isDeviceKnownOffline(meta.hostId))
    );
    if (meta.live && !hostLive) meta.disconnected = true;
    const live = Boolean(meta.live && !meta.limited && hostLive && data?.decisionVersion === 2);
    const limited = Boolean(meta.limited || data?.decisionVersion !== 2);
    const offline = Boolean(meta.live && !meta.limited && !hostLive);
    const dec = data?.decisionVersion === 2 && typeof data?.decisions?.[task] === 'object' ? data.decisions[task] : null;
    if (dec) {
      const expired = live && Date.now() - dec.decisionAtMs > LIVE_GUIDE_MAX_AGE;
      const status = dec.status === 'blocked' ? 'blocked' : (!live || expired || dec.status !== 'ok') ? 'unverified' : 'ok';
      const codes = dec.reasonCodes.slice();
      if (limited && !codes.includes('limited_legacy_host')) codes.push('limited_legacy_host');
      if (offline && !codes.includes('host_offline')) codes.push('host_offline');
      if (expired && !codes.includes('stale_host_facts')) codes.push('stale_host_facts');
      const rawExp = dec.explanation !== undefined
        ? dec.explanation
        : (data?.decision && data.decision.task === task ? data.decision.explanation : undefined);
      return {
        isV2: true,
        host: meta.host || 'Connected host',
        live,
        limited,
        offline,
        expired,
        workload: dec.workload && dec.workload !== 'none' ? String(dec.workload) : '',
        status,
        best: dec.best || null,
        bestAvailable: status === 'ok' ? dec.bestAvailable : null,
        reasonCodes: codes,
        excluded: Array.isArray(dec.excluded) ? dec.excluded : [],
        skipped: sanitizeSkippedRoutes(dec.skipped, data?.models),
        explanation: dec.best ? sanitizeDecisionExplanation(rawExp, data?.models, dec.best.model) : null,
        rows
      };
    }
    const winner = rows[0];
    const hasMatch = Boolean(winner && winner[2] > 0);
    return {
      isV2: false,
      host: meta.host || 'Connected host',
      live: false,
      limited: true,
      offline: false,
      expired: false,
      workload: '',
      status: hasMatch ? 'unverified' : 'blocked',
      best: hasMatch ? {
        model: winner[0],
        provider: data.models?.[winner[0]]?.provider || '',
        effort: winner[1] || 'high',
        confidence: winner[3] > 0 ? 'compared' : 'role-only',
        evidence: []
      } : null,
      bestAvailable: null,
      reasonCodes: hasMatch ? ['limited_legacy_host'] : ['no_verified_match'],
      excluded: [],
      skipped: [],
      explanation: null,
      rows
    };
  }
  function enumReasonProse(code, fallback = 'Account or policy constraint') {
    const low = String(code || '').trim().toLowerCase();
    return low && Object.hasOwn(REASON_LABELS, low) ? REASON_LABELS[low] : fallback;
  }
  function sanitizeSkippedRoutes(raw, modelsMap) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object' || typeof item.model !== 'string' || !item.model.trim()) continue;
      if (/argon/i.test(item.model) || (modelsMap && !Object.hasOwn(modelsMap, item.model))) continue;
      const key = `${item.model}|${String(item.reason || '')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ model: item.model, reasonText: enumReasonProse(item.reason, 'Unavailable on host') });
    }
    return out;
  }
  function sanitizeDecisionExplanation(raw, modelsMap, primaryKey) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1 || !Array.isArray(raw.peers)) {
      return null;
    }
    const order = (Array.isArray(raw.order) ? raw.order : []).filter(k => typeof k === 'string' && EXPLAIN_DECISIVE_SET.has(k));
    const freshObj = raw.fresh && typeof raw.fresh === 'object' && !Array.isArray(raw.fresh) ? raw.fresh : {};
    const normFresh = k => EXPLAIN_FRESH_SET.has(freshObj[k]) ? freshObj[k] : 'unknown';
    const fresh = { host: normFresh('host'), catalog: normFresh('catalog'), rates: normFresh('rates') };
    const change = raw.change == null || raw.change === ''
      ? null
      : enumReasonProse(raw.change, 'Host availability constraint');
    const seenPeers = new Set();
    const peers = [];
    for (const p of raw.peers) {
      if (!p || typeof p !== 'object' || Array.isArray(p)) continue;
      if (typeof p.model !== 'string' || !p.model.trim() || p.model === primaryKey || /argon/i.test(p.model)) continue;
      if (modelsMap && !Object.hasOwn(modelsMap, p.model)) continue;
      if (seenPeers.has(p.model)) continue;
      if (!EXPLAIN_DECISIVE_SET.has(p.decisive) || !EXPLAIN_PROJECT_SET.has(p.project) || !EXPLAIN_CONFIDENCE_SET.has(p.confidence)) continue;
      if (!Array.isArray(p.basis) || p.basis.length !== 2 || !EXPLAIN_BASIS_SET.has(p.basis[0]) || !EXPLAIN_BASIS_SET.has(p.basis[1])) continue;
      seenPeers.add(p.model);
      const shared = (Array.isArray(p.shared) ? p.shared : [])
        .filter(s => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,60}$/.test(s))
        .slice(0, 5);
      const missing = [];
      for (const m of Array.isArray(p.missing) ? p.missing : []) {
        if (EXPLAIN_MISSING_SET.has(m) && !missing.includes(m)) missing.push(m);
      }
      peers.push({
        model: p.model,
        decisive: p.decisive,
        basis: [p.basis[0], p.basis[1]],
        shared,
        project: p.project,
        confidence: p.confidence,
        missing
      });
    }
    return { v: 1, order, fresh, change, peers };
  }
  function shortModelSubject(id, otherId = '') {
    const full = modelLabel(id);
    const strip = s => String(s || '')
      .replace(/^GPT-\d+(?:\.\d+)?\s+/i, '')
      .replace(/^Gemini(?:\s+\d+(?:\.\d+)?)?\s+/i, '')
      .replace(/^Claude\s+/i, '')
      .trim();
    const short = strip(full);
    if (!short) return full;
    if (otherId) {
      const otherShort = strip(modelLabel(otherId));
      if (otherShort && otherShort.toLowerCase() === short.toLowerCase()) return full;
    }
    return short;
  }
  function describeFitBasis(code, taskKey) {
    const taskLow = (guideTasks[taskKey]?.[0] || 'task').toLowerCase();
    switch (code) {
      case 'family_rule': return taskKey === 'quick' ? 'preset quick-task rules' : `preset ${taskLow} rules`;
      case 'family_guided': return `preset ${taskLow} rules with provider guidance`;
      case 'provider_speed': return 'provider guidance for speed';
      case 'provider_guidance': return 'provider task guidance';
      case 'shared_tests': return 'shared benchmark results';
      case 'no_match': return 'no preset task match';
      default: return 'preset task rules';
    }
  }
  function describeRateComparison(bestShort, peerShort, bestRates, peerRates) {
    const valid = r => Array.isArray(r) && r.length >= 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]) && r[0] > 0 && r[1] > 0;
    if (!valid(bestRates) || !valid(peerRates)) return '';
    const rIn = peerRates[0] / bestRates[0];
    const rOut = peerRates[1] / bestRates[1];
    const nIn = Math.round(rIn);
    const nOut = Math.round(rOut);
    if (nIn >= 2 && nIn === nOut && Math.abs(rIn - nIn) < 1e-6 && Math.abs(rOut - nOut) < 1e-6) {
      const word = Object.hasOwn(RATE_FRACTION_WORDS, nIn) ? RATE_FRACTION_WORDS[nIn] : `1/${nIn}`;
      return `${bestShort}'s published input and output rates are each ${word} of ${peerShort}'s.`;
    }
    const invIn = bestRates[0] / peerRates[0];
    const invOut = bestRates[1] / peerRates[1];
    const mIn = Math.round(invIn);
    const mOut = Math.round(invOut);
    if (mIn >= 2 && mIn === mOut && Math.abs(invIn - mIn) < 1e-6 && Math.abs(invOut - mOut) < 1e-6) {
      const word = Object.hasOwn(RATE_FRACTION_WORDS, mIn) ? RATE_FRACTION_WORDS[mIn] : `1/${mIn}`;
      return `${peerShort}'s published input and output rates are each ${word} of ${bestShort}'s.`;
    }
    const wBest = 4 * bestRates[0] + bestRates[1];
    const wPeer = 4 * peerRates[0] + peerRates[1];
    if (Math.abs(wBest - wPeer) < 1e-6) {
      return `${bestShort} and ${peerShort} have identical 4:1 published reference rates.`;
    }
    return wBest < wPeer
      ? `${bestShort} has lower 4:1 published reference rates than ${peerShort}.`
      : `${peerShort} has lower 4:1 published reference rates than ${bestShort}.`;
  }
  function renderExplanationWhyHtml(taskKey, view, primaryKey, peerKey) {
    const esc = S.esc;
    const exp = view.explanation;
    const peerEntry = exp && peerKey ? exp.peers.find(p => p.model === peerKey) : null;
    const bestFull = modelLabel(primaryKey);
    const peerFull = peerKey ? modelLabel(peerKey) : '';
    const bestShort = shortModelSubject(primaryKey, peerKey);
    const peerShort = peerKey ? shortModelSubject(peerKey, primaryKey) : '';
    const taskTitleLow = (guideTasks[taskKey]?.[0] || 'task').toLowerCase();
    const bestRates = guideData?.models?.[primaryKey]?.rates;
    const peerRates = peerKey ? guideData?.models?.[peerKey]?.rates : null;
    if (peerEntry && peerKey) {
      const [b0, b1] = peerEntry.basis;
      const whyParts = [];
      if (peerEntry.decisive === 'fit') {
        if (taskKey === 'quick' && b0 === 'family_rule' && b1 === 'provider_speed') {
          whyParts.push(`THEO gives ${bestShort} priority by default for quick tasks.`, `The provider describes ${peerShort} as fast.`);
        } else if (taskKey === 'quick' && b0 === 'family_rule' && b1 === 'no_match') {
          whyParts.push(`The quick-task rules match ${bestShort}, while ${peerShort} has no quick-task match.`);
        } else {
          const rulesLabel = taskKey === 'quick' ? 'quick-task' : taskTitleLow;
          whyParts.push(`The ${rulesLabel} rules give ${bestShort} a stronger match (${describeFitBasis(b0, taskKey)}) than ${peerShort} (${describeFitBasis(b1, taskKey)}).`);
        }
      } else if (peerEntry.decisive === 'pin') {
        whyParts.push(`${bestShort} is pinned for this assignment ahead of ${peerShort}.`);
      } else if (peerEntry.decisive === 'project') {
        whyParts.push(`Both models match the same ${taskTitleLow} fit tier. Verified outcomes on this project favor ${bestShort} over ${peerShort}.`);
      } else if (peerEntry.decisive === 'benchmark') {
        const testNames = peerEntry.shared.map(formatTestTitle).filter(Boolean);
        whyParts.push(
          `Both models share the same ${taskTitleLow} fit level.`,
          `The ranking uses a higher benchmark average for ${bestShort}. ${testNames.length ? 'Shared tests include ' + testNames.join(', ') + '.' : 'There is no direct test for this pair. Scores can come from other comparisons, with a neutral value for a missing score.'}`
        );
      } else if (peerEntry.decisive === 'net') {
        whyParts.push(`Both models share the same fit level and reference rates. ${bestShort} leads ${peerShort} on net head-to-head benchmark results.`);
      } else if (peerEntry.decisive === 'price4to1') {
        const rateSentence = describeRateComparison(bestShort, peerShort, bestRates, peerRates);
        whyParts.push(`Both models share the same ${taskTitleLow} fit level (${describeFitBasis(b0, taskKey)}).`);
        if (rateSentence) whyParts.push(rateSentence);
        whyParts.push(`Published reference rates (4× input plus output) broke the tie for ${bestShort}.`);
      } else if (peerEntry.decisive === 'rate_coverage') {
        whyParts.push(`Both models share the same ${taskTitleLow} fit level. ${bestShort} has published reference rates while ${peerShort} has no verified rate.`);
      } else if (peerEntry.decisive === 'family') {
        whyParts.push(`Both models tie on fit${taskKey === 'quick' ? ' and reference rates' : ' and benchmark score'}. Preset ${taskTitleLow} family priority selected ${bestShort} over ${peerShort}.`);
      } else if (peerEntry.decisive === 'version') {
        whyParts.push(`Both models tie on fit, evidence and reference rates. Newer release version order selected ${bestShort} over ${peerShort}.`);
      } else {
        whyParts.push(`Both models tie on fit, evidence and reference rates. Stable catalog ordering selected ${bestShort} over ${peerShort}.`);
      }
      if (peerEntry.decisive !== 'price4to1' && peerEntry.decisive !== 'rate_coverage') {
        const rateLine = describeRateComparison(bestShort, peerShort, bestRates, peerRates);
        if (rateLine) {
          whyParts.push(rateLine);
          const decIdx = exp.order.indexOf(peerEntry.decisive);
          const priceIdx = exp.order.indexOf('price4to1');
          if (peerEntry.decisive === 'fit' || (decIdx >= 0 && priceIdx > decIdx)) {
            whyParts.push(taskKey === 'quick' ? 'Price breaks ties within a fit level. It did not decide this comparison.'
              : 'Benchmark scores and preset family priority come before price. Price did not decide this comparison.');
          }
        }
      }
      const confLead = peerEntry.confidence === 'local'
        ? 'Verified project evidence.'
        : peerEntry.confidence === 'compared'
          ? 'Published comparison.'
          : 'Limited confidence.';
      const confNotes = [];
      if (peerEntry.project === 'applied') confNotes.push('Verified project history met the 15-assignment comparison safeguards.');
      else if (peerEntry.project === 'pilot_active') confNotes.push('An active low-risk project pilot applies to this task.');
      if (peerEntry.confidence === 'compared' && peerEntry.shared.length && peerEntry.decisive !== 'benchmark') {
        confNotes.push(`Shared tests: ${peerEntry.shared.map(formatTestTitle).join(', ')}.`);
      }
      const hasQuickTime = peerEntry.missing.includes('quick_time');
      const hasCorrections = peerEntry.missing.includes('corrections');
      if (hasQuickTime && hasCorrections) {
        confNotes.push('No shared quick-task test establishes which finishes sooner or needs fewer corrections.');
      } else if (hasQuickTime) {
        confNotes.push('No shared quick-task test establishes which finishes sooner.');
      } else if (hasCorrections) {
        confNotes.push('No shared test establishes which needs fewer corrections.');
      }
      if (peerEntry.missing.includes('shared_tests')) {
        confNotes.push('No shared published benchmark compares both models on this task.');
      }
      if (peerEntry.missing.includes('project_outcomes')) {
        confNotes.push('Project evidence did not establish a clear winner.');
      }
      if (peerEntry.missing.includes('rates') && peerEntry.decisive !== 'rate_coverage') {
        confNotes.push('Published reference rates are incomplete for this pair.');
      }
      if (peerEntry.missing.includes('subscription_use')) {
        confNotes.push('Subscription usage may differ.');
      }
      if (exp.fresh.host === 'stale') confNotes.push('Host availability facts are stale.');
      if (exp.fresh.catalog === 'stale') confNotes.push('Provider catalog snapshot is stale.');
      if (exp.fresh.rates === 'stale') confNotes.push('Published rate snapshot is stale.');
      const availDiffers = Boolean(
        view.status === 'ok' && view.best && view.bestAvailable &&
        (view.best.model !== view.bestAvailable.model || view.best.effort.toLowerCase() !== view.bestAvailable.effort.toLowerCase())
      );
      const availWhyHtml = availDiffers
        ? `<p class="guide-avail-why"><strong>Why available differs:</strong> ${esc(modelLabel(view.bestAvailable.model))} (${esc(formatGuideEffort(view.bestAvailable.effort))}) is selected on ${esc(view.host)} because ${esc(modelLabel(view.best.model))} (${esc(formatGuideEffort(view.best.effort))}) could not be used (${esc(describeAvailabilityDifference(view))}).</p>`
        : '';
      return `<div class="guide-why" data-guide-explanation="v1"><p><strong>Why ${esc(bestShort)} over ${esc(peerFull)}?</strong> ${esc(whyParts.join(' '))}</p><p><strong>${esc(confLead)}</strong>${confNotes.length ? ' ' + esc(confNotes.join(' ')) : ''}</p>${availWhyHtml}</div>`;
    }
    // Graceful legacy fallback using task rows (no raw codes, accurate preset fit & guidance prose).
    const rows = view.rows || [];
    const winnerTuple = rows.find(r => r[0] === primaryKey) || rows[0];
    const peerTuple = peerKey ? rows.find(r => r[0] === peerKey) : null;
    const reasons = formatReasonList(view.reasonCodes.filter(c => !['quality_order', 'limited_legacy_host'].includes(c.toLowerCase())));
    const fallbackLines = [];
    if (peerTuple && winnerTuple && Number.isFinite(winnerTuple[2]) && Number.isFinite(peerTuple[2])) {
      if (winnerTuple[2] > peerTuple[2]) {
        fallbackLines.push(`Preset ${taskTitleLow} rules give ${bestShort} a stronger task match than ${peerFull}.`);
      } else {
        fallbackLines.push(`${bestShort} and ${peerFull} share the same preset ${taskTitleLow} fit tier.`);
      }
      if (winnerTuple[4]) fallbackLines.push(`${bestShort} has provider guidance for this use.`);
      if (peerTuple[4]) fallbackLines.push(`${peerShort} also carries provider guidance.`);
    } else if (winnerTuple?.[4]) {
      fallbackLines.push(`Preset ${taskTitleLow} fit ranks first, and the provider highlights ${bestFull} for this use.`);
    } else {
      fallbackLines.push(taskKey === 'quick'
        ? 'Preset quick-task fit ranks first; published reference rates break ties within a fit level.'
        : 'Preset task fit comes first, and shared benchmarks separate equal-fit candidates.');
    }
    if (taskKey === 'quick') {
      fallbackLines.push('No shared quick-task test establishes faster completion speed or fewer corrections.');
    }
    if (reasons.length) fallbackLines.push(reasons.join('. ') + '.');
    return `<div class="guide-why" data-guide-explanation="fallback"><p><b>${esc(guideTasks[taskKey]?.[1] || taskKey)}.</b> ${esc(fallbackLines.join(' '))}</p></div>`;
  }
  function guideRows() {
    const taskKey = guideTask.value;
    const rows = Array.isArray(guideData?.tasks?.[taskKey]) ? guideData.tasks[taskKey] : [];
    const dec = guideData?.decisionVersion === 2 ? guideData.decisions?.[taskKey] : null;
    const excludedIds = new Set((Array.isArray(dec?.excluded) ? dec.excluded.map(e => e?.model) : []).filter(Boolean));
    const filtered = rows.filter(r => Array.isArray(r) && !excludedIds.has(r[0]));
    const seen = new Set(filtered.map(r => r[0]));
    const exp = dec?.best ? sanitizeDecisionExplanation(dec.explanation, guideData?.models, dec.best.model) : null;
    if (exp) {
      for (const p of exp.peers) {
        if (!seen.has(p.model) && !excludedIds.has(p.model) && Object.hasOwn(guideData?.models || {}, p.model)) {
          seen.add(p.model);
          filtered.push([p.model, 'high', 0, 0, false]);
        }
      }
    }
    const bestId = dec?.best?.model || '';
    if (!bestId || !filtered.some(r => r[0] === bestId)) return filtered;
    return [filtered.find(r => r[0] === bestId), ...filtered.filter(r => r[0] !== bestId)];
  }
  function renderCandidateMeta(cand, opts = {}) {
    if (!cand) return '';
    const line1 = [
      opts.omitEffort ? '' : `${formatGuideEffort(cand.effort)} effort`,
      guideProviderName(cand.provider),
      opts.availabilityNote || ''
    ].filter(Boolean).join(' · ');
    const ev = (Array.isArray(cand.evidence) ? cand.evidence : []).map(formatEvidenceMetric).filter(Boolean).slice(0, 3).join(', ');
    const line2 = [formatConfidenceLabel(cand.confidence), ev].filter(Boolean).join(' · ');
    return `${line1 ? `<small>${S.esc(line1)}</small>` : ''}${line2 ? `<small>${S.esc(line2)}</small>` : ''}`;
  }
  let openPerformanceView = null;
  function renderGuidePeerSectionHtml(taskKey, view, rows) {
    const label = k => S.esc(modelLabel(k));
    const primaryKey = view.best?.model;
    if (!primaryKey) return '';
    const peerRow = rows.find(r => r[0] === guidePeer.value && r[0] !== primaryKey) || null;
    const peerKey = peerRow
      ? peerRow[0]
      : (view.bestAvailable && view.bestAvailable.model !== primaryKey
        ? view.bestAvailable.model
        : (rows.find(r => r[0] !== primaryKey)?.[0] || ''));
    const compareKeys = [primaryKey, peerKey].filter((k, i, a) => k && Object.hasOwn(guideData.models, k) && a.indexOf(k) === i);
    const price = n => Number.isFinite(n) ? '$' + Number(n.toFixed(3)) : '—';
    const rates = compareKeys.map(k => guideData.models[k]?.rates);
    const prices = compareKeys.length ? ['Input', 'Output'].map((heading, i) => {
      const values = rates.map(r => r?.[i]);
      const max = Math.max(0, ...values.filter(Number.isFinite));
      return `<div class="guide-row"><span>${heading}</span>${values.map(v =>
        `<div>${price(v)}<i style="width:${max && Number.isFinite(v) ? Math.max(1, 100 * v / max) : 0}%"></i></div>`).join('')}</div>`;
    }).join('') : '';
    const scores = compareKeys.length === 2
      ? guideData.scores.filter(([, values]) => values && compareKeys.every(k => Number.isFinite(values[k])))
      : [];
    const benchmark = scores.map(([name, values]) =>
      `<div class="guide-row"><span>${testHeading(name)}</span>${compareKeys.map(k => `<div>${Number(values[k])}%</div>`).join('')}</div>`).join('');
    const whyHtml = renderExplanationWhyHtml(taskKey, view, primaryKey, peerKey);
    const rateFreshNote = view.explanation?.fresh?.rates === 'unknown'
      ? ' Rate refresh timestamp unverified.'
      : view.explanation?.fresh?.rates === 'stale'
        ? ' Rate table is older than the daily check window.'
        : '';
    const evidenceActions = `<div class="guide-evidence-actions">
      <button type="button" class="guide-evidence-btn" data-guide-evidence="${S.esc(primaryKey)}" data-guide-task="${S.esc(taskKey)}">Inspect ${label(primaryKey)} performance</button>
      ${peerKey && peerKey !== primaryKey ? `<button type="button" class="guide-evidence-btn" data-guide-evidence="${S.esc(peerKey)}" data-guide-task="${S.esc(taskKey)}">Inspect ${label(peerKey)} performance</button>` : ''}
    </div>`;
    const peerVisualCaveat = taskKey !== 'visual' && hasVisualProxyBenchmark(scores.map(([name]) => name))
      ? `<p class="guide-scope-caveat" data-guide-caveat="visual">${S.esc(VISUAL_PROXY_SCOPE_CAVEAT)}</p>`
      : '';
    return `${whyHtml}${evidenceActions}
      ${compareKeys.length ? `<h3>API prices <small>USD per million tokens</small></h3>
        <div class="guide-row guide-labels"><span>Tokens</span>${compareKeys.map(k => `<div>${label(k)}</div>`).join('')}</div>
        ${prices}<p>Reference rates only. Subscription limits and available quota can differ.${S.esc(rateFreshNote)}</p>` : ''}
      ${compareKeys.length === 2 ? `<h3>Shared benchmarks <small>Higher is better</small></h3>
        ${peerVisualCaveat}${benchmark ? `<p>Published tests span tasks and effort levels. Compare within a row. These scores are separate from local results.</p><div class="guide-row guide-labels"><span>Test</span><div>${label(compareKeys[0])}</div><div>${label(compareKeys[1])}</div></div>${benchmark}`
        : '<p>No comparable results for these models in the same published test.</p>'}` : ''}
      <p>Comparing models leaves your session and account unchanged.</p>`;
  }
  function guideCompare(peerOnly = false) {
    const out = S.$('guide-result');
    if (testGroups.has(guideTask.value)) return guideTests(testGroups.get(guideTask.value), out);
    if (isWorkloadKey(guideData, guideTask.value)) return guideWorkload(guideTask.value, out);
    const taskKey = guideTask.value;
    const view = resolveTaskDecisionView(guideData, taskKey, guideMeta);
    const rows = guideRows();
    if (!view.isV2 && !view.best) {
      out.textContent = 'No verified task match. Check the provider list before choosing.';
      return;
    }
    if (peerOnly) {
      const existingPeerSlot = out.querySelector?.('#guide-peer-slot');
      const existingTopSlot = out.querySelector?.('#guide-top-slot');
      if (existingPeerSlot && existingTopSlot && existingTopSlot.dataset?.task === taskKey && existingTopSlot.dataset.status === view.status) {
        setPickerHtml(existingPeerSlot, renderGuidePeerSectionHtml(taskKey, view, rows));
        return;
      }
    }
    const label = k => S.esc(modelLabel(k));
    const reasons = formatReasonList(view.reasonCodes);
    const sameRoute = Boolean(
      view.status === 'ok' && view.best && view.bestAvailable &&
      view.best.model === view.bestAvailable.model &&
      view.best.effort.toLowerCase() === view.bestAvailable.effort.toLowerCase()
    );
    let cardsHtml = '';
    if (sameRoute) {
      const note = view.reasonCodes.includes('frontier_unverified') ? 'Model tier unconfirmed' : '';
      cardsHtml = `<div class="guide-single"><div class="guide-model is-available is-unified" data-guide-slot="best" data-guide-state="available"><span>Recommended · Available now on ${S.esc(view.host)}</span><strong>${label(view.best.model)}</strong>${renderCandidateMeta(view.best, { availabilityNote: note })}</div></div>`;
    } else if (view.status === 'ok' && view.best && view.bestAvailable) {
      const why = describeAvailabilityDifference(view);
      const delta = `Changed from ${modelLabel(view.best.model)} (${formatGuideEffort(view.best.effort)}): ${why}.`;
      const bestCard = `<div class="guide-model" data-guide-slot="best" data-guide-state="best"><span>Best for the work</span><strong>${label(view.best.model)}</strong>${renderCandidateMeta(view.best)}</div>`;
      const availCard = `<div class="guide-model is-changed" data-guide-slot="available" data-guide-state="changed"><span>Best available · Availability change</span><strong>${label(view.bestAvailable.model)}</strong>${renderCandidateMeta(view.bestAvailable)}<small>${S.esc(delta)}</small></div>`;
      cardsHtml = `<div class="guide-pair">${bestCard}${availCard}</div>`;
    } else if (view.status === 'blocked') {
      const why = reasons.join(' · ') || 'Blocked by workload or account policy.';
      cardsHtml = view.best
        ? `<div class="guide-single"><div class="guide-model is-blocked" data-guide-slot="best" data-guide-state="blocked"><span>Best for the work · Blocked</span><strong>${label(view.best.model)}</strong>${renderCandidateMeta(view.best)}<small>No eligible usable route · ${S.esc(why)}</small></div></div>`
        : `<div class="guide-single"><div class="guide-model is-blocked" data-guide-slot="best" data-guide-state="blocked"><span>Blocked · No eligible model</span><strong>No eligible route</strong><small>${S.esc(why)}</small></div></div>`;
    } else {
      const why = view.offline
        ? 'Host disconnected or offline · reconnect and reload to verify.'
        : view.limited
          ? 'Limited file snapshot · live host availability was not checked.'
          : view.expired
            ? 'Host availability check expired (>2m) · reload to refresh.'
            : (reasons.join(' · ') || 'Live host availability was not supplied.');
      cardsHtml = `<div class="guide-single"><div class="guide-model is-unverified" data-guide-slot="best" data-guide-state="unverified"><span>Availability unverified</span><strong>${view.best ? label(view.best.model) : 'No confirmed match'}</strong>${renderCandidateMeta(view.best)}<small>${S.esc(why)}</small></div></div>`;
    }
    const scopeNoteHtml = '<p class="guide-scope-note" data-guide-scope="actionable"><b>Task recommendation</b> &middot; See Model performance for your own results.</p>';
    const routeHealthHtml = renderRouteHealthHtml(taskKey, guideMeta?.health?.routes?.[taskKey]);
    const showVisualCaveat = taskKey === 'visual' ||
      hasVisualProxyBenchmark(view.best?.evidence) ||
      hasVisualProxyBenchmark(view.bestAvailable?.evidence);
    const visualCaveatHtml = showVisualCaveat
      ? `<p class="guide-scope-caveat" data-guide-caveat="visual">${S.esc(VISUAL_PROXY_SCOPE_CAVEAT)}</p>`
      : '';
    const skippedHtml = view.skipped?.length
      ? `<p class="guide-skipped"><b>Skipped on host:</b> ${S.esc(view.skipped.map(s => `${modelLabel(s.model)} (${s.reasonText})`).join(', '))}.</p>`
      : '';
    const excludedHtml = view.excluded.length
      ? `<details class="guide-excluded"${view.status === 'blocked' ? ' open' : ''}><summary>Excluded options (${view.excluded.length})</summary>${view.excluded.map(ex => `<div class="guide-score is-excluded"><span>${label(ex.model)}</span><strong>${S.esc(enumReasonProse(ex.reason, 'Excluded by policy'))}</strong></div>`).join('')}</details>`
      : '';
    const topHtml = `${scopeNoteHtml}${cardsHtml}${routeHealthHtml}${visualCaveatHtml}${view.workload ? `<p><b>Active workload:</b> ${S.esc(workloadLabelOf(view.workload))}.</p>` : ''}${skippedHtml}${excludedHtml}`;
    setPickerHtml(out, `<div id="guide-top-slot" data-status="${S.esc(view.status)}" data-task="${S.esc(taskKey)}">${topHtml}</div><div id="guide-peer-slot">${renderGuidePeerSectionHtml(taskKey, view, rows)}</div>`);
  }
  function guideSelect(preferred) {
    const tests = testGroups.get(guideTask.value);
    const policy = isWorkloadKey(guideData, guideTask.value);
    guidePeer.parentElement.hidden = policy;
    const wlField = document.getElementById('guide-workload-field');
    if (wlField) wlField.hidden = Boolean(tests || policy);
    S.$('guide-peer-label').textContent = tests ? 'Filter by model' : 'Compare with';
    if (tests || policy) {
      const ids = [...new Set((tests || []).flatMap(([, rows]) => rows.map(([id]) => id)))].sort();
      guidePeer.disabled = policy;
      guidePeer.replaceChildren(new Option('All tested models', ''), ...ids.map(id => new Option(modelLabel(id), id)));
      if (ids.includes(preferred)) guidePeer.value = preferred;
      guideCompare(false);
      return;
    }
    const view = resolveTaskDecisionView(guideData, guideTask.value, guideMeta);
    const primaryKey = view.best?.model || '';
    const peers = primaryKey ? guideRows().filter(r => r[0] !== primaryKey) : [];
    guidePeer.replaceChildren(...peers.map(([key]) => new Option(modelLabel(key), key)));
    guidePeer.disabled = peers.length < 1;
    if (guidePeer.disabled) guidePeer.add(new Option('No alternative', ''));
    const fallbackPeer = view.bestAvailable && view.bestAvailable.model !== primaryKey ? view.bestAvailable.model : '';
    if (preferred && peers.some(r => r[0] === preferred)) guidePeer.value = preferred;
    else if (fallbackPeer && peers.some(r => r[0] === fallbackPeer)) guidePeer.value = fallbackPeer;
    guideCompare(false);
  }
  function verifyHostLimitedEffort(choice, preferredEffort) {
    const ceiling = RANKED_DECISION_EFFORTS.indexOf(preferredEffort);
    const levels = choice?.hostEfforts;
    if (
      ceiling <= 0 ||
      !Array.isArray(levels) ||
      !levels.length ||
      levels.includes(preferredEffort) ||
      levels.some((e) => typeof e !== 'string' || !RANKED_DECISION_EFFORTS.includes(e))
    ) {
      return false;
    }
    const highest = RANKED_DECISION_EFFORTS.slice(0, ceiling).filter((e) => levels.includes(e)).at(-1);
    return Boolean(highest && choice.effort === highest);
  }
  function validDecisionCandidate(cand, live, modelsMap) {
    if (cand === null) return true;
    if (!cand || typeof cand !== 'object' || Array.isArray(cand)) return false;
    if (typeof cand.model !== 'string' || !cand.model.trim()) return false;
    if (live && /argon/i.test(cand.model)) return false;
    if (modelsMap && !Object.hasOwn(modelsMap, cand.model)) return false;
    if (typeof cand.effort !== 'string' || !Object.hasOwn(KNOWN_DECISION_EFFORTS, cand.effort)) return false;
    if (live) {
      if (typeof cand.provider !== 'string' || !Object.hasOwn(V2_DECISION_PROVIDERS, cand.provider)) return false;
      if (modelsMap && canonicalGuideProvider(modelsMap[cand.model]?.provider) !== cand.provider) return false;
    } else if (cand.provider !== undefined && (typeof cand.provider !== 'string' || !Object.hasOwn(GUIDE_PROVIDER_OF, cand.provider))) {
      return false;
    }
    if (cand.evidence !== undefined && (!Array.isArray(cand.evidence) || !cand.evidence.every(e => typeof e === 'string'))) return false;
    return true;
  }
  function validateGuideSnapshot(data, expectedHostId = '', live = false, expectedWorkload = 'none') {
    const fail = (kind, msg, extra) => { throw Object.assign(new Error(msg), { kind, ...extra }); };
    const wantWorkload = parseRequestedWorkload(expectedWorkload);
    if (wantWorkload !== 'none' && !live) fail('malformed', 'Scoped workload requires live v2 guide');
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        data.version !== 1 || !Number.isFinite(data.at) || data.at <= 0 || !Array.isArray(data.scores) ||
        !data.models || typeof data.models !== 'object' || Array.isArray(data.models) ||
        !data.tasks || typeof data.tasks !== 'object' || Array.isArray(data.tasks)) {
      fail('malformed', 'Malformed guide schema');
    }
    const ageMs = Date.now() - data.at * 1000;
    if (ageMs < -LIVE_GUIDE_MAX_AGE) fail('malformed', 'Future guide timestamp');
    if (ageMs > (live ? LIVE_GUIDE_MAX_AGE : HOURLY_REPORT_MAX_AGE)) fail('stale', 'Stale guide snapshot', { at: data.at });
    for (const rows of Object.values(data.tasks)) {
      if (!Array.isArray(rows) || !rows.every(r => Array.isArray(r) && typeof r[0] === 'string' && Object.hasOwn(data.models, r[0]))) {
        fail('malformed', 'Malformed task rows');
      }
    }
    if (live) {
      if (!expectedHostId) fail('malformed', 'Missing target host for live guide');
      if (data.decisionVersion !== 2 || !data.decisions || typeof data.decisions !== 'object' || Array.isArray(data.decisions) ||
          !Object.keys(data.decisions).length || !data.restrictions || typeof data.restrictions !== 'object' || Array.isArray(data.restrictions)) {
        fail('malformed', 'Live guide requires v2 decisions and restrictions');
      }
      if (data.hostId != null && (typeof data.hostId !== 'string' || data.hostId.trim() !== expectedHostId)) {
        fail('malformed', 'Guide host mismatch');
      }
      for (const [mKey, mSpec] of Object.entries(data.models)) {
        if (!mKey || /argon/i.test(mKey) || !mSpec || typeof mSpec !== 'object' || !Object.hasOwn(GUIDE_PROVIDER_OF, String(mSpec.provider || ''))) {
          fail('malformed', 'Invalid live guide model entry');
        }
      }
      for (const wlKey of WORKLOAD_SCOPE_KEYS.slice(1)) {
        const policy = data.restrictions[wlKey];
        if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
          fail('malformed', 'Missing live workload restriction table');
        }
        for (const mKey of Object.keys(data.models)) {
          if (!['allowed', 'excluded', 'unverified'].includes(policy[mKey])) {
            fail('malformed', 'Incomplete workload restriction table');
          }
        }
      }
      if (data.changes !== undefined) {
        const validSafeModel = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9.-]{1,84}$/.test(s) && !/argon/i.test(s);
        if (!Array.isArray(data.changes) ||
            !data.changes.every(c => c && typeof c === 'object' && Number.isFinite(c.at) &&
              Array.isArray(c.added) && c.added.every(validSafeModel) &&
              Array.isArray(c.absent) && c.absent.every(validSafeModel))) {
          fail('malformed', 'Invalid live guide changes list');
        }
      }
      for (const k of Object.keys(guideTasks)) {
        if (!Array.isArray(data.tasks[k]) || !Object.hasOwn(data.decisions, k)) {
          fail('malformed', 'Missing required live task or decision');
        }
      }
    }
    if (live || data.decisionVersion !== undefined) {
      if (data.decisionVersion !== 2 || !data.decisions || typeof data.decisions !== 'object' || Array.isArray(data.decisions)) {
        fail('malformed', 'Malformed v2 decisions');
      }
      if (data.restrictions !== undefined) {
        if (!data.restrictions || typeof data.restrictions !== 'object' || Array.isArray(data.restrictions)) {
          fail('malformed', 'Malformed restrictions');
        }
        for (const table of Object.values(data.restrictions)) {
          if (!table || typeof table !== 'object' || Array.isArray(table) ||
              !Object.values(table).every(v => ['allowed', 'excluded', 'unverified'].includes(v))) {
            fail('malformed', 'Invalid restriction entry');
          }
        }
      }
      const rTable = wantWorkload !== 'none' ? data.restrictions?.[wantWorkload] : null;
      if (live && wantWorkload !== 'none' && (!rTable || typeof rTable !== 'object')) {
        fail('malformed', 'Missing requested workload restriction table');
      }
      if (live) {
        for (const k of Object.keys(guideTasks)) {
          for (const row of data.tasks[k]) {
            if (!Array.isArray(row) || row.length < 5 ||
                typeof row[0] !== 'string' || !Object.hasOwn(data.models, row[0]) ||
                typeof row[1] !== 'string' || !Object.hasOwn(KNOWN_DECISION_EFFORTS, row[1]) ||
                !(row[2] === 0 || row[2] === 1 || row[2] === 2) ||
                !Number.isFinite(row[3]) || typeof row[4] !== 'boolean') {
              fail('malformed', 'Invalid live task row');
            }
            if (rTable && rTable[row[0]] !== 'allowed') {
              fail('malformed', 'Task row model not allowed for workload');
            }
          }
        }
      }
      for (const [taskKey, dec] of Object.entries(data.decisions)) {
        if (live && !Object.hasOwn(guideTasks, taskKey)) {
          fail('malformed', 'Unknown live decision task');
        }
        if (!dec || typeof dec !== 'object' || Array.isArray(dec) ||
            dec.schemaVersion !== 2 || dec.policyVersion !== 1 || dec.task !== taskKey ||
            !Object.hasOwn(dec, 'hostId') || (dec.hostId !== null && (typeof dec.hostId !== 'string' || !dec.hostId.trim())) ||
            !Number.isFinite(dec.decisionAtMs) || dec.decisionAtMs <= 0 ||
            !Object.hasOwn(dec, 'best') || !validDecisionCandidate(dec.best, live, data.models) ||
            !Object.hasOwn(dec, 'bestAvailable') || !validDecisionCandidate(dec.bestAvailable, live, data.models) ||
            !Array.isArray(dec.reasonCodes) || !dec.reasonCodes.every(c => typeof c === 'string') ||
            !['ok', 'blocked', 'unverified'].includes(dec.status)) {
          fail('malformed', 'Invalid v2 decision entry');
        }
        if (dec.excluded !== undefined && (!Array.isArray(dec.excluded) ||
            !dec.excluded.every(e => e && typeof e === 'object' && typeof e.model === 'string' && (!live || !/argon/i.test(e.model)) && typeof e.reason === 'string'))) {
          fail('malformed', 'Invalid excluded list');
        }
        if (live) {
          if (typeof dec.workload !== 'string' || dec.workload !== wantWorkload) {
            fail('malformed', 'Decision workload mismatch or dropped workload');
          }
          if (dec.workloads !== undefined) {
            if (!Array.isArray(dec.workloads) || !dec.workloads.every(w => typeof w === 'string' && WORKLOAD_SCOPE_KEYS.includes(w) && w !== 'none')) {
              fail('malformed', 'Invalid decision workloads list');
            }
            if (wantWorkload === 'none' ? dec.workloads.length > 0 : !dec.workloads.includes(wantWorkload)) {
              fail('malformed', 'Decision workloads mismatch requested scope');
            }
          }
          const excludedList = Array.isArray(dec.excluded) ? dec.excluded : [];
          if ((dec.best && excludedList.some(e => e.model === dec.best.model)) ||
              (dec.bestAvailable && excludedList.some(e => e.model === dec.bestAvailable.model))) {
            fail('malformed', 'Decision candidate present in excluded list');
          }
          if (rTable) {
            if ((dec.best && rTable[dec.best.model] !== 'allowed') ||
                (dec.bestAvailable && rTable[dec.bestAvailable.model] !== 'allowed')) {
              fail('malformed', 'Decision candidate not allowed by workload restriction');
            }
          }
        }
        const decAge = Date.now() - dec.decisionAtMs;
        if (decAge < -LIVE_GUIDE_MAX_AGE) fail('malformed', 'Future decisionAtMs');
        if (live && decAge > LIVE_GUIDE_MAX_AGE) fail('stale', 'Stale live decision', { at: Math.floor(dec.decisionAtMs / 1000) });
        if (dec.status === 'ok') {
          if (!dec.best || !dec.bestAvailable || typeof dec.hostId !== 'string' || !dec.hostId.trim()) {
            fail('malformed', 'status ok requires candidates and hostId');
          }
          if (live && dec.hostId.trim() !== expectedHostId) fail('malformed', 'Decision host mismatch');
        } else {
          if (dec.bestAvailable !== null) fail('malformed', 'Non-ok decision has bestAvailable');
          if (live && (typeof dec.hostId !== 'string' || dec.hostId.trim() !== expectedHostId)) {
            fail('malformed', 'Decision host mismatch');
          }
        }
        if (live) {
          const codeDec = data.decisions.code;
          if (dec.catalogRevision !== undefined || codeDec?.catalogRevision !== undefined) {
            if (typeof dec.catalogRevision !== 'string' || !/^[\w.:-]{1,128}$/.test(dec.catalogRevision) ||
                dec.catalogRevision !== codeDec?.catalogRevision) {
              fail('malformed', 'Mismatched live catalogRevision');
            }
          }
          if (dec.evidenceRevision !== undefined || codeDec?.evidenceRevision !== undefined) {
            if (typeof dec.evidenceRevision !== 'string' || !/^[\w.:-]{1,128}$/.test(dec.evidenceRevision) ||
                dec.evidenceRevision !== codeDec?.evidenceRevision) {
              fail('malformed', 'Mismatched live evidenceRevision');
            }
          }
          const hasHostLimited = dec.reasonCodes.includes('effort_host_limited');
          if (hasHostLimited && !dec.bestAvailable) {
            fail('malformed', 'effort_host_limited requires bestAvailable');
          }
          if (dec.best && dec.best.hostEfforts !== undefined) {
            fail('malformed', 'best cannot carry hostEfforts');
          }
          if (dec.bestAvailable && !hasHostLimited && dec.bestAvailable.hostEfforts !== undefined) {
            fail('malformed', 'hostEfforts requires effort_host_limited');
          }
          const taskRows = data.tasks[taskKey];
          for (const [slot, choice] of [['best', dec.best], ['bestAvailable', dec.bestAvailable]]) {
            if (!choice) continue;
            const matches = taskRows.filter(r => r[0] === choice.model);
            if (matches.length !== 1 || !(matches[0][2] > 0)) {
              fail('malformed', 'Decision candidate missing unique positive-fit task row');
            }
            const rowEffort = matches[0][1];
            if (slot === 'bestAvailable' && hasHostLimited) {
              if (!verifyHostLimitedEffort(choice, rowEffort)) {
                fail('malformed', 'Invalid host-limited effort downgrade');
              }
            } else if (choice.effort !== rowEffort) {
              fail('malformed', 'Decision candidate effort mismatches task row');
            }
          }
        }
      }
    }
    const tasks = Object.keys(guideTasks).filter(k =>
      (Array.isArray(data.tasks[k]) && data.tasks[k].length > 0) ||
      (data.decisionVersion === 2 && typeof data.decisions?.[k] === 'object')
    );
    if (!tasks.length) fail('malformed', 'No supported tasks');
    return tasks;
  }
  function guideShow(found) {
    const live = Boolean(found.live && !found.limited);
    const { data, host, hostId = '', workload = 'none', transport = null } = found;
    const tasks = validateGuideSnapshot(data, hostId, live, workload);
    const via = found.via || (resolveGuideTarget(transport).canLocal ? 'local' : 'ws');
    const edgeWsRef = via === 'ws' ? (found.edgeWsRef || transport?.edgeWs || null) : null;
    const localBaseRef = via === 'local' ? String(found.localBaseRef || transport?.localBridgeBase || 'local') : '';
    const localDeviceId = via === 'local' ? (found.localDeviceId || cleanGuideHostId(transport?.localWsDevice?.id)) : '';
    if (edgeWsRef) trackEdgeSocket(edgeWsRef);
    const health = sanitizeGuideHealth(data.health, { live });
    const healthSig = summarizeGuideHealthSignals(health);
    guideData = data;
    guideMeta = {
      host,
      hostId,
      live,
      limited: !live,
      workload,
      transport,
      via,
      edgeWsRef,
      localBaseRef,
      localDeviceId,
      health,
      disconnected: false
    };
    if (guideWorkloadSel && WORKLOAD_SCOPE_KEYS.includes(workload)) guideWorkloadSel.value = workload;
    const old = guideTask.value;
    testGroups = groupTests(data);
    const group = (label, entries) => {
      const el = document.createElement('optgroup');
      el.label = label;
      el.append(...entries.map(([key, title]) => new Option(title, key)));
      return el;
    };
    const wlKeys = activeWorkloadKeys(data);
    const available = testTasks.filter(([k]) => testGroups.has(k));
    guideTask.replaceChildren(
      group('Recommendations (actionable)', tasks.map(k => [k, guideTasks[k][0]])),
      group('Workload restrictions (policy)', wlKeys.map(k => [k, workloadLabelOf(k)]))
    );
    if (available.length) guideTask.append(group('Published comparisons (informational)', available));
    if ([...guideTask.options].some(o => o.value === old)) guideTask.value = old;
    const testCount = [...testGroups.values()].reduce((n, rows) => n + rows.length, 0);
    const missing = Array.isArray(data.missing) ? data.missing : [];
    const gaps = Array.isArray(data.gaps) ? data.gaps : [];
    const status = S.$('guide-status');
    status.classList.toggle('guide-warning', !live || !!missing.length || !!gaps.length || healthSig.degraded);
    status.textContent = [
      live ? 'Live guide' : 'Limited (legacy host)',
      workload !== 'none' ? workloadLabelOf(workload) : '',
      host,
      guideDate(data.at),
      Object.keys(data.models).length + ' models',
      tasks.length + (tasks.length === 1 ? ' actionable task' : ' actionable tasks'),
      (wlKeys.length + available.length) + ' reference views',
      testCount + ' benchmark rows',
      missing.length ? 'Unavailable: ' + missing.join(', ') : '',
      gaps.length ? 'Incomplete sources: ' + gaps.join(', ') : '',
      ...healthSig.statusNotes
    ].filter(Boolean).join(' · ');
    const firstDec = data.decisionVersion === 2 && data.decisions ? Object.values(data.decisions)[0] : null;
    const revLine = [
      (data.catalogRevision || firstDec?.catalogRevision) && `Catalog rev ${data.catalogRevision || firstDec.catalogRevision}`,
      (data.evidenceRevision || firstDec?.evidenceRevision) && `Evidence rev ${data.evidenceRevision || firstDec.evidenceRevision}`
    ].filter(Boolean).join(' · ');
    const checked = data.checked && typeof data.checked === 'object' ? data.checked : {};
    renderGuideHealthBar(health, checked);
    const changes = (Array.isArray(data.changes) ? data.changes : []).slice().reverse().map(c =>
      `<p><b>${S.esc(guideDate(c.at))}</b> ${S.esc([c.added?.length && 'Available: ' + c.added.map(modelLabel).join(', '),
        c.absent?.length && 'No longer visible: ' + c.absent.map(modelLabel).join(', ')].filter(Boolean).join(' · '))}</p>`).join('');
    setPickerHtml(S.$('guide-log').querySelector('div'), `${revLine ? `<p><b>${S.esc(revLine)}</b></p>` : ''}${changes}<p>Provider catalogs are checked hourly. Prices and Google tests refresh daily. Release comparisons use published snapshots.</p>${renderGuideSourceLogHtml(health, checked)}`);
    guideSelect(guidePeer.value);
    S.$('guide-content').hidden = false;
  }
  const cleanGuideHostId = val => {
    const s = String(val || '').trim();
    return s && s !== 'all' && s !== 'auto' ? s : '';
  };
  function resolveGuideTarget(transport = S) {
    const prefs = transport?.prefs;
    const state = transport?.appState;
    const tid = String(prefs?.selectedThreadId || '').trim();
    const isDraft = !tid || tid === '__new__' || tid === '__home__' || Boolean(transport?.isNewSessionMode?.());
    const row = !isDraft ? state?.rows?.find?.(r => r && r.id === tid) : null;
    const fleet = (typeof transport?.getUnifiedFleetDevices === 'function' ? transport.getUnifiedFleetDevices() : []) || [];
    const onlineFleet = fleet.filter(d => d && d.online !== false && cleanGuideHostId(d.id));
    const local = transport?.localWsDevice;
    const localId = cleanGuideHostId(local?.id);
    const stateDev = state?.device;
    const explicitId = cleanGuideHostId(prefs?.selectedDeviceFilter) ||
      (isDraft ? cleanGuideHostId(prefs?.composerTargetDevice || prefs?.phoneDraftDeviceId) : cleanGuideHostId(row?.deviceId));
    const id = explicitId || (transport?.connMode === 'local' && localId) ||
      cleanGuideHostId(stateDev?.id) || cleanGuideHostId(onlineFleet[0]?.id);
    const matched = id
      ? fleet.find(d => d && d.id === id) || (localId === id ? local : (stateDev?.id === id ? stateDev : null))
      : (local || stateDev || null);
    const knownOffline = Boolean(
      (matched && matched.online === false) ||
      (id && transport === S && typeof isDeviceKnownOffline === 'function' && isDeviceKnownOffline(id))
    );
    const canLocal = Boolean(
      !knownOffline &&
      transport?.connMode === 'local' && transport?.localBridgeBase &&
      typeof transport?.authFetchLocal === 'function' && (!id || !localId || localId === id)
    );
    const canWs = Boolean(
      !knownOffline && transport?.edgeWsAuthed && transport?.edgeWs?.readyState === 1 &&
      typeof transport?.sendWsRpc === 'function' && id
    );
    return { id, name: matched?.name || (canLocal ? 'Local host' : 'Connected host'), canLocal, canWs, knownOffline };
  }
  function isGuideHostLive(transport = S, expectedHostId = '') {
    const t = resolveGuideTarget(transport);
    if (!t.id || t.knownOffline || (!t.canLocal && !t.canWs)) return false;
    if (expectedHostId && t.id !== expectedHostId) return false;
    if (t.id && typeof isDeviceKnownOffline === 'function' && isDeviceKnownOffline(t.id)) return false;
    return true;
  }
  async function fetchGuide(transport, rawWorkload = 'none') {
    const workload = parseRequestedWorkload(rawWorkload);
    const target = resolveGuideTarget(transport);
    const fail = (kind, msg, extra) => { throw Object.assign(new Error(msg), { kind, host: target.name, ...extra }); };
    if (target.knownOffline) fail('offline', 'Selected host is offline');
    const allowLegacy = workload === 'none';
    const legacyCmd = { type: 'getFilePreview', path: 'Reports/theo-models/current.json', workspaceId: 'theo-memory' };
    const parseLegacy = (result, routeMeta) => {
      if (!allowLegacy) fail('unavailable', 'Scoped workload requires an updated Hub');
      if (!result?.ok || result.truncated || typeof result.content !== 'string') {
        fail(result?.truncated ? 'malformed' : 'unavailable', 'Legacy report unavailable');
      }
      let data;
      try { data = JSON.parse(result.content); } catch { fail('malformed', 'Invalid JSON in legacy report'); }
      validateGuideSnapshot(data, target.id, false, 'none');
      return { data, host: target.name, hostId: target.id, live: false, limited: true, workload: 'none', transport, ...routeMeta };
    };
    const parseLive = (payload, routeMeta) => {
      if (!payload || typeof payload !== 'object' || !payload.ok || !payload.guide || typeof payload.guide !== 'object') {
        fail(payload?.ok === false ? 'unavailable' : 'malformed', 'Guide endpoint error');
      }
      validateGuideSnapshot(payload.guide, target.id, true, workload);
      return { data: payload.guide, host: target.name, hostId: target.id, live: true, limited: false, workload, transport, ...routeMeta };
    };
    const localUrl = workload === 'none'
      ? '/api/model-guide'
      : '/api/model-guide?workload=' + encodeURIComponent(workload);
    const wsCmd = workload === 'none' ? { type: 'getModelGuide' } : { type: 'getModelGuide', workload };
    if (target.canLocal) {
      const localRouteMeta = {
        via: 'local',
        edgeWsRef: null,
        localBaseRef: String(transport.localBridgeBase || 'local'),
        localDeviceId: cleanGuideHostId(transport.localWsDevice?.id)
      };
      let tryLegacy = false;
      try {
        const res = await transport.authFetchLocal(transport.localBridgeBase + localUrl, {
          cache: 'no-store', signal: AbortSignal.timeout(35000)
        });
        if (res.ok) {
          let payload;
          try { payload = await res.json(); } catch { fail('malformed', 'Invalid JSON from /api/model-guide'); }
          if (payload && typeof payload === 'object' && 'guide' in payload) return parseLive(payload, localRouteMeta);
          if (payload && typeof payload === 'object' && payload.ok === false && !('content' in payload)) {
            fail('unavailable', 'Local model guide returned ok:false');
          }
          if (allowLegacy && payload && typeof payload === 'object' && 'content' in payload) tryLegacy = true;
          else fail('malformed', 'Unexpected response from /api/model-guide');
        } else if (res.status === 404 || res.status === 405 || res.status === 501) {
          if (!allowLegacy) fail('unavailable', 'Scoped workload not supported by older host');
          tryLegacy = true;
        }
      } catch (err) {
        if (err?.kind === 'stale' || err?.kind === 'malformed') throw err;
        if (err?.kind === 'unavailable' && !target.canWs) throw err;
      }
      if (tryLegacy) {
        const query = new URLSearchParams({ path: legacyCmd.path, workspaceId: legacyCmd.workspaceId });
        const res = await transport.authFetchLocal(transport.localBridgeBase + '/api/file-preview?' + query, {
          cache: 'no-store', signal: AbortSignal.timeout(35000)
        });
        if (res.ok) {
          let body;
          try { body = await res.json(); } catch { fail('malformed', 'Invalid JSON from /api/file-preview'); }
          return parseLegacy(body, localRouteMeta);
        }
      }
    }
    if (target.canWs) {
      const wsUsed = transport.edgeWs;
      trackEdgeSocket(wsUsed);
      const wsRouteMeta = {
        via: 'ws',
        edgeWsRef: wsUsed,
        localBaseRef: '',
        localDeviceId: ''
      };
      const rpc = await transport.sendWsRpc(
        wsUsed,
        { type: 'rpc_cmd', targetDeviceId: target.id, cmd: wsCmd },
        35000
      );
      const payload = rpc?.result !== undefined ? rpc.result : rpc;
      if (payload && typeof payload === 'object' && 'guide' in payload) return parseLive(payload, wsRouteMeta);
      if (payload && typeof payload === 'object' && payload.ok === false) {
        const unsupported = Boolean(payload.unsupported || /unknown|unsupported|unrecognized|not implemented|no handler/i.test(String(payload.error || '')));
        if (!unsupported || !allowLegacy) fail('unavailable', 'Remote getModelGuide returned ok:false');
      } else if (payload && typeof payload === 'object' && Object.keys(payload).length > 0 && !('content' in payload)) {
        fail('malformed', 'Malformed getModelGuide RPC response');
      } else if (!allowLegacy) {
        fail('unavailable', 'Scoped workload not supported by older host');
      }
      const legacyRpc = await transport.sendWsRpc(
        wsUsed,
        { type: 'rpc_cmd', targetDeviceId: target.id, cmd: legacyCmd },
        35000
      );
      return parseLegacy(legacyRpc?.result !== undefined ? legacyRpc.result : legacyRpc, wsRouteMeta);
    }
    return null;
  }

  // Cache only the task order and shared decisions in memory. Never infer access or removal from a report:
  // the planner can omit a provider or an account with no quota left.
  const pickerTask = document.getElementById('picker-task');
  const pickerWorkload = document.getElementById('picker-workload');
  const rankingsByWorkload = new Map();
  let lastGuideTransport = null;
  let rankingRequest = null;
  let pickerWorkloadChoice = { draftText: '', workload: '' };
  function currentRankingTransport() {
    return lastGuideTransport || S;
  }
  function routeConnBaseFor(transport, via, edgeWsRef = null, localBaseRef = '') {
    if (via === 'local') {
      const base = localBaseRef || transport?.localBridgeBase || 'local';
      return `local:${base}`;
    }
    if (via === 'ws') {
      const ws = edgeWsRef || transport?.edgeWs;
      const wsLive = Boolean(ws && ws.readyState === 1 && transport?.edgeWsAuthed && !closedWsInstances.has(ws));
      return wsLive ? `edge:${trackEdgeSocket(ws)}` : 'standby';
    }
    return 'standby';
  }
  function rankingConnBase(transport = currentRankingTransport()) {
    const t = resolveGuideTarget(transport);
    if (t.canLocal) return routeConnBaseFor(transport, 'local');
    if (t.canWs) return routeConnBaseFor(transport, 'ws');
    return 'standby';
  }
  function rankingScope(transport = currentRankingTransport()) {
    return `${rankingConnBase(transport)}|${resolveGuideTarget(transport)?.id || ''}`;
  }
  function activeExplicitWorkloadForDraft(draftText = String(S.$('composer-input')?.value || '')) {
    const chosen = pickerWorkloadChoice.workload;
    if (!chosen) return '';
    const trimmed = String(draftText || '').trim();
    const base = String(pickerWorkloadChoice.draftText || '').trim();
    if (!trimmed || trimmed !== base) return '';
    const liveDomEl = S.$('composer-input');
    if (liveDomEl) {
      const liveDom = String(liveDomEl.value || '').trim();
      if (liveDom && liveDom !== base) return '';
    }
    return chosen;
  }
  function isDraftAwaitingWorkloadScope(draftText = String(S.$('composer-input')?.value || '')) {
    const trimmed = String(draftText || '').trim();
    if (!trimmed) return false;
    if (activeExplicitWorkloadForDraft(trimmed)) return false;
    if (detectRestrictedDraftSignal(trimmed)) return true;
    const priorWl = pickerWorkloadChoice.workload;
    if (priorWl && (priorWl !== 'none' || detectRestrictedDraftSignal(pickerWorkloadChoice.draftText))) {
      return true;
    }
    return false;
  }
  function effectivePickerWorkload() {
    const draftText = String(S.$('composer-input')?.value || '');
    const explicit = activeExplicitWorkloadForDraft(draftText);
    if (explicit) return explicit;
    return isDraftAwaitingWorkloadScope(draftText) ? '' : 'none';
  }
  function isHostOfflineOnTransport(tr, hostId) {
    const cleanId = cleanGuideHostId(hostId);
    if (!cleanId) return false;
    if (tr?.localWsDevice?.id === cleanId && tr.localWsDevice.online === false) return true;
    if (tr?.appState?.device?.id === cleanId && tr.appState.device.online === false) return true;
    const fleet = (typeof tr?.getUnifiedFleetDevices === 'function' ? tr.getUnifiedFleetDevices() : []) || [];
    const matched = fleet.find(d => d && d.id === cleanId);
    if (matched && matched.online === false) return true;
    if (typeof isDeviceKnownOffline === 'function' && isDeviceKnownOffline(cleanId)) return true;
    return false;
  }
  function evictRankingEntry(wl, entry) {
    entry.disconnected = true;
    rankingsByWorkload.delete(wl);
    if (
      guideMeta &&
      guideData === entry.data &&
      (!entry.hostId || guideMeta.hostId === entry.hostId) &&
      (entry.via !== 'ws' || guideMeta.edgeWsRef === entry.edgeWsRef) &&
      (entry.via !== 'local' || guideMeta.localBaseRef === entry.localBaseRef)
    ) {
      guideMeta.disconnected = true;
    }
    return null;
  }
  function freshRanking(workload = 'none', expectedHostId = '') {
    const wl = normalizeWorkloadScope(workload, '');
    if (!wl) return null;
    const entry = rankingsByWorkload.get(wl);
    if (!entry) return null;
    const tr = entry.transport || S;
    const wsDropped = Boolean(
      entry.disconnected ||
        ((entry.via === 'ws' || entry.edgeWsRef) &&
          (!entry.edgeWsRef ||
            tr.edgeWs !== entry.edgeWsRef ||
            entry.edgeWsRef.readyState !== 1 ||
            !tr.edgeWsAuthed ||
            closedWsInstances.has(entry.edgeWsRef)))
    );
    const localDropped = Boolean(
      entry.via === 'local' &&
        (tr.connMode !== 'local' ||
          !tr.localBridgeBase ||
          String(tr.localBridgeBase || 'local') !== entry.localBaseRef ||
          (entry.localDeviceId && cleanGuideHostId(tr.localWsDevice?.id) !== entry.localDeviceId) ||
          tr.localWsDevice?.online === false)
    );
    if (wsDropped || localDropped) {
      return evictRankingEntry(wl, entry);
    }
    const curTarget = resolveGuideTarget(tr);
    if (entry.hostId && (curTarget?.id || '') !== entry.hostId) {
      if (isHostOfflineOnTransport(tr, entry.hostId)) return evictRankingEntry(wl, entry);
      return null;
    }
    const sTarget = tr === S ? curTarget : resolveGuideTarget(S);
    const sTargetOffline = Boolean(sTarget?.knownOffline && (!entry.hostId || sTarget.id === entry.hostId));
    if (
      curTarget.knownOffline ||
      sTargetOffline ||
      isHostOfflineOnTransport(tr, entry.hostId) ||
      (entry.live && !isGuideHostLive(tr, entry.hostId))
    ) {
      return evictRankingEntry(wl, entry);
    }
    if (entry.via === 'local' && !curTarget.canLocal) return null;
    if (entry.via === 'ws' && !curTarget.canWs) return null;
    if (expectedHostId && entry.hostId && entry.hostId !== expectedHostId) return null;
    const maxAge = entry.live ? LIVE_GUIDE_MAX_AGE : HOURLY_REPORT_MAX_AGE;
    const age = Date.now() - entry.atMs;
    if (age < -LIVE_GUIDE_MAX_AGE || age > maxAge) {
      rankingsByWorkload.delete(wl);
      return null;
    }
    return entry;
  }
  function clearRankingForScope(scope, workload = '') {
    let changed = false;
    const hostPart = scope && scope.includes('|') ? scope.slice(scope.indexOf('|') + 1) : '';
    for (const [wl, entry] of rankingsByWorkload.entries()) {
      const scopeMatch = !scope || entry.scope === scope || (hostPart && entry.hostId === hostPart);
      if (scopeMatch && (!workload || wl === workload)) {
        rankingsByWorkload.delete(wl);
        changed = true;
      }
    }
    if (changed && S.$('model-picker-popover')?.hidden === false) refreshOpenPickerAndRecommendUi();
  }
  function applyRanking(found, scope, force = false) {
    const data = found?.data;
    const live = Boolean(found?.live && !found?.limited);
    const wl = parseRequestedWorkload(found?.workload);
    const tr = found?.transport || S;
    lastGuideTransport = tr;
    const curTarget = resolveGuideTarget(tr);
    const via = found?.via || (curTarget.canLocal ? 'local' : 'ws');
    const edgeWsRef = via === 'ws' ? (found?.edgeWsRef || tr?.edgeWs || null) : null;
    const localBaseRef = via === 'local' ? String(found?.localBaseRef || tr?.localBridgeBase || 'local') : '';
    const localDeviceId = via === 'local' ? (found?.localDeviceId || cleanGuideHostId(tr?.localWsDevice?.id)) : '';
    const actualConnBase = routeConnBaseFor(tr, via, edgeWsRef, localBaseRef);
    const actualScope = `${actualConnBase}|${found?.hostId || curTarget?.id || ''}`;
    const routeStillMatches = Boolean(
      data &&
      actualConnBase !== 'standby' &&
      (!found?.hostId || curTarget?.id === found.hostId) &&
      (via === 'ws' ? (curTarget.canWs && tr?.edgeWs === edgeWsRef) : curTarget.canLocal) &&
      (!scope || scope === actualScope || scope.endsWith(`|${found?.hostId || ''}`))
    );
    if (!routeStillMatches) return;
    const prev = freshRanking(wl);
    const sameHost = !found?.hostId || !prev?.hostId || found.hostId === prev.hostId;
    if (!force && prev && sameHost && (!live || prev.live) && data.at < prev.at) return;
    const taskKeys = validateGuideSnapshot(data, found.hostId || '', live, wl);
    const tasks = {};
    for (const key of taskKeys) {
      const excludedIds = new Set(
        (data.decisionVersion === 2 && Array.isArray(data.decisions?.[key]?.excluded)
          ? data.decisions[key].excluded.map(e => e?.model) : []).filter(Boolean)
      );
      tasks[key] = (Array.isArray(data.tasks[key]) ? data.tasks[key] : [])
        .filter(([id, , fit]) => (fit === 1 || fit === 2) && !excludedIds.has(id))
        .map(([id, effort]) => ({
          id, effort: String(effort || ''), provider: canonicalGuideProvider(data.models[id]?.provider)
        }));
    }
    if (edgeWsRef) trackEdgeSocket(edgeWsRef);
    const decTimes = live ? Object.values(data.decisions || {}).map(d => d?.decisionAtMs).filter(Number.isFinite) : [];
    rankingsByWorkload.set(wl, {
      scope: actualScope,
      connBase: actualConnBase,
      workload: wl,
      transport: tr,
      via,
      edgeWsRef,
      localBaseRef,
      localDeviceId,
      disconnected: false,
      at: data.at,
      atMs: Math.min(data.at * 1000, ...decTimes),
      data,
      host: found.host || 'Connected host',
      hostId: found.hostId || '',
      live,
      limited: !live,
      tasks,
      readAt: Date.now()
    });
    if (S.$('model-picker-popover')?.hidden === false) refreshOpenPickerAndRecommendUi();
  }
  function renderPickerDecisionHtml(report, taskKey) {
    if (!report?.data || !taskKey || !Object.hasOwn(guideTasks, taskKey)) return '';
    const view = resolveTaskDecisionView(report.data, taskKey, report);
    const reasons = formatReasonList(view.reasonCodes.filter(c => c.toLowerCase() !== 'quality_order'));
    const head = [
      `${guideTasks[taskKey][0]} guide`,
      view.workload ? workloadLabelOf(view.workload) : 'Standard work',
      view.host,
      view.limited ? 'Limited legacy host' : `Checked ${guideDate(report.at)}`,
      view.best ? formatConfidenceLabel(view.best.confidence) : ''
    ].filter(Boolean).join(' · ');
    let routeHtml = '';
    if (!view.best) {
      routeHtml = view.status === 'blocked'
        ? `<span class="is-err"><strong>No eligible model</strong> &middot; ${S.esc(reasons.join('; ') || 'Blocked by policy')}</span>`
        : '<span class="is-warn">No confirmed match. Refresh the host check.</span>';
    } else {
      const bestText = `Best for task: <strong>${S.esc(modelLabel(view.best.model))}</strong> (${S.esc(formatGuideEffort(view.best.effort))})`;
      const same = Boolean(view.bestAvailable && view.best.model === view.bestAvailable.model &&
        view.best.effort.toLowerCase() === view.bestAvailable.effort.toLowerCase());
      if (view.status === 'ok' && view.bestAvailable) {
        routeHtml = same
          ? `Recommended <strong>${S.esc(modelLabel(view.best.model))}</strong> (${S.esc(formatGuideEffort(view.best.effort))}) &middot; <span class="is-ok">Available now</span>`
          : `${bestText} &middot; <span class="is-warn">Best available: <strong>${S.esc(modelLabel(view.bestAvailable.model))}</strong> (${S.esc(formatGuideEffort(view.bestAvailable.effort))}) &middot; ${S.esc(reasons.join('; ') || 'Account constraint')}</span>`;
      } else if (view.status === 'blocked') {
        routeHtml = `${bestText} &middot; <span class="is-err">Blocked &middot; ${S.esc(reasons.join('; ') || 'Policy constraint')}</span>`;
      } else {
        const why = view.offline ? 'host offline' : view.limited ? 'limited host snapshot' : view.expired ? 'host check expired' : (reasons.join('; ') || 'live facts unavailable');
        routeHtml = `${bestText} &middot; <span class="is-warn">Availability unverified (${S.esc(why)})</span>`;
      }
    }
    const extras = [
      view.excluded.length && `Excluded: ${view.excluded.slice(0, 2).map(e => `${modelLabel(e.model)} (${formatReasonCode(e.reason)})`).join(', ')}${view.excluded.length > 2 ? ` +${view.excluded.length - 2} more` : ''}`,
      'Hub checks prompt and plan policy at launch'
    ].filter(Boolean);
    return `<div>${S.esc(head)}</div><div>${routeHtml}</div><div>${S.esc(extras.join(' · '))}</div>`;
  }
  function inferTaskKeyFromPrompt(rawText, attachments) {
    const text = String(rawText || '').slice(0, 4000);
    const { kind } = classifyPromptIntent(text, { attachments });
    if (/\b(code review|review (?:my |the )?(?:code|diff|pr|changes)|pull request)\b/i.test(text)) return 'review';
    if (/\b(ui|ux|css|layout|interface design|redesign)\b/i.test(text)) return 'ui';
    if (/\b(architecture|systems engineering|migration|distributed systems)\b/i.test(text)) return 'systems';
    if (/\b(reasoning|reason through)\b/i.test(text)) return 'reason';
    if (/\b(fix|debug|implement|refactor|code|bug|tests?)\b/i.test(text)) return 'code';
    return ({ orchestrator: 'systems', deep_reasoning: 'reason', visual_browser_ui: 'visual',
      quick_lookup: 'quick', large_context: 'systems' })[kind] || 'code';
  }
  function inferPickerTask() {
    return inferTaskKeyFromPrompt(S.$('composer-input')?.value, S.composerAttachments);
  }
  function requestPickerGuideForWorkload(workload) {
    const cleanWl = normalizeWorkloadScope(workload, '');
    if (!cleanWl) return;
    const tr = currentRankingTransport();
    const target = resolveGuideTarget(tr);
    const scope = rankingScope(tr);
    const reqKey = `${scope}|${cleanWl}`;
    if ((!target.canLocal && !target.canWs) || !scope || rankingRequest?.key === reqKey) return;
    const cached = freshRanking(cleanWl);
    if (cached && Date.now() - cached.readAt < LIVE_GUIDE_MAX_AGE) return;
    const request = { key: reqKey, scope, workload: cleanWl };
    rankingRequest = request;
    fetchGuide(tr, cleanWl).then(found => {
      if (rankingRequest !== request) return;
      if (found) applyRanking(found, scope);
      else clearRankingForScope(scope, cleanWl);
    }).catch(() => {
      if (rankingRequest === request) clearRankingForScope(scope, cleanWl);
    }).finally(() => {
      if (rankingRequest === request) rankingRequest = null;
    });
  }
  function preparePickerRanking() {
    syncDraftEvalAssignmentUi();
    if (!pickerTask) return;
    lastGuideTransport = S;
    pickerTask.value = inferPickerTask();
    const wl = effectivePickerWorkload();
    if (pickerWorkload) pickerWorkload.value = wl;
    if (!wl) return;
    requestPickerGuideForWorkload(wl);
  }
  const WORKLOAD_OPTION_SPECS = [
    ['none', 'Standard work'],
    ['llm-training', 'LLM training'],
    ['llm-pretraining', 'LLM pretraining research'],
    ['specialized-kernels', 'Specialized AI kernels']
  ];
  if (guideWorkloadSel) {
    guideWorkloadSel.replaceChildren(...WORKLOAD_OPTION_SPECS.map(([k, title]) => new Option(title, k)));
  }
  if (pickerWorkload) {
    pickerWorkload.replaceChildren(
      new Option('Select workload…', ''),
      ...WORKLOAD_OPTION_SPECS.map(([k, title]) => new Option(title, k))
    );
    pickerWorkload.onchange = () => {
      const chosen = normalizeWorkloadScope(pickerWorkload.value, '');
      const draftText = String(S.$('composer-input')?.value || '').trim();
      pickerWorkloadChoice = chosen ? { draftText, workload: chosen } : { draftText: '', workload: '' };
      if (chosen) requestPickerGuideForWorkload(chosen);
      refreshOpenPickerAndRecommendUi();
      const sc = pickerWorkload.closest('.vs-model-scroll');
      if (sc) sc.scrollTop = 0;
    };
  }
  if (pickerTask) {
    pickerTask.replaceChildren(...Object.entries(guideTasks).map(([k, [name]]) => new Option(name, k)),
      new Option('Catalog groups', ''));
    pickerTask.onchange = () => {
      refreshOpenPickerAndRecommendUi();
      const sc = pickerTask.closest('.vs-model-scroll');
      if (sc) sc.scrollTop = 0;
    };
  }
  async function readGuide(transport = S, requestedWorkload = undefined) {
    const seq = ++guideVersion;
    const status = S.$('guide-status');
    status.textContent = 'Reading the latest comparison…';
    setTimeout(() => {
      if (seq === guideVersion && S.$('guide-content').hidden && !status.classList.contains('guide-warning')) {
        status.textContent = 'Waiting for the host. You can close this guide and keep working.';
      }
    }, 4000);
    status.classList.remove('guide-warning');
    S.$('guide-content').hidden = true;
    const boundHostId = resolveGuideTarget(transport).id;
    const scope = rankingScope(transport);
    let failure = null;
    let wl = 'none';
    try {
      wl = parseRequestedWorkload(requestedWorkload !== undefined ? requestedWorkload : guideWorkloadSel?.value);
      if (guideWorkloadSel) guideWorkloadSel.value = wl;
      const found = await fetchGuide(transport, wl);
      if (seq !== guideVersion) return;
      if (transport === S && resolveGuideTarget(S).id !== boundHostId) return;
      if (found) {
        guideShow(found);
        applyRanking(found, scope, true);
        return;
      }
    } catch (err) {
      failure = err;
    }
    if (seq !== guideVersion) return;
    lastGuideTransport = transport;
    clearRankingForScope(scope, requestedWorkload !== undefined ? normalizeWorkloadScope(requestedWorkload, '') : '');
    if (!requestedWorkload) clearRankingForScope();
    status.classList.add('guide-warning');
    if (failure?.kind === 'stale') {
      status.textContent = ['Outdated report rejected', failure.host, guideDate(failure.at),
        'Refresh the connected host report, then reload.'].filter(Boolean).join(' · ');
    } else if (failure?.kind === 'malformed') {
      status.textContent = ['Invalid host report rejected', failure.host,
        'Update the connected Hub and reload.'].filter(Boolean).join(' · ');
    } else if (failure?.kind === 'offline') {
      status.textContent = `Selected host (${failure.host || 'PC'}) is offline. Reconnect or switch hosts, then reload.`;
    } else {
      status.textContent = 'No report available. Connect to the PC running the hourly model comparison, then reload.';
    }
  }
  // Keep private outcomes in this dialog only, bound to one authenticated host.
  function initPerformance() {
    const publicPage = S.$('guide-public'), page = S.$('guide-private');
    const report = S.$('eval-report'), status = S.$('eval-status'), content = S.$('eval-content');
    const project = S.$('eval-project'), task = S.$('eval-task');
    const complexitySel = S.$('eval-complexity'), providerSel = S.$('eval-provider');
    const effortSel = S.$('eval-effort'), modelSel = S.$('eval-model');
    const daysBar = S.$('eval-days-bar');
    const benchmarks = S.$('guide-benchmarks'), performance = S.$('guide-performance');
    const ratings = {accepted:'Accepted', fixes:'Needed fixes', unusable:'Unusable', exclude:'Exclude'};
    const roles = Object.fromEntries(Object.entries(guideTasks).map(([k,v]) => [k, v[0]]));
    const reasons = {quality:'Quality', outage:'Outage', scope:'Changed scope', quota:'Quota', interruption:'Interruption', other:'Other'};
    const levels = {low:'Low', medium:'Medium', high:'High'};
    const suggestionConfLabels = {high:'High', medium:'Medium', low:'Low'};
    const esc = S.esc;
    let host, version = 0, index = 0, limit = 5, days = 30, historyQuery = '', lastProjectLabels = {};
    const openRowIds = new Set();
    function sanitizePerformanceTrends(raw) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
      const cadenceRaw = typeof raw.cadence === 'string' ? raw.cadence.trim() : '';
      const cadence = /^[a-z0-9][a-z0-9 _-]{0,23}$/i.test(cadenceRaw) ? cadenceRaw : '';
      const validMs = v => Number.isFinite(v) && v > 0 && (Date.now() - v >= -LIVE_GUIDE_MAX_AGE) ? v : null;
      const at = validMs(raw.at);
      const checkedAt = validMs(raw.checkedAt);
      const driftTasks = [];
      for (const k of Array.isArray(raw.driftTasks) ? raw.driftTasks : []) {
        if (typeof k === 'string' && Object.hasOwn(roles, k) && !driftTasks.includes(k)) driftTasks.push(k);
      }
      if (!cadence && !at && !checkedAt && !driftTasks.length) return null;
      return { cadence, at, checkedAt, driftTasks };
    }
    function renderPerformanceTrendsHtml(trends) {
      if (!trends) return '';
      const checkedMs = trends.checkedAt ?? trends.at;
      const meta = [
        trends.cadence && `${trends.cadence.replace(/[_-]+/g, ' ')} check`,
        checkedMs && `checked ${guideDate(checkedMs / 1000)}`
      ].filter(Boolean).join(' · ');
      if (trends.driftTasks.length) {
        const names = trends.driftTasks.map(k => roles[k]).join(', ');
        return `<div class="eval-safeguard eval-drift-banner" data-eval-trends="drift" role="status"><strong>Quality drift warning</strong> &middot; Recent decline detected in ${esc(names)}${meta ? ` (${esc(meta)})` : ''}. Inspect matching sessions below.</div>`;
      }
      return meta
        ? `<p class="eval-trends-note" data-eval-trends="clear"><small>Quality drift check (${esc(meta)}): no task declines detected.</small></p>`
        : '';
    }
    const TRUSTED_LABEL_SOURCES = new Set(['owner', 'assignment', 'gate', 'explicit', 'manual', 'user']);
    function isUntrustedLabelSource(source, inferredFlag) {
      if (inferredFlag === true) return true;
      if (typeof source !== 'string') return false;
      const clean = source.trim().toLowerCase();
      return Boolean(clean && !TRUSTED_LABEL_SOURCES.has(clean));
    }
    function isRowTaskInferred(row) {
      return Boolean(row && Object.hasOwn(roles, row.task) && isUntrustedLabelSource(row.taskSource, row.taskInferred));
    }
    function isRowComplexityInferred(row) {
      return Boolean(row && Object.hasOwn(levels, row.complexity) && isUntrustedLabelSource(row.complexitySource, row.complexityInferred));
    }
    function trustedRowTask(row) {
      return row && Object.hasOwn(roles, row.task) && !isRowTaskInferred(row) ? row.task : '';
    }
    function trustedRowComplexity(row) {
      return row && Object.hasOwn(levels, row.complexity) && !isRowComplexityInferred(row) ? row.complexity : '';
    }
    function describeInferredOrigin(source) {
      const clean = String(source || '').trim().toLowerCase();
      if (clean === 'test-run' || clean === 'test_run' || clean === 'test') return 'inferred from a test run';
      return 'inferred';
    }
    const label = key => esc(Object.hasOwn(roles,key) ? roles[key] : 'Unclassified');
    const projectText = key => {
      if (!key) return 'Unknown project';
      return Object.hasOwn(lastProjectLabels, key) && typeof lastProjectLabels[key] === 'string' && lastProjectLabels[key].trim()
        ? lastProjectLabels[key].trim()
        : String(key);
    };
    const compact = n => Number.isFinite(n) ? n.toLocaleString(undefined,{notation:'compact'}) : '—';
    const pct = n => Number.isFinite(n) ? Math.round(n*100)+'%' : '—';
    function formatDurationMs(ms) {
      if (!Number.isFinite(ms) || ms <= 0) return '—';
      if (ms < 1000) return `${Math.round(ms)} ms`;
      const sec = ms / 1000;
      if (sec < 10) return `${sec.toFixed(1).replace(/\.0$/, '')} s`;
      if (sec < 60) return `${Math.round(sec)} s`;
      const mins = Math.floor(sec / 60);
      const rem = Math.round(sec % 60);
      return rem ? `${mins}m ${rem}s` : `${mins}m`;
    }
    function formatMeteredUse(val, unit) {
      if (!Number.isFinite(val) || val <= 0 || typeof unit !== 'string' || !unit.trim()) return '—';
      const u = unit.trim().toLowerCase();
      if (u === 'usd') return `$${val < 1 ? val.toFixed(3) : val.toFixed(2)}`;
      if (u === 'credits') return `${compact(val)} ${val === 1 ? 'credit' : 'credits'}`;
      if (u === 'requests') return `${compact(val)} ${val === 1 ? 'request' : 'requests'}`;
      return `${compact(val)} ${u}`;
    }
    function formatSampleRate(val, n) {
      if (!Number.isFinite(val) || !Number.isSafeInteger(n) || n <= 0) return '—';
      if (!Number.isInteger(val) && val > 0 && val < 1) return `${Math.round(val * 100)}% (${n})`;
      if (val > n && val <= 100) return `${Math.round(val)}% (${n})`;
      if (val >= 0 && val <= n) return `${Math.round(val)}/${n} (${Math.round((val / n) * 100)}%)`;
      return '—';
    }
    function formatSampleCount(val, n) {
      if (!Number.isFinite(val) || !Number.isSafeInteger(n) || n <= 0) return '—';
      return `${Math.round(val)} (${n})`;
    }
    function formatSampleDuration(ms, n) {
      if (!Number.isFinite(ms) || ms <= 0 || !Number.isSafeInteger(n) || n <= 0) return '—';
      return `${formatDurationMs(ms)} (${n})`;
    }
    function syncDaysButtons() {
      if (!daysBar) return;
      for (const btn of daysBar.querySelectorAll?.('[data-eval-days]') || []) {
        btn.setAttribute('aria-pressed', String(Number(btn.dataset.evalDays) === days));
      }
    }
    function target() {
      const tid = S.prefs?.selectedThreadId;
      const isDraft = !tid || tid === '__new__' || tid === '__home__' || Boolean(S.isNewSessionMode?.());
      const row = !isDraft ? S.appState?.rows?.find(r => r.id === tid) : null;
      const hosts = S.getUnifiedFleetDevices?.() || [];
      const local = S.localWsDevice;
      const filter = cleanGuideHostId(S.prefs?.selectedDeviceFilter);
      const draftHost = isDraft ? cleanGuideHostId(S.prefs?.composerTargetDevice || S.prefs?.phoneDraftDeviceId) : '';
      const id = filter || draftHost || cleanGuideHostId(row?.deviceId) ||
        (S.connMode === 'local' && cleanGuideHostId(local?.id)) || cleanGuideHostId(S.appState?.device?.id) ||
        (hosts.length === 1 && cleanGuideHostId(hosts[0].id));
      if (!id) return null;
      const device = hosts.find(h => h.id === id) || (local?.id === id ? local : S.appState?.device);
      const scope = S.connMode === 'local' && local?.id === id && S.localBridgeBase || S.edgeWs;
      return {id, name:device?.name || 'Connected host', scope,
        sessionId:row && (!row.deviceId || row.deviceId === id) ? tid : undefined};
    }
    function checkHost(bound) {
      const live = target();
      if (!live?.scope || live.id !== bound?.id || live.scope !== bound.scope) throw Error();
    }
    async function request(bound, params) {
      checkHost(bound);
      const targetDeviceId = bound.id;
      let result;
      if (typeof bound.scope === 'string') {
        const response = await S.authFetchLocal(bound.scope + '/api/model-evaluation', {
          method:'POST', cache:'no-store', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...params,targetDeviceId}), signal:AbortSignal.timeout(45000)
        });
        if (!response.ok) throw Error();
        result = await response.json();
      } else {
        if (!S.edgeWsAuthed || bound.scope.readyState !== 1) throw Error();
        const cmd = {type:'model_evaluation',targetDeviceId,...params};
        const rpc = await S.sendWsRpc(bound.scope,{type:'rpc_cmd',targetDeviceId,cmd},45000);
        result = rpc?.result || rpc;
      }
      checkHost(bound);
      if (!result?.ok || (result.deviceId && result.deviceId !== targetDeviceId)) throw Error();
      return result;
    }
    const optionList = (items, chosen, empty) => `<option value=""${Object.hasOwn(items,chosen)?'':' selected'}>` + esc(empty) + '</option>' +
      Object.entries(items).map(([k,name]) => `<option value="${esc(k)}"${k===chosen?' selected':''}>${esc(name)}</option>`).join('');
    const evidenceLabels = {firstCheck:'First observed test after an edit',testHint:'Latest observed checks',
      taskTest:'Task acceptance test',retrospective:'Independent retrospective review',quality:'Verified outcomes'};
    const evidenceNames = {accepted:'acceptance',firstPass:'first pass',review:'review',feedback:'owner feedback',regression:'regressions',tokens:'tokens',ms:'time'};
    function earlyComparison(view) {
      const [first,second] = view.scores;
      const tied = first.blended === second.blended;
      const title = tied ? 'Tied scores' : modelLabel(first.model) + ' leads';
      const context = view.complexity === 'unknown' ? 'Difficulty unknown' : view.complexity+' difficulty';
      return `<details><summary>${esc(title)}
        <small>${esc(projectText(view.project))} &middot; ${label(view.task)} &middot; ${esc(context)}</small>
        <small>${pct(1-view.personalWeight)} benchmarks &middot; ${pct(view.personalWeight)} session results</small></summary>
        <p>${esc(evidenceLabels[view.source])} &middot; ${pct(view.discount)} confidence weight</p>
        ${view.source==='firstCheck'?'<p>Early tests can fail by design. Final acceptance is scored separately.</p>':''}
        ${view.scores.map(r=>`<p><strong>${esc(modelLabel(r.model))} &middot; ${esc(formatGuideEffort(r.effort))}</strong><br>
          ${esc(r.blended)}/100 combined &middot; ${esc(r.benchmark)} benchmark &middot; ${esc(r.personal)} personal<br>
          ${esc(r.roots)} independent ${r.roots===1?'assignment':'assignments'}</p>`).join('')}
        </details>`;
    }
    function deliveryEvidence(row) {
      if (row.delivered !== true) return '';
      const speed = typeof row.speedPassed === 'boolean'
        ? `<p>Post-release speed check &middot; ${row.speedPassed ? 'Passed' : 'Slowdown detected'}</p>`
        : '';
      return `<p>Deployment confirmed. Delivery and speed checks do not count as acceptance.</p>${speed}`;
    }
    function coverageLine([key,c]) {
      const delivery = Number.isSafeInteger(c.delivered)
        ? ` &middot; ${esc(c.delivered)} deployed${c.slower ? ` (${esc(c.slower)} with slowdowns)` : ''}`
        : '';
      const exclReasons = c.reasons && typeof c.reasons === 'object'
        ? Object.entries(c.reasons).filter(([,n]) => Number.isFinite(n) && n > 0)
            .map(([rk, n]) => `${rk.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase()} (${n})`).join(', ')
        : '';
      return `<p>${esc(guideProviderName(key) || key)} &middot; ${esc(c.found)} found &middot; ${esc(c.imported)} imported &middot; ${esc(c.excluded)} excluded${exclReasons ? ` (${esc(exclReasons)})` : ''}<br>
        ${esc(c.verified)} with verified quality evidence &middot; ${esc(c.hints || 0)} with test or review signals${delivery} &middot; ${esc(c.usageOnly)} usage only</p>`;
    }
    function renderRowTelemetry(row) {
      const lines = [];
      if (row.excluded) {
        const why = row.reason && Object.hasOwn(reasons, row.reason) ? reasons[row.reason] : 'Excluded by owner';
        lines.push(`<p><strong>Excluded from scoring</strong> &middot; ${esc(why)}. Use Undo rating below to restore.</p>`);
      }
      const t = row.timing && typeof row.timing === 'object' ? row.timing : null;
      if (t) {
        const tParts = [
          Number.isFinite(t.firstMs) && t.firstMs > 0 && `First response ${formatDurationMs(t.firstMs)}`,
          Number.isFinite(t.activeMs) && t.activeMs > 0 && `Active work ${formatDurationMs(t.activeMs)}`,
          Number.isFinite(t.completionMs) && t.completionMs > 0 && `Completed ${formatDurationMs(t.completionMs)}`
        ].filter(Boolean);
        if (tParts.length) lines.push(`<p>Observed timing &middot; ${esc(tParts.join(' · '))}</p>`);
      }
      const ops = row.ops && typeof row.ops === 'object' ? row.ops : null;
      const opParts = [
        Number.isSafeInteger(ops?.retries) && ops.retries > 0 && `${ops.retries} ${ops.retries === 1 ? 'retry' : 'retries'}`,
        Number.isSafeInteger(ops?.interruptions) && ops.interruptions > 0 && `${ops.interruptions} ${ops.interruptions === 1 ? 'interruption' : 'interruptions'}`
      ].filter(Boolean);
      if (opParts.length) lines.push(`<p>Session events &middot; ${esc(opParts.join(' · '))} (interruptions do not count as model faults)</p>`);
      const fixParts = [
        Number.isSafeInteger(row.corrections) && row.corrections >= 0 && `${row.corrections} ${row.corrections === 1 ? 'correction' : 'corrections'}`,
        Number.isSafeInteger(row.repairs) && row.repairs > 0 && `${row.repairs} ${row.repairs === 1 ? 'repair round' : 'repair rounds'}`
      ].filter(Boolean);
      if (fixParts.length) lines.push(`<p>Review repairs &middot; ${esc(fixParts.join(' · '))}</p>`);
      if (Number.isFinite(row.subscription) && row.subscription > 0 && row.subscriptionUnit) {
        lines.push(`<p>Direct metered use &middot; ${esc(formatMeteredUse(row.subscription, row.subscriptionUnit))}</p>`);
      }
      return lines.join('');
    }
    function renderRowInferred(row) {
      const infTask = isRowTaskInferred(row) ? row.task : '';
      const infComp = isRowComplexityInferred(row) ? row.complexity : '';
      if (!infTask && !infComp) return '';
      const taskOrigin = infTask ? describeInferredOrigin(row.taskSource) : '';
      const compOrigin = infComp ? describeInferredOrigin(row.complexitySource) : '';
      const sameOrigin = !infTask || !infComp || taskOrigin === compOrigin;
      const originLead = sameOrigin ? (taskOrigin || compOrigin) : 'inferred';
      const parts = [
        infTask && `Task: ${roles[infTask]}${!sameOrigin ? ` (${taskOrigin})` : ''}`,
        infComp && `Difficulty: ${levels[infComp]}${!sameOrigin ? ` (${compOrigin})` : ''}`
      ].filter(Boolean);
      return `<div class="eval-suggestion" data-row-inferred>
        <div><strong>Inferred label</strong> (${esc(originLead)} &middot; not counted until confirmed): ${esc(parts.join(' · '))}</div>
        <div class="eval-actions">
          <button type="button" data-label-act="confirm-inferred" data-inf-task="${esc(infTask)}" data-inf-complexity="${esc(infComp)}">Confirm inferred label</button>
        </div>
      </div>`;
    }
    function renderRowSuggestion(row) {
      const sugTask = Object.hasOwn(roles, row.suggestedTask) ? row.suggestedTask : '';
      const sugComp = Object.hasOwn(levels, row.suggestedComplexity) ? row.suggestedComplexity : '';
      if (!sugTask && !sugComp) return '';
      const tTask = trustedRowTask(row);
      const tComp = trustedRowComplexity(row);
      const alreadyConfirmed = (!sugTask || tTask === sugTask) && (!sugComp || tComp === sugComp);
      if (alreadyConfirmed) return '';
      const infTask = isRowTaskInferred(row) ? row.task : '';
      const infComp = isRowComplexityInferred(row) ? row.complexity : '';
      if ((!sugTask || sugTask === infTask) && (!sugComp || sugComp === infComp)) return '';
      const confKey = String(row.suggestionConfidence || '').toLowerCase();
      const confText = Object.hasOwn(suggestionConfLabels, confKey) ? suggestionConfLabels[confKey] : 'Low';
      const parts = [
        sugTask && `Task: ${roles[sugTask]}`,
        sugComp && `Difficulty: ${levels[sugComp]}`
      ].filter(Boolean);
      return `<div class="eval-suggestion" data-row-suggestion>
        <div><strong>Suggested label</strong> (unverified &middot; ${esc(confText)} confidence): ${esc(parts.join(' · '))}</div>
        <div class="eval-actions">
          <button type="button" data-label-act="confirm-suggestion" data-sug-task="${esc(sugTask)}" data-sug-complexity="${esc(sugComp)}">Confirm suggestion</button>
        </div>
      </div>`;
    }
    function assignment(row, v2) {
      const {interruption, ...legacyReasons} = reasons;
      const value = row.excluded ? 'exclude' : row.feedback;
      const exclWhy = row.excluded && row.reason && Object.hasOwn(reasons, row.reason) ? reasons[row.reason] : '';
      const rating = Object.hasOwn(ratings,value)
        ? (row.excluded && exclWhy ? `${ratings[value]} (${exclWhy})` : ratings[value])
        : 'Rate result';
      const taskInf = isRowTaskInferred(row);
      const compInf = isRowComplexityInferred(row);
      const origTask = trustedRowTask(row);
      const origComp = trustedRowComplexity(row);
      const infTask = taskInf ? row.task : '';
      const infComp = compInf ? row.complexity : '';
      const taskSummaryHtml = taskInf
        ? `${esc(roles[row.task])} (${esc(describeInferredOrigin(row.taskSource))})`
        : label(origTask);
      const diffText = compInf
        ? `${levels[row.complexity]} difficulty (${describeInferredOrigin(row.complexitySource)})`
        : origComp
          ? `${levels[origComp]} difficulty`
          : 'Unknown difficulty';
      const isOpen = openRowIds.has(String(row.id));
      return `<details data-dp-key="eval-${esc(row.id)}" data-row="${esc(row.id)}" data-orig-task="${esc(origTask)}" data-orig-complexity="${esc(origComp)}" data-inferred-task="${esc(infTask)}" data-inferred-complexity="${esc(infComp)}"${isOpen ? ' open' : ''}><summary>${row.current?'Current session · ':''}${esc(modelLabel(row.model))} · ${esc(formatGuideEffort(row.effort))}
        <small>${esc(projectText(row.project))} · ${taskSummaryHtml} · ${esc(diffText)} · ${esc(guideDate(row.at/1000))} · ${esc(rating)}</small></summary>
        ${deliveryEvidence(row)}
        ${renderRowTelemetry(row)}
        ${typeof row.review==='boolean' ? `<p>Independent review &middot; ${row.review ? 'Passed' : 'Changes requested'}</p>` : ''}
        ${typeof row.firstPass==='boolean' ? `<p>Passed on first review &middot; ${row.firstPass ? 'Yes' : 'No'}</p>` : ''}
        ${['firstCheck','testHint','taskTest','retrospective'].filter(k=>typeof row[k]==='boolean')
          .map(k=>`<p>${evidenceLabels[k]} &middot; ${row[k]?'Passed':'Failed'}</p>`).join('')}
        ${v2 ? renderRowInferred(row) : ''}
        ${v2 ? renderRowSuggestion(row) : ''}
        <div class="eval-fields">
          <label>Task<select data-field="task">${optionList(roles,origTask,'Unclassified')}</select></label>
          <label>Difficulty<select data-field="complexity">${optionList(levels,origComp,'Unknown')}</select></label>
          <label>Reason<select data-field="reason">${optionList(v2 ? reasons : legacyReasons,row.reason,'Optional')}</select></label>
        </div>
        ${v2 ? '<div class="eval-actions"><button type="button" data-label-act="save">Save labels</button></div><p>Interruptions, outages, changed scope and quota issues are excluded from scoring. Undo rating clears the rating while keeping saved labels.</p>' : ''}
        <div class="eval-actions">${Object.entries(ratings).map(([k,title]) =>
          `<button type="button" data-feedback="${k}" aria-pressed="${k===value}">${title}</button>`).join('')}
          ${value ? '<button type="button" data-feedback="undo">Undo rating</button>' : ''}
        </div></details>`;
    }
    function legacySummary(row) {
      const rate = key => pct(Number.isFinite(row.signals?.[key]?.score) ? row.signals[key].score/100 : null);
      const metric = (name,value) => `<div><small>${name}</small>${esc(value)}</div>`;
      const score = Number.isFinite(row.score) ? Math.round(row.score)+'/100' : 'Unscored';
      const trend = Number.isFinite(row.trend) ? (row.trend>0?'+':'')+Math.round(row.trend)+' pts' : '—';
      return `<details data-model-card="${esc(row.model)}"><summary><span class="eval-score">${score}</span>${esc(modelLabel(row.model))} · ${esc(formatGuideEffort(row.effort))}
        <small>${esc(projectText(row.project))} · ${label(row.task)} · ${esc(row.complexity)} complexity</small>
        <small>${esc(row.roots)} independent · ${esc(row.verified)} verified of ${esc(row.total)} · ${pct(row.personalWeight)} personal weight</small></summary>
        <div class="eval-metrics">
          ${metric('Accepted',compact(row.accepted))}${metric('First pass',rate('firstPass'))}${metric('Defects',row.signals?.regression?.n ? row.defects : '—')}
          ${metric('Tokens',compact(row.tokens || null))}${metric('Active time',row.ms ? Math.round(row.ms/1000).toLocaleString()+' s' : '—')}${metric('Recent trend',trend)}
        </div>
        ${row.missing?.length ? `<p>Missing evidence · ${esc(row.missing.map(k=>evidenceNames[k]||k).join(', '))}</p>` : ''}</details>`;
    }
    function describeCanonicalConfidence(m) {
      if (!m.verified) return 'No verified outcomes';
      const details = Array.isArray(m.details) ? m.details : [];
      const matched = details.filter(d => d.task !== 'unknown' && d.complexity !== 'unknown' && d.project !== 'unknown');
      const count = Math.max(0, ...matched.map(d => d.roots || 0));
      if (!matched.length) {
        return 'Task or difficulty is unclassified on verified sessions. Personal ranking needs 15 independent assignments per model in the same project, task and difficulty.';
      }
      return count < 15
        ? `Limited evidence (${count}/15 matched independent). Personal ranking needs 15 independent assignments per model in the same project, task and difficulty.`
        : `Check matched results (${count} max matched independent). Requires shared quality measure, 5-pt margin and no recent regression.`;
    }
    function describeCanonicalTrend(details) {
      const trends = details.filter(d => Number.isFinite(d.trend));
      if (!trends.length) return 'No comparable prior period';
      if (trends.length > 1) return 'See changes by task and effort below';
      const d = trends[0], v = Math.round(d.trend);
      return `${v > 0 ? '+' : ''}${v} pts (${roles[d.task] || 'Unclassified'})`;
    }
    function renderStratumDetail(d) {
      const taskValid = Object.hasOwn(roles, d.task);
      const diffValid = Object.hasOwn(levels, d.complexity);
      const taskName = taskValid ? roles[d.task] : 'Unclassified task';
      const diffName = diffValid ? `${levels[d.complexity]} difficulty` : 'Unknown difficulty';
      const provName = guideProviderName(d.provider) || d.provider || '';
      const effName = d.effort ? formatGuideEffort(d.effort) : '';
      const head = [projectText(d.project), taskName, diffName, effName, provName].filter(Boolean).join(' · ');
      const trendTxt = Number.isFinite(d.trend) ? `${d.trend > 0 ? '+' : ''}${Math.round(d.trend)} pts trend` : 'Trend —';
      const verified = Number.isSafeInteger(d.verified) ? d.verified : 0;
      const total = Number.isSafeInteger(d.total) ? d.total : 0;
      const roots = Number.isSafeInteger(d.roots) ? d.roots : 0;
      const observed = [];
      if (d.acceptedN > 0) observed.push(`${d.accepted}/${d.acceptedN} accepted`);
      if (d.signals?.firstPass?.n) observed.push(`${d.firstPass}/${d.signals.firstPass.n} passed first review`);
      if (d.signals?.regression?.n) observed.push(`${d.defects} regressions in ${d.signals.regression.n} checks`);
      if (!taskValid || !diffValid) observed.push('Missing context for personal ranking');
      else if (d.project === 'unknown') observed.push('Unknown project excluded from matched ranking');
      else if (roots < 15) observed.push(`${roots}/15 independent needed for personal weight`);
      const insight = observed.join(' · ');
      const missingTxt = Array.isArray(d.missing) && d.missing.length
        ? `Missing: ${d.missing.map(k => evidenceNames[k] || k).join(', ')}`
        : '';
      return `<div class="eval-stratum">
        <div><strong>${esc(head)}</strong></div>
        <div>${esc(`${verified}/${total} verified · ${roots} independent · ${trendTxt}`)}</div>
        ${insight ? `<div>${esc(insight)}</div>` : ''}
        ${missingTxt ? `<div><small>${esc(missingTxt)}</small></div>` : ''}
      </div>`;
    }
    function renderCanonicalModelCard(m, windowDays) {
      const group = ['current', 'try', 'history', 'unknown'].includes(m.group) ? m.group : 'unknown';
      const title = modelLabel(m.model);
      const provList = (Array.isArray(m.providers) ? m.providers : []).map(p => guideProviderName(p) || p).filter(Boolean);
      const effList = (Array.isArray(m.efforts) ? m.efforts : []).map(formatGuideEffort).filter(Boolean);
      const reason = m.reason || m.routes?.find(r => r.available === false)?.reason;
      const reasonSuffix = reason ? ` · ${enumReasonProse(reason, 'Unavailable')}` : '';
      let pillClass = '';
      let pillText = '';
      if (group === 'history') {
        pillText = m.offered ? 'Inactive' : 'Historical model';
      } else if (group === 'unknown' || m.available === null || m.available === undefined) {
        pillClass = ' is-warn';
        pillText = group === 'current' && m.offered === true ? 'In picker · Access unverified' : 'Status unknown · Picker stale';
      } else if (m.available === false) {
        pillClass = ' is-warn';
        pillText = `Temporarily unavailable${reasonSuffix}`;
      } else if (group === 'try') {
        pillClass = ' is-try';
        pillText = 'Available to try';
      } else {
        pillClass = ' is-ok';
        pillText = 'Available now';
      }
      const total = Number.isSafeInteger(m.total) ? m.total : 0;
      const verified = Number.isSafeInteger(m.verified) ? m.verified : 0;
      const roots = Number.isSafeInteger(m.roots) ? m.roots : 0;
      const firstPassStr = formatSampleRate(m.firstPass, m.firstPassN);
      const medianStr = formatSampleDuration(m.medianMs, m.msN);
      const lastUsedStr = Number.isFinite(m.lastAt) && m.lastAt > 0 ? `Last used ${guideDate(m.lastAt / 1000)}` : 'Unused in window';
      const searchTokens = [m.model, title, ...provList, ...effList].join(' ').toLowerCase();
      const historyAttr = group === 'history' ? ` data-history-card="1" data-model-search="${esc(searchTokens)}"` : '';
      if (group === 'try' && total === 0) {
        const routeLine = [provList.join(', '), effList.length && `Efforts: ${effList.join(', ')}`].filter(Boolean).join(' · ');
        return `<details data-model-card="${esc(m.model)}" data-model-group="try"><summary>
          <div class="eval-card-head"><span class="eval-card-title">${esc(title)}</span><span class="eval-pill${pillClass}">${esc(pillText)}</span></div>
          <small>0 sessions in last ${esc(windowDays)} days${routeLine ? ' · ' + esc(routeLine) : ''}</small></summary>
          <p>No verified sample for these filters. A personal comparison requires at least 15 independent assignments per model with a shared quality measure.</p>
        </details>`;
      }
      const confText = describeCanonicalConfidence(m);
      const details = Array.isArray(m.details) ? m.details : [];
      const trendText = describeCanonicalTrend(details);
      const metric = (name, value) => `<div><small>${esc(name)}</small>${esc(value)}</div>`;
      const acceptedStr = Number.isFinite(m.accepted) && m.acceptedN > 0 ? `${Math.round(m.accepted)}/${m.acceptedN}` : '—';
      const method = value => typeof value === 'string' ? value.replace(/-v[0-9]+$/, '').replaceAll('-', ' ') : '';
      const activity = m.activity || {};
      const observation = [
        activity.msN > 0 && 'Median duration ' + formatSampleDuration(activity.medianMs,activity.msN) + ' · ' + method(activity.msMethod),
        activity.tokensN > 0 && compact(activity.tokens) + ' tokens (' + activity.tokensN + ') · ' + method(activity.tokenMethod)
      ].filter(Boolean).join('. ');
      const measurement = [
        m.msN > 0 && method(m.msMethod), m.tokensN > 0 && method(m.tokenMethod)
      ].filter(Boolean).join(' · ');
      const incomplete = (m.acceptedN > 0 && m.accepted < m.acceptedN) || (m.firstPassN > 0 && m.firstPass < m.firstPassN);
      const corrStr = formatSampleCount(m.corrections, m.correctionsN);
      const regStr = formatSampleCount(m.defects, m.defectsN);
      const tokStr = Number.isFinite(m.tokens) && m.tokens > 0 && Number.isSafeInteger(m.tokensN) && m.tokensN > 0
        ? `${compact(m.tokens)} (${m.tokensN})` : '—';
      const subStr = Number.isFinite(m.subscription) && m.subscription > 0 && Number.isSafeInteger(m.subscriptionN) && m.subscriptionN > 0 && m.subscriptionUnit
        ? `${formatMeteredUse(m.subscription, m.subscriptionUnit)} (${m.subscriptionN})` : '—';
      const extraMetrics = [
        Number.isSafeInteger(m.firstMsN) && m.firstMsN > 0 && Number.isFinite(m.firstMs) && m.firstMs > 0
          ? metric('First response (all sessions)', formatSampleDuration(m.firstMs, m.firstMsN)) : '',
        Number.isSafeInteger(m.activeMsN) && m.activeMsN > 0 && Number.isFinite(m.activeMs) && m.activeMs > 0
          ? metric('Active work (all sessions)', formatSampleDuration(m.activeMs, m.activeMsN)) : '',
        Number.isSafeInteger(m.repairsN) && m.repairsN > 0 && Number.isFinite(m.repairs)
          ? metric('Repairs', formatSampleCount(m.repairs, m.repairsN)) : '',
        Number.isSafeInteger(m.retriesN) && m.retriesN > 0 && Number.isFinite(m.retries)
          ? metric('Retries', formatSampleCount(m.retries, m.retriesN)) : ''
      ].filter(Boolean).join('');
      const routeMeta = [provList.join(', '), effList.length && `Efforts: ${effList.join(', ')}`].filter(Boolean).join(' · ');
      return `<details data-model-card="${esc(m.model)}" data-model-group="${esc(group)}"${historyAttr}><summary>
        <div class="eval-card-head"><span class="eval-card-title">${esc(title)}</span><span class="eval-pill${pillClass}">${esc(pillText)}</span></div>
        <small>${esc(lastUsedStr)} · ${esc(total)} ${total === 1 ? 'session' : 'sessions'} · ${esc(verified)} verified${m.acceptedN ? ' · Accepted ' + esc(acceptedStr) : ''}${m.firstPassN ? ' · First pass ' + esc(firstPassStr) : ''}${m.msN ? ' · Accepted median ' + esc(medianStr) : ''}</small>
        </summary>
        ${routeMeta ? `<p><small>${esc(routeMeta)} · ${esc(confText)}</small></p>` : `<p><small>${esc(confText)}</small></p>`}
        ${m.defects > 0 && m.defectsN > 0 ? '<div class="eval-safeguard" role="note">Regressions were recorded. Check the affected assignments before comparing completion times.</div>' :
          incomplete ? '<div class="eval-safeguard" role="note">Some assignments needed changes or were unsuccessful. Review the outcomes before comparing times.</div>' : ''}
        ${group === 'history' ? `<p><small>Scores remain attached to ${esc(title)} and never transfer to newer models.</small></p>` : ''}
        ${group === 'unknown' ? `<p><small>Refresh the provider list to check availability.</small></p>` : ''}
        <div class="eval-metrics eval-metrics-v2">
          ${metric('Verified', `${verified}/${total} (${roots} independent)`)}
          ${metric('Accepted', acceptedStr)}
          ${metric('First pass', firstPassStr)}
          ${metric('Accepted median', medianStr)}
          ${metric('Corrections', corrStr)}
          ${metric('Regressions', regStr)}
          ${metric('Accepted tokens', tokStr)}
          ${metric('Subscription', subStr)}
          ${extraMetrics}
        </div>
        ${measurement ? `<p><small>Accepted work · ${esc(measurement)}</small></p>` : ''}
        ${observation ? `<p><small>All activity includes any unsuccessful or unverified sessions. ${esc(observation)}.</small></p>` : ''}
        <p><small>Prior-period trend · ${esc(trendText)}</small></p>
        ${m.detailsTotal > details.length ? `<p>Showing ${details.length} of ${esc(m.detailsTotal)} groups. Narrow the filters to see more.</p>` : ''}
        ${details.length ? `<div class="eval-strata">${details.map(renderStratumDetail).join('')}</div>` : '<p><small>No matching assignments yet.</small></p>'}
        ${total > 0 ? `<div class="eval-actions"><button type="button" data-control="inspect-model" data-model="${esc(m.model)}">Inspect supporting sessions (${esc(total)})</button></div>` : ''}
      </details>`;
    }
    function applyHistorySearchFilter() {
      const box = report.querySelector?.('#eval-history-group');
      if (!box) return;
      const q = String(historyQuery || '').trim().toLowerCase();
      let visible = 0;
      for (const card of box.querySelectorAll?.('[data-history-card]') || []) {
        const hay = String(card.dataset.modelSearch || '').toLowerCase();
        const show = !q || hay.includes(q);
        card.hidden = !show;
        if (show) visible++;
      }
      const emptyEl = box.querySelector?.('#eval-history-empty');
      if (emptyEl) emptyEl.hidden = visible > 0;
    }
    function populateV2Selects(data, perf) {
      const selectedProject = project.value;
      const summaries = Array.isArray(data.summaries) ? data.summaries : [];
      const rows = Array.isArray(data.rows) ? data.rows : [];
      const labelKeys = perf?.projectLabels && typeof perf.projectLabels === 'object' ? Object.keys(perf.projectLabels) : [];
      const projects = [...new Set([
        ...(data.projects || []),
        ...(data.settings?.excludedProjects || []),
        ...labelKeys,
        ...summaries.map(s => s.project),
        ...rows.map(r => r.project),
        selectedProject
      ].filter(Boolean))].sort((a, b) => projectText(a).localeCompare(projectText(b)));
      project.replaceChildren(new Option('All projects', ''), ...projects.map(p => new Option(projectText(p), p)));
      project.value = selectedProject;
      if (complexitySel && !complexitySel.options.length) {
        complexitySel.replaceChildren(
          new Option('All difficulties', ''),
          ...Object.entries(levels).map(([k, name]) => new Option(name, k)),
          new Option('Unknown', 'unknown')
        );
      }
      if (providerSel) {
        const curProv = providerSel.value;
        const provOpts = [...new Set([
          ...(Array.isArray(perf?.options?.providers) ? perf.options.providers : ['antigravity', 'claude', 'codex']),
          curProv
        ].filter(Boolean))];
        providerSel.replaceChildren(
          new Option('All providers', ''),
          ...provOpts.map(p => new Option(guideProviderName(p) || p, p))
        );
        providerSel.value = curProv;
      }
      if (effortSel) {
        const curEff = effortSel.value;
        const effOpts = [...new Set([
          ...(Array.isArray(perf?.options?.efforts) ? perf.options.efforts : ['low', 'medium', 'high', 'xhigh', 'fixed']),
          curEff
        ].filter(Boolean))];
        effortSel.replaceChildren(
          new Option('All efforts', ''),
          ...effOpts.map(e => new Option(e === 'unknown' ? 'Unknown' : formatGuideEffort(e), e))
        );
        effortSel.value = curEff;
      }
      if (modelSel) {
        const curMod = modelSel.value;
        const modOpts = [...new Set([
          ...(Array.isArray(perf?.options?.models) ? perf.options.models : []),
          ...(Array.isArray(perf?.models) ? perf.models.map(m => m?.model) : []),
          curMod
        ].filter(Boolean))];
        modelSel.replaceChildren(
          new Option('All models', ''),
          ...modOpts.map(m => new Option(modelLabel(m), m))
        );
        modelSel.value = curMod;
      }
    }
    function render(data) {
      const {settings, coverage = {}, summaries = [], rows = [], receipt} = data;
      const perf = data.performance && typeof data.performance === 'object' && data.performance.version === 2
        ? data.performance : null;
      if (daysBar) daysBar.hidden = !perf;
      for (const select of [complexitySel, providerSel, effortSel, modelSel]) {
        const label = select?.closest('label');
        if (label) label.hidden = !perf;
        if (!perf && select) select.value = '';
      }
      lastProjectLabels = perf?.projectLabels && typeof perf.projectLabels === 'object' ? perf.projectLabels : {};
      if (perf && [7, 30, 90].includes(perf.days)) days = perf.days;
      syncDaysButtons();
      populateV2Selects(data, perf);

      const covTotals = Object.values(coverage).reduce((acc,c) => ({
        imported:acc.imported + (Number.isSafeInteger(c?.imported) ? c.imported : 0),
        verified:acc.verified + (Number.isSafeInteger(c?.verified) ? c.verified : 0)
      }), {imported:0, verified:0});
      const selected = project.value;
      const excluded = settings.excludedProjects.includes(selected);
      const toggle = (id,name,state) => `<button type="button" data-control="${id}" aria-pressed="${state}">${name} ${state?'on':'off'}</button>`;
      const pilot = settings.pilot;
      const eligible = selected && !excluded && task.value && task.value !== 'unknown';
      const current = rows.find(r=>r.current);
      const recent = rows.filter(r=>!r.current);
      const projectsLabel = selected ? esc(projectText(selected)) : 'Select a project to exclude it or erase its history.';
      const activeModelFilter = modelSel ? modelSel.value : '';

      let modelsSectionHtml = '';
      if (perf && Array.isArray(perf.models)) {
        const deduped = [];
        const seenModels = new Set();
        for (const item of perf.models) {
          if (!item || typeof item !== 'object' || typeof item.model !== 'string' || !item.model.trim() || /argon/i.test(item.model)) continue;
          if (seenModels.has(item.model)) continue;
          seenModels.add(item.model);
          deduped.push(item);
        }
        const inUse = deduped.filter(m => m.group === 'current');
        const statusUnknown = deduped.filter(m => m.group === 'unknown');
        const toTry = deduped.filter(m => m.group === 'try');
        const historyModels = deduped.filter(m => m.group === 'history');
        const totTotal = Number.isSafeInteger(perf.totals?.total) ? perf.totals.total : covTotals.imported;
        const totVerified = Number.isSafeInteger(perf.totals?.verified) ? perf.totals.verified : covTotals.verified;
        const extraTotals = [
          Number.isSafeInteger(perf.totals?.roots) && `${perf.totals.roots} independent`,
          Number.isSafeInteger(perf.totals?.unknownTask) && `${perf.totals.unknownTask} unknown task`,
          Number.isSafeInteger(perf.totals?.unknownComplexity) && `${perf.totals.unknownComplexity} unknown difficulty`,
          Number.isSafeInteger(perf.totals?.excluded) && `${perf.totals.excluded} excluded`
        ].filter(Boolean).join(' · ');
        const routingNote = !settings.collection
          ? 'Collection is off — new sessions are not recorded.'
          : !settings.ranking
            ? 'Personal ranking is off. Your history does not affect recommendations.'
            : excluded
              ? 'Selected project is excluded from personal ranking.'
              : 'Only verified outcomes with confirmed labels can affect recommendations.';
        const openHistory = Boolean(historyQuery.trim()) || (activeModelFilter && historyModels.some(m => m.model === activeModelFilter));
        modelsSectionHtml = `
          <h3 id="eval-models-heading">Models in use <small>Last ${esc(days)} days</small></h3>
          <p><b>Selected period</b> &middot; ${esc(totTotal)} ${totTotal === 1 ? 'session' : 'sessions'} &middot; ${esc(totVerified)} with verified quality evidence${extraTotals ? ' &middot; ' + esc(extraTotals) : ''}. Usage alone earns no score. ${esc(routingNote)}</p>
          <div data-eval-group="current">
            ${inUse.length ? inUse.map(m => renderCanonicalModelCard(m, days)).join('') : '<p>No active picker models used in this filter window.</p>'}
          </div>
          ${statusUnknown.length ? `<h3 id="eval-unknown-heading">Status unknown <small>Stale provider picker (${esc(statusUnknown.length)})</small></h3>
            <div data-eval-group="unknown">${statusUnknown.map(m => renderCanonicalModelCard(m, days)).join('')}</div>` : ''}
          <h3 id="eval-try-heading">Available to try <small>${esc(toTry.length)} eligible</small></h3>
          <div data-eval-group="try">
            ${toTry.length ? toTry.map(m => renderCanonicalModelCard(m, days)).join('') : '<p>All eligible current models have activity in this view.</p>'}
          </div>
          <details class="eval-history-box" id="eval-history-group"${openHistory ? ' open' : ''}>
            <summary>History &middot; Retired &amp; inactive models (${esc(historyModels.length)})</summary>
            <label class="eval-history-search-wrap">Search retired models
              <input type="search" id="eval-history-search" value="${esc(historyQuery)}" placeholder="Filter retired or inactive models…" aria-label="Search retired and inactive models">
            </label>
            <div id="eval-history-list" data-eval-group="history">
              ${historyModels.length ? historyModels.map(m => renderCanonicalModelCard(m, days)).join('') : '<p>No retired or inactive models in this window.</p>'}
            </div>
            <p id="eval-history-empty" hidden>No retired models match this search.</p>
          </details>`;
      } else {
        modelsSectionHtml = `
          <h3 id="eval-models-heading">Model results <small>Last 90 days</small></h3>
          <p><b>All projects on this host</b> &middot; ${covTotals.imported} imported sessions &middot; ${covTotals.verified} with verified quality evidence. See History coverage for exclusions.</p>
          <p>Scores estimate performance from verified work. Usage alone earns no score. The weight shown here is based on the verified sample for each model. Comparisons use evidence shared by the models.</p>
          ${summaries.length ? summaries.slice(0,limit).map(legacySummary).join('') : '<p>No comparable results for these filters.</p>'}
          ${summaries.length>limit ? '<button type="button" data-control="more">Show more models</button>':''}`;
      }

      const trendsHtml = perf ? renderPerformanceTrendsHtml(sanitizePerformanceTrends(perf.trends)) : '';
      const unlabeledVisibleCount = perf
        ? rows.filter(r => !r.excluded && (!trustedRowTask(r) || !trustedRowComplexity(r))).length
        : 0;
      const sessionHelpExtra = unlabeledVisibleCount > 0
        ? ` ${unlabeledVisibleCount} ${unlabeledVisibleCount === 1 ? 'session on this page needs' : 'sessions on this page need'} task or difficulty labels.`
        : '';

      setPickerHtml(report,`<details class="eval-options" id="eval-privacy">
        <summary>Privacy and routing<small>Collection ${settings.collection?'on':'off'} · Personal ranking ${settings.ranking?'on':'off'}${excluded?' · Project excluded':''}</small></summary>
        <div class="eval-actions">${toggle('collection','Collection',settings.collection)}${toggle('ranking','Personal ranking',settings.ranking)}</div>
        <p>Only for low-risk work. ${pilot?`Pilot · ${esc(projectText(pilot.project))} · ${label(pilot.task)}`:'No pilot selected.'} Select a project and task to run a pilot when the evidence qualifies.</p>
        <div class="eval-actions">
          ${eligible && !(pilot?.project === selected && pilot.task === task.value) ? '<button data-control="pilot" type="button">Use selected group</button>':''}
          ${pilot ? '<button data-control="clear" type="button">Clear pilot</button>':''}</div>
        <p>${projectsLabel}</p>
        ${selected ? `<div class="eval-actions"><button type="button" data-control="exclude" aria-pressed="${excluded}">${excluded?'Include':'Exclude'} project</button>
          <button type="button" data-control="erase">Erase project history</button></div>` : ''}</details>
        ${trendsHtml}
        ${receipt ? `<p>Latest decision · ${esc(projectText(receipt.project))} · ${label(receipt.task)}<br>
          ${receipt.winner ? esc(modelLabel(receipt.winner)) : 'Existing guide'} · ${esc(String(receipt.reason).replaceAll('_',' '))}
          ${receipt.baseline && receipt.baseline!==receipt.winner ? ` · Baseline ${esc(modelLabel(receipt.baseline))}`:''}
          ${Number.isFinite(receipt.gap)?` · ${receipt.gap.toFixed(1)} pt gap`:''}
          ${Number.isFinite(receipt.personalWeight)?` · ${pct(receipt.personalWeight)} personal`:''}</p>`:''}
        ${current?assignment(current, perf):''}
        ${settings.ranking && data.previews?.length ? `<h3>Early recommendations</h3>
          <p>For comparison only. This preview does not change automatic selection. The smaller sample sets the weight for both models.</p>
          ${data.previews.map(earlyComparison).join('')}` : ''}
        ${modelsSectionHtml}
        <h3 id="eval-sessions">Session feedback <small>Page ${index+1}${activeModelFilter ? ' · ' + esc(modelLabel(activeModelFilter)) : ''}</small></h3>
        ${activeModelFilter ? `<div class="eval-actions"><button type="button" data-control="clear-model">Show all models</button></div>` : ''}
        <p>Open a session to ${perf ? 'confirm or correct labels, ' : ''}rate the result or see why an entry was excluded.${esc(sessionHelpExtra)}</p>
        ${recent.map(row => assignment(row, perf)).join('') || '<p>No other sessions in this view.</p>'}
        <div class="eval-actions">
          ${index?'<button type="button" data-control="prev">Previous sessions</button>':''}
          ${data.more?'<button type="button" data-control="next">Next sessions</button>':''}</div>
        <details><summary>History coverage · All projects</summary>
        ${Object.values(coverage).some(c=>c?.delivered>0) ? '<p>Deployed sessions can also have quality evidence or test signals. Deployment alone earns no quality score.</p>' : ''}
        ${Object.entries(coverage).map(coverageLine).join('')}</details>`);
      applyHistorySearchFilter();
    }
    function buildReadQuery(bound) {
      const q = {
        op: 'read',
        reportVersion: 2,
        days,
        page: index,
        sessionId: bound.sessionId
      };
      if (project.value) q.project = project.value;
      if (task.value) q.task = task.value;
      if (complexitySel?.value) q.complexity = complexitySel.value;
      if (providerSel?.value) q.provider = providerSel.value;
      if (effortSel?.value) q.effort = effortSel.value;
      if (modelSel?.value) q.model = modelSel.value;
      return q;
    }
    function reset() {
      version++;
      index = 0;
      limit = 5;
      days = 30;
      historyQuery = '';
      lastProjectLabels = {};
      openRowIds.clear();
      host = null;
      content.hidden = true;
      content.inert = false;
      status.textContent = '';
      setPickerHtml(report,'');
      project.replaceChildren();
      task.value = '';
      if (complexitySel) complexitySel.value = '';
      if (providerSel) providerSel.replaceChildren(new Option('All providers', ''));
      if (effortSel) effortSel.replaceChildren(new Option('All efforts', ''));
      if (modelSel) modelSel.replaceChildren(new Option('All models', ''));
      syncDaysButtons();
      page.hidden = true;
      publicPage.hidden = false;
      benchmarks.setAttribute('aria-pressed','true');
      performance.setAttribute('aria-pressed','false');
    }
    async function update(change, focus) {
      const seq = ++version, bound = host;
      content.inert = true;
      status.textContent = change ? 'Saving…' : 'Reading private history…';
      try {
        if (change) await request(bound, change);
        if (seq !== version) return;
        let data = await request(bound, buildReadQuery(bound));
        if (seq !== version) return;
        if (focus?.modelCard && task.value && data.performance?.version === 2 &&
            !data.performance.models.some(m => m.model === focus.modelCard && (m.total || m.group === 'try'))) {
          // If this task has no sessions, open the model's full history.
          task.value = '';
          const query = { ...buildReadQuery(bound), model: focus.modelCard, days: 90 };
          days = 90;
          syncDaysButtons();
          data = await request(bound, query);
          if (seq !== version) return;
          if (modelSel) {
            modelSel.add(new Option(modelLabel(focus.modelCard),focus.modelCard));
            modelSel.value = focus.modelCard;
          }
        }
        render(data);
        status.textContent = [change && 'Saved',bound.name,'Private to this host'].filter(Boolean).join(' · ');
        content.hidden = false;
        content.inert = false;
        if (focus === 'privacy') {
          const privacy = S.$('eval-privacy');
          if (privacy) {
            privacy.open = true;
            privacy.querySelector('summary')?.focus();
          }
        } else if (focus === 'sessions') {
          const heading = report.querySelector('#eval-sessions');
          if (heading) {
            heading.tabIndex = -1;
            heading.focus();
          }
        } else if (focus && typeof focus === 'object' && focus.modelCard) {
          const cards = [...(report.querySelectorAll?.('[data-model-card]') || [])];
          const card = cards.find(el => el.dataset?.modelCard === focus.modelCard);
          if (card) {
            const histBox = card.closest?.('#eval-history-group');
            if (histBox) histBox.open = true;
            card.open = true;
            card.querySelector('summary')?.focus();
          } else {
            const heading = report.querySelector('#eval-models-heading');
            if (heading) {
              heading.tabIndex = -1;
              heading.focus();
            }
          }
        } else if (focus && typeof focus.focus === 'function') {
          focus.focus();
        }
      } catch {
        if (seq !== version) return;
        content.hidden = true;
        status.textContent = (change ? 'Unable to confirm the update. ' : '') +
          'Connect to the selected host with an updated Hub, then reload.';
      }
    }
    function open(opts = null) {
      reset();
      host = target();
      page.hidden = false;
      publicPage.hidden = true;
      benchmarks.setAttribute('aria-pressed','false');
      performance.setAttribute('aria-pressed','true');
      page.scrollTop = 0;
      if (opts && typeof opts === 'object') {
        if (opts.task && Object.hasOwn(roles, opts.task)) task.value = opts.task;
        return update(null, opts.model ? { modelCard: opts.model } : null);
      }
      update();
    }
    function reload() {
      host = target();
      index = 0;
      update();
    }
    openPerformanceView = open;
    task.replaceChildren(new Option('All tasks',''),...Object.entries(roles).map(([key,name])=>new Option(name,key)),new Option('Unclassified','unknown'));
    if (complexitySel) {
      complexitySel.replaceChildren(
        new Option('All difficulties', ''),
        ...Object.entries(levels).map(([k, name]) => new Option(name, k)),
        new Option('Unknown', 'unknown')
      );
    }
    const onFilterChange = e => {
      index = 0;
      limit = 5;
      update(null, e.target);
    };
    project.onchange = task.onchange = onFilterChange;
    if (complexitySel) complexitySel.onchange = onFilterChange;
    if (providerSel) providerSel.onchange = onFilterChange;
    if (effortSel) effortSel.onchange = onFilterChange;
    if (modelSel) modelSel.onchange = onFilterChange;
    if (daysBar) {
      daysBar.addEventListener('click', e => {
        const btn = e.target.closest?.('[data-eval-days]');
        if (!btn || content.inert) return;
        const nextDays = Number(btn.dataset.evalDays);
        if (![7, 30, 90].includes(nextDays) || nextDays === days) return;
        days = nextDays;
        index = 0;
        syncDaysButtons();
        update(null, btn);
      });
    }
    report.addEventListener('input', e => {
      if (e.target?.id === 'eval-history-search') {
        historyQuery = e.target.value || '';
        applyHistorySearchFilter();
      }
    });
    report.addEventListener('toggle', e => {
      const row = e.target;
      if (row?.dataset?.row) {
        if (row.open) openRowIds.add(row.dataset.row);
        else openRowIds.delete(row.dataset.row);
      }
    }, true);
    report.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || content.inert) return;
      const {feedback, control, labelAct} = button.dataset;
      const selected = project.value;
      const pressed = button.getAttribute('aria-pressed') === 'true';
      if (labelAct) {
        const row = button.closest('[data-row]');
        if (!row) return;
        openRowIds.add(row.dataset.row);
        if (labelAct === 'confirm-suggestion') {
          const change = { op: 'label', id: row.dataset.row };
          if (button.dataset.sugTask) change.task = button.dataset.sugTask;
          if (button.dataset.sugComplexity) change.complexity = button.dataset.sugComplexity;
          return update(change, 'sessions');
        }
        if (labelAct === 'confirm-inferred') {
          const change = { op: 'label', id: row.dataset.row };
          const taskVal = row.querySelector('[data-field="task"]')?.value || '';
          const compVal = row.querySelector('[data-field="complexity"]')?.value || '';
          if (taskVal && taskVal !== (row.dataset.origTask || '')) change.task = taskVal;
          else if (button.dataset.infTask) change.task = button.dataset.infTask;
          if (compVal && compVal !== (row.dataset.origComplexity || '')) change.complexity = compVal;
          else if (button.dataset.infComplexity) change.complexity = button.dataset.infComplexity;
          return update(change, 'sessions');
        }
        if (labelAct === 'save') {
          const taskVal = row.querySelector('[data-field="task"]')?.value || '';
          const compVal = row.querySelector('[data-field="complexity"]')?.value || '';
          const origTask = row.dataset.origTask || '';
          const origComp = row.dataset.origComplexity || '';
          const infTask = row.dataset.inferredTask || '';
          const infComp = row.dataset.inferredComplexity || '';
          const change = { op: 'label', id: row.dataset.row };
          if (taskVal) change.task = taskVal;
          else if (origTask || !infTask || (!compVal && !origComp)) change.task = 'unknown';
          if (compVal) change.complexity = compVal;
          else if (origComp || !infComp || (!taskVal && !origTask)) change.complexity = 'unknown';
          return update(change, 'sessions');
        }
      }
      if (feedback) {
        const row = button.closest('[data-row]');
        if (!row) return;
        openRowIds.add(row.dataset.row);
        const change = {op:'feedback',id:row.dataset.row,feedback};
        if (feedback !== 'undo') {
          const isV2View = Boolean(daysBar && !daysBar.hidden);
          for (const field of row.querySelectorAll('[data-field]')) {
            const fname = field.dataset.field;
            if (fname === 'task' || fname === 'complexity') {
              const orig = (fname === 'task' ? row.dataset.origTask : row.dataset.origComplexity) || '';
              if (isV2View) {
                if (field.value !== orig) {
                  change[fname] = field.value || 'unknown';
                  // Older clients echoed inferred values. A new selection from an empty field is explicit.
                  if (field.value && fname === 'task' && field.value === row.dataset.inferredTask) change.confirmTask = true;
                  if (field.value && fname === 'complexity' && field.value === row.dataset.inferredComplexity) change.confirmComplexity = true;
                }
              } else if (field.value) {
                change[fname] = field.value;
              }
            } else if (field.value) {
              change[fname] = field.value;
            }
          }
        }
        return update(change,'sessions');
      }
      if (control === 'inspect-model') {
        const mKey = button.dataset.model || '';
        if (modelSel && mKey) {
          if (![...modelSel.options].some(o => o.value === mKey)) {
            modelSel.add(new Option(modelLabel(mKey), mKey));
          }
          modelSel.value = mKey;
        }
        index = 0;
        return update(null, 'sessions');
      }
      if (control === 'clear-model') {
        if (modelSel) modelSel.value = '';
        index = 0;
        return update(null, 'sessions');
      }
      if (control === 'next' || control === 'prev') {
        index = Math.max(0,index+(control==='next'?1:-1));
        return update(null,'sessions');
      }
      if (control === 'more') {
        limit += 10;
        return update();
      }
      if (control === 'collection' || control === 'ranking') {
        return update({op:'settings',[control]:!pressed},'privacy');
      }
      if (control === 'clear') return update({op:'settings',pilot:null},'privacy');
      if (!selected) return;
      if (control === 'pilot' && task.value && confirm(`Use personalized routing for low-risk ${roles[task.value]} work in ${projectText(selected)} when eligible? This replaces the previous pilot.`)) {
        return update({op:'settings',pilot:{project:selected,task:task.value}},'privacy');
      }
      if (control === 'exclude') return update({op:'exclude',project:selected,excluded:!pressed},'privacy');
      if (control === 'erase' && confirm(`Permanently erase the evaluation history for every task in ${projectText(selected)} on ${host.name}? This cannot be undone.`)) {
        index = 0;
        return update({op:'erase',project:selected},'privacy');
      }
    });
    performance.onclick = () => open();
    benchmarks.onclick = reset;
    guide.addEventListener('close',reset);
    S.$('guide-refresh').onclick = () => page.hidden ? readGuide(S, guideWorkloadSel?.value || 'none') : reload();
  }
  if (guide) {
    document.querySelectorAll('[data-model-guide]').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const initWl = activeExplicitWorkloadForDraft() || 'none';
      if (guideWorkloadSel) guideWorkloadSel.value = initWl;
      guide.showModal();
      readGuide(S, initWl);
    }));
    guide.addEventListener('keydown', e => e.stopPropagation());
    guide.addEventListener('click', e => {
      e.stopPropagation();
      const evBtn = e.target?.closest?.('[data-guide-evidence]');
      if (evBtn && typeof openPerformanceView === 'function') {
        openPerformanceView({
          task: evBtn.dataset.guideTask || '',
          model: evBtn.dataset.guideEvidence || ''
        });
      }
    });
    guide.addEventListener('close', () => {
      guideVersion++;
      guideData = null;
      guideMeta = { host: '', hostId: '', live: false, limited: true, workload: 'none', transport: null, health: null };
      if (guideWorkloadSel) guideWorkloadSel.value = 'none';
      testGroups.clear();
      renderGuideHealthBar(null);
      S.$('guide-content').hidden = true;
      S.$('guide-log').open = false;
    });
    document.getElementById('guide-close').onclick = () => guide.close();
    initPerformance();
    if (S.isHeadlessBrowser) S.testModelGuide = readGuide;
    guideTask.onchange = () => guideSelect();
    if (guideWorkloadSel) {
      guideWorkloadSel.onchange = () => {
        const chosen = normalizeWorkloadScope(guideWorkloadSel.value, '');
        const draftText = String(S.$('composer-input')?.value || '').trim();
        pickerWorkloadChoice = chosen ? { draftText, workload: chosen } : { draftText: '', workload: '' };
        if (pickerWorkload) pickerWorkload.value = effectivePickerWorkload();
        readGuide(S, guideWorkloadSel.value);
      };
    }
    guidePeer.onchange = () => guideCompare(true);
  }
  const DRAFT_EVAL_LEVELS = Object.freeze({ low: 'Low', medium: 'Medium', high: 'High' });
  let draftEvalAssignment = { task: '', complexity: '', hadPromptText: false };
  function isEligibleUnlinkedNewDraft() {
    if (typeof S.isPinLocked === 'function' && S.isPinLocked()) return false;
    const inNewMode = typeof S.isNewSessionMode === 'function' && Boolean(S.isNewSessionMode());
    const tid = String(S.prefs?.selectedThreadId || '').trim();
    const isDraft = inNewMode || !tid || tid === '__new__' || tid === '__home__';
    if (!isDraft) return false;
    return !String(S.prefs?.newSessionParentId || '').trim();
  }
  function syncDraftEvalAssignmentUi() {
    const eligible = isEligibleUnlinkedNewDraft();
    const emptyAfterPrompt = Boolean(
      draftEvalAssignment.hadPromptText && !String(S.$('composer-input')?.value || '').trim()
    );
    if ((!eligible || emptyAfterPrompt) && (draftEvalAssignment.task || draftEvalAssignment.complexity || draftEvalAssignment.hadPromptText)) {
      draftEvalAssignment = { task: '', complexity: '', hadPromptText: false };
    }
    const wrap = S.$('picker-eval-assignment');
    if (!wrap) return;
    const onlyAccounts = Boolean(S.$('model-picker-popover')?.classList?.contains('accounts-only'));
    wrap.hidden = !eligible || onlyAccounts;
    const taskSel = S.$('draft-eval-task');
    const compSel = S.$('draft-eval-complexity');
    const clearBtn = S.$('draft-eval-clear');
    const statusEl = S.$('draft-eval-status');
    if (taskSel && taskSel.value !== draftEvalAssignment.task) taskSel.value = draftEvalAssignment.task;
    if (compSel && compSel.value !== draftEvalAssignment.complexity) compSel.value = draftEvalAssignment.complexity;
    const hasTask = Boolean(draftEvalAssignment.task && Object.hasOwn(guideTasks, draftEvalAssignment.task));
    const hasComp = Boolean(draftEvalAssignment.complexity && Object.hasOwn(DRAFT_EVAL_LEVELS, draftEvalAssignment.complexity));
    if (clearBtn) clearBtn.hidden = !hasTask && !hasComp;
    if (statusEl) {
      if (hasTask && hasComp) {
        statusEl.textContent = `This draft only · ${guideTasks[draftEvalAssignment.task][0]} · ${DRAFT_EVAL_LEVELS[draftEvalAssignment.complexity]} difficulty.`;
      } else if (hasTask || hasComp) {
        statusEl.textContent = 'Choose both task and difficulty to record a label (one field alone is skipped).';
      } else {
        statusEl.textContent = 'Choose both fields to label this draft. Leave them blank to skip.';
      }
    }
  }
  function clearEvaluationAssignment() {
    draftEvalAssignment = { task: '', complexity: '', hadPromptText: false };
    syncDraftEvalAssignmentUi();
  }
  function readEvaluationAssignment() {
    if (!isEligibleUnlinkedNewDraft()) {
      if (draftEvalAssignment.task || draftEvalAssignment.complexity || draftEvalAssignment.hadPromptText) {
        clearEvaluationAssignment();
      }
      return null;
    }
    const { task, complexity } = draftEvalAssignment;
    if (!Object.hasOwn(guideTasks, task) || !Object.hasOwn(DRAFT_EVAL_LEVELS, complexity)) {
      return null;
    }
    return { v: 1, task, complexity };
  }
  S.readEvaluationAssignment = readEvaluationAssignment;
  S.clearEvaluationAssignment = clearEvaluationAssignment;
  if (S.isHeadlessBrowser) {
    readGuide.readEvaluationAssignment = readEvaluationAssignment;
    readGuide.clearEvaluationAssignment = clearEvaluationAssignment;
  }
  (() => {
    const draftTaskSel = S.$('draft-eval-task');
    const draftCompSel = S.$('draft-eval-complexity');
    const draftClearBtn = S.$('draft-eval-clear');
    if (draftTaskSel) {
      draftTaskSel.replaceChildren(
        new Option('Unlabeled (skip)', ''),
        ...Object.entries(guideTasks).map(([k, [title]]) => new Option(title, k))
      );
      draftTaskSel.onchange = () => {
        if (!isEligibleUnlinkedNewDraft()) return clearEvaluationAssignment();
        draftEvalAssignment.task = Object.hasOwn(guideTasks, draftTaskSel.value) ? draftTaskSel.value : '';
        if (String(S.$('composer-input')?.value || '').trim()) draftEvalAssignment.hadPromptText = true;
        syncDraftEvalAssignmentUi();
      };
    }
    if (draftCompSel) {
      draftCompSel.replaceChildren(
        new Option('Unlabeled (skip)', ''),
        ...Object.entries(DRAFT_EVAL_LEVELS).map(([k, title]) => new Option(title, k))
      );
      draftCompSel.onchange = () => {
        if (!isEligibleUnlinkedNewDraft()) return clearEvaluationAssignment();
        draftEvalAssignment.complexity = Object.hasOwn(DRAFT_EVAL_LEVELS, draftCompSel.value) ? draftCompSel.value : '';
        if (String(S.$('composer-input')?.value || '').trim()) draftEvalAssignment.hadPromptText = true;
        syncDraftEvalAssignmentUi();
      };
    }
    if (draftClearBtn) {
      draftClearBtn.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        clearEvaluationAssignment();
      };
    }
    const compInp = S.$('composer-input');
    if (compInp && typeof compInp.addEventListener === 'function') {
      compInp.addEventListener('input', () => {
        if (!isEligibleUnlinkedNewDraft()) {
          if (draftEvalAssignment.task || draftEvalAssignment.complexity || draftEvalAssignment.hadPromptText) {
            clearEvaluationAssignment();
          }
          return;
        }
        const hasTxt = Boolean(String(compInp.value || '').trim());
        if (hasTxt) {
          if (draftEvalAssignment.task || draftEvalAssignment.complexity) draftEvalAssignment.hadPromptText = true;
        } else if (draftEvalAssignment.hadPromptText) {
          clearEvaluationAssignment();
        }
      });
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('click', e => {
        if (e.target?.closest?.('[data-quick-new], [data-launch-repo], [data-opus-route]')) {
          clearEvaluationAssignment();
          return;
        }
        if (draftEvalAssignment.task || draftEvalAssignment.complexity || draftEvalAssignment.hadPromptText) {
          queueMicrotask(() => {
            if (!isEligibleUnlinkedNewDraft()) clearEvaluationAssignment();
          });
        }
      }, true);
    }
    syncDraftEvalAssignmentUi();
  })();
  // What a provider name means to this app (the same rule as theo-hub compat/provider-capabilities.cjs).
  // PROVIDERS: every provider THEO knows. LIVE_PROVIDERS: the ones this app lists, opens and sends to. Codex is
  // known and not live until its phases land: a Codex command is never sent, and nothing of Codex is ever shown or run
  // as Antigravity. A name on neither list is unknown and treated the same.
  // OPEN_FEATURES: the features (theo-hub matrix rows) a provider that is not live already has, by the row's own
  // 'impl' (check #121 holds this list equal to the matrix). Codex Phase 4 opened the read-only ones: the session
  // list, a session's history, search, the session reader and THEO's own filing of a session (archive, rename,
  // groups, pin, read marks, a parent link). Codex Phase 3 opened its accounts: sign-in from the phone, the account
  // vault and usage bars. Codex Phase 5 opened the session itself: a new session, a message, the live stream, Steer,
  // Stop, a message queued behind the turn, what Codex asks before it acts, its model list and the account a session
  // runs on. A Codex session takes messages only where its PC says so (`readOnly: false` on its row): one started
  // outside THEO, or on a PC that does not run Codex yet, still opens read-only. Codex Phase 6 opened continuity: the
  // PC resumes a Codex session after an outage, a cut-off turn or a usage limit, marks a cut-off one "Cut off" and a
  // waiting one with the limit pill (both with their Resume), and moves new sessions to a standby account at 95% / 99%.
  // Since 2026-12-13 a Codex session also has its own composer pill (how much it asks before it acts) and a new one
  // starts on the Codex account picked for it in the model picker.
  const PROVIDERS = Object.freeze(['antigravity', 'claude', 'codex']);
  const LIVE_PROVIDERS = Object.freeze(['antigravity', 'claude']);
  const OPEN_FEATURES = Object.freeze({
    codex: Object.freeze([
      'account_add_flow',
      'account_signin_from_phone',
      'answer_names_its_request',
      'app_ship_live',
      'evaluation_checks',
      'auto_quota_account_failover',
      'auto_resume_after_limit',
      'auto_resume_transient_error',
      'blocked_resume_alert',
      'circuit_breaker_alerts',
      'collapsed_group_input_badge',
      'collapsed_group_unread_badge',
      'collapsed_group_working_badge',
      'composer_mode_pill',
      'cross_session_context_reader',
      'cut_off_mark',
      'failed_turn_classification',
      'failed_turn_no_done_push',
      'group_reorder',
      'headless_approvals',
      'headless_continuity',
      'headless_prompt_run',
      'limit_wait_pill',
      'live_steps_and_focus',
      'model_picker_catalog',
      'open_session_and_draft',
      'opt_in_auto_jobs',
      'pending_question_ttl',
      'programmatic_direct_listed',
      'provider_account_vault',
      'provider_filter',
      'provider_quota_bars',
      'provider_ui_label',
      'queued_followup_prompt',
      'retry_status_label',
      'session_account_pill',
      'session_content_search',
      'session_rename_archive_groups',
      'smart_fold_sidebar_mode',
      'start_on_chosen_account',
      'steer_running_turn',
      'sub_sessions',
      'user_stop_recorded',
      'wake_lock_and_standby_guard'
    ])
  });
  const PROVIDER_LABELS = Object.freeze({ antigravity: 'Antigravity', claude: 'Claude Code', codex: 'Codex' });
  const PROVIDER_NAME_OF = new Map([
    ['antigravity', 'antigravity'],
    ['agy', 'antigravity'],
    ['claude', 'claude'],
    ['codex', 'codex']
  ]);
  // The canonical name of a provider THEO knows, else ''.
  function knownProvider(value) {
    return (typeof value === 'string' && PROVIDER_NAME_OF.get(value.trim().toLowerCase())) || '';
  }
  // What liveProviderOf answers for a name this app does not run. A word, not '': an empty value means "no
  // provider named" (Antigravity) wherever it is read again or falls to an `||`, so a refused name kept as ''
  // would come back as Antigravity one step later. This word is refused again by every reader and every door.
  const REFUSED_PROVIDER = 'unknown';
  // 'antigravity' | 'claude' for a provider this app runs (no value: Antigravity, as before providers were named),
  // else REFUSED_PROVIDER (Codex for now, or a name THEO does not know). Never Antigravity by default.
  function liveProviderOf(value) {
    if (!value) return 'antigravity';
    const name = knownProvider(value);
    return name && LIVE_PROVIDERS.includes(name) ? name : REFUSED_PROVIDER;
  }
  // True when `name` (a canonical provider) may be used for feature `key`: a live provider always, another only where
  // its row says 'impl' (OPEN_FEATURES).
  function isProviderOpenFor(name, key) {
    if (LIVE_PROVIDERS.includes(name)) return true;
    const open = Object.prototype.hasOwnProperty.call(OPEN_FEATURES, name) ? OPEN_FEATURES[name] : null;
    return Boolean(key && open && open.includes(key));
  }
  // liveProviderOf for code that serves one feature: a provider whose row is open for `key` comes back by its own
  // name ('codex' in the session list since Codex Phase 4), so the code behind that door decides it; else as
  // liveProviderOf answers.
  function providerOfFeature(value, key) {
    if (!value) return 'antigravity';
    const name = knownProvider(value);
    return name && isProviderOpenFor(name, key) ? name : REFUSED_PROVIDER;
  }
  // The provider's name for the owner ('Antigravity', 'Claude Code', 'Codex'), or '' for a name THEO does not know.
  function providerLabel(value) {
    const name = knownProvider(value);
    return name ? PROVIDER_LABELS[name] : '';
  }
  // True for a provider name a door lets through: none at all, or one this app runs written as THEO writes it
  // ('claude', 'antigravity'). The code behind a door compares with those exact words, so 'Claude' or 'agy' let
  // through would be drawn and sent as the other provider. (liveProviderOf reads loosely because its answer, not the
  // value, is what gets compared.)
  // `key` names the feature the door serves: a provider that is not live passes only where its row is open.
  function isDoorProvider(value, key = '') {
    return !value || (typeof value === 'string' && PROVIDERS.includes(value) && isProviderOpenFor(value, key));
  }
  // True for a session row, approval, pending sign-in or other record of a provider this app runs (or whose row is
  // open for `key`); one that fails is left out where it comes in (a PC's snapshot, a saved copy), never drawn as
  // another provider's.
  function keepsProviderRecord(record, key = '') {
    return Boolean(record) && typeof record === 'object' && isDoorProvider(record.provider, key);
  }
  // The account features (Codex plan Phase 3: the matrix rows provider_account_vault, provider_quota_bars,
  // account_add_flow and account_signin_from_phone say 'impl' for Codex): ACCOUNT_PROVIDERS are the providers whose
  // accounts this app lists, signs in from the phone, switches, labels, removes, reorders and refreshes. Sessions,
  // sending, models and new sessions stay with LIVE_PROVIDERS.
  const ACCOUNT_PROVIDERS = Object.freeze(PROVIDERS.filter((name) => isProviderOpenFor(name, 'provider_account_vault')));
  // The plan a signed-in card shows when its PC sends none.
  const PROVIDER_PLAN_FALLBACK = Object.freeze({ antigravity: 'Google AI Pro', claude: 'Claude Max', codex: 'ChatGPT' });
  // liveProviderOf for account code (the PC's liveProviderFor(value, 'provider_account_vault')): 'antigravity' |
  // 'claude' | 'codex', no value is Antigravity, anything else REFUSED_PROVIDER. Code past it names every provider.
  function accountProviderOf(value) {
    return providerOfFeature(value, 'provider_account_vault');
  }
  // isDoorProvider for account records and commands: none at all, or an account provider written as THEO writes it.
  function isAccountDoorProvider(value) {
    return isDoorProvider(value, 'provider_account_vault');
  }
  function providerPlanFallback(value) {
    const name = knownProvider(value);
    return name ? PROVIDER_PLAN_FALLBACK[name] : '';
  }
  // The account steps a command may take for an account provider that is not live (Codex): sign-in from the phone
  // (account_add_flow, account_signin_from_phone) and the account vault (provider_account_vault). Never a new session
  // on an account (accountNewSession), a Claude mode or anything else.
  // Each step's feature (matrix row), as theo-hub remote.js ACCOUNT_COMMAND_KEYS.
  const ACCOUNT_COMMAND_KEYS = Object.freeze({
    accountAdd: 'account_add_flow',
    accountSignInStatus: 'account_signin_from_phone',
    accountSignInCode: 'account_signin_from_phone',
    accountSignInOpenOnPc: 'account_signin_from_phone',
    accountVerifyContinue: 'account_signin_from_phone',
    accountSignInCancel: 'account_signin_from_phone',
    accountCancelLogin: 'account_signin_from_phone',
    accountSwitch: 'provider_account_vault',
    accountLabel: 'provider_account_vault',
    accountRemove: 'provider_account_vault',
    accountReorder: 'provider_account_vault',
    accountRefresh: 'provider_quota_bars'
  });
  const ACCOUNT_SUB_ACTIONS = Object.freeze(Object.keys(ACCOUNT_COMMAND_KEYS));
  function isAccountCommand(cmdObj) {
    if (!cmdObj || typeof cmdObj !== 'object' || cmdObj.type !== 'sessionAction') return false;
    const sub = String(cmdObj.subAction || cmdObj.action || '').trim();
    // Both names, when both are given, name the same step (the PC reads subAction first, then action).
    if (cmdObj.subAction && cmdObj.action && String(cmdObj.action).trim() !== sub) return false;
    return ACCOUNT_SUB_ACTIONS.includes(sub);
  }
  S.PROVIDERS = PROVIDERS;
  S.LIVE_PROVIDERS = LIVE_PROVIDERS;
  S.OPEN_FEATURES = OPEN_FEATURES;
  S.knownProvider = knownProvider;
  S.providerOfFeature = providerOfFeature;
  S.providerLabel = providerLabel;
  // A provider whose sessions are read-only unless their PC says otherwise (Codex): listed and opened by its row,
  // sent to only where the session's own PC marks it `readOnly: false` (isReadOnlySessionRecord).
  S.isReadOnlyProvider = (value) => Boolean(value) && !LIVE_PROVIDERS.includes(value) && isProviderOpenFor(knownProvider(value), 'open_session_and_draft');
  // Is this session (its row, or its opened history) read-only? Never for a live provider. For Codex: unless the
  // record says `readOnly: false`, which only a PC that can run that session writes (a session of one of THEO's own
  // Codex accounts, still signed in). A row from a PC on a build before Codex Phase 5 says nothing: read-only.
  function isReadOnlySessionRecord(record) {
    if (!record || typeof record !== 'object') return false;
    if (!S.isReadOnlyProvider(providerOfFeature(record.provider, 'open_session_and_draft'))) return false;
    if (record.linkedMode === 'chat' && record.linkedChatV1 === true && record.readOnly !== true) return false;
    return record.readOnly !== false;
  }
  S.isReadOnlySessionRecord = isReadOnlySessionRecord;
  // The provider of code that starts, sends to, stops or steers a session (Codex since Phase 5): 'antigravity' |
  // 'claude' | 'codex', no value Antigravity, anything else REFUSED_PROVIDER. Code past it names every provider.
  function sessionProviderOf(value) {
    return providerOfFeature(value, 'headless_prompt_run');
  }
  S.sessionProviderOf = sessionProviderOf;
  // The providers a new session can be started for, and each one's composer mode ('new-codex').
  const SESSION_PROVIDERS = Object.freeze(PROVIDERS.filter((name) => isProviderOpenFor(name, 'headless_prompt_run')));
  const NEW_SESSION_MODES = Object.freeze(Object.fromEntries(SESSION_PROVIDERS.map((name) => [`new-${name}`, name])));
  S.SESSION_PROVIDERS = SESSION_PROVIDERS;
  // 'new-claude' -> 'claude'; '' for a mode that starts no session ('reply', or one this app does not know).
  S.newSessionProviderOfMode = (mode) => (Object.prototype.hasOwnProperty.call(NEW_SESSION_MODES, mode) ? NEW_SESSION_MODES[mode] : '');
  S.newSessionModeOf = (provider) => (SESSION_PROVIDERS.includes(provider) ? `new-${provider}` : '');
  S.isNewSessionComposerMode = (mode) => Object.prototype.hasOwnProperty.call(NEW_SESSION_MODES, mode);
  // The feature a command serves when it only reads or files a session (the same as theo-hub remote.js
  // commandFeatureKey), else '': a command with no feature acts through the engine and is never sent for a provider
  // that is not live.
  const READ_ONLY_SESSION_ACTIONS = Object.freeze([
    'archive', 'rename', 'titleResume', 'titlePreview', 'titleApply', 'titleUndo',
    'unread', 'groupAdd', 'groupCreate', 'groupRemove', 'pin', 'setParent'
  ]);
  // The engine commands a session is started and steered with, each with its own row (Codex Phase 5), exactly as
  // theo-hub remote.js ENGINE_COMMAND_KEYS and ENGINE_SESSION_ACTION_KEYS: a message (a steer is its own row), Stop,
  // the answer to a request, a message queued behind the turn, and the session's model.
  const ENGINE_COMMAND_KEYS = Object.freeze({
    send: 'headless_prompt_run',
    sendPrompt: 'headless_prompt_run',
    interrupt: 'user_stop_recorded',
    stop: 'user_stop_recorded',
    cancel: 'user_stop_recorded',
    approve: 'headless_approvals',
    respondApproval: 'headless_approvals',
    answerQuestion: 'headless_approvals',
    queueFollowUp: 'queued_followup_prompt',
    cancelQueuedFollowUp: 'queued_followup_prompt'
  });
  // Codex Phase 6 adds the two Resume presses: "Cut off" and the limit pill's "Resume now". `setCodexAccess` is the
  // composer pill's choice of how much a Codex session asks.
  const ENGINE_SESSION_ACTION_KEYS = Object.freeze({
    interrupt: 'user_stop_recorded',
    stop: 'user_stop_recorded',
    cancel: 'user_stop_recorded',
    setModel: 'model_picker_catalog',
    setSessionAccess: 'composer_mode_pill',
    setCodexAccess: 'composer_mode_pill',
    cutOffResume: 'cut_off_mark',
    cutOffResolve: 'cut_off_mark',
    limitResumeNow: 'limit_wait_pill'
  });
  function commandFeatureKey(cmdObj) {
    const type = String((cmdObj && cmdObj.type) || '').trim();
    if (type === 'requestThread' || type === 'getThread') return 'open_session_and_draft';
    if (type === 'searchSessions') return 'session_content_search';
    if (Object.prototype.hasOwnProperty.call(ENGINE_COMMAND_KEYS, type)) {
      if ((type === 'send' || type === 'sendPrompt') && cmdObj.steer === true) return 'steer_running_turn';
      return ENGINE_COMMAND_KEYS[type];
    }
    if (type === 'sessionAction') {
      const action = String(cmdObj.subAction || cmdObj.action || '').trim();
      if (READ_ONLY_SESSION_ACTIONS.includes(action)) return 'session_rename_archive_groups';
      if (Object.prototype.hasOwnProperty.call(ENGINE_SESSION_ACTION_KEYS, action)) {
        // As an account step: the subAction and the action, when both are given, name the same step.
        const sub = String(cmdObj.subAction || '').trim();
        const act = String(cmdObj.action || '').trim();
        if (!sub || !act || sub === act) return ENGINE_SESSION_ACTION_KEYS[action];
      }
    }
    // An account step (Codex Phase 3): its own row, as the PC reads it.
    if (isAccountCommand(cmdObj)) return ACCOUNT_COMMAND_KEYS[String(cmdObj.subAction || cmdObj.action || '').trim()];
    return '';
  }
  S.commandFeatureKey = commandFeatureKey;
  // True for a feature key of a command that acts through the engine (a message, a steer, Stop, an answer, the queue,
  // the model): never sent for a session its PC cannot run (chat.js readOnlySessionCommandRefusal).
  const ENGINE_FEATURE_KEYS = Object.freeze([...new Set([...Object.values(ENGINE_COMMAND_KEYS), ...Object.values(ENGINE_SESSION_ACTION_KEYS), 'steer_running_turn'])]);
  S.isEngineCommandKey = (key) => ENGINE_FEATURE_KEYS.includes(key);
  S.ACCOUNT_PROVIDERS = ACCOUNT_PROVIDERS;
  S.accountProviderOf = accountProviderOf;
  S.isAccountDoorProvider = isAccountDoorProvider;
  S.providerPlanFallback = providerPlanFallback;
  // The session lists' provider filter (provider_filter): rows per provider (Codex rows count as Codex since Codex
  // Phase 4), the scope a saved filter keeps (a provider with no rows falls back to All), whether a row is in it, and
  // the providers that have rows (the filter bar shows when two or more do; each provider's button when it has rows).
  const PROVIDER_FILTERS = Object.freeze(['all', ...PROVIDERS]);
  function countRowsByProvider(rows) {
    const counts = { all: 0 };
    for (const name of PROVIDERS) counts[name] = 0;
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r) continue;
      counts.all += 1;
      const name = providerOfFeature(r.provider, 'provider_filter');
      if (Object.prototype.hasOwnProperty.call(counts, name)) counts[name] += 1;
    }
    return counts;
  }
  function providerScopeFor(scope, counts) {
    if (!PROVIDER_FILTERS.includes(scope) || scope === 'all') return 'all';
    return Number((counts && counts[scope]) || 0) > 0 ? scope : 'all';
  }
  function rowInProviderScope(row, scope) {
    return scope === 'all' || providerOfFeature(row && row.provider, 'provider_filter') === scope;
  }
  function providersWithRows(counts) {
    return PROVIDERS.filter((name) => Number((counts && counts[name]) || 0) > 0);
  }
  S.PROVIDER_FILTERS = PROVIDER_FILTERS;
  S.countRowsByProvider = countRowsByProvider;
  S.providerScopeFor = providerScopeFor;
  S.rowInProviderScope = rowInProviderScope;
  S.providersWithRows = providersWithRows;
  // The refusal for a command that names a provider this app does not run (Codex until its phases land, or a name
  // THEO does not know), else null. None, or the list filter 'all', names no provider. The shape is the PC's own
  // "do not retry" answer (theo-hub remote.js commandProviderRefusal).
  function commandProviderRefusal(cmdObj, key = commandFeatureKey(cmdObj)) {
    const raw = cmdObj ? cmdObj.provider : '';
    if (raw === 'all' || isDoorProvider(raw, key)) return null;
    // Another spelling of a provider this app runs ('Claude', 'agy') is refused as unknown: the PC compares with the
    // exact words.
    const name = knownProvider(raw);
    const runsHere = LIVE_PROVIDERS.includes(name) || isProviderOpenFor(name, key);
    const known = name && !runsHere ? name : '';
    return {
      ok: false,
      noRetry: true,
      blocked: known ? 'provider-not-live' : 'provider-unknown',
      provider: known,
      // A provider THEO runs sessions for (Codex since Phase 5) is refused here for what it does not do yet.
      error: known
        ? SESSION_PROVIDERS.includes(known)
          ? `That is not available for ${providerLabel(known)} sessions yet.`
          : `${known.charAt(0).toUpperCase()}${known.slice(1)} is not set up in THEO yet.`
        : `THEO does not know the provider "${String(raw).trim().slice(0, 40)}".`
    };
  }
  // The provider an account id names ('claude:<email>', 'antigravity:<email>', 'codex:<email>' or
  // 'codex:<email>#<workspace>'; ids are opaque past the colon): the part before the colon, read by the account rule
  // (its only callers build account commands). A bare provider name (a card drawn from providers.<name> itself, with
  // no accounts list) is that provider; any other id with no such part is an Antigravity one, as it was before
  // providers were named.
  function providerOfAccountId(accountId) {
    const id = String(accountId || '');
    const at = id.indexOf(':');
    if (at > 0) return accountProviderOf(id.slice(0, at));
    return knownProvider(id) ? accountProviderOf(id) : 'antigravity';
  }
  S.providerOfAccountId = providerOfAccountId;
  S.REFUSED_PROVIDER = REFUSED_PROVIDER;
  // The saved copy of the app's state, read at boot: rows, requests and top sessions of a provider this app does not
  // run (a newer app may have saved them) are left out, as from a PC's snapshot; a waiting sign-in is kept for an
  // account provider (Codex since Phase 3) and left out for any other.
  function keepLiveProviderState(state) {
    if (!state || typeof state !== 'object') return state;
    // Rows and top sessions pass the list's door (Codex rows since Codex Phase 4); requests pass theirs (what Codex
    // asks before it acts, since Codex Phase 5).
    for (const [key, door] of [['rows', 'programmatic_direct_listed'], ['approvals', 'headless_approvals'], ['topSessions', 'programmatic_direct_listed']]) {
      if (Array.isArray(state[key])) state[key] = state[key].filter((r) => keepsProviderRecord(r, door));
    }
    if (state.pendingAccountLogin && !isAccountDoorProvider(state.pendingAccountLogin.provider)) state.pendingAccountLogin = null;
    return state;
  }
  // The saved histories, read at boot: one of a provider this app does not run is dropped with its row.
  function keepLiveProviderThreads(threads) {
    if (!threads || typeof threads !== 'object') return threads;
    for (const id of Object.keys(threads)) {
      if (threads[id] && typeof threads[id] === 'object' && !isDoorProvider(threads[id].provider, 'open_session_and_draft')) delete threads[id];
    }
    return threads;
  }
  S.keepLiveProviderThreads = keepLiveProviderThreads;
  // A composer mode this app does not know (a newer app may save one for another provider) is a reply, never a
  // new Antigravity session; the new-session tab saved with it goes back to the last chat, because that tab
  // sends as a new Antigravity session whatever the mode says.
  // A provider that starts sessions only where a PC runs it (Codex): its saved new-session tab is kept only while
  // the saved copy of the PCs' state says one can start (`savedState`); otherwise it is a reply too, never left to
  // become another provider's new session.
  function cleanSavedComposerMode(prefs, savedState = null) {
    if (!prefs || prefs.composerMode === 'reply') return;
    const newProv = S.newSessionProviderOfMode(prefs.composerMode);
    if (newProv && (LIVE_PROVIDERS.includes(newProv) || stateCanStartProvider(savedState, newProv))) return;
    prefs.composerMode = 'reply';
    if (prefs.selectedThreadId === '__new__') prefs.selectedThreadId = String(prefs.lastReplyThreadId || '') || '__home__';
  }
  // Does a state (a PC's, or the saved copy) hold a signed-in account of this provider? The same reading as the
  // account cards (views.js isSignedInQuotaCard).
  function stateHasSignedInAccount(state, prov) {
    const raw = state && state.providers ? state.providers[prov] : null;
    if (!raw) return false;
    const list = Array.isArray(raw.accounts) && raw.accounts.length ? raw.accounts : [raw];
    return list.some((c) => {
      if (!c || c.signedOut || c.signInNeeded === true || c.available === false) return false;
      const a = c.account;
      if (a) {
        if (a.signedOut || a.signInNeeded === true || a.available === false) return false;
        return Boolean(a.available || a.email || c.available || c.email);
      }
      return Boolean(c.email || c.available);
    });
  }
  // The PC a new session of this provider would start on. Each PC lists what it runs (`device.capabilities`); 'codex'
  // is listed only by a build that starts Codex sessions, on a PC with the Codex engine (Codex plan Phase 5). A PC
  // that is offline starts nothing (the list keeps every PC ever seen, with what it last ran).
  //   chosenId: the PC the owner chose for new sessions ('' / 'auto' / 'all' = none chosen).
  // { ok, deviceId }: ok false when no PC can start it; deviceId names the PC (the one this state came from first).
  function stateStartDeviceFor(state, prov, chosenId = '') {
    const own = state && state.device && typeof state.device === 'object' ? state.device : null;
    const list = (Array.isArray(state && state.devices) ? state.devices : []).filter((d) => d && typeof d === 'object');
    const ownListed = own && own.id ? list.find((d) => d.id === own.id) : null;
    const ownDev = own ? { ...own, online: (ownListed ? ownListed.online : own.online) !== false } : null;
    const runs = (d) => Boolean(d) && d.online !== false && Array.isArray(d.capabilities) && d.capabilities.includes(prov);
    const want = String(chosenId || '').trim();
    if (want && want !== 'auto' && want !== 'all') {
      const dev = ownDev && ownDev.id === want ? ownDev : list.find((d) => d.id === want) || null;
      return { ok: runs(dev), deviceId: want };
    }
    // (Named, never left to "auto": on the relay that is the PC last typed on, in the cloud queue whichever PC
    // reads it first.)
    if (runs(ownDev)) return { ok: true, deviceId: String(ownDev.id || '') };
    const other = list.find((d) => (!ownDev || d.id !== ownDev.id) && d.id && runs(d));
    return other ? { ok: true, deviceId: String(other.id) } : { ok: false, deviceId: '' };
  }
  // Does a connected PC in this state run the provider's sessions (the chosen one, when one is chosen)?
  function stateFleetRunsProvider(state, prov, chosenId = '') {
    return stateStartDeviceFor(state, prov, chosenId).ok;
  }
  // Can a new session be started for this provider, by this state? A live provider: a signed-in account. Codex: a
  // signed-in Codex account and a PC that runs Codex (a PC on an older build signs in to Codex but starts nothing).
  function stateCanStartProvider(state, provKey, chosenId = '') {
    const prov = sessionProviderOf(provKey);
    if (prov === REFUSED_PROVIDER || !state) return false;
    if (LIVE_PROVIDERS.includes(prov)) return stateHasSignedInAccount(state, prov);
    return stateHasSignedInAccount(state, prov) && stateFleetRunsProvider(state, prov, chosenId);
  }
  // The PC a session this page started was sent to, by the session's id (its draft id first, then its own), for a
  // provider only some PCs run (Codex). Until that PC's row for the session arrives, its commands and history reads
  // go there, never to the linked PC by default. Kept apart from the cached histories: a PC's copy of a history
  // replaces the cached entry whole (red-team 2026-12-13: the PC kept on the entry was lost at the first read).
  // Saved under its own key, so a reload before the PC's row arrives keeps it (a stale entry is harmless: a row
  // always wins).
  const START_DEVICE_STORE_KEY = 'theo_session_start_devices_v1';
  const startDeviceBySession = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(START_DEVICE_STORE_KEY) || '[]');
    for (const pair of Array.isArray(saved) ? saved.slice(-60) : []) {
      if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string' && pair[0] && pair[1]) {
        startDeviceBySession.set(pair[0].slice(0, 160), pair[1].slice(0, 160));
      }
    }
  } catch {}
  const saveStartDevices = () => {
    try {
      // What another window of the app saved meanwhile is kept (older first; this window's entries win).
      const merged = new Map();
      const stored = JSON.parse(localStorage.getItem(START_DEVICE_STORE_KEY) || '[]');
      for (const pair of Array.isArray(stored) ? stored.slice(-60) : []) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string' && pair[0] && pair[1] && !forgottenStartDevices.has(pair[0])) {
          merged.set(pair[0].slice(0, 160), pair[1].slice(0, 160));
        }
      }
      for (const [id, dev] of startDeviceBySession) {
        merged.delete(id);
        merged.set(id, dev);
      }
      while (merged.size > 60) merged.delete(merged.keys().next().value);
      localStorage.setItem(START_DEVICE_STORE_KEY, JSON.stringify(Array.from(merged.entries())));
    } catch {}
  };
  // (Ids this window forgot: not brought back from the saved copy.)
  const forgottenStartDevices = new Set();
  S.noteSessionStartDevice = (sessionId, deviceId) => {
    const id = String(sessionId || '').trim();
    const dev = String(deviceId || '').trim();
    if (!id || !dev) return;
    forgottenStartDevices.delete(id);
    startDeviceBySession.delete(id);
    startDeviceBySession.set(id, dev);
    while (startDeviceBySession.size > 60) startDeviceBySession.delete(startDeviceBySession.keys().next().value);
    saveStartDevices();
  };
  // (A session a draft was bound to by a guess that proved wrong, or whose send failed after the bind.)
  S.forgetSessionStartDevice = (sessionId) => {
    const id = String(sessionId || '').trim();
    if (!id) return;
    forgottenStartDevices.add(id);
    if (forgottenStartDevices.size > 200) forgottenStartDevices.delete(forgottenStartDevices.values().next().value);
    startDeviceBySession.delete(id);
    saveStartDevices();
  };
  S.sessionStartDeviceOf = (sessionId) => startDeviceBySession.get(String(sessionId || '').trim()) || '';
  S.stateCanStartProvider = stateCanStartProvider;
  S.stateStartDeviceFor = stateStartDeviceFor;
  S.stateHasSignedInAccount = stateHasSignedInAccount;
  S.stateFleetRunsProvider = stateFleetRunsProvider;
  S.keepLiveProviderState = keepLiveProviderState;
  S.cleanSavedComposerMode = cleanSavedComposerMode;
  S.liveProviderOf = liveProviderOf;
  S.isDoorProvider = isDoorProvider;
  S.keepsProviderRecord = keepsProviderRecord;
  S.commandProviderRefusal = commandProviderRefusal;

  // Gemini 4 Carbon and Hydrogen tiers, as agy.exe and theo-hub name them (each checked against agy.exe on
  // 2026-12-13). The cold-boot catalog and SYNTHETIC_DRAFT_MODELS both read these, so the two can never disagree
  // (v155.64.1 fixed Hydrogen Low/High swapped in one copy only).
  const AGY_CARBON_TIER_ENUMS = Object.freeze({
    low: 'MODEL_PLACEHOLDER_M438',
    medium: 'MODEL_PLACEHOLDER_M437',
    high: 'MODEL_PLACEHOLDER_M427'
  });
  const AGY_HYDROGEN_TIER_ENUMS = Object.freeze({
    low: 'MODEL_PLACEHOLDER_M527',
    medium: 'MODEL_PLACEHOLDER_M526',
    high: 'MODEL_PLACEHOLDER_M525',
    xhigh: 'MODEL_PLACEHOLDER_M528'
  });

  // Before the PC's live catalog arrives (or from a PC that sends none) the Antigravity picker offers what the
  // live picker offers by default: Gemini 4 Carbon (the PC's default model, M427 at High) and Gemini 4 Hydrogen.
  // Gemini 4 Argon (M417..M419) and Gemini 3.8 Flash (M318..M320) left Antigravity's picker on 2026-12-13 and
  // agy.exe refuses them ("invalid model selection"), so they are never offered here; a session that ran on one
  // keeps its name in its history (normalizeDisplayModel) and its next message goes out on Carbon at the same tier,
  // from this app (inferModelIdFromRaw) and from the PC alike.
  const MODEL_CATALOG = {
    antigravity: [
      {
        id: 'gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        shortLabel: 'Gemini 4 Carbon',
        badge: 'Recommended',
        desc: 'Primary frontier coding & architecture model with configurable thinking depth',
        cliModel: AGY_CARBON_TIER_ENUMS.high,
        supportsEffort: true,
        efforts: ['low', 'medium', 'high'],
        effortModelIds: { ...AGY_CARBON_TIER_ENUMS },
        isDefault: true
      },
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        shortLabel: 'Gemini 4 Hydrogen',
        badge: 'XHigh',
        desc: 'Deep reasoning model with an extra-high thinking tier',
        cliModel: AGY_HYDROGEN_TIER_ENUMS.high,
        supportsEffort: true,
        efforts: ['low', 'medium', 'high', 'xhigh'],
        effortModelIds: { ...AGY_HYDROGEN_TIER_ENUMS }
      }
    ],
    claude: [
      {
        id: 'claude-opus-5-6',
        label: 'Claude Opus 5.6',
        shortLabel: 'Claude Opus 5.6',
        badge: '1M',
        desc: 'Primary 1M-context reasoning & multi-file coding model',
        cliModel: 'claude-opus-5-6',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high', 'xhigh'],
        defaultEffort: 'xhigh',
        contextLimit: 1000000,
        isDefault: true
      },
      {
        id: 'claude-sonnet-5-6',
        label: 'Claude Sonnet 5.6',
        shortLabel: 'Claude Sonnet 5.6',
        badge: '1M',
        desc: 'Fast multi-file coding & verification across 1M context',
        cliModel: 'claude-sonnet-5-6',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high', 'xhigh'],
        contextLimit: 1000000
      },
      {
        id: 'claude-opus-5-5',
        label: 'Claude Opus 5.5',
        shortLabel: 'Claude Opus 5.5',
        badge: '1M',
        desc: 'Previous Opus, 1M-context reasoning & multi-file coding',
        cliModel: 'claude-opus-5-5',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high', 'xhigh'],
        defaultEffort: 'xhigh',
        contextLimit: 1000000
      },
      {
        id: 'claude-sonnet-5-5',
        label: 'Claude Sonnet 5.5',
        shortLabel: 'Claude Sonnet 5.5',
        badge: '1M',
        desc: 'Fast multi-file coding & verification across 1M context',
        cliModel: 'claude-sonnet-5-5',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high']
      },
      {
        id: 'claude-fable-5-2',
        label: 'Fable 5.2',
        shortLabel: 'Fable 5.2',
        badge: 'Frontier',
        desc: 'Frontier synthesis & deep architectural review',
        cliModel: 'claude-fable-5-2',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high', 'xhigh']
      },
      {
        id: 'claude-opus-4-7',
        label: 'Claude Opus 4.7 (1M)',
        shortLabel: 'Claude Opus 4.7',
        badge: '1M',
        desc: 'Deep reasoning across 1M-token context window',
        cliModel: 'claude-opus-4-7',
        supportsEffort: true,
        contextLimit: 1000000
      },
      {
        id: 'claude-sonnet-4-6',
        label: 'Claude Sonnet 4.6',
        shortLabel: 'Claude Sonnet 4.6',
        badge: 'Balanced',
        desc: 'Fast multi-file coding & verification',
        cliModel: 'claude-sonnet-4-6',
        supportsEffort: true
      }
    ]
  };

  const THINKING_EFFORT_LEVELS = [
    { id: 'low', label: 'Low', desc: 'Fastest turnaround · concise reasoning' },
    { id: 'medium', label: 'Medium', desc: 'Balanced speed & multi-step verification' },
    { id: 'high', label: 'High', desc: 'Deep thinking & edge-case rigor' },
    { id: 'xhigh', label: 'XHigh', desc: 'Maximum extended reasoning budget' }
  ];

  // Used only for scoped draft/per-session pre-selection (persistProviderDefault: false) before the
  // host's live catalog has hydrated; static MODEL_CATALOG stays untouched so invalid stored prefs
  // still sanitize cleanly to each provider's default model.
  const SYNTHETIC_DRAFT_MODELS = {
    antigravity: {
      'gemini-4-carbon': {
        id: 'gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        shortLabel: 'Carbon 4',
        cliModel: AGY_CARBON_TIER_ENUMS.high,
        supportsEffort: true,
        efforts: ['low', 'medium', 'high'],
        effortModelIds: { ...AGY_CARBON_TIER_ENUMS }
      },
      'gemini-4-hydrogen': {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        shortLabel: 'Hydrogen 4',
        cliModel: AGY_HYDROGEN_TIER_ENUMS.high,
        supportsEffort: true,
        efforts: ['low', 'medium', 'high', 'xhigh'],
        effortModelIds: { ...AGY_HYDROGEN_TIER_ENUMS }
      },
      'orchestrator-carbon': {
        id: 'orchestrator-carbon',
        label: 'Orchestrator (Carbon)',
        shortLabel: 'Orch · Carbon',
        cliModel: 'MODEL_PLACEHOLDER_M667',
        isOrchestrator: true,
        supportsEffort: false,
        efforts: []
      },
      'orchestrator-argon': {
        id: 'orchestrator-argon',
        label: 'Orchestrator (Argon)',
        shortLabel: 'Orch · Argon',
        cliModel: 'MODEL_PLACEHOLDER_M681',
        isOrchestrator: true,
        supportsEffort: false,
        efforts: []
      },
      'orchestrator-neon': {
        id: 'orchestrator-neon',
        label: 'Orchestrator (Neon)',
        shortLabel: 'Orch · Neon',
        cliModel: 'MODEL_PLACEHOLDER_M537',
        isOrchestrator: true,
        supportsEffort: false,
        efforts: []
      },
      'claude-opus-5-5': {
        id: 'claude-opus-5-5',
        label: 'Claude Opus 5.5',
        shortLabel: 'Opus 5.5',
        cliModel: 'MODEL_PLACEHOLDER_M402',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high'],
        effortModelIds: {
          low: 'MODEL_PLACEHOLDER_M400',
          medium: 'MODEL_PLACEHOLDER_M401',
          high: 'MODEL_PLACEHOLDER_M402'
        }
      },
      'claude-sonnet-5-5': {
        id: 'claude-sonnet-5-5',
        label: 'Claude Sonnet 5.5',
        shortLabel: 'Sonnet 5.5',
        cliModel: 'MODEL_PLACEHOLDER_M405',
        supportsEffort: true,
        efforts: ['low', 'medium', 'high'],
        effortModelIds: {
          low: 'MODEL_PLACEHOLDER_M403',
          medium: 'MODEL_PLACEHOLDER_M404',
          high: 'MODEL_PLACEHOLDER_M405'
        }
      }
    },
    claude: {}
  };

  function resolveScopedModelEntry(provKey, reqModelId, catalog) {
    const cleanId = String(reqModelId || '').trim();
    if (!cleanId) return null;
    const effCat = Array.isArray(catalog) ? catalog : getEffectiveModelCatalog(provKey);
    const exact = effCat.find((m) => m.id === cleanId);
    if (exact) return exact;
    const inferredId = inferModelIdFromRaw(cleanId, provKey);
    if (inferredId) {
      const inferredHit = effCat.find((m) => m.id === inferredId);
      if (inferredHit) return inferredHit;
    }
    const cleanLow = cleanId.toLowerCase();
    const synthPool = SYNTHETIC_DRAFT_MODELS[provKey] || {};
    if (Object.prototype.hasOwnProperty.call(synthPool, cleanId)) return synthPool[cleanId];
    if (Object.prototype.hasOwnProperty.call(synthPool, cleanLow)) return synthPool[cleanLow];
    const baseLow = stripEffortSuffixForCatalog(cleanId).toLowerCase();
    for (const entry of Object.values(synthPool)) {
      if (
        entry.id === baseLow ||
        String(entry.label || '').toLowerCase() === baseLow ||
        String(entry.shortLabel || '').toLowerCase() === baseLow
      ) {
        return entry;
      }
    }
    return null;
  }

  const CHEVRON_DOWN_SVG = `<svg class="ui-chev" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6L8 9.5L11.5 6"/></svg>`;
  const CHEVRON_RIGHT_SVG = `<svg class="ui-chev" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4.5L9.5 8L6 11.5"/></svg>`;
  const CHECK_MARK_SVG = `<svg class="vs-model-check-ico" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>`;

  let liveAntigravityCatalog = {
    updatedAt: 0,
    serverUpdatedAt: 0,
    source: '',
    activeDefaultModelId: '',
    activeDefaultLabel: '',
    orchestratorPlannerModelId: '',
    clientModelSorts: [],
    families: [],
    models: [],
    byAlias: new Map()
  };

  let liveClaudeCatalog = {
    updatedAt: 0,
    sourceKind: '',
    sourceVersion: '',
    activeDefaultModelId: '',
    activeDefaultLabel: '',
    latestPerFamily: {},
    models: [],
    byAlias: new Map()
  };

  function normalizeCatalogLookupKey(raw = '') {
    return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  function stripEffortSuffixForCatalog(raw = '') {
    return String(raw || '')
      .replace(/\s*[\(\[]\s*(?:low|medium|high|xhigh|1m|thinking)\s*[\)\]]\s*/gi, ' ')
      .replace(/\s*[·\-]\s*(?:low|medium|high|xhigh)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function slugCatalogModelId(label = '') {
    return String(label || '')
      .trim()
      .toLowerCase()
      .replace(/\s*\((low|medium|high|xhigh)\)\s*$/i, '')
      .replace(/[^a-z0-9.]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function formatEffortWord(effId = '') {
    const low = String(effId || '').trim().toLowerCase();
    if (low === 'xhigh') return 'XHigh';
    if (low === 'low') return 'Low';
    if (low === 'medium') return 'Medium';
    if (low === 'high') return 'High';
    return '';
  }

  let optimisticSwitchedAgyAcctId = '';
  let optimisticSwitchedAgyAtCatalogTs = 0;

  function doesLiveAgyCatalogMatchAccount(acctEntry) {
    return Boolean(
      acctEntry?.active &&
        (!optimisticSwitchedAgyAcctId ||
          acctEntry.id !== optimisticSwitchedAgyAcctId ||
          Number(liveAntigravityCatalog.serverUpdatedAt || 0) > optimisticSwitchedAgyAtCatalogTs)
    );
  }

  function ingestLiveAntigravityCatalog(catObj) {
    if (!catObj || typeof catObj !== 'object' || !Array.isArray(catObj.models)) return;
    const nextAt = Number(catObj.updatedAt || 0);
    if (
      nextAt > 0 &&
      liveAntigravityCatalog.updatedAt > 0 &&
      nextAt < liveAntigravityCatalog.updatedAt &&
      liveAntigravityCatalog.models.length > 0
    ) {
      return;
    }
    if (nextAt > optimisticSwitchedAgyAtCatalogTs) {
      optimisticSwitchedAgyAcctId = '';
    }
    const cleanModels = [];
    const byAlias = new Map();
    const pendingEntries = [];
    for (const rawEntry of catObj.models) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const modelId = String(rawEntry.modelId || '').trim();
      const label = String(rawEntry.label || '').trim();
      const baseLabel = String(rawEntry.baseLabel || stripEffortSuffixForCatalog(label) || label).trim();
      if (!modelId && !label && !baseLabel) continue;
      const isOwnOrchestrator = Boolean(
        rawEntry.isOrchestrator ||
          /orchestrator|model_placeholder_m66[79]|model_placeholder_m681|model_placeholder_m537/i.test(
            `${modelId} ${label}`
          )
      );
      const filteredAliases = Array.isArray(rawEntry.aliases)
        ? rawEntry.aliases
            .map((a) => String(a || '').trim())
            .filter((a) => a && (isOwnOrchestrator || !/^\s*orchestrator\s*\((?:carbon|argon|neon)\)\s*$/i.test(a)))
        : [];
      const entry = {
        modelId,
        slugId: String(rawEntry.slugId || '').trim(),
        label: label || baseLabel,
        baseLabel: baseLabel || label,
        aliases: filteredAliases,
        isFirstPartyGemini: Boolean(rawEntry.isFirstPartyGemini),
        isClaudeLike: Boolean(rawEntry.isClaudeLike),
        isOrchestrator: isOwnOrchestrator,
        isNeon: Boolean(rawEntry.isNeon || /neon|model_placeholder_m53[2-57]/i.test(`${modelId} ${label}`)),
        supportsThinking: rawEntry.supportsThinking === true || (!isOwnOrchestrator && rawEntry.supportsThinking !== false),
        isRecommended: Boolean(rawEntry.isRecommended),
        inClientPicker: rawEntry.inClientPicker !== false,
        sortOrder: Number.isFinite(Number(rawEntry.sortOrder)) ? Number(rawEntry.sortOrder) : cleanModels.length,
        tagTitle: String(rawEntry.tagTitle || '').trim(),
        tagDescription: String(rawEntry.tagDescription || '').trim(),
        quotaRemainingFraction:
          typeof rawEntry.quotaRemainingFraction === 'number' && Number.isFinite(rawEntry.quotaRemainingFraction)
            ? rawEntry.quotaRemainingFraction
            : null,
        effortTier: String(rawEntry.effortTier || '').trim().toLowerCase(),
        maxContextTokens: Number(rawEntry.maxContextTokens || 0),
        softCompactionTargetTokens: Number(rawEntry.softCompactionTargetTokens || 0),
        hardMaxTokens: Number(rawEntry.hardMaxTokens || 0)
      };
      cleanModels.push(entry);
      pendingEntries.push(entry);
    }
    // Pass 1: secondary aliases; Pass 2: primary baseLabel -> label -> slugId -> modelId always win
    for (const entry of pendingEntries) {
      for (const k of entry.aliases) {
        const nk = normalizeCatalogLookupKey(k);
        if (nk && !byAlias.has(nk)) byAlias.set(nk, entry);
        const sk = normalizeCatalogLookupKey(stripEffortSuffixForCatalog(k));
        if (sk && !byAlias.has(sk)) byAlias.set(sk, entry);
      }
    }
    for (const entry of pendingEntries) {
      const bk = normalizeCatalogLookupKey(entry.baseLabel);
      if (bk) byAlias.set(bk, entry);
      const sbk = normalizeCatalogLookupKey(stripEffortSuffixForCatalog(entry.baseLabel));
      if (sbk && !byAlias.has(sbk)) byAlias.set(sbk, entry);
    }
    for (const entry of pendingEntries) {
      const lk = normalizeCatalogLookupKey(entry.label);
      if (lk) byAlias.set(lk, entry);
      const sk = normalizeCatalogLookupKey(entry.slugId);
      if (sk) byAlias.set(sk, entry);
      const mk = normalizeCatalogLookupKey(entry.modelId);
      if (mk) byAlias.set(mk, entry);
    }
    liveAntigravityCatalog = {
      updatedAt: nextAt || Date.now(),
      serverUpdatedAt: nextAt > 0 ? nextAt : 0,
      source: String(catObj.source || ''),
      activeDefaultModelId: String(catObj.activeDefaultModelId || '').trim(),
      activeDefaultLabel: String(catObj.activeDefaultLabel || '').trim(),
      orchestratorPlannerModelId: String(catObj.orchestratorPlannerModelId || '').trim(),
      clientModelSorts: Array.isArray(catObj.clientModelSorts) ? catObj.clientModelSorts : [],
      families: Array.isArray(catObj.families) ? catObj.families : [],
      models: cleanModels,
      byAlias
    };
  }

  function ingestLiveClaudeCatalog(catObj) {
    if (!catObj || typeof catObj !== 'object' || !Array.isArray(catObj.models)) return;
    const nextAt = Number(catObj.updatedAt || 0);
    if (
      nextAt > 0 &&
      liveClaudeCatalog.updatedAt > 0 &&
      nextAt < liveClaudeCatalog.updatedAt &&
      liveClaudeCatalog.models.length > 0
    ) {
      return;
    }
    const cleanModels = [];
    const byAlias = new Map();
    for (const rawEntry of catObj.models) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const modelId = String(rawEntry.modelId || rawEntry.slugId || '').trim();
      const label = String(rawEntry.label || rawEntry.displayName || modelId).trim();
      if (!modelId && !label) continue;
      const effs = Array.isArray(rawEntry.efforts)
        ? rawEntry.efforts.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const entry = {
        modelId,
        slugId: String(rawEntry.slugId || modelId).trim(),
        family: String(rawEntry.family || '').trim().toLowerCase(),
        label,
        displayName: String(rawEntry.displayName || label).trim(),
        defaultEffort: String(rawEntry.defaultEffort || '').trim().toLowerCase(),
        efforts: effs,
        supportsThinking: rawEntry.supportsThinking !== false,
        supportsXHigh: Boolean(rawEntry.supportsXHigh || effs.includes('xhigh')),
        supports1m: Boolean(rawEntry.supports1m || Number(rawEntry.contextLimit || 0) >= 1000000),
        contextLimit: Number(rawEntry.contextLimit || (rawEntry.supports1m ? 1000000 : 200000)),
        inClientPicker: rawEntry.inClientPicker !== false,
        isLatest: Boolean(rawEntry.isLatest),
        tagTitle: String(rawEntry.tagTitle || '').trim(),
        tagDescription: String(rawEntry.tagDescription || '').trim(),
        cliValue: String(rawEntry.cliValue || modelId).trim()
      };
      cleanModels.push(entry);
      for (const k of [
        entry.modelId,
        entry.slugId,
        entry.displayName,
        entry.label,
        entry.cliValue,
        slugCatalogModelId(entry.label)
      ]) {
        const nk = normalizeCatalogLookupKey(k);
        if (nk) byAlias.set(nk, entry);
      }
    }
    liveClaudeCatalog = {
      updatedAt: nextAt || Date.now(),
      serverUpdatedAt: nextAt || 0,
      sourceKind: String(catObj.sourceKind || ''),
      sourceVersion: String(catObj.sourceVersion || ''),
      activeDefaultModelId: String(catObj.activeDefaultModelId || '').trim(),
      activeDefaultLabel: String(catObj.activeDefaultLabel || '').trim(),
      latestPerFamily:
        catObj.latestPerFamily && typeof catObj.latestPerFamily === 'object' ? catObj.latestPerFamily : {},
      models: cleanModels,
      byAlias
    };
  }

  // Codex's own model list, as the PC's Codex engine gives it (state.codexModelCatalog, Codex plan Phase 5): each
  // { id, model, label, description, isDefault, efforts, defaultEffort }. Empty until a PC that runs Codex sends one.
  // `accessLevels`: the ask levels the PC takes for a Codex session ('full' | 'ask' | 'folder' | 'read', the composer pill).
  // A PC on a build before the pill names none, and a new Codex draft then shows no pill.
  const CODEX_ACCESS_LEVEL_IDS = Object.freeze(['full', 'ask', 'folder', 'read']);
  let liveCodexCatalog = { updatedAt: 0, models: [], accessLevels: [] };
  function ingestLiveCodexCatalog(catObj) {
    if (!catObj || typeof catObj !== 'object' || !Array.isArray(catObj.models)) return;
    const accessLevels = (Array.isArray(catObj.accessLevels) ? catObj.accessLevels : []).filter((l) => CODEX_ACCESS_LEVEL_IDS.includes(l));
    const models = [];
    for (const raw of catObj.models) {
      if (!raw || typeof raw !== 'object') continue;
      const id = String(raw.id || raw.model || '').trim();
      if (!id || id.length > 120) continue;
      const efforts = (Array.isArray(raw.efforts) ? raw.efforts : [])
        .map((e) => String(e || '').trim().toLowerCase())
        // The effort control knows four depths; a deeper Codex setting stays Codex's own default.
        .filter((e) => THINKING_EFFORT_LEVELS.some((lvl) => lvl.id === e));
      const defaultEffort = String(raw.defaultEffort || '').trim().toLowerCase();
      models.push({
        id,
        model: String(raw.model || id).trim().slice(0, 120),
        label: String(raw.label || id).trim().slice(0, 60),
        description: String(raw.description || '').trim().slice(0, 200),
        isDefault: raw.isDefault === true,
        efforts,
        defaultEffort: efforts.includes(defaultEffort) ? defaultEffort : ''
      });
      if (models.length >= 40) break;
    }
    if (!models.length && liveCodexCatalog.models.length) return;
    // A list read from the engine earlier than the one held (a slower path, another PC's older copy) is not taken.
    const readAt = Number(catObj.updatedAt || 0) || 0;
    if (readAt && liveCodexCatalog.models.length && readAt < Number(liveCodexCatalog.updatedAt || 0)) return;
    liveCodexCatalog = { updatedAt: readAt || Date.now(), serverUpdatedAt: readAt, models, accessLevels };
  }
  // The ask levels a new Codex session can be started with ([] when the PC that lists Codex's models takes none).
  S.codexAccessLevelsOffered = () => liveCodexCatalog.accessLevels.slice();
  // The picker's entries for Codex. With no list yet, one entry that leaves the choice to Codex itself (nothing is
  // sent as the model, so the session runs on Codex's own default).
  function codexPickerCatalog() {
    if (!liveCodexCatalog.models.length) {
      return [{ id: 'codex-default', label: 'Codex', shortLabel: 'Codex', badge: 'Default', desc: "Codex's own default model", cliModel: '', supportsEffort: false, efforts: [], isDefault: true }];
    }
    const hasDefault = liveCodexCatalog.models.some((m) => m.isDefault);
    return liveCodexCatalog.models.map((m, i) => ({
      id: m.id,
      label: m.label,
      shortLabel: m.label,
      badge: m.isDefault ? 'Default' : '',
      desc: m.description || 'Codex model',
      cliModel: m.model,
      supportsEffort: m.efforts.length > 0,
      efforts: m.efforts,
      defaultEffort: m.defaultEffort,
      isDefault: hasDefault ? m.isDefault : i === 0
    }));
  }
  // A Codex model named by its id, its engine name or its label (case does not count), or null.
  function findCodexCatalogEntry(raw, catalog = codexPickerCatalog()) {
    const low = String(raw || '').trim().toLowerCase().replace(/\s*\((low|medium|high|xhigh)\)\s*$/i, '');
    if (!low) return null;
    return catalog.find((m) => m.id.toLowerCase() === low || String(m.cliModel || '').toLowerCase() === low || m.label.toLowerCase() === low) || null;
  }

  function lookupPwaLiveCatalogModel(rawModel = '') {
    const exact = normalizeCatalogLookupKey(rawModel);
    if (!exact || !(liveAntigravityCatalog.byAlias instanceof Map) || liveAntigravityCatalog.byAlias.size === 0) {
      return null;
    }
    const hit = liveAntigravityCatalog.byAlias.get(exact);
    if (hit) return hit;
    const stripped = normalizeCatalogLookupKey(stripEffortSuffixForCatalog(rawModel));
    return stripped ? liveAntigravityCatalog.byAlias.get(stripped) || null : null;
  }

  function lookupPwaClaudeCatalogModel(rawModel = '') {
    const exact = normalizeCatalogLookupKey(rawModel);
    if (!exact || !(liveClaudeCatalog.byAlias instanceof Map) || liveClaudeCatalog.byAlias.size === 0) {
      return null;
    }
    const hit = liveClaudeCatalog.byAlias.get(exact);
    if (hit) return hit;
    const stripped = normalizeCatalogLookupKey(stripEffortSuffixForCatalog(rawModel).replace(/\[1m\]$/i, ''));
    return stripped ? liveClaudeCatalog.byAlias.get(stripped) || null : null;
  }

  // A Fable name says its version ("Fable 5.2", "claude-fable-5-2[1m]", "fable-5") or none ("fable"). One without a
  // version is the newest Fable the PC lists (its catalog's latestPerFamily), never an older one (owner 2026-12-12: a
  // card read "Fable 5.1" on a session the owner runs only on Fable 5.2).
  const NEWEST_FABLE_FALLBACK_ID = 'claude-fable-5-2';
  function fableVersionOfRaw(raw) {
    const m = /fable[\s_-]*(\d{1,2})(?:[.-](\d{1,2}))?(?!\d)/.exec(String(raw || '').toLowerCase());
    return m ? { major: m[1], minor: m[2] || '' } : null;
  }
  function newestFableModelId() {
    return String(liveClaudeCatalog.latestPerFamily?.fable || '').trim() || NEWEST_FABLE_FALLBACK_ID;
  }
  function fableModelIdOfRaw(raw) {
    const ver = fableVersionOfRaw(raw);
    return ver ? `claude-fable-${ver.major}${ver.minor ? `-${ver.minor}` : ''}` : newestFableModelId();
  }
  function fableLabelOfRaw(raw) {
    const id = fableModelIdOfRaw(raw);
    const hit = (Array.isArray(liveClaudeCatalog.models) ? liveClaudeCatalog.models : []).find((m) => m && m.modelId === id);
    if (hit && hit.label) return hit.label;
    const ver = fableVersionOfRaw(id);
    return ver ? `Fable ${ver.major}${ver.minor ? `.${ver.minor}` : ''}` : 'Fable';
  }

  function getEffectiveModelCatalog(provKey = 'antigravity') {
    // Codex has its own list (never Antigravity's by default): its PC's engine names its models.
    if (/*parity:model_picker_catalog*/ S.providerOfFeature(provKey, 'model_picker_catalog') === 'codex') return codexPickerCatalog();
    const cleanProv = S.liveProviderOf(provKey);
    const base = MODEL_CATALOG[cleanProv] || MODEL_CATALOG.antigravity;
    if (/*parity:model_picker_catalog*/ /*codex:own*/ cleanProv === 'claude') {
      if (!liveClaudeCatalog.models.length) {
        return base;
      }
      const rawPicker = liveClaudeCatalog.models.filter((m) => m && m.inClientPicker !== false);
      const sourceList = rawPicker.length ? rawPicker : liveClaudeCatalog.models;
      const mapped = sourceList.map((m) => {
        const effList = m.supportsThinking === false
          ? []
          : Array.isArray(m.efforts) && m.efforts.length
            ? m.efforts.filter((e) => e !== 'fixed' && e !== 'none')
            : ['low', 'medium', 'high'];
        return {
          id: m.modelId,
          label: m.label,
          shortLabel: m.displayName || m.label,
          badge: m.tagTitle || (m.supports1m ? '1M' : m.isLatest ? 'Latest' : 'Claude'),
          tagTitle: m.tagTitle || '',
          tagDescription: m.tagDescription || '',
          desc: m.tagDescription || (m.supports1m ? '1M-token context window' : 'Claude Code model'),
          cliModel: m.cliValue || m.modelId,
          supportsEffort: effList.length > 0,
          efforts: effList,
          defaultEffort: m.defaultEffort || (m.supportsXHigh && m.family === 'opus' ? 'xhigh' : 'high'),
          contextLimit: Number(m.contextLimit || 200000),
          isDefault: Boolean(liveClaudeCatalog.activeDefaultModelId && m.modelId === liveClaudeCatalog.activeDefaultModelId),
          liveCatalogEntry: m
        };
      });
      return mapped.length ? mapped : base;
    }

    if (!liveAntigravityCatalog.models.length) {
      return base;
    }
    const pickerEntries = liveAntigravityCatalog.models.filter((e) => e && e.inClientPicker !== false);
    const ordered = (pickerEntries.length ? pickerEntries : liveAntigravityCatalog.models)
      .slice()
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

    const groups = [];
    const groupByKey = new Map();
    for (const entry of ordered) {
      const cleanBase = String(stripEffortSuffixForCatalog(entry.baseLabel || entry.label) || entry.label).trim();
      if (!cleanBase) continue;
      const isOrch = Boolean(entry.isOrchestrator || /orchestrator/i.test(cleanBase));
      const key = isOrch ? cleanBase.toLowerCase() : stripEffortSuffixForCatalog(cleanBase).toLowerCase();
      let grp = groupByKey.get(key);
      if (!grp) {
        grp = { key, cleanBase, entries: [] };
        groupByKey.set(key, grp);
        groups.push(grp);
      }
      grp.entries.push(entry);
    }

    const activeDefId = String(liveAntigravityCatalog.activeDefaultModelId || '').toLowerCase();
    const out = [];
    const seenIds = new Set();
    for (const grp of groups) {
      const first = grp.entries[0];
      const isOrch = grp.entries.some((e) => e.isOrchestrator || /orchestrator/i.test(`${e.label} ${e.modelId}`));
      const isGptOss = grp.entries.length === 1 && /gpt[-_\s]*oss/i.test(grp.cleanBase);
      const isSingleNonThinking = grp.entries.length === 1 && first.supportsThinking === false;
      const isFixedSingleTier = isOrch || isGptOss || isSingleNonThinking;
      const isNeon = grp.entries.some((e) => e.isNeon || /neon/i.test(`${e.label} ${e.modelId}`));
      const effortModelIds = {};
      const effortsSet = new Set();
      for (const e of grp.entries) {
        if (isFixedSingleTier) continue;
        const tier =
          e.effortTier ||
          inferEffortIdFromRaw(`${e.modelId || ''} ${e.label || ''}`, '');
        if (tier && ['low', 'medium', 'high', 'xhigh'].includes(tier)) {
          effortsSet.add(tier);
          if (e.modelId && !effortModelIds[tier]) {
            effortModelIds[tier] = e.modelId;
          }
        }
      }
      const efforts = ['low', 'medium', 'high', 'xhigh'].filter((t) => effortsSet.has(t));
      const supportsEffort = !isFixedSingleTier && efforts.length > 0;
      const displayLabel = supportsEffort ? grp.cleanBase : first.label || grp.cleanBase;
      const baseSlug = slugCatalogModelId(isFixedSingleTier ? displayLabel : grp.cleanBase);
      if (!baseSlug || seenIds.has(baseSlug)) continue;
      seenIds.add(baseSlug);

      const tagTitle = (grp.entries.find((e) => e.tagTitle)?.tagTitle || '').trim();
      const tagDescription = (grp.entries.find((e) => e.tagDescription)?.tagDescription || '').trim();
      const qEntry = grp.entries.find((e) => typeof e.quotaRemainingFraction === 'number');
      const quotaRemainingFraction = qEntry ? qEntry.quotaRemainingFraction : null;
      const isDefault = Boolean(
        activeDefId && grp.entries.some((e) => String(e.modelId || '').toLowerCase() === activeDefId)
      );
      const defaultCliModel = supportsEffort
        ? effortModelIds.high || effortModelIds.xhigh || effortModelIds.medium || effortModelIds.low || first.modelId
        : first.modelId || displayLabel;

      out.push({
        id: baseSlug,
        label: displayLabel,
        shortLabel: displayLabel,
        badge:
          tagTitle ||
          (isNeon
            ? 'Neon'
            : isOrch
              ? 'Auto'
              : efforts.includes('xhigh')
                ? 'XHigh'
                : first.isRecommended
                  ? 'Recommended'
                  : 'Live'),
        tagTitle,
        tagDescription,
        quotaRemainingFraction,
        desc: tagDescription || (isOrch ? 'Antigravity multi-step Orchestrator' : 'Live Antigravity model'),
        cliModel: defaultCliModel,
        supportsEffort,
        efforts,
        isOrchestrator: isOrch,
        isNeon,
        isDefault,
        liveCatalogEntry: first,
        effortModelIds
      });
    }
    return out.length ? out : base;
  }

  function inferEffortIdFromRaw(rawModel = '', effortHint = '') {
    const eff = String(effortHint || '').trim().toLowerCase();
    if (eff === 'low' || eff === 'medium' || eff === 'high' || eff === 'xhigh') return eff;
    const low = String(rawModel || '').toLowerCase();
    if (
      low === 'model_placeholder_m528' ||
      low === 'model_placeholder_m535' ||
      low.includes('(xhigh)') ||
      low.endsWith('-xhigh') ||
      low.includes('· xhigh') ||
      /\sxhigh$/i.test(low)
    ) {
      return 'xhigh';
    }
    if (
      low === 'model_placeholder_m419' ||
      low === 'model_placeholder_m438' ||
      low === 'model_placeholder_m527' ||
      low === 'model_placeholder_m320' ||
      low === 'model_placeholder_m400' ||
      low === 'model_placeholder_m403' ||
      low.includes('(low)') ||
      low.endsWith('-low') ||
      low.includes('· low')
    ) {
      return 'low';
    }
    if (
      low === 'model_placeholder_m418' ||
      low === 'model_placeholder_m437' ||
      low === 'model_placeholder_m526' ||
      low === 'model_placeholder_m319' ||
      low === 'model_placeholder_m401' ||
      low === 'model_placeholder_m404' ||
      low.includes('(medium)') ||
      low.endsWith('-medium') ||
      low.includes('· medium')
    ) {
      return 'medium';
    }
    if (
      low === 'model_placeholder_m417' ||
      low === 'model_placeholder_m427' ||
      low === 'model_placeholder_m525' ||
      low === 'model_placeholder_m318' ||
      low === 'model_placeholder_m322' ||
      low === 'model_placeholder_m402' ||
      low === 'model_placeholder_m405' ||
      low.includes('(high)') ||
      low.endsWith('-high') ||
      low.includes('· high')
    ) {
      return 'high';
    }
    return '';
  }

  function inferModelIdFromRaw(rawModel = '', provider = 'antigravity') {
    // A Codex name is one its own list holds, or none: never guessed from the other providers' names.
    if (/*parity:model_picker_catalog*/ S.providerOfFeature(provider, 'model_picker_catalog') === 'codex') {
      return findCodexCatalogEntry(rawModel)?.id || '';
    }
    const provKey = S.liveProviderOf(provider);
    const low = String(rawModel || '').trim().toLowerCase();
    const effCatalog = getEffectiveModelCatalog(provKey);

    if (/*parity:model_picker_catalog*/ /*codex:own*/ provKey === 'claude') {
      const liveClaudeHit = lookupPwaClaudeCatalogModel(rawModel);
      if (liveClaudeHit && effCatalog.some((m) => m.id === liveClaudeHit.modelId)) {
        return liveClaudeHit.modelId;
      }
      const cleanLow = low.replace(/\[1m\]/gi, '').replace(/\s*\((low|medium|high|xhigh|1m)\)\s*/gi, '').trim();
      const slugMatch = effCatalog.find(
        (m) =>
          m.id.toLowerCase() === cleanLow ||
          String(m.label || '').toLowerCase() === cleanLow ||
          String(m.shortLabel || '').toLowerCase() === cleanLow
      );
      if (slugMatch) return slugMatch.id;
      if (low.includes('fable')) {
        const wantId = fableModelIdOfRaw(low);
        const newestId = newestFableModelId();
        return (
          (
            effCatalog.find((m) => m.id === wantId) ||
            effCatalog.find((m) => m.id === newestId) ||
            effCatalog.find((m) => m.id.includes('fable'))
          )?.id || wantId
        );
      }
      // A name with a version ("Opus 5.5", "claude-sonnet-5-5[1m]") is that version while the picker lists it;
      // only an unversioned or unlisted name falls back to the family's newest below (Opus 5.6 since 2026-12-21).
      const versioned = /\b(opus|sonnet|haiku)[\s-]*(\d+)[.-](\d+)\b/.exec(low);
      if (versioned) {
        const wantId = `claude-${versioned[1]}-${versioned[2]}-${versioned[3]}`;
        if (effCatalog.some((m) => m.id === wantId)) return wantId;
      }
      if (low.includes('haiku')) {
        return effCatalog.find((m) => m.id.includes('haiku'))?.id || '';
      }
      if (low.includes('sonnet')) {
        return effCatalog.find((m) => m.id.includes('sonnet'))?.id || 'claude-sonnet-4-6';
      }
      if (low.includes('opus')) {
        return (
          (
            effCatalog.find((m) => m.id === 'claude-opus-5-6') ||
            effCatalog.find((m) => m.id === 'claude-opus-5-5' || m.id.includes('opus'))
          )?.id || 'claude-opus-5-6'
        );
      }
      return '';
    }

    const liveMatch = lookupPwaLiveCatalogModel(rawModel);
    if (liveMatch) {
      const isOrch = Boolean(liveMatch.isOrchestrator || /orchestrator/i.test(`${liveMatch.modelId} ${liveMatch.label}`));
      const isGptOss = /gpt[-_\s]*oss/i.test(`${liveMatch.modelId} ${liveMatch.label}`);
      const candId = slugCatalogModelId(
        isOrch || isGptOss ? liveMatch.label || liveMatch.baseLabel : stripEffortSuffixForCatalog(liveMatch.baseLabel || liveMatch.label)
      );
      if (candId && effCatalog.some((m) => m.id === candId)) {
        return candId;
      }
    }
    if (effCatalog.length) {
      if (
        low === 'model_placeholder_m667' ||
        low === 'model_placeholder_m669' ||
        low === 'gemini-pro-orchestrator' ||
        low === 'gemini-flash-worker-agy' ||
        (low.includes('orchestrator') && low.includes('carbon'))
      ) {
        const hit = effCatalog.find((m) => m.id === 'orchestrator-carbon');
        if (hit) return hit.id;
      }
      if (low === 'model_placeholder_m681' || (low.includes('orchestrator') && low.includes('argon'))) {
        const hit = effCatalog.find((m) => m.id === 'orchestrator-argon');
        if (hit) return hit.id;
      }
      if (low === 'model_placeholder_m537' || (low.includes('orchestrator') && low.includes('neon'))) {
        const hit = effCatalog.find((m) => m.id === 'orchestrator-neon');
        if (hit) return hit.id;
      }
      const exactCatHit = effCatalog.find((m) => {
        if (m.id.toLowerCase() === low || String(m.label || '').toLowerCase() === low) return true;
        if (String(m.cliModel || '').toLowerCase() === low) return true;
        if (m.effortModelIds && Object.values(m.effortModelIds).some((v) => String(v || '').toLowerCase() === low)) {
          return true;
        }
        return false;
      });
      if (exactCatHit) return exactCatHit.id;
    }
    // Gemini 3.8 Flash and Gemini 4 Argon left Antigravity's picker on 2026-12-13 (agy.exe refuses them): a name for
    // one the catalog no longer lists stands for Gemini 4 Carbon, so a session, saved pick or plan naming it keeps its
    // tier on Carbon, as the PC sends it (theo-hub remote.js retiredAntigravityModelFailover).
    const retiredStandInId = () =>
      effCatalog.find((m) => m.id === 'gemini-4-carbon')?.id ||
      effCatalog.find((m) => m.id.includes('carbon') && !m.isOrchestrator)?.id ||
      '';
    if (
      low === 'model_placeholder_m318' ||
      low === 'model_placeholder_m319' ||
      low === 'model_placeholder_m320' ||
      low === 'model_placeholder_m322' ||
      low.includes('3.8') ||
      low.includes('flash')
    ) {
      return effCatalog.find((m) => m.id.includes('flash'))?.id || retiredStandInId() || 'gemini-3.8-flash';
    }
    if (
      low === 'model_placeholder_m417' ||
      low === 'model_placeholder_m418' ||
      low === 'model_placeholder_m419' ||
      (low.includes('argon') &&
        !low.includes('orchestrator') &&
        !low.includes('carbon') &&
        !low.includes('hydrogen'))
    ) {
      return (
        effCatalog.find((m) => m.id.includes('argon') && !m.isOrchestrator)?.id || retiredStandInId() || 'gemini-4-argon'
      );
    }
    if (
      low === 'model_placeholder_m427' ||
      low === 'model_placeholder_m437' ||
      low === 'model_placeholder_m438' ||
      (low.includes('carbon') && !low.includes('orchestrator'))
    ) {
      return effCatalog.find((m) => m.id.includes('carbon') && !m.isOrchestrator)?.id || '';
    }
    if (
      low === 'model_placeholder_m525' ||
      low === 'model_placeholder_m526' ||
      low === 'model_placeholder_m527' ||
      low === 'model_placeholder_m528' ||
      low.includes('hydrogen')
    ) {
      return effCatalog.find((m) => m.id.includes('hydrogen'))?.id || '';
    }
    if (
      low === 'model_placeholder_m532' ||
      low === 'model_placeholder_m533' ||
      low === 'model_placeholder_m534' ||
      low === 'model_placeholder_m535' ||
      (low.includes('neon') && !low.includes('orchestrator'))
    ) {
      return effCatalog.find((m) => m.id.includes('neon') && !m.isOrchestrator)?.id || '';
    }
    if (
      low === 'model_placeholder_m400' ||
      low === 'model_placeholder_m401' ||
      low === 'model_placeholder_m402' ||
      low.includes('opus-5-5') ||
      low.includes('opus 5.5')
    ) {
      return effCatalog.find((m) => m.id.includes('opus'))?.id || '';
    }
    if (
      low === 'model_placeholder_m403' ||
      low === 'model_placeholder_m404' ||
      low === 'model_placeholder_m405' ||
      low.includes('sonnet-5-5') ||
      low.includes('sonnet 5.5')
    ) {
      return effCatalog.find((m) => m.id.includes('sonnet'))?.id || '';
    }
    if (low === 'model_openai_gpt_oss_120b_medium' || low.includes('gpt-oss-120b')) {
      return effCatalog.find((m) => m.id.includes('gpt-oss'))?.id || '';
    }
    return '';
  }

  function normalizeDisplayModel(rawModel, provider = 'antigravity', effortHint = '') {
    // A Codex model keeps the name Codex gives it (its list's label when it is on the list).
    if (/*parity:model_picker_catalog*/ S.providerOfFeature(provider, 'model_picker_catalog') === 'codex') {
      const raw = String(rawModel || '').trim();
      return findCodexCatalogEntry(raw)?.label || raw || 'Codex';
    }
    const provKey = S.liveProviderOf(provider);
    const s = String(rawModel || '').trim();
    const low = s.toLowerCase();
    const effId = inferEffortIdFromRaw(s, effortHint) || 'high';
    const effCap = formatEffortWord(effId) || 'High';
    if (/*parity:model_picker_catalog*/ /*codex:own*/ provKey === 'antigravity') {
      if (low === 'model_placeholder_m537' || (low.includes('orchestrator') && low.includes('neon'))) {
        return 'Orchestrator (Neon)';
      }
      if (
        low === 'model_placeholder_m667' ||
        low === 'model_placeholder_m669' ||
        low === 'gemini-pro-orchestrator' ||
        low === 'gemini-flash-worker-agy' ||
        (low.includes('orchestrator') && low.includes('carbon'))
      ) {
        return 'Orchestrator (Carbon)';
      }
      if (low === 'model_placeholder_m681' || (low.includes('orchestrator') && low.includes('argon'))) {
        return 'Orchestrator (Argon)';
      }
      if (low.includes('orchestrator')) {
        return s;
      }
      if (
        low === 'model_placeholder_m400' ||
        low === 'model_placeholder_m401' ||
        low === 'model_placeholder_m402' ||
        low.includes('opus-5-5') ||
        low.includes('opus 5.5')
      ) {
        return `Claude Opus 5.5 (${effCap})`;
      }
      if (
        low === 'model_placeholder_m403' ||
        low === 'model_placeholder_m404' ||
        low === 'model_placeholder_m405' ||
        low.includes('sonnet-5-5') ||
        low.includes('sonnet 5.5')
      ) {
        return `Claude Sonnet 5.5 (${effCap})`;
      }
      if (low === 'model_openai_gpt_oss_120b_medium' || low.includes('gpt-oss-120b')) {
        return 'GPT-OSS 120B (Medium)';
      }
      if (low === 'model_placeholder_m535' || (low.includes('neon') && low.includes('xhigh'))) {
        return 'Gemini 4 Neon (XHigh)';
      }
      if (
        low === 'model_placeholder_m532' ||
        low === 'model_placeholder_m533' ||
        low === 'model_placeholder_m534' ||
        low.includes('neon')
      ) {
        return `Gemini 4 Neon (${effCap})`;
      }
      if (
        low === 'model_placeholder_m427' ||
        low === 'model_placeholder_m437' ||
        low === 'model_placeholder_m438' ||
        low.includes('carbon')
      ) {
        return `Gemini 4 Carbon (${effCap})`;
      }
      if (low === 'model_placeholder_m528' || (low.includes('hydrogen') && low.includes('xhigh'))) {
        return 'Gemini 4 Hydrogen (XHigh)';
      }
      if (
        low === 'model_placeholder_m525' ||
        low === 'model_placeholder_m526' ||
        low === 'model_placeholder_m527' ||
        low.includes('hydrogen')
      ) {
        return `Gemini 4 Hydrogen (${effCap})`;
      }
      if (
        low === 'model_placeholder_m318' ||
        low === 'model_placeholder_m319' ||
        low === 'model_placeholder_m320' ||
        low === 'model_placeholder_m322' ||
        low.includes('3.8') ||
        low.includes('flash')
      ) {
        return `Gemini 3.8 Flash (${effCap})`;
      }
      if (
        low === 'model_placeholder_m417' ||
        low === 'model_placeholder_m418' ||
        low === 'model_placeholder_m419' ||
        low.includes('argon')
      ) {
        return `Gemini 4 Argon (${effCap})`;
      }
      // No model, or a generic Gemini name: the PC's default Gemini, Carbon (Argon until it was retired 2026-12-13).
      if (!s || low === 'gemini' || /*parity:not_a_provider*/ low === 'antigravity' || low.includes('3.1')) {
        return `Gemini 4 Carbon (${effCap})`;
      }
      const liveMatch = lookupPwaLiveCatalogModel(s);
      if (liveMatch) {
        const cleanBase = String(stripEffortSuffixForCatalog(liveMatch.baseLabel || liveMatch.label) || s).trim();
        if (liveMatch.supportsThinking === false || liveMatch.isOrchestrator || /orchestrator/i.test(cleanBase)) {
          return liveMatch.label || cleanBase;
        }
        return `${cleanBase} (${effCap})`;
      }
      return s;
    }
    const explicitEff = inferEffortIdFromRaw(s, effortHint);
    const explicitWord = formatEffortWord(explicitEff);
    const claudeSuffix = explicitWord ? ` (${explicitWord})` : '';
    const liveClaudeMatch = lookupPwaClaudeCatalogModel(s);
    if (liveClaudeMatch && liveClaudeMatch.label) {
      return `${liveClaudeMatch.label}${claudeSuffix}`;
    }
    if (low.includes('opus-4-7') || low.includes('opus 4.7')) {
      return `Claude Opus 4.7 (1M)${claudeSuffix}`;
    }
    if (low.includes('opus-5-6') || low.includes('opus 5.6')) return `Claude Opus 5.6${claudeSuffix}`;
    if (low.includes('sonnet-5-6') || low.includes('sonnet 5.6')) return `Claude Sonnet 5.6${claudeSuffix}`;
    if (low.includes('opus-5-5') || low.includes('opus 5.5')) return `Claude Opus 5.5${claudeSuffix}`;
    if (low.includes('sonnet-5-5') || low.includes('sonnet 5.5')) return `Claude Sonnet 5.5${claudeSuffix}`;
    if (low.includes('haiku-5-5') || low.includes('haiku 5.5')) return `Claude Haiku 5.5${claudeSuffix}`;
    if (low.includes('fable')) return `${fableLabelOfRaw(low)}${claudeSuffix}`;
    if (low.includes('sonnet-4-6') || low.includes('sonnet 4.6') || low.includes('sonnet')) {
      return `Claude Sonnet 4.6${claudeSuffix}`;
    }
    if (!s || /*parity:not_a_provider*/ low === 'claude' || low.includes('opus')) {
      return `Claude Opus 5.6${claudeSuffix}`;
    }
    if (low.includes('haiku')) return `Claude Haiku 4.5${claudeSuffix}`;
    return s;
  }

  function inferDefaultContextLimit(provider, modelLabel = '') {
    const low = String(modelLabel || '').trim().toLowerCase();
    if (/*parity:context_window_meter*/ provider === 'claude') {
      const liveClaude = lookupPwaClaudeCatalogModel(modelLabel);
      if (liveClaude && Number(liveClaude.contextLimit || 0) > 0) {
        return Number(liveClaude.contextLimit);
      }
      if (
        low.includes('[1m]') ||
        low.includes('1m') ||
        low.includes('fable') ||
        low.includes('mythos') ||
        low.includes('opus-4-7') ||
        low.includes('opus 4.7') ||
        low.includes('opus-4-8') ||
        low.includes('opus 4.8') ||
        low.includes('sonnet-5') ||
        low.includes('sonnet 5') ||
        low.includes('opus-5') ||
        low.includes('opus 5') ||
        /\b5\.[0-9]/.test(low)
      ) {
        return 1000000;
      }
      if (
        low.includes('4.5') ||
        low.includes('4-5') ||
        low.includes('4.6') ||
        low.includes('4-6') ||
        low.includes('haiku')
      ) {
        return 200000;
      }
      return 1000000;
    }
    if (!low) return 512000;
    const isExplicit200k = /(?:^|[^a-z0-9])200k(?:[^a-z0-9]|$)/.test(low);
    const isClaudeLike = !isExplicit200k && /(?:^|[^a-z0-9])(model_placeholder_m40[0-5]|claude|opus|sonnet)(?:[^a-z0-9]|$)/.test(low);
    if (isExplicit200k) return 200000;
    const liveEntry = lookupPwaLiveCatalogModel(modelLabel);
    const liveSoft = liveEntry ? Number(liveEntry.softCompactionTargetTokens || liveEntry.maxContextTokens || 0) : 0;
    if (liveSoft > 0) {
      const combined = `${low} ${String(liveEntry?.label || '')} ${String(liveEntry?.modelId || '')}`.toLowerCase();
      const isExplicit200kEntry =
        (isClaudeLike || liveEntry?.isClaudeLike) && /(?:^|[^a-z0-9])200k(?:[^a-z0-9]|$)/.test(combined);
      const isUnqualifiedHardware1M =
        !isClaudeLike &&
        !liveEntry?.isClaudeLike &&
        Boolean(liveEntry?.isFirstPartyGemini) &&
        (liveSoft === 1000000 || liveSoft === 1048576) &&
        !/(?:^|[^a-z0-9])(1m|2m)(?:[^a-z0-9]|$)/.test(combined);
      if (isExplicit200kEntry) {
        return liveSoft <= 200000 ? liveSoft : 200000;
      }
      if (isClaudeLike || liveEntry?.isClaudeLike) {
        return isUnqualifiedHardware1M ? 840000 : Math.max(840000, liveSoft);
      }
      if (
        !isUnqualifiedHardware1M &&
        Boolean(liveEntry?.isFirstPartyGemini) &&
        liveSoft === 256000 &&
        !/(?:^|[^a-z0-9])(128k|200k|256k)(?:[^a-z0-9]|$)/.test(combined)
      ) {
        return 512000;
      }
      if (!isUnqualifiedHardware1M) {
        return liveSoft;
      }
    }
    if (/(?:^|[^a-z0-9])1m(?:[^a-z0-9]|$)/.test(low)) return 1000000;
    if (/(?:^|[^a-z0-9])2m(?:[^a-z0-9]|$)/.test(low)) return 2000000;
    if (/(?:^|[^a-z0-9])900k(?:[^a-z0-9]|$)/.test(low)) return 900000;
    if (/(?:^|[^a-z0-9])840k(?:[^a-z0-9]|$)/.test(low)) return 840000;
    if (/(?:^|[^a-z0-9])512k(?:[^a-z0-9]|$)/.test(low)) return 512000;
    if (/(?:^|[^a-z0-9])256k(?:[^a-z0-9]|$)/.test(low)) return 256000;
    if (/(?:^|[^a-z0-9])128k(?:[^a-z0-9]|$)/.test(low) || /gpt[-_\s]*oss[-_\s]*120b|model_openai_gpt_oss_120b/.test(low)) return 128000;
    if (isClaudeLike) return 840000;
    return 512000;
  }

  function resolveDisplayContextMetrics(provKey, modelLabel, rawUsed, rawLimit, isNewDraft = false, rawHardMax = 0) {
    const defaultLim = inferDefaultContextLimit(provKey, modelLabel);
    const liveEntry = /*parity:context_window_meter*/ provKey === 'antigravity' ? lookupPwaLiveCatalogModel(modelLabel) : null;
    const parsedLim = Number(rawLimit);
    const numLim = Number.isFinite(parsedLim) ? parsedLim : 0;
    const upgradeClaude1M = /*parity:context_window_meter*/ provKey === 'claude' && numLim === 200000 && defaultLim === 1000000;
    const upgradeAgyHigher = /*parity:context_window_meter*/ provKey === 'antigravity' && numLim === 256000 && defaultLim > 256000;
    const limitTokens =
      upgradeClaude1M || upgradeAgyHigher
        ? defaultLim
        : numLim > 0
          ? numLim
          : defaultLim;
    const lowModel = String(modelLabel || '').trim().toLowerCase();
    const isClaudeLike = /(?:^|[^a-z0-9])(model_placeholder_m40[0-5]|claude|opus|sonnet)(?:[^a-z0-9]|$)/.test(lowModel);
    const isThirdParty = /(?:^|[^a-z0-9])(gpt|openai|o1|o3|o4|deepseek|llama|qwen|mistral|grok|kimi|glm|command|nemotron)(?:[^a-z0-9]|$)/.test(lowModel);
    const isFirstPartyGemini =
      /*parity:context_window_meter*/ provKey === 'antigravity' &&
      !isClaudeLike &&
      !isThirdParty &&
      (liveEntry
        ? Boolean(liveEntry.isFirstPartyGemini)
        : !lowModel ||
          /(?:^|[^a-z0-9])(gemini|orchestrator|carbon|hydrogen|argon|flash)(?:[^a-z0-9]|$)/.test(lowModel) ||
          /^model_placeholder_m\d+$/.test(lowModel));
    const hardMaxTokens = Math.max(
      limitTokens,
      Number(rawHardMax || 0) ||
        Number(liveEntry?.hardMaxTokens || liveEntry?.maxContextTokens || 0) ||
        (isFirstPartyGemini && limitTokens <= 512000 ? 1000000 : limitTokens)
    );
    const parsedUsed = Number(rawUsed);
    const safeUsed = Number.isFinite(parsedUsed) ? parsedUsed : 0;
    const usedTokens = isNewDraft ? 0 : Math.max(0, Math.round(safeUsed));
    const pct =
      !isNewDraft && usedTokens > 0
        ? Math.min(100, Math.max(1, Math.round((usedTokens / Math.max(1, limitTokens)) * 100)))
        : 0;
    const remainingTokens = Math.max(0, limitTokens - usedTokens);
    const overrunTokens = Math.max(0, usedTokens - limitTokens);
    const isSoftOverrun = Boolean(
      !isNewDraft &&
        /*parity:context_window_meter*/ provKey === 'antigravity' &&
        overrunTokens > 0 &&
        hardMaxTokens > limitTokens &&
        usedTokens < Math.round(hardMaxTokens * 0.95)
    );
    const overrunArcPct = isSoftOverrun
      ? Math.min(
          100,
          Math.max(
            6,
            Math.round((overrunTokens / Math.max(1, hardMaxTokens - limitTokens)) * 100)
          )
        )
      : 0;
    return {
      usedTokens,
      limitTokens,
      hardMaxTokens,
      pct,
      remainingTokens,
      overrunTokens,
      isSoftOverrun,
      overrunArcPct
    };
  }

  // The model a session's replies came from. The PC's row `model` is the model the session is set to: a pick from
  // the phone shows there until a newer reply (theo-hub relay_keepalive.cjs / remote.js), so the PC also sends the
  // transcript's own model as `ranModel` (theo-hub data.js). An older PC sends no ranModel: then the PC's `model`,
  // kept in hostModel while this page shows a pick over the row (setSessionModelConfig, sidebar.js
  // applyPendingLocalOverrides; transport.js rebuilds every list from the PC's word again).
  function rowRanModel(row) {
    return String(row?.ranModel || row?.hostModel || row?.model || '').trim();
  }

  // The PC's word on the model a session is set to (a pick made on another device included), under any pick this
  // page lays over the row: what the composer offers when no pick of this page's stands.
  function rowPcModel(row) {
    return String(row?.hostModel || row?.model || '').trim();
  }

  // One key per model, whatever form its name takes ("Fable 5.2 (XHigh)", "claude-fable-5-2").
  function modelPickKey(raw, provKey = 'claude') {
    const s = String(raw || '').trim();
    if (!s) return '';
    return inferModelIdFromRaw(s, provKey) || normalizeCatalogLookupKey(stripEffortSuffixForCatalog(s));
  }

  function isOrchestratorModelRaw(raw) {
    const s = String(raw || '').trim();
    if (!s) return false;
    return /(?:^|[^a-z0-9])orchestrator(?:[^a-z0-9]|$)|^(?:model_placeholder_m(?:667|669|681|537)|gemini-pro-orchestrator(?:-neon)?)$/i.test(
      s
    );
  }

  // A model picked for a session's next message (prefs.threadModelConfig) stands until the session runs on a model
  // other than the one it ran when the pick was made: the pick went out with a message, or the session changed model
  // elsewhere. The PC dates a row's model by its last reply (theo-hub store.js), so a newer date alone is no change: a
  // pick made while replies were still coming was dropped at the next one and the next message went out on the model
  // that was running (owner 2026-12-12: "there is an issue with model selector"). For an orchestrator launch
  // (Orchestrator (Carbon)), Antigravity records every reply under its planner/worker sub-model (Neon / Hydrogen):
  // once the PC reports `row.orchestratorModel` matching the launch it settles into the PC's row model, while against
  // an older PC that echoes Neon/Hydrogen as `row.model` the orchestrator launch stays active.
  function savedSessionModelPick(row, provKey = 'claude', tidArg = '') {
    const tid = String(tidArg || row?.id || '').trim();
    const cfgMap = S.prefs?.threadModelConfig;
    const saved = tid && cfgMap && typeof cfgMap === 'object' ? cfgMap[tid] || null : null;
    if (!saved || typeof saved !== 'object') return null;
    // (A Codex session's pick is read by the same rule: Codex's models are its own list, Codex plan Phase 5.)
    const cleanProv = S.providerOfFeature(provKey, 'model_picker_catalog');
    const pickRaw = String(saved.modelId || saved.customModel || '').trim();
    const pickKey = modelPickKey(pickRaw, cleanProv);
    const isOrchPick =
      /*parity:neon_default_model_guard*/ cleanProv === 'antigravity' && isOrchestratorModelRaw(pickRaw);
    const serverAt = Number(row?.modelUpdatedAt || 0);
    const savedEff = String(saved.effort || '').trim().toLowerCase();
    const rowEff = String(row?.effort || '').trim().toLowerCase();
    const effortMatches = !savedEff || !rowEff || savedEff === rowEff;
    if (
      isOrchPick &&
      serverAt > 0 &&
      serverAt > Number(saved.updatedAt || 0) &&
      row?.orchestratorModel
    ) {
      if (modelPickKey(row.orchestratorModel, cleanProv) === pickKey) {
        return effortMatches ? null : saved;
      }
      return null;
    }
    if (!(serverAt > 0 && serverAt > Number(saved.updatedAt || 0))) return saved;
    if (isOrchPick && saved.orchestratorLaunched === true) {
      const pcRaw = rowPcModel(row);
      const ranRaw = rowRanModel(row);
      const pcIsOrchEchoOrSame =
        !pcRaw ||
        modelPickKey(pcRaw, cleanProv) === pickKey ||
        /neon|hydrogen|^gemini$/i.test(pcRaw);
      const ranIsOrchReply =
        !ranRaw || /neon|hydrogen|^gemini$/i.test(ranRaw) || modelPickKey(ranRaw, cleanProv) === pickKey;
      return pcIsOrchEchoOrSame && ranIsOrchReply ? saved : null;
    }
    // Read through modelPickKey: a key saved before Argon / 3.8 Flash were retired ('gemini-3.8-flash') reads as the
    // key the same model has now (Carbon), so the pick is compared like for like; a current key comes back as it was.
    const ranAtPick = modelPickKey(String(saved.ranModelAtPick || '').trim(), cleanProv);
    if (!ranAtPick) return null;
    if (!pickKey || pickKey === ranAtPick) return null;
    return modelPickKey(rowRanModel(row), cleanProv) === ranAtPick ? saved : null;
  }

  function shouldShowSessionNeonPill(row, provKeyArg = '') {
    if (!row || !row.id || row.archived || row.draft) return false;
    const provKey = provKeyArg || S.providerOfFeature(row.provider, 'provider_ui_label');
    if (/*parity:neon_default_model_guard*/ provKey !== 'antigravity') return false;
    const savedPick = savedSessionModelPick(row, 'antigravity');
    if (savedPick) {
      const cfg = getEffectiveSessionModelConfig(row, 'antigravity', false);
      const pickedLbl = String(cfg?.displayLabel || savedPick.customModel || savedPick.modelId || '');
      return /neon/i.test(pickedLbl) && !isOrchestratorModelRaw(pickedLbl);
    }
    const pcModel = rowPcModel(row);
    if (isOrchestratorModelRaw(row.orchestratorModel) || isOrchestratorModelRaw(pcModel)) {
      return false;
    }
    if (row.ranModel && pcModel) {
      return /neon/i.test(pcModel);
    }
    return Boolean(row.neonWarning || /neon/i.test(pcModel));
  }

  // A Codex session's model, from Codex's own list: the pick saved for the session (or the new draft), else the model
  // the session runs on, else for a new session the owner's last Codex pick or Codex's default. A model the list does
  // not hold (a session of an older Codex) is shown by its own name and left to Codex (nothing is sent as the model).
  function getCodexSessionModelConfig(activeRow, isNewDraft, opts = null) {
    const catalog = codexPickerCatalog();
    const rawTid = !isNewDraft ? String(activeRow?.id || S.prefs.selectedThreadId || '').trim() : '';
    const isDraft = Boolean(isNewDraft || !rawTid || rawTid === '__new__' || rawTid === '__home__');
    const saved = !isDraft ? savedSessionModelPick(activeRow, 'codex', rawTid) : null;
    // opts.draftOverride (resolvePhoneDraftChoice): the draft's choice as given, in place of the open draft's own.
    const ovSrc = opts && Object.prototype.hasOwnProperty.call(opts, 'draftOverride') ? opts.draftOverride : S.newDraftModelOverride;
    const draftOv = isDraft && ovSrc && /*parity:model_picker_catalog*/ ovSrc.provider === 'codex' ? ovSrc : null;
    const rowModel = isDraft ? '' : rowPcModel(activeRow);
    const picked = findCodexCatalogEntry(saved?.modelId || saved?.customModel, catalog) || findCodexCatalogEntry(draftOv?.modelId || draftOv?.customModel, catalog);
    const defaultEntry = catalog.find((m) => m.isDefault) || catalog[0];
    const entry =
      picked ||
      (isDraft
        ? findCodexCatalogEntry(S.prefs.selectedModelByProvider?.codex, catalog) || defaultEntry
        : findCodexCatalogEntry(rowModel, catalog)) ||
      null;
    const allowed = entry ? entry.efforts : [];
    const want = [saved?.effort, draftOv?.effort, isDraft ? '' : activeRow?.effort, S.prefs.selectedThinkingEffort?.codex, entry?.defaultEffort]
      .map((e) => String(e || '').trim().toLowerCase())
      .find((e) => e && allowed.includes(e));
    const effortEntry = want ? THINKING_EFFORT_LEVELS.find((e) => e.id === want) || null : null;
    const baseLabel = entry ? entry.label : rowModel || 'Codex';
    const displayLabel = effortEntry ? `${baseLabel} (${effortEntry.label})` : baseLabel;
    return {
      provider: 'codex',
      isNonCatalog: !entry,
      customModel: entry ? '' : rowModel,
      modelId: entry ? entry.id : '',
      // What the PC asks Codex for: the model's engine name, or nothing (Codex's own choice for the session).
      cliModel: entry ? entry.cliModel || '' : '',
      supportsEffort: allowed.length > 0,
      efforts: allowed,
      effort: effortEntry ? effortEntry.id : '',
      effortLabel: effortEntry ? effortEntry.label : '',
      modelEntry: entry,
      displayLabel,
      compactLabel: effortEntry ? `${entry ? entry.shortLabel || entry.label : baseLabel} · ${effortEntry.label}` : baseLabel
    };
  }

  // opts.draftOverride: read a new draft against this choice (null: none) in place of S.newDraftModelOverride, so a
  // caller can ask "what would this draft run on" without touching the open draft (resolvePhoneDraftChoice).
  function getEffectiveSessionModelConfig(activeRow = null, provKey = 'antigravity', isNewDraft = false, opts = null) {
    if (/*parity:model_picker_catalog*/ S.providerOfFeature(provKey, 'model_picker_catalog') === 'codex') {
      return getCodexSessionModelConfig(activeRow, isNewDraft, opts);
    }
    const draftOvSrc =
      opts && Object.prototype.hasOwnProperty.call(opts, 'draftOverride') ? opts.draftOverride : S.newDraftModelOverride;
    const cleanProv = S.liveProviderOf(provKey);
    const catalog = getEffectiveModelCatalog(cleanProv);
    const rawTid = !isNewDraft ? String(activeRow?.id || S.prefs.selectedThreadId || '').trim() : '';
    const isEffectiveDraft = Boolean(isNewDraft || !rawTid || rawTid === '__new__' || rawTid === '__home__');
    const tid = isEffectiveDraft ? '' : rawTid;
    const savedThreadCfg = tid ? savedSessionModelPick(activeRow, cleanProv, tid) : null;
    const savedCustomModel = String(savedThreadCfg?.customModel || '').trim();
    const savedScopedEntry =
      !isEffectiveDraft && savedThreadCfg
        ? resolveScopedModelEntry(cleanProv, savedThreadCfg.modelId || savedCustomModel, catalog)
        : null;
    const savedCatalogMatch = Boolean(savedThreadCfg && savedScopedEntry);

    const draftOvRaw =
      isEffectiveDraft && draftOvSrc && draftOvSrc.provider === cleanProv
        ? draftOvSrc
        : null;
    const draftOvModelEntry = draftOvRaw
      ? resolveScopedModelEntry(cleanProv, draftOvRaw.modelId || draftOvRaw.customModel, catalog)
      : null;
    const draftCustomModel = !draftOvModelEntry ? String(draftOvRaw?.customModel || '').trim() : '';
    const draftOv =
      draftOvRaw && !draftOvRaw.autoPrestageOnly && (draftOvModelEntry || draftCustomModel)
        ? draftOvRaw
        : null;

    const rawRowModel = draftCustomModel || savedCustomModel || rowPcModel(activeRow);
    const inferredRowModelId = inferModelIdFromRaw(rawRowModel, cleanProv);
    const inferredRowEffort = inferEffortIdFromRaw(rawRowModel, draftOv?.effort || activeRow?.effort || '');
    const rowOrchEntry =
      !isEffectiveDraft &&
      !savedCatalogMatch &&
      /*parity:neon_default_model_guard*/ cleanProv === 'antigravity' &&
      isOrchestratorModelRaw(rawRowModel)
        ? resolveScopedModelEntry(cleanProv, inferredRowModelId || rawRowModel, catalog)
        : null;

    const isNonCatalogSessionModel =
      Boolean(draftCustomModel) ||
      (!isEffectiveDraft &&
        !savedCatalogMatch &&
        !rowOrchEntry &&
        (Boolean(savedCustomModel) ||
          (!inferredRowModelId &&
            Boolean(rawRowModel) &&
            !/gemini\s*3\.1|antigravity|^gemini$/i.test(rawRowModel))));

    const defaultModelObj = catalog.find((m) => m.isDefault) || catalog[0];
    let modelId =
      (savedCatalogMatch && savedScopedEntry.id) ||
      (rowOrchEntry && rowOrchEntry.id) ||
      (inferredRowModelId && catalog.some((m) => m.id === inferredRowModelId) && inferredRowModelId) ||
      (S.prefs.selectedModelByProvider &&
        catalog.some((m) => m.id === S.prefs.selectedModelByProvider[cleanProv]) &&
        S.prefs.selectedModelByProvider[cleanProv]) ||
      defaultModelObj.id;

    // If the user explicitly changed their thread config (and server isn't newer), honor it over generic server defaults
    if (savedCatalogMatch) {
      modelId = savedScopedEntry.id;
    } else if (draftOv && draftOvModelEntry) {
      modelId = draftOvModelEntry.id;
    } else if (rowOrchEntry) {
      modelId = rowOrchEntry.id;
    } else if (
      isEffectiveDraft ||
      !rawRowModel ||
      /gemini\s*3\.1|antigravity|^gemini$/i.test(rawRowModel)
    ) {
      const prefMod = S.prefs.selectedModelByProvider?.[cleanProv];
      // The desktop picker used to save Opus 5.5 as an explicit provider preference.
      // It is now hidden on 5.6 hosts. Keep versioned chat and draft picks above intact.
      const oldOpusDefault = isEffectiveDraft && prefMod === 'claude-opus-5-5' && defaultModelObj.id === 'claude-opus-5-6';
      modelId = !oldOpusDefault && catalog.some((m) => m.id === prefMod) ? prefMod : defaultModelObj.id;
    }

    const modelEntry =
      (draftOv && !savedCatalogMatch && draftOvModelEntry) ||
      (savedCatalogMatch && savedScopedEntry) ||
      rowOrchEntry ||
      catalog.find((m) => m.id === modelId) ||
      defaultModelObj;
    const modelSupportsEffort =
      (isNonCatalogSessionModel && !isOrchestratorModelRaw(rawRowModel)) ||
      (modelEntry?.supportsEffort !== false &&
        (!Array.isArray(modelEntry?.efforts) || modelEntry.efforts.length > 0));
    const allowedEfforts =
      !isNonCatalogSessionModel && Array.isArray(modelEntry?.efforts) && modelEntry.efforts.length > 0
        ? modelEntry.efforts
        : ['low', 'medium', 'high', 'xhigh'];

    let effort = '';
    if (modelSupportsEffort) {
      const validEffs = new Set(allowedEfforts);
      const savedEff = String(savedThreadCfg?.effort || '').toLowerCase();
      const draftEff = String(draftOv?.effort || '').toLowerCase();
      const prefEff = String(S.prefs.selectedThinkingEffort?.[cleanProv] || '').toLowerCase();
      const catalogDefaultEff =
        /*parity:model_picker_catalog*/ /*codex:own*/ cleanProv === 'claude' && modelEntry?.defaultEffort
          ? String(modelEntry.defaultEffort).toLowerCase()
          : '';
      effort = isNonCatalogSessionModel
        ? (validEffs.has(savedEff) && savedEff) ||
          (validEffs.has(draftEff) && draftEff) ||
          (validEffs.has(inferredRowEffort) && inferredRowEffort) ||
          (validEffs.has(prefEff) && prefEff) ||
          'high'
        : (validEffs.has(savedEff) && savedEff) ||
          (validEffs.has(draftEff) && draftEff) ||
          (validEffs.has(inferredRowEffort) && inferredRowEffort) ||
          (validEffs.has(prefEff) && prefEff) ||
          (validEffs.has(catalogDefaultEff) && catalogDefaultEff) ||
          (validEffs.has('high') ? 'high' : allowedEfforts[allowedEfforts.length - 1] || 'high');
    }

    const effortEntry = modelSupportsEffort
      ? THINKING_EFFORT_LEVELS.find((e) => e.id === effort) || THINKING_EFFORT_LEVELS[2]
      : null;
    const displayLabel = isNonCatalogSessionModel
      ? normalizeDisplayModel(rawRowModel, cleanProv, effortEntry?.id || 'high')
      : !modelSupportsEffort
        ? modelEntry.label
        : `${modelEntry.label} (${effortEntry.label})`;
    const compactLabel = isNonCatalogSessionModel
      ? displayLabel.replace(/\s*\((Low|Medium|High|XHigh)\)$/i, ' · $1')
      : !modelSupportsEffort
        ? modelEntry.shortLabel || modelEntry.label
        : `${modelEntry.shortLabel || modelEntry.label} · ${effortEntry.label}`;
    return {
      provider: cleanProv,
      isNonCatalog: isNonCatalogSessionModel,
      customModel: isNonCatalogSessionModel ? rawRowModel : '',
      modelId: isNonCatalogSessionModel ? '' : modelEntry.id,
      cliModel: isNonCatalogSessionModel
        ? displayLabel || rawRowModel
        : !modelSupportsEffort
          ? modelEntry.cliModel || modelEntry.id
          : (modelEntry.effortModelIds && modelEntry.effortModelIds[effortEntry.id]) ||
            modelEntry.cliModel ||
            modelEntry.id,
      supportsEffort: modelSupportsEffort,
      efforts: modelSupportsEffort ? allowedEfforts : [],
      effort: effortEntry ? effortEntry.id : '',
      effortLabel: effortEntry ? effortEntry.label : '',
      modelEntry: isNonCatalogSessionModel ? null : modelEntry,
      displayLabel,
      compactLabel
    };
  }

  function setSessionModelConfig({
    modelId,
    effort,
    customModel = '',
    provider,
    threadId,
    persistProviderDefault = true,
    accountId = '',
    clearAccountPin = false,
    fromPhasePlanModel = false
  } = {}) {
    const rawTidArg = String(threadId || '').trim();
    const targetTidArg = rawTidArg === '__new__' || rawTidArg === '__home__' ? '' : rawTidArg;
    const rawLookupTid = targetTidArg || String(S.prefs.selectedThreadId || '').trim();
    const isNewDraft = !targetTidArg && (S.isNewSessionMode() || !rawLookupTid || rawLookupTid === '__new__' || rawLookupTid === '__home__');
    const lookupTid = isNewDraft ? '' : rawLookupTid;
    const activeRow = !isNewDraft
      ? (S.appState?.rows || []).find((r) => r && r.id === lookupTid)
      : null;
    const cleanProv =
      S.sessionProviderOf(provider || (isNewDraft ? S.newSessionProviderOfMode(S.prefs.composerMode) || 'antigravity' : activeRow?.provider));
    const current = getEffectiveSessionModelConfig(activeRow, cleanProv, isNewDraft);
    const catalog = getEffectiveModelCatalog(cleanProv);
    const draftPrevModelId =
      isNewDraft &&
      !modelId &&
      S.newDraftModelOverride?.provider === cleanProv &&
      !S.newDraftModelOverride?.autoPrestageOnly
        ? String(S.newDraftModelOverride.modelId || '').trim()
        : '';
    const effReqModelId = String(modelId || draftPrevModelId || '').trim();
    const exactCatalogMatch = Boolean(effReqModelId && catalog.some((m) => m.id === effReqModelId));
    const scopedModelObj =
      effReqModelId && (persistProviderDefault === false || Boolean(draftPrevModelId))
        ? resolveScopedModelEntry(cleanProv, effReqModelId, catalog)
        : exactCatalogMatch
          ? catalog.find((m) => m.id === effReqModelId)
          : null;
    const explicitCatalogModelId =
      exactCatalogMatch
        ? effReqModelId
        : scopedModelObj && catalog.some((m) => m.id === scopedModelObj.id)
          ? scopedModelObj.id
          : '';
    const syntheticModelObj =
      !explicitCatalogModelId && (persistProviderDefault === false || Boolean(draftPrevModelId)) && scopedModelObj
        ? scopedModelObj
        : null;
    const cleanExplicitCustom =
      !explicitCatalogModelId && !syntheticModelObj && isNewDraft ? String(customModel || '').trim() : '';
    const keepNonCatalog = Boolean(
      !explicitCatalogModelId &&
        !syntheticModelObj &&
        (cleanExplicitCustom || (current.isNonCatalog && (!isNewDraft || !modelId)))
    );
    const defaultMod = catalog.find((m) => m.isDefault) || catalog[0];
    const nextModelId =
      explicitCatalogModelId ||
      (syntheticModelObj ? syntheticModelObj.id : keepNonCatalog ? '' : current.modelId || defaultMod.id);
    const nextModelObj =
      (explicitCatalogModelId && catalog.find((m) => m.id === explicitCatalogModelId)) ||
      syntheticModelObj ||
      catalog.find((m) => m.id === nextModelId) ||
      defaultMod;
    const nextSupportsEffort =
      keepNonCatalog ||
      (nextModelObj?.supportsEffort !== false &&
        (!Array.isArray(nextModelObj?.efforts) || nextModelObj.efforts.length > 0));
    const allowedNextEfforts =
      !keepNonCatalog && Array.isArray(nextModelObj?.efforts) && nextModelObj.efforts.length > 0
        ? nextModelObj.efforts
        : ['low', 'medium', 'high', 'xhigh'];
    const reqEff = String(effort ?? '').trim().toLowerCase();
    let nextEffort = '';
    if (nextSupportsEffort) {
      if (reqEff && ['low', 'medium', 'high', 'xhigh'].includes(reqEff) && allowedNextEfforts.includes(reqEff)) {
        nextEffort = reqEff;
      } else if (reqEff === 'xhigh' && !allowedNextEfforts.includes('xhigh')) {
        nextEffort = allowedNextEfforts.includes('high')
          ? 'high'
          : allowedNextEfforts[allowedNextEfforts.length - 1] || 'high';
      } else if (current.effort && allowedNextEfforts.includes(current.effort)) {
        nextEffort = current.effort;
      } else {
        nextEffort = allowedNextEfforts.includes('high')
          ? 'high'
          : allowedNextEfforts[allowedNextEfforts.length - 1] || 'high';
      }
    }
    const nextCustomModel =
      cleanExplicitCustom ||
      (keepNonCatalog
        ? String(current.customModel || current.displayLabel || '').trim()
        : syntheticModelObj && !isNewDraft
          ? `${syntheticModelObj.label}${nextSupportsEffort && nextEffort ? ` (${formatEffortWord(nextEffort) || 'High'})` : ''}`
          : '');

    if (!S.prefs.selectedModelByProvider || typeof S.prefs.selectedModelByProvider !== 'object') {
      S.prefs.selectedModelByProvider = { antigravity: S.defaultAgyModelId, claude: S.defaultClaudeModelId };
    }
    if (!S.prefs.selectedThinkingEffort || typeof S.prefs.selectedThinkingEffort !== 'object') {
      S.prefs.selectedThinkingEffort = { antigravity: 'high', claude: 'high' };
    }
    if (!S.prefs.threadModelConfig || typeof S.prefs.threadModelConfig !== 'object') {
      S.prefs.threadModelConfig = {};
    }

    const cleanAcctId = clearAccountPin ? '' : String(accountId || '').trim();
    const prevDraftAcctId =
      !clearAccountPin &&
      isNewDraft &&
      S.newDraftModelOverride?.provider === cleanProv &&
      !S.newDraftModelOverride?.autoPrestaged
        ? String(S.newDraftModelOverride.accountId || '').trim()
        : '';
    const effDraftAcctId = clearAccountPin ? '' : cleanAcctId || prevDraftAcctId;
    const preserveDraftOverride = Boolean(
      isNewDraft &&
        !modelId &&
        S.newDraftModelOverride &&
        S.newDraftModelOverride.provider === cleanProv &&
        !S.newDraftModelOverride.autoPrestageOnly &&
        (!clearAccountPin || Boolean(S.newDraftModelOverride.modelId || S.newDraftModelOverride.customModel))
    );
    const persistDefault = Boolean(
      persistProviderDefault !== false &&
        !(
          isNewDraft &&
          (cleanAcctId ||
            prevDraftAcctId ||
            preserveDraftOverride)
        )
    );
    if (isNewDraft && (cleanAcctId || clearAccountPin)) {
      clearStandbyPrestageUndo(cleanProv);
    }
    const shouldWriteDraftOverride = Boolean(
      isNewDraft &&
        (persistProviderDefault === false || effDraftAcctId || preserveDraftOverride)
    );
    if (shouldWriteDraftOverride) {
      const effFromPhasePlan = Boolean(
        fromPhasePlanModel || (preserveDraftOverride && S.newDraftModelOverride?.fromPhasePlanModel)
      );
      const matchedDraftAcct =
        effDraftAcctId && S.LIVE_PROVIDERS.includes(cleanProv)
          ? getSignedInProviderAccounts(cleanProv).find((a) => a && a.id === effDraftAcctId) || null
          : null;
      // Pinned Gemini and Claude drafts start in their own isolated folder without switching the shared login.
      const keepOwnFolder = Boolean(
        effDraftAcctId &&
          ((S.newDraftModelOverride?.ownFolder === true &&
            S.newDraftModelOverride.provider === cleanProv &&
            S.newDraftModelOverride.accountId === effDraftAcctId) ||
            canStartOnChosenAccount(cleanProv, matchedDraftAcct, true))
      );
      S.newDraftModelOverride = {
        provider: cleanProv,
        modelId:
          explicitCatalogModelId ||
          (syntheticModelObj
            ? syntheticModelObj.id
            : nextCustomModel
              ? String(modelId || S.newDraftModelOverride?.modelId || '').trim()
              : current.modelId || defaultMod.id),
        ...(nextCustomModel ? { customModel: nextCustomModel } : {}),
        effort: nextEffort,
        ...(effDraftAcctId ? { accountId: effDraftAcctId } : {}),
        ...(keepOwnFolder ? { ownFolder: true } : {}),
        ...(effFromPhasePlan ? { fromPhasePlanModel: true } : {})
      };
    } else if (isNewDraft) {
      S.newDraftModelOverride = null;
    }
    if (persistDefault) {
      if (nextModelId) {
        S.prefs.selectedModelByProvider[cleanProv] = nextModelId;
        if (explicitCatalogModelId) {
          if (!S.prefs.modelSelectionExplicit || typeof S.prefs.modelSelectionExplicit !== 'object') {
            S.prefs.modelSelectionExplicit = { antigravity: false, claude: false };
          }
          S.prefs.modelSelectionExplicit[cleanProv] = true;
        }
      }
      if (nextEffort) {
        S.prefs.selectedThinkingEffort[cleanProv] = nextEffort;
      }
    }

    const nowAt = Date.now();
    const rawTargetTid = !isNewDraft ? String(targetTidArg || S.prefs.selectedThreadId || '').trim() : '';
    const targetTid = rawTargetTid && rawTargetTid !== '__new__' && rawTargetTid !== '__home__' ? rawTargetTid : '';
    if (targetTid) {
      const prevThreadAcctId =
        S.prefs.threadModelConfig[targetTid]?.provider === cleanProv
          ? String(S.prefs.threadModelConfig[targetTid]?.accountId || '').trim()
          : '';
      const effThreadAcctId = cleanAcctId || prevThreadAcctId;
      // An account picked for this chat now (picker, recommendation) goes with its next message once
      // (js/chat.js pickedExistingAccountId); a model change alone keeps an unsent pick.
      const prevPickedAt =
        S.prefs.threadModelConfig[targetTid]?.provider === cleanProv
          ? Number(S.prefs.threadModelConfig[targetTid]?.accountPickedAt || 0)
          : 0;
      const effPickedAt = cleanAcctId ? nowAt : prevPickedAt;
      // The model the session runs on now, so the pick stands until it runs on another (savedSessionModelPick).
      const ranModelAtPick = activeRow?.id === targetTid ? modelPickKey(rowRanModel(activeRow), cleanProv) : '';
      const keepOrchLaunched = Boolean(
        /*parity:neon_default_model_guard*/ cleanProv === 'antigravity' &&
          (S.prefs.threadModelConfig[targetTid]?.orchestratorLaunched === true ||
            Boolean(activeRow?.orchestratorModel)) &&
          isOrchestratorModelRaw(nextCustomModel || nextModelId)
      );
      S.prefs.threadModelConfig[targetTid] = {
        modelId: nextModelId,
        ...(nextCustomModel ? { customModel: nextCustomModel } : {}),
        effort: nextEffort,
        provider: cleanProv,
        ...(effThreadAcctId ? { accountId: effThreadAcctId } : {}),
        ...(effThreadAcctId && effPickedAt > 0 ? { accountPickedAt: effPickedAt } : {}),
        ...(fromPhasePlanModel ? { fromPhasePlanModel: true } : {}),
        ...(ranModelAtPick ? { ranModelAtPick } : {}),
        ...(keepOrchLaunched ? { orchestratorLaunched: true } : {}),
        updatedAt: nowAt
      };
      const keys = Object.keys(S.prefs.threadModelConfig);
      if (keys.length > 120) {
        keys
          .sort(
            (a, b) =>
              Number(S.prefs.threadModelConfig[a]?.updatedAt || 0) -
              Number(S.prefs.threadModelConfig[b]?.updatedAt || 0)
          )
          .slice(0, keys.length - 120)
          .forEach((k) => delete S.prefs.threadModelConfig[k]);
      }
    }
    if (isNewDraft && S.SESSION_PROVIDERS.includes(provider)) {
      const nextCompMode = S.newSessionModeOf(cleanProv) || 'new-antigravity';
      if (S.prefs.composerMode !== nextCompMode) {
        S.prefs.composerMode = nextCompMode;
        S.updateComposerModePills?.();
      }
    }
    if (isNewDraft) {
      S.syncSavedNewDraftModelOverride?.();
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);

    const updatedCfg = getEffectiveSessionModelConfig(activeRow, cleanProv, isNewDraft);
    // A Codex session's window is the one its PC reports (no table of Codex windows here): left as it is.
    const nextLimit = /*parity:model_picker_catalog*/ cleanProv === 'codex' ? 0 : inferDefaultContextLimit(cleanProv, updatedCfg.displayLabel);
    if (activeRow) {
      if (!activeRow.hostModel) activeRow.hostModel = activeRow.model;
      activeRow.model = updatedCfg.displayLabel;
      activeRow.effort = updatedCfg.effort;
      activeRow.modelUpdatedAt = nowAt;
      activeRow.neonWarning = Boolean(
        !activeRow.archived &&
          /*parity:neon_default_model_guard*/ cleanProv !== 'claude' &&
          !isOrchestratorModelRaw(updatedCfg.displayLabel) &&
          /neon/i.test(updatedCfg.displayLabel)
      );
      if (nextLimit > 0) {
        activeRow.limitTokens = nextLimit;
        const rowUsed = Math.max(0, Math.round(Number(activeRow.usedTokens || 0)));
        activeRow.contextPct =
          rowUsed > 0 ? Math.min(100, Math.max(1, Math.round((rowUsed / nextLimit) * 100))) : 0;
      }
      S.noteRowOverride(activeRow.id, {
        model: updatedCfg.displayLabel,
        effort: updatedCfg.effort,
        modelUpdatedAt: nowAt,
        neonWarning: activeRow.neonWarning,
        ...(nextLimit > 0 ? { limitTokens: nextLimit } : {})
      });
    }
    if (targetTid && S.threadsCache[targetTid]) {
      S.threadsCache[targetTid].model = updatedCfg.displayLabel;
      S.threadsCache[targetTid].modelUpdatedAt = nowAt;
      if (S.threadsCache[targetTid].contextWindow) {
        const cw = S.threadsCache[targetTid].contextWindow;
        cw.modelLabel = updatedCfg.displayLabel;
        if (nextLimit > 0) {
          const cwUsed = Math.max(0, Math.round(Number(cw.usedTokens || 0)));
          cw.limitTokens = nextLimit;
          cw.maxContextTokens = nextLimit;
          cw.remainingTokens = Math.max(0, nextLimit - cwUsed);
          cw.overrunTokens = Math.max(0, cwUsed - nextLimit);
          cw.pct =
            cwUsed > 0 ? Math.min(100, Math.max(1, Math.round((cwUsed / nextLimit) * 100))) : 0;
        }
      }
    }
    S.persistCache();
    S.renderChatView(false);
    S.renderIdeSidebar();
    S.renderSessionsView();
    S.renderPulseView();

    if (targetTid && targetTid !== '__new__' && targetTid !== '__home__' && !targetTid.startsWith('draft-new-')) {
      S.dispatchRemoteCommand({
        type: 'sessionAction',
        action: 'setModel',
        subAction: 'setModel',
        id: targetTid,
        sessionId: targetTid,
        provider: cleanProv,
        model: updatedCfg.cliModel,
        effort: updatedCfg.effort,
        displayModel: updatedCfg.displayLabel
      }).catch(() => {});
    }
    const didPersistDefault = persistDefault;
    return { ...updatedCfg, didPersistDefault };
  }

  let lastModelAnchorEl = null;
  let modelPickerAdjustEffortOpen = false;
  let pickerPreviewProvider = '';

  function resetModelPickerPreview() {
    pickerPreviewProvider = '';
  }

  function isDraftOrHomeComposer() {
    if (typeof S.isNewSessionMode === 'function' && S.isNewSessionMode()) return true;
    const tid = String(S.prefs?.selectedThreadId || '').trim();
    return !tid || tid === '__new__' || tid === '__home__';
  }

  function positionModelPickerPopover(anchorEl = null) {
    const modPop = S.$('model-picker-popover');
    if (!modPop) return;
    if (modPop.classList.contains('accounts-only')) anchorEl = S.$('composer-account-btn');
    if (anchorEl) {
      lastModelAnchorEl = anchorEl;
    }
    const trigger = anchorEl || lastModelAnchorEl || S.$('composer-model-btn');
    if (!trigger || typeof trigger.getBoundingClientRect !== 'function') return;
    if (!modPop.hidden) {
      for (const btn of [S.$('composer-model-btn'), S.$('composer-account-btn')]) {
        btn?.setAttribute('aria-expanded', String(btn === trigger));
      }
    }
    const rect = trigger.getBoundingClientRect();
    const vw = Math.max(280, window.innerWidth || 1280);
    const vh = Math.max(320, window.innerHeight || 800);
    const menuW = Math.min(480, vw - 16);
    const clampedLeft = Math.max(8, Math.min(Math.round(rect.left), vw - menuW - 8));
    modPop.style.width = `${menuW}px`;
    modPop.style.left = `${clampedLeft}px`;
    modPop.style.right = 'auto';
    if (rect.top > vh * 0.52) {
      const bottomPx = Math.max(10, Math.round(vh - rect.top + 6));
      modPop.style.bottom = `${bottomPx}px`;
      modPop.style.top = 'auto';
      modPop.style.maxHeight = `${Math.max(160, vh - bottomPx - 10)}px`;
    } else {
      const topPx = Math.max(8, Math.round(rect.bottom + 6));
      modPop.style.top = `${topPx}px`;
      modPop.style.bottom = 'auto';
      modPop.style.maxHeight = `${Math.max(160, vh - topPx - 10)}px`;
    }
  }

  const PICKER_GROUP_SPECS = [
    { id: 'orchestrator', title: 'Orchestrator (Auto Plan + Execute)' },
    { id: 'frontier', title: 'Frontier Reasoning' },
    { id: 'fast', title: 'Fast & Sweeps' }
  ];

  function classifyPickerModelGroup(provKey, modelEntry) {
    const idLbl = `${modelEntry?.id || ''} ${modelEntry?.label || ''}`.toLowerCase();
    const tagMeta = `${modelEntry?.tagTitle || ''} ${modelEntry?.badge || ''}`.toLowerCase();
    if (/\b(leaving\s+soon|deprecated|retiring|legacy)\b/.test(tagMeta) ||
        (/*parity:model_picker_catalog*/ provKey === 'codex' && /\b(legacy|previous generation|deprecated)\b/i.test(modelEntry.desc))) {
      return 'secondary';
    }
    if (Boolean(modelEntry?.isOrchestrator || /orchestrator/.test(idLbl))) {
      return 'orchestrator';
    }
    if (/\b(flash|fast[- ]lite|haiku|sonnet|gpt[-_\s]*oss)\b/.test(idLbl)) {
      return 'fast';
    }
    return 'frontier';
  }

  // The picker and the Compare card list each model once, at the newest version the PC offers (owner 2026-12-12:
  // "let them show the latest version of any model instead of all the selections"). A model is its name without the
  // version number and the maker's word: Claude Opus 4.6, 4.7 and 5.5 are one model, Gemini 4 Carbon and Gemini 4
  // Hydrogen are two. A name with no version number (Orchestrator (Carbon), GPT-OSS 120B) is never folded. Only what
  // is offered changes: lookups keep the whole catalog, so a chat already on an older version still runs on it.
  const MODEL_VERSION_WORD_RE = /^v?\d+(?:\.\d+)*$/;
  const MODEL_MAKER_WORD_RE = /^(?:claude|gemini|google|anthropic|openai)$/;
  function modelNameAndVersion(m) {
    const name = stripEffortSuffixForCatalog(String(m?.label || m?.shortLabel || m?.id || '')).toLowerCase();
    const words = name.split(/[\s_-]+/).filter(Boolean);
    const at = words.findIndex((w) => MODEL_VERSION_WORD_RE.test(w));
    if (at < 0) return null;
    const rest = words.filter((w, i) => i !== at && !MODEL_MAKER_WORD_RE.test(w));
    if (!rest.length) return null;
    return { name: rest.join(' '), version: words[at].replace(/^v/, '').split('.').map((n) => Number(n) || 0) };
  }
  function compareModelVersions(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      const d = (a[i] || 0) - (b[i] || 0);
      if (d) return d;
    }
    return 0;
  }
  function latestModelVersionsOnly(catalog) {
    const list = Array.isArray(catalog) ? catalog : [];
    const parsed = list.map((m) => (m ? modelNameAndVersion(m) : null));
    const newest = new Map();
    list.forEach((m, i) => {
      const nv = parsed[i];
      if (!nv) return;
      const cur = newest.get(nv.name);
      const cmp = cur ? compareModelVersions(nv.version, cur.version) : 1;
      // Two rows of one version (a 1M copy): the PC's default, else the first it lists.
      if (cmp > 0 || (cmp === 0 && m.isDefault && !list[cur.index].isDefault)) newest.set(nv.name, { index: i, version: nv.version });
    });
    return list.filter((m, i) => !parsed[i] || newest.get(parsed[i].name).index === i);
  }

  function resolveModelPickerQuotaPct(provKey, modelEntry, selectedAcct, acctPools) {
    if (!modelEntry) return null;
    // Codex's usage is per account (its Session and Weekly bars), not per model: no bar beside a Codex model.
    if (/*parity:model_picker_catalog*/ provKey === 'codex') return null;
    if (/*parity:model_picker_catalog*/ /*codex:own*/ provKey === 'antigravity') {
      if (modelEntry.isNeon || /\bneon\b/i.test(`${modelEntry.id || ''} ${modelEntry.label || ''}`)) {
        return null;
      }
      if (
        typeof modelEntry.quotaRemainingFraction === 'number' &&
        Number.isFinite(modelEntry.quotaRemainingFraction) &&
        (!selectedAcct || doesLiveAgyCatalogMatchAccount(selectedAcct))
      ) {
        return Math.max(0, Math.min(100, Math.round(modelEntry.quotaRemainingFraction * 100)));
      }
      return acctPools?.[resolveModelSubPoolKey('antigravity', modelEntry)]?.remainingPct ?? null;
    }
    return acctPools?.[resolveModelSubPoolKey('claude', modelEntry)]?.remainingPct ?? null;
  }

  function resolveDraftPinnedAccountId(provKey) {
    if (!S.newDraftModelOverride || S.newDraftModelOverride.autoPrestaged) return '';
    if (S.newDraftModelOverride.provider !== provKey) return '';
    return String(S.newDraftModelOverride.accountId || '').trim();
  }

  function resolveBoundRowAccountId(activeRow, provKey) {
    if (!activeRow?.id) return '';
    const candidates = [
      activeRow?.accountMark?.accountId,
      activeRow?.accountId,
      S.threadsCache?.[activeRow.id]?.accountMark?.accountId,
      S.threadsCache?.[activeRow.id]?.accountId
    ];
    for (const raw of candidates) {
      const id = String(raw || '').trim();
      if (id && (!provKey || id.startsWith(`${provKey}:`))) return id;
    }
    if (S.prefs?.threadModelConfig?.[activeRow.id]?.provider === provKey) {
      return String(S.prefs.threadModelConfig[activeRow.id].accountId || '').trim();
    }
    return '';
  }

  function resolvePickerSelectedAccount(provKey, isNewDraft, activeRow) {
    const accts = getSignedInProviderAccounts(provKey);
    if (!accts.length) return null;
    const stagedId = isNewDraft
      ? resolveDraftPinnedAccountId(provKey)
      : resolveBoundRowAccountId(activeRow, provKey);
    if (stagedId) {
      const hit = accts.find((a) => a.id === stagedId);
      if (hit) return hit;
    }
    return accts.find((a) => a.active) || accts[0] || null;
  }

  const PICKER_PROVIDER_TABS = [
    { id: 'codex', label: 'ChatGPT' },
    { id: 'claude', label: 'Claude' },
    { id: 'antigravity', label: 'Gemini' }
  ];

  function getSignedInCodexPreviewAccounts(opts = {}) {
    const ctx = getContextualProviders({ surface: opts.surface || 'composer', deviceId: opts.deviceId || '' });
    const rawProv = /*parity:provider_account_vault*/ ctx.providers?.codex;
    if (!rawProv || typeof rawProv !== 'object') return [];
    const hasExplicitAccounts = Array.isArray(rawProv.accounts);
    const rawList = hasExplicitAccounts ? rawProv.accounts : [rawProv];
    const signedIn = rawList.filter(isAccountEntrySignedIn);
    if (!signedIn.length) return [];
    const orderMap = getOrderedAccountSortMap(ctx.accountOrder);
    const nowMs = Number(opts.nowMs) > 0 ? Number(opts.nowMs) : Date.now();
    return signedIn
      .map((a, idx) => {
        const inspected = inspectAccountUsageCard(a, 'codex', {
          nowMs,
          sameProvCards: signedIn,
          isArraySource: hasExplicitAccounts,
          snapshotStale: ctx.snapshotStale,
          snapshotAt: ctx.snapshotAt || 0
        });
        const corePool = inspected.pools[0] || null;
        const remainingPct =
          !inspected.accountUsageStale && corePool && corePool.remainingPct !== null
            ? corePool.remainingPct
            : null;
        return {
          id: inspected.id,
          provider: 'codex',
          email: inspected.email,
          displayName: inspected.identityShort || 'Account',
          workspaceName: inspected.workspaceName,
          opaqueSuffix: inspected.opaqueSuffix,
          plan: inspected.plan || 'ChatGPT',
          active: inspected.isDefault,
          eligible: inspected.eligible,
          ineligibleReason: inspected.ineligibleReason,
          runningCount: inspected.runningCount,
          usageStale: inspected.accountUsageStale,
          hasRenewalWindow: inspected.pools.some(p => p.bars.some(b => b.windowLabel)),
          unprobed: Boolean(corePool ? corePool.unknown : true),
          remainingPct,
          sortOrder: Number.isFinite(Number(a.sortOrder)) ? Number(a.sortOrder) : idx,
          raw: a,
          _origIdx: idx
        };
      })
      .sort((a, b) => {
        const ia = orderMap.has(a.id) ? orderMap.get(a.id) : 1000 + a.sortOrder;
        const ib = orderMap.has(b.id) ? orderMap.get(b.id) : 1000 + b.sortOrder;
        return ia !== ib ? ia - ib : a._origIdx - b._origIdx;
      })
      .map(({ _origIdx, ...rest }) => rest);
  }

  // The Codex account a new Codex session starts on: the one explicitly pinned on this draft's pills while it is still
  // signed in, else none (omitted so host routing chooses from eligible accounts).
  // { account, picked }: `picked` is true only for an account the owner explicitly pinned that is still there.
  function resolveCodexDraftAccount(accts = getSignedInCodexPreviewAccounts(), ov = S.newDraftModelOverride) {
    if (!Array.isArray(accts) || !accts.length) return { account: null, picked: false };
    const stagedId =
      ov && !ov.autoPrestaged && /*parity:start_on_chosen_account*/ ov.provider === 'codex'
        ? String(ov.accountId || '').trim()
        : '';
    const staged = stagedId ? accts.find((a) => a.id === stagedId) || null : null;
    if (staged) return { account: staged, picked: true };
    return { account: accts.find((a) => a.active) || accts[0], picked: false };
  }
  // Is the open view a new Codex session's own draft (the new-session view, its mode Codex's)? Only there is the
  // account picked.
  function isCodexDraftView(provKey = S.newSessionProviderOfMode(S.prefs?.composerMode)) {
    return (
      /*parity:start_on_chosen_account*/ provKey === 'codex' &&
      typeof S.isNewSessionMode === 'function' &&
      S.isNewSessionMode() &&
      /*parity:start_on_chosen_account*/ S.newSessionProviderOfMode(S.prefs?.composerMode) === 'codex'
    );
  }
  // The account id a new Codex session's message names: any explicit pin while that configured account still exists in
  // providers.codex.accounts (even if it transitioned to signedOut/unavailable, so the host fails closed rather than
  // silently switching accounts), or none when unpinned or when the account was completely removed from THEO.
  S.codexDraftAccountId = (ov = S.newDraftModelOverride) => {
    const pinnedId =
      ov && !ov.autoPrestaged && /*parity:start_on_chosen_account*/ ov.provider === 'codex'
        ? String(ov.accountId || '').trim()
        : '';
    if (!pinnedId) return '';
    const ctx = getContextualProviders({ surface: 'composer' });
    const rawList = ctx.providers?.codex?.accounts;
    if (Array.isArray(rawList) && rawList.length > 0) {
      const stillConfigured = rawList.some((a) => a && String(a.id || '').trim() === pinnedId);
      if (!stillConfigured) return '';
    }
    return pinnedId;
  };

  function setPickerHtml(el, html) {
    if (!el) return;
    const next = String(html ?? '');
    if (S.domPatch && typeof S.domPatch.setHtml === 'function') {
      if (!next && typeof S.domPatch.clear === 'function') {
        S.domPatch.clear(el);
      } else {
        S.domPatch.setHtml(el, next);
      }
      return;
    }
    el.innerHTML = next;
  }

  // The ChatGPT tab where no Codex session can start now (no PC that runs Codex is connected, the PC chosen does
  // not run it, no Codex account is signed in): the reason, in the owner's words (views.js codexStartBlockedNote).
  function renderCodexBlockedPanelHtml() {
    const ready = Boolean(S.canStartProviderSession?.('codex'));
    const why = ready
      ? 'A Codex session can start now: tap ChatGPT again to make this a Codex draft.'
      : S.codexStartBlockedNote?.() || 'No PC can start a Codex session right now.';
    return `
        <div class="vs-model-codex-soon" role="status">
          <div class="vs-model-codex-soon-head">
            <span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS?.codex || ''}</span>
            <span class="vs-model-codex-soon-title">ChatGPT (Codex)</span>
            <span class="vs-model-item-tag tag-notice">${ready ? 'Ready' : 'Not ready'}</span>
          </div>
          <p class="vs-model-codex-soon-desc">${S.esc(why)}</p>
        </div>
      `;
  }

  function renderModelPickerProviders(cleanProv) {
    const provEl = S.$('model-picker-providers');
    const isDraft = isDraftOrHomeComposer();
    const viewProv = /*parity:provider_ui_label*/ isDraft && pickerPreviewProvider === 'codex' ? 'codex' : cleanProv;
    if (!provEl) return viewProv;
    const note = S.$('model-picker-switch-note');
    if (note) note.hidden = isDraft;
    provEl.hidden = false;
    setPickerHtml(
      provEl,
      PICKER_PROVIDER_TABS.map((tab) => {
        const isSel = viewProv === tab.id;
        const glyph = S.PROVIDER_ICONS?.[tab.id] || '';
        return `<button type="button" role="tab" aria-selected="${isSel ? 'true' : 'false'}" class="vs-model-prov-tab${isSel ? ' active' : ''}" data-picker-provider="${tab.id}"><span class="prov-glyph" aria-hidden="true">${glyph}</span><span>${S.esc(tab.label)}</span></button>`;
      }).join('')
    );
    return viewProv;
  }

  // Remember intent separately from execution. Only a run or the host's session
  // mark can confirm an account. In particular the active login is not evidence.
  const choiceKey = 'theo.sessionAccountChoices.v1';
  function startChoices() {
    try { return JSON.parse(localStorage.getItem(choiceKey)) || {}; } catch { return {}; }
  }
  S.rememberAccountChoice = (id, choice) => {
    try {
      const saved = startChoices();
      const entries = Object.entries(saved).filter(([key]) => key !== id).slice(-299);
      localStorage.setItem(choiceKey, JSON.stringify(Object.fromEntries([...entries, [id, choice]])));
    } catch { /* Storage may be disabled. */ }
  };
  S.accountStartChoice = (provider, id, ov, text, parent) => {
    const pinned = Boolean(id && !ov?.autoPrestaged);
    const source = parent && pinned && String(text).match(/\]\(conversation:\/\/([^)]+)\)/)?.[1];
    const previous = source && S.appState?.rows?.find(r => r.id === source && r.provider === provider)?.accountMark;
    return { provider, pinned, id, at: Date.now(),
      ...(previous?.exact && previous.accountId !== id && { from: previous.accountId }) };
  };

  // Keep the requested account separate from the confirmed route until the host reports it.
  const pendingMoves = new Map();
  const moveKey = 'theo.pendingCodexMoves.v1';
  try {
    for (const [id, move] of JSON.parse(sessionStorage.getItem(moveKey) || '[]')) {
      if (move?.from?.startsWith('codex:') && move.to?.startsWith('codex:')) pendingMoves.set(id, move);
    }
  } catch { /* Keep in memory if browser storage is unavailable. */ }
  function stageMove(id, move) {
    if (move) pendingMoves.set(id, move);
    else pendingMoves.delete(id);
    try { sessionStorage.setItem(moveKey, JSON.stringify([...pendingMoves])); } catch {}
  }
  S.pendingCodexMove = id => pendingMoves.get(id);
  function switchRestriction(row) {
    if (!row?.accountMark?.exact || !row.accountMark.selection || row.readOnly || row.archived)
      return 'This session does not support account switching.';
    if (row.status === 'working' || S.isSessionActivelyRunning?.(row.id) || row.queuedFollowUp)
      return 'Wait for the current turn and queued messages to finish.';
    return '';
  }

  S.renderComposerAccount = (provider, cfg, draft, row, detail) => {
    const btn = S.$('composer-account-btn'), events = S.$('session-account-events');
    if (!btn || !events) return;
    const tid = draft ? '' : row?.id || detail?.id || '';
    const context = getContextualProviders({ surface: 'composer', deviceId: row?.deviceId || '' });
    const opts = { deviceId: context.deviceId };
    const accounts = /*parity:provider_account_vault*/ provider === 'codex'
      ? getSignedInCodexPreviewAccounts(opts) : getSignedInProviderAccounts(provider, opts);
    const label = id => accounts.find(a => a.id === id)?.displayName || '';
    const mark = !draft && (row?.accountMark || detail?.accountMark);
    const run = tid && S.appState?.activeDirectRuns?.find?.(r => (r.threadId === tid || r.draftId === tid) && r.provider === provider &&
      r.status === 'working' && r.runAccountId && (!row?.deviceId || !r.deviceId || r.deviceId === row.deviceId));
    const choice = tid && startChoices()[tid];
    const actual = run?.runAccountId || (mark?.exact && mark.accountId);
    let name = '', mode = '', tip = '';
    if (draft || (!tid && isDraftOrHomeComposer())) {
      const pin = /*parity:start_on_chosen_account*/ provider === 'codex'
        ? S.codexDraftAccountId() : resolveDraftPinnedAccountId(provider);
      const staged = S.newDraftModelOverride?.provider === provider && S.newDraftModelOverride?.autoPrestaged
        ? S.newDraftModelOverride.accountId : '';
      const hints = context.providers?.[provider]?.accountPreviews;
      const preview = !context.snapshotStale && Array.isArray(hints) && hints.find(h =>
        Array.isArray(h) && [cfg.cliModel, cfg.modelId].includes(h[0]) && h[1] === (cfg.effort || ''))?.[2];
      // During a rolling Hub update the old process still serves balances.
      // Preview only an unambiguous choice, never rank accounts in the client.
      let onlyCandidate = '';
      if (!context.snapshotStale && hints === undefined && !pin && !staged &&
          /*parity:provider_account_vault*/ provider === 'codex') {
        const eligible = accounts.filter(a => a.eligible && !a.raw?.signInNeeded);
        if (eligible.every(a => !a.usageStale && Number.isFinite(a.remainingPct))) {
          const available = eligible.filter(a => a.remainingPct > 0);
          if (available.length === 1) onlyCandidate = available[0].id;
        }
      }
      name = label(pin || staged || preview || onlyCandidate);
      mode = pin ? (name ? 'Pinned' : 'Pin unavailable') : name ? 'Auto preview' : 'Auto · On send';
      tip = pin ? 'Pinned for this draft. Choose Auto to clear.' :
        'The host checks account eligibility and quota again when you send.';
    } else {
      name = label(actual) || (mark && (!actual || mark.accountId === actual) && mark.label) || '';
      const selection = mark?.selection || (choice?.provider === provider && typeof choice.pinned === 'boolean' &&
        (!choice.id || choice.id === actual) && (choice.pinned ? 'pinned' : 'auto'));
      const changing = run && mark?.exact && mark.accountId && mark.accountId !== actual;
      mode = changing ? 'Switching…' : !name ? (tid.startsWith('draft-') ? 'Selecting…' : 'Account unconfirmed') :
        !actual ? 'At start' : selection === 'pinned' ? 'Pinned' : selection === 'auto' ? 'Auto' : 'Session';
      // Say why a chat is not on the account Auto would pick for a new one now.
      const stays = selection === 'pinned' ? '' : mark?.follows === true
        ? ' Auto may move it between turns to an account whose weekly quota renews sooner.'
        : ' It keeps its account while quota lasts. Auto chooses for new sessions.';
      tip = actual ? 'Open account options and quota for this session.' + stays :
        name ? 'Last known starting account. Current account unconfirmed.' : 'Waiting for the host to confirm the account.';
    }
    const pending = pendingMoves.get(tid);
    if (pending && mark?.exact && mark.accountId === pending.to) stageMove(tid, null);
    else if (pending && !run) {
      name = label(pending.to) || 'Account unavailable';
      mode = 'Next send';
      tip = 'This session will switch accounts when you send. Open to cancel.';
    }
    const title = name ? name + ' · ' + mode : mode;
    btn.hidden = false;
    btn.dataset.microTip = title + '. ' + tip;
    btn.setAttribute('aria-label', 'Account: ' + title + '. ' + tip);
    const span = btn.querySelector('span');
    if (span.textContent !== title) span.textContent = title;
    // Hosts without a switch ledger can still confirm a change between two
    // observations. Do not infer its cause or time from a login or draft.
    const observed = choice?.provider === provider && Array.isArray(choice.observed) ? [...choice.observed] : [];
    const confirmed = tid && mark?.exact && mark.accountId && (!run || run.runAccountId === mark.accountId);
    if (confirmed && !mark.selection && !Array.isArray(mark.switches) && choice?.lastAccount !== mark.accountId) {
      if (choice?.provider === provider && choice.lastAccount) {
        observed.push({ from: choice.lastAccount, to: mark.accountId, seen: true, at: Date.now() });
      }
      S.rememberAccountChoice(tid, { ...(choice?.provider === provider ? choice : {}), provider,
        lastAccount: mark.accountId, observed: observed.slice(-32) });
    }
    const changes = Array.isArray(mark?.switches) ? [...mark.switches] : observed;
    if (choice?.from && choice.provider === provider && choice.id === (changes[0]?.from || actual)) {
      changes.unshift({ ...choice, to: choice.id, linked: true });
    }
    events.hidden = !changes.length;
    if (events.dataset.thread !== tid) { events.open = false; events.dataset.thread = tid; }
    const lines = changes.reverse().map(e => {
      const when = new Date(e.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
      return (e.linked ? 'Linked manually' : e.manual ? 'Manual switch' : e.seen ? 'Account change detected' : e.renewal ? 'Auto · renews sooner' : 'Auto · quota switch') + ' · ' +
        (label(e.from) || 'Previous account') + ' → ' + (label(e.to) || 'Other account') + ' · ' + when;
    });
    events.querySelector('summary').textContent = lines[0] || '';
    events.querySelector('div').textContent = lines.slice(1).join('\n') || (lines.length ? 'No earlier changes recorded.' : '');
  };

  function renderAutoAccountButton(provider, pinnedId, accounts) {
    const tip = accounts.some(a => a.hasRenewalWindow)
      ? 'Keep this model and use an eligible account with room left, starting with the weekly quota that renews first.'
      : 'Automatically choose an eligible account based on remaining quota';
    return `<button type="button" class="vs-model-acct-reset-btn${!pinnedId ? ' active' : ''}" data-picker-clear-account="${provider}" aria-pressed="${!pinnedId}" data-micro-tip="${tip}">Auto</button>`;
  }

  function renderModelPickerAccounts(cleanProv, modelCfg) {
    const acctEl = S.$('model-picker-accounts');
    const titleEl = S.$('model-popover-title');
    const viewProv = renderModelPickerProviders(cleanProv);
    if (!acctEl) return;
    const isDraftMode = isDraftOrHomeComposer();
    const isNewDraft = typeof S.isNewSessionMode === 'function' ? S.isNewSessionMode() : false;
    const activeRow = !isDraftMode
      ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null
      : null;
    const nowMs = Date.now();
    const hostBusy = inspectHostBusySessions();

    const resolveAccountPillMeta = (acct) => {
      const pools = extractAccountPoolSnapshot(acct, nowMs);
      const failover = inspectAccountFailoverLimits(acct, nowMs);
      const primaryPool =
        /*parity:account_switch_busy_guard*/ acct.provider === 'claude'
          ? pools.claudeOpus ?? pools.claudeSonnet ?? null
          : pools.carbonHydrogen ?? pools.argon ?? pools.thirdParty ?? null;
      const pct = primaryPool?.remainingPct ?? null;
      const provShort = /*parity:provider_ui_label*/ acct.provider === 'claude' ? 'Claude' : acct.provider === 'codex' ? 'Codex' : 'AGY';
      const provFull = /*parity:provider_ui_label*/ acct.provider === 'claude' ? 'Claude Code' : acct.provider === 'codex' ? 'Codex' : 'Antigravity';
      const ownFolder = canStartOnChosenAccount(acct.provider, acct, isNewDraft);
      const isBusy = Boolean(
        !acct.active &&
          !ownFolder &&
          ((/*parity:account_switch_busy_guard*/ acct.provider === 'claude' && hostBusy.claudeSwitchBlocked) ||
            (/*parity:account_switch_busy_guard*/ acct.provider === 'antigravity' && hostBusy.antigravitySwitchDeferred))
      );
      const isStaleAcct = Boolean(acct.usageStale);
      const isIneligibleAcct = acct.eligible === false;
      const isUnprobedStandby = Boolean(!isStaleAcct && !acct.active && (acct.unprobed || (!failover.known && pct === null)));
      const isUnknownReading = Boolean(!isStaleAcct && (acct.unprobed || (!failover.known && pct === null)));
      const needsProbeBtn = Boolean(isStaleAcct || isUnprobedStandby || (!acct.active && isUnknownReading));
      const rawLimits = Array.isArray(acct?.limits)
        ? acct.limits
        : Array.isArray(acct?.usage?.allLimits) && acct.usage.allLimits.length
          ? acct.usage.allLimits
          : Array.isArray(acct?.usage?.limits)
            ? acct.usage.limits
            : [];
      let hasLowLongerBar = false;
      for (const b of rawLimits) {
        if (!b || typeof b !== 'object' || b.known === false) continue;
        const kl = `${b.key || ''} ${b.bucketId || ''} ${b.label || ''}`.toLowerCase();
        if (b.pool === '3p' || /^3p-/i.test(String(b.key || b.bucketId || '')) || S.isThirdPartyQuotaBar?.(b)) continue;
        if (/\b(fable|argon)\b|extra\s+usage/i.test(kl)) continue;
        const { resetMs, expired } = resolveQuotaBarReset(b, nowMs);
        if (expired || !(resetMs > nowMs + 90 * 60 * 1000)) continue;
        const rawPct = b.pct !== undefined ? b.pct : b.usedPercent;
        if (typeof rawPct !== 'number' || !Number.isFinite(rawPct)) continue;
        if (Math.max(0, Math.min(100, Math.round(100 - rawPct))) <= 25) {
          hasLowLongerBar = true;
          break;
        }
      }
      const effPct = isStaleAcct ? null : pct;
      const resetInMs = Number(primaryPool?.resetInMs || 0);
      const resetMins =
        !failover.overFailoverThreshold &&
        !isUnknownReading &&
        !isStaleAcct &&
        effPct !== null &&
        effPct <= 25 &&
        resetInMs > 0 &&
        resetInMs <= 90 * 60 * 1000 &&
        !hasLowLongerBar
          ? Math.max(1, Math.round(resetInMs / 60000))
          : 0;
      const runBadge = acct.runningCount > 0 ? ` · Running ${acct.runningCount}` : '';
      const statusSuffix = isIneligibleAcct
        ? ' · Ineligible'
        : isStaleAcct
          ? ' · Stale'
          : failover.overFailoverThreshold
            ? ' Limit'
            : isUnprobedStandby
              ? ' Unprobed'
              : isUnknownReading
                ? ' Unknown'
                : effPct !== null
                  ? ` ${effPct}%${resetMins > 0 ? ` · ${resetMins}m` : ''}`
                  : '';
      const details = ` · ${provShort}${runBadge}${statusSuffix}`;
      const toneCls =
        isIneligibleAcct || failover.overFailoverThreshold || (effPct !== null && effPct <= 10)
          ? ' is-crit'
          : isStaleAcct || (effPct !== null && effPct <= 25) || isBusy
            ? ' is-low'
            : '';
      const tipText = isIneligibleAcct
        ? `${acct.displayName} (${provFull}): ineligible for this request`
        : failover.overFailoverThreshold && !isStaleAcct
          ? `${acct.displayName} (${provFull}): at usage limit`
          : isStaleAcct
            ? `${acct.displayName} (${provFull}): quota reading is stale (>5m); refresh or pin explicitly`
            : isUnprobedStandby || isUnknownReading
              ? `${acct.displayName} (${provFull}): quota unknown; probe or pin explicitly`
              : isBusy
                ? `${acct.displayName} (${provFull}): busy chat running on host`
                : ownFolder
                  ? `Pin this chat to ${acct.displayName} (${provFull}${effPct !== null ? `, ${effPct}% free` : ''}); default login stays unchanged`
                  : `${acct.displayName} (${provFull}${effPct !== null ? `, ${effPct}% free` : ''}${resetMins > 0 ? `, resets in ${resetMins}m` : ''})`;
      return { pct: effPct, provShort, isBusy, isUnprobedStandby, needsProbeBtn, resetMins, details, toneCls, tipText };
    };

    const renderAccountLabel = (name, details) => {
      const compact = name.length > 12 ? ' is-long' : '';
      return `<span class="vs-model-acct-pill-lbl tabular"><span class="vs-model-acct-name${compact}">${S.esc(name)}</span><span class="vs-model-acct-details">${S.esc(details)}</span></span>`;
    };

    const renderAccountPillHtml = (acct, selectedId, readonly = false) => {
      const meta = resolveAccountPillMeta(acct);
      const isSel = Boolean(selectedId && acct.id === selectedId);
      if (readonly) {
        return `<span class="vs-model-acct-pill is-readonly${isSel ? ' active' : ''}${meta.toneCls}" data-micro-tip="${S.esc(meta.tipText)}"><span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS?.[acct.provider] || ''}</span>${renderAccountLabel(acct.displayName, meta.details)}</span>`;
      }
      const pillBtnHtml = `<button type="button" class="vs-model-acct-pill${isSel ? ' active' : ''}${meta.toneCls}${meta.isBusy ? ' is-busy' : ''}" data-picker-select-account="${S.esc(acct.id)}" data-picker-acct-prov="${acct.provider}" aria-pressed="${isSel ? 'true' : 'false'}" data-micro-tip="${S.esc(meta.tipText)}"><span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS?.[acct.provider] || ''}</span>${renderAccountLabel(acct.displayName, meta.details)}</button>`;
      if (!meta.needsProbeBtn) return pillBtnHtml;
      const probing = isAccountQuotaProbing(acct.id);
      return `<span class="vs-model-acct-pill-wrap">${pillBtnHtml}<button type="button" class="vs-model-acct-probe-btn" data-probe-standby-account="${S.esc(acct.id)}" data-probe-acct-prov="${acct.provider}"${probing ? ' disabled aria-busy="true"' : ''} data-micro-tip="Probe account quota now" aria-label="${S.esc(`Probe ${acct.displayName} quota now`)}">${probing ? 'Probing...' : 'Probe now'}</button></span>`;
    };

    if (isDraftMode) {
      if (titleEl) {
        titleEl.textContent = S.isPhoneHome?.() ? 'Setup' : 'Account & Model';
      }
      if (/*parity:provider_account_vault*/ viewProv === 'codex') {
        const codexAccts = getSignedInCodexPreviewAccounts();
        acctEl.hidden = false;
        if (!codexAccts.length) {
          setPickerHtml(
            acctEl,
            '<div class="vs-model-acct-empty"><span>No ChatGPT account signed in yet</span><button type="button" class="vs-model-acct-add-btn" data-account-add-remote="codex">+ Add Account</button></div>'
          );
          return;
        }
        const canPick = isCodexDraftView(cleanProv);
        const pinnedCodexId = canPick ? S.codexDraftAccountId() : '';
        const autoCodexBtn = canPick ? renderAutoAccountButton(viewProv, pinnedCodexId, codexAccts) : '';
        const pillsHtml = codexAccts
          .map((acct) => {
            const labelParts = [];
            if (acct.runningCount > 0) labelParts.push(`Running ${acct.runningCount}`);
            if (acct.eligible === false) labelParts.push('Ineligible');
            else if (acct.usageStale) labelParts.push('Stale');
            else if (acct.remainingPct !== null) labelParts.push(`${acct.remainingPct}%`);
            else labelParts.push('Unknown');
            const details = ' · ' + labelParts.join(' · ');
            const about = `${acct.displayName} (${acct.plan}${acct.remainingPct !== null ? `, ${acct.remainingPct}% free` : acct.usageStale ? ', stale' : ''})`;
            const glyph = `<span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS?.codex || ''}</span>${renderAccountLabel(acct.displayName, details)}`;
            if (!canPick) {
              return `<span class="vs-model-acct-pill is-readonly" data-micro-tip="${S.esc(about)}">${glyph}</span>`;
            }
            const isSel = pinnedCodexId === acct.id;
            const tip = isSel
              ? `Pinned to ${about} (click again for Auto)`
              : `Pin this session to ${about}; the active account stays as it is`;
            return `<button type="button" class="vs-model-acct-pill${isSel ? ' active' : ''}" data-picker-select-codex-account="${S.esc(acct.id)}" aria-pressed="${isSel ? 'true' : 'false'}" data-micro-tip="${S.esc(tip)}">${glyph}</button>`;
          })
          .join('');
        setPickerHtml(acctEl, `<div class="vs-model-acct-pills" role="group" aria-label="${canPick ? 'Codex account for this session' : 'Signed-in ChatGPT accounts'}">${autoCodexBtn}${pillsHtml}</div>`);
        return;
      }

      const provAccts = getSignedInProviderAccounts(cleanProv);
      if (!provAccts.length) {
        const provWord = /*parity:provider_ui_label*/ /*codex:none*/ cleanProv === 'claude' ? 'Claude' : 'Gemini';
        acctEl.hidden = false;
        setPickerHtml(
          acctEl,
          `<div class="vs-model-acct-empty"><span>No ${provWord} account signed in yet</span><button type="button" class="vs-model-acct-add-btn" data-account-add-remote="${cleanProv}">+ Add Account</button></div>`
        );
        return;
      }
      const pinnedId = resolveDraftPinnedAccountId(cleanProv);
      const autoBtnHtml = renderAutoAccountButton(cleanProv, pinnedId, provAccts);
      const pillsHtml = provAccts.map((acct) => renderAccountPillHtml(acct, pinnedId)).join('');
      acctEl.hidden = false;
      setPickerHtml(acctEl, `<div class="vs-model-acct-pills" role="group" aria-label="Provider accounts">${autoBtnHtml}${pillsHtml}</div>`);
      return;
    }

    if (titleEl) {
      titleEl.textContent = S.isPhoneHome?.() ? 'Setup' : /*parity:model_picker_catalog*/ /*codex:none*/ cleanProv === 'claude' ? 'Claude Code Model' : 'Model Selection';
    }
    const continueButton = activeRow?.id && !activeRow.archived
      ? '<button type="button" class="vs-model-acct-newchat-btn" data-account-continue>Choose an account in a linked chat</button>' : '';
    const selected = resolveBoundRowAccountId(activeRow, cleanProv);
    if (/*parity:provider_account_vault*/ cleanProv === 'codex') {
      const accounts = getSignedInCodexPreviewAccounts({ deviceId: activeRow?.deviceId });
      const only = S.$('model-picker-popover')?.classList.contains('accounts-only');
      const restriction = switchRestriction(activeRow);
      const pending = pendingMoves.get(activeRow?.id);
      const items = accounts.map(a => {
        const quota = a.remainingPct == null ? 'Quota unknown' : a.remainingPct + '% left';
        if (only && !restriction) {
          const current = a.id === selected;
          const chosen = a.id === (pending?.to || selected);
          const status = current ? 'Current' : a.eligible === false ? 'Unavailable' :
            a.remainingPct === 0 ? 'Exhausted' : chosen ? 'Next send' : '';
          const disabled = current ? !pending : a.eligible === false || a.remainingPct === 0;
          return `<button type="button" class="vs-model-acct-pill${chosen ? ' active' : ''}" data-switch-codex="${S.esc(a.id)}" aria-pressed="${chosen}"${disabled ? ' disabled' : ''}>${renderAccountLabel(a.displayName, ' \u00b7 ' + quota + (status ? ' \u00b7 ' + status : ''))}</button>`;
        }
        return `<span class="vs-model-acct-pill is-readonly${a.id === selected ? ' active' : ''}">${S.esc(a.displayName)} · ${quota}</span>`;
      });
      const note = only ? '<div class="vs-model-session-acct-status">' +
        (restriction || 'Your next message pins this chat to the selected account. History, model and default account stay the same.') + '</div>' : '';
      const cancel = only && pending ? '<button type="button" class="vs-model-acct-reset-btn" data-switch-codex="">Cancel switch</button>' : '';
      acctEl.hidden = !items.length && !continueButton && !only;
      setPickerHtml(acctEl, note + '<div class="vs-model-acct-pills">' + items.join('') + cancel + '</div>' + (restriction ? continueButton : ''));
      return;
    }
    const sameProvAccts = getSignedInProviderAccounts(cleanProv, { deviceId: activeRow?.deviceId });
    const curAcct = sameProvAccts.find(a => a.id === selected) || null;
    const subKey = resolveModelSubPoolKey(
      cleanProv,
      modelCfg?.modelEntry || { id: modelCfg?.modelId || '', label: modelCfg?.displayLabel || '' }
    );
    const curPools = curAcct ? extractAccountPoolSnapshot(curAcct, nowMs) : null;
    const curMeta = curAcct ? resolveAccountPillMeta(curAcct) : null;
    // Fable's number is its own pool's or none: the account's headline number is the Opus pool's.
    const curSubRem = curPools?.[subKey]?.remainingPct ?? (subKey === 'claudeFable' ? null : curMeta?.pct ?? null);
    const poolName = formatPoolShortLabel(subKey);
    const curFailover = curAcct ? inspectAccountFailoverLimits(curAcct, nowMs) : null;
    const curToneCls =
      curFailover?.overFailoverThreshold || (curSubRem !== null && curSubRem <= 10)
        ? ' is-crit'
        : curSubRem !== null && curSubRem <= 25
          ? ' is-low'
          : '';

    if (!curAcct && !continueButton) {
      acctEl.hidden = true;
      setPickerHtml(acctEl, '');
      return;
    }

    const parts = [];
    if (sameProvAccts.length > 1) {
      const selectedId = curAcct?.id || '';
      const pillsHtml = sameProvAccts.map((acct) => renderAccountPillHtml(acct, selectedId, true)).join('');
      parts.push(`<div class="vs-model-acct-pills" role="group" aria-label="Provider accounts">${pillsHtml}</div>`);
    }
    if (curAcct) {
      const provShort = /*parity:provider_ui_label*/ cleanProv === 'claude' ? 'Claude' : cleanProv === 'codex' ? 'Codex' : 'AGY';
      const statusText = `${curAcct.displayName} · ${provShort}${curSubRem !== null ? ` · ${poolName} ${curSubRem}% left` : ''}`;
      parts.push(
        `<div class="vs-model-session-acct-status${curToneCls}"><span class="prov-glyph" aria-hidden="true">${S.PROVIDER_ICONS?.[cleanProv] || ''}</span><span class="vs-model-session-acct-txt tabular">${S.esc(statusText)}</span></div>`
      );
    }

    acctEl.hidden = false;
    setPickerHtml(acctEl, parts.join('') + continueButton);
  }

  function pickerCatalogStatus(provider) {
    const source = { codex: liveCodexCatalog, claude: liveClaudeCatalog, antigravity: liveAntigravityCatalog }[provider];
    if (!source?.models.length) return 'Built-in defaults';
    const stamp = new Date(source.serverUpdatedAt || 0);
    if (!(stamp.getTime() > 0)) return 'Hub catalog';
    const stale = Date.now() - stamp.getTime() > 86400000;
    const when = stamp.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return S.esc((stale ? 'Older catalog' : 'Catalog') + ' \u00b7 ' + when);
  }

  function renderModelPickerPopover(provKey, modelCfg) {
    const bodyEl = S.$('model-picker-body');
    const titleEl = S.$('model-popover-title');
    if (!bodyEl) return;
    // Codex's picker is its own list (Codex plan Phase 5); the two other providers' pickers are as before.
    const cleanProv = S.providerOfFeature(provKey, 'model_picker_catalog');
    const isCodexPicker = /*parity:model_picker_catalog*/ cleanProv === 'codex';
    const viewProv = renderModelPickerProviders(cleanProv);
    const rankBar = S.$('picker-ranking');
    const scroll = bodyEl.closest('.vs-model-scroll');
    if (scroll && scroll.dataset.provider !== viewProv) {
      scroll.scrollTop = 0;
      scroll.dataset.provider = viewProv;
    }
    // The ChatGPT tab looked at from a draft of another provider, where no Codex session can start now: the
    // accounts, and why (a draft that can start one is a Codex draft, and gets Codex's own list below).
    if (/*parity:provider_ui_label*/ viewProv === 'codex' && !isCodexPicker) {
      if (rankBar) rankBar.hidden = true;
      const evalBox = S.$('picker-eval-assignment');
      if (evalBox) evalBox.hidden = true;
      renderModelPickerAccounts(cleanProv, modelCfg);
      const recEl = S.$('model-picker-rec');
      if (recEl) {
        recEl.hidden = true;
        setPickerHtml(recEl, '');
      }
      setPickerHtml(bodyEl, renderCodexBlockedPanelHtml());
      return;
    }
    syncDraftEvalAssignmentUi();
    const eligible = getEffectiveModelCatalog(cleanProv).filter(m => m.liveCatalogEntry?.inClientPicker !== false);
    const catalog = latestModelVersionsOnly(eligible);
    if (titleEl) {
      // On a phone the sheet holds the destination and access as well as the model: it is the setup of the message
      titleEl.textContent = S.isPhoneHome?.()
        ? 'Setup'
        : isDraftOrHomeComposer()
        ? 'Account & Model'
        : isCodexPicker
          ? 'Codex Model'
          : /*parity:model_picker_catalog*/ /*codex:own*/ cleanProv === 'claude'
          ? 'Claude Code Model'
          : 'Model Selection';
    }
    const isNewDraft = isDraftOrHomeComposer();
    const activeRow = !isNewDraft
      ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null
      : null;
    const selectedAcct = resolvePickerSelectedAccount(cleanProv, isNewDraft, activeRow);
    const acctPools = selectedAcct ? extractAccountPoolSnapshot(selectedAcct, Date.now()) : null;

    const effortOrder = ['low', 'medium', 'high', 'xhigh'];
    const tagClassFor = (txt) => {
      const l = String(txt || '').toLowerCase();
      if (l.includes('leaving')) return ' tag-leaving';
      if (l.includes('new')) return ' tag-new';
      if (l.includes('1m')) return ' tag-1m';
      if (l.includes('notice') || l.includes('neon')) return ' tag-notice';
      return '';
    };

    const renderModelRowHtml = (m, isSecondary = false) => {
      const tagTxt = String(
        m.tagTitle ||
          (/*parity:model_picker_catalog*/ /*codex:as-claude*/ cleanProv === 'antigravity'
            ? m.id.includes('flash')
              ? 'Fast'
              : m.badge === 'Recommended'
                ? m.badge
                : ''
            : m.badge) ||
          ''
      ).trim();
      const tagHtml = tagTxt ? `<span class="vs-model-item-tag${tagClassFor(tagTxt)}">${S.esc(tagTxt)}</span>` : '';
      const quotaPct = resolveModelPickerQuotaPct(cleanProv, m, selectedAcct, acctPools);
      const quotaCls = quotaPct == null ? '' : quotaPct <= 10 ? ' is-crit' : quotaPct <= 25 ? ' is-low' : '';
      const quotaBarHtml =
        quotaPct == null
          ? ''
          : `<span class="vs-model-quota${quotaCls}" aria-hidden="true"><span class="vs-model-quota-bar"><i style="width:${quotaPct}%"></i></span><span class="vs-model-quota-pct tabular">${quotaPct}%</span></span>`;
      const quotaAttr = quotaPct != null ? ` data-micro-tip="Quota remaining: ${quotaPct}%"` : '';
      const modelSupportsEff =
        m.supportsEffort !== false && (!Array.isArray(m.efforts) || m.efforts.length > 0);

      if (!modelSupportsEff) {
        const isSel = m.id === modelCfg.modelId;
        return `<button type="button" role="menuitemradio" aria-checked="${isSel ? 'true' : 'false'}" class="vs-model-menu-item vs-model-single-btn${isSel ? ' active' : ''}${isSecondary ? ' is-secondary-model' : ''}" data-select-model-combo="${S.esc(`${m.id}:`)}" data-select-ai-model="${S.esc(m.id)}" data-model-prov="${cleanProv}"${quotaAttr}><span class="vs-model-item-check">${isSel ? CHECK_MARK_SVG : ''}</span><span class="vs-model-item-name">${S.esc(m.label)}</span>${tagHtml}${quotaBarHtml}</button>`;
      }

      const mEffs = Array.isArray(m.efforts) && m.efforts.length ? m.efforts : ['low', 'medium', 'high'];
      const visibleEffs = effortOrder.filter((e) => mEffs.includes(e));
      const isFamSel = m.id === modelCfg.modelId;
      const chipsHtml = visibleEffs
        .map((effId) => {
          const effObj =
            THINKING_EFFORT_LEVELS.find((e) => e.id === effId) || THINKING_EFFORT_LEVELS[2];
          const isChipSel = isFamSel && effObj.id === modelCfg.effort;
          return `<button type="button" role="menuitemradio" aria-checked="${isChipSel ? 'true' : 'false'}" aria-label="${S.esc(`${m.label} (${effObj.label})`)}" class="vs-model-menu-item vs-model-eff-chip${isChipSel ? ' active' : ''}" data-select-model-combo="${S.esc(`${m.id}:${effObj.id}`)}" data-model-prov="${cleanProv}" data-micro-tip="${S.esc(`${m.label} (${effObj.label})`)}">${S.esc(effObj.label)}</button>`;
        })
        .join('');

      return `<div class="vs-model-family-row${isFamSel ? ' active' : ''}${isSecondary ? ' is-secondary-model' : ''}"><button type="button" class="vs-model-family-btn${isFamSel ? ' active' : ''}" data-select-ai-model="${S.esc(m.id)}" data-model-prov="${cleanProv}"${quotaAttr}><span class="vs-model-item-check">${isFamSel ? CHECK_MARK_SVG : ''}</span><span class="vs-model-item-name">${S.esc(m.label)}</span>${tagHtml}${quotaBarHtml}</button><div class="vs-model-inline-efforts" role="group" aria-label="${S.esc(`${m.label} thinking level`)}">${chipsHtml}</div></div>`;
    };

    // Join only exact versions on the selected provider, after newest-version filtering.
    // A report can rearrange eligible buttons but never creates a model or an effort.
    const wl = effectivePickerWorkload();
    if (pickerWorkload && pickerWorkload.value !== wl) pickerWorkload.value = wl;
    const unscopedRestricted = wl === '';
    const report = unscopedRestricted ? null : freshRanking(wl);
    const provider = canonicalGuideProvider(cleanProv);
    const task = pickerTask?.value;
    const rows = report?.tasks[task]?.filter(r => r.provider === provider) || [];
    const order = new Map();
    rows.forEach((r, i) => {
      const k = String(r.id || '').toLowerCase();
      if (k && !order.has(k)) order.set(k, i);
      const slugK = k.replace(/\./g, '-');
      if (slugK && !order.has(slugK)) order.set(slugK, i);
    });
    const grouped = { matches: [], other: [], orchestrator: [], frontier: [], fast: [], secondary: [] };
    const priority = new Map();
    for (const m of catalog) {
      const group = classifyPickerModelGroup(cleanProv, m);
      grouped[group].push(m);
      if (!order.size || group === 'secondary' || group === 'orchestrator') continue;
      const id = stripEffortSuffixForCatalog(m.id).toLowerCase();
      const cli = String(m.cliModel || '').toLowerCase();
      const rank = order.get(id) ?? order.get(id.replace(/\./g, '-')) ?? order.get(cli) ?? order.get(cli.replace(/\./g, '-'));
      if (rank === undefined) grouped.other.push(m);
      else priority.set(m, rank);
    }
    const decEl = S.$('picker-decision');
    const loadingChosenWl = Boolean(!report && !unscopedRestricted && pickerWorkloadChoice.workload && rankingRequest);
    if (rankBar) rankBar.hidden = !report && !unscopedRestricted && !loadingChosenWl;
    if (rankBar && unscopedRestricted) {
      S.$('picker-rank-status').textContent = 'Select workload scope';
      if (decEl) {
        decEl.hidden = false;
        setPickerHtml(
          decEl,
          '<span class="is-warn"><strong>Select a workload scope</strong> &middot; Draft mentions training, pretraining or kernel work. Choose a Workload above to load eligible task models (Hub checks prompt and plan policy at launch).</span>'
        );
      }
    } else if (rankBar && loadingChosenWl) {
      S.$('picker-rank-status').textContent = `Loading ${workloadLabelOf(wl)}…`;
      if (decEl) {
        decEl.hidden = true;
        setPickerHtml(decEl, '');
      }
    } else if (rankBar && report) {
      S.$('picker-rank-status').textContent = !task
        ? 'Catalog groups'
        : [report.host, report.limited ? 'Limited' : 'Live', wl !== 'none' ? workloadLabelOf(wl) : '', guideDate(report.at), !priority.size && 'No provider match']
            .filter(Boolean)
            .join(' · ');
      if (decEl) {
        const decisionHtml = task ? renderPickerDecisionHtml(report, task) : '';
        decEl.hidden = !decisionHtml;
        setPickerHtml(decEl, decisionHtml);
      }
    } else if (decEl) {
      decEl.hidden = true;
      setPickerHtml(decEl, '');
    }
    let specs = PICKER_GROUP_SPECS;
    if (priority.size) {
      grouped.matches = [...priority.keys()].sort((a,b) => priority.get(a) - priority.get(b));
      specs = [
        {id:'matches', title:'Best matches for ' + guideTasks[task][0].toLowerCase()},
        PICKER_GROUP_SPECS.find(spec => spec.id === 'orchestrator'),
        {id:'other', title:'Other available models'}
      ];
    }

    const groupBlocks = [];
    for (const spec of specs) {
      const items = grouped[spec.id];
      if (!items.length) continue;
      const rows = items.map((m) => renderModelRowHtml(m, false)).join('');
      groupBlocks.push(`<div class="vs-model-group-hdr" data-model-group="${spec.id}">${S.esc(spec.title)}</div>${rows}`);
    }
    if (!catalog.length) groupBlocks.push('<div class="vs-model-group-hdr">No models offered by this provider.</div>');
    const secondaryItems = grouped.secondary;
    let familyGroupsHtml = groupBlocks.join('<div class="vs-model-menu-sep" role="separator"></div>');
    if (secondaryItems.length) {
      const secRows = secondaryItems.map((m) => renderModelRowHtml(m, true)).join('');
      familyGroupsHtml += `${familyGroupsHtml ? '<div class="vs-model-menu-sep vs-model-secondary-sep" role="separator"></div>' : ''}<div class="vs-model-group-hdr is-secondary">Legacy &amp; retiring</div>${secRows}`;
    }

    const showEffortBar = modelCfg?.supportsEffort !== false;
    const activeInCatalog = catalog.some((m) => m.id === modelCfg.modelId);
    const barEfforts = Array.isArray(modelCfg?.efforts) && modelCfg.efforts.length
      ? THINKING_EFFORT_LEVELS.filter((e) => modelCfg.efforts.includes(e.id))
      : THINKING_EFFORT_LEVELS;
    const effortsBarHtml = barEfforts
      .map((eff) => {
        const isSel = eff.id === modelCfg.effort;
        return `<button type="button" class="vs-effort-pill${isSel ? ' active' : ''}" data-select-ai-effort="${S.esc(eff.id)}" data-model-prov="${cleanProv}" aria-pressed="${isSel ? 'true' : 'false'}">${S.esc(eff.label)}</button>`;
      })
      .join('');

    const effortFooterHtml = !showEffortBar
      ? ''
      : !activeInCatalog || modelPickerAdjustEffortOpen
        ? `<div class="vs-model-menu-sep" role="separator"></div>
           <div class="vs-model-effort-bar" role="group" aria-label="Thinking Level">
             <span class="vs-model-effort-lbl">Thinking</span>
             <div class="vs-model-effort-pills">${effortsBarHtml}</div>
           </div>`
        : `<div class="vs-model-menu-sep" role="separator"></div>
           <div class="vs-model-effort-toggle-row">
             <button type="button" class="vs-effort-adjust-btn" data-toggle-model-effort-bar="1">Thinking: ${S.esc(modelCfg.effortLabel || 'High')} · Adjust</button>
           </div>`;

    setPickerHtml(
      bodyEl,
      `
      <div class="vs-model-info"><span>${pickerCatalogStatus(cleanProv)}</span>${catalog.some(m => m.supportsEffort) ? '<span>Thinking level</span>' : ''}</div>
      <div class="vs-model-menu-list">${familyGroupsHtml}</div>
      ${effortFooterHtml}
    `
    );
    lastPickerRenderMeta = { provKey: cleanProv, modelCfg };
    if (isCodexPicker) {
      const recEl = S.$('model-picker-rec');
      if (recEl) { recEl.hidden = true; setPickerHtml(recEl, ''); }
      renderModelPickerAccounts(cleanProv, modelCfg);
      return;
    }
    renderModelPickerRecommendation(cleanProv);
  }

  function formatProviderPlanLabel(cand) {
    if (!cand) return '';
    if (/*parity:provider_ui_label*/ /*codex:none*/ cand.provider === 'claude') {
      const plan = String(cand.accountPlan || '');
      if (/ultra/i.test(plan)) return 'Claude Ultra';
      if (/\bmax\b/i.test(plan)) return 'Claude Max';
      return 'Claude Code';
    }
    return 'Antigravity';
  }

  function formatPoolShortLabel(subPoolKey = '') {
    if (subPoolKey === 'thirdParty') return '3P';
    if (subPoolKey === 'argon') return 'Argon';
    if (subPoolKey === 'flash') return 'Flash';
    if (subPoolKey === 'claudeFable') return 'Fable';
    if (subPoolKey === 'claudeOpus' || subPoolKey === 'claudeSonnet') return 'Weekly';
    return 'Gemini';
  }

  function formatResetShort(resetInMs) {
    const ms = Number(resetInMs || 0);
    if (!(ms > 0)) return '';
    const mins = Math.round(ms / 60000);
    if (mins < 60) return `${Math.max(1, mins)}m`;
    const hrs = Math.round(ms / 3600000);
    if (hrs < 48) return `${Math.max(1, hrs)} hr`;
    const days = Math.round(ms / 86400000);
    return `${Math.max(1, days)}d`;
  }

  function formatAccountTargetPhrase(cand, totalProvAccts = 1) {
    if (!cand) return '';
    const provLbl = formatProviderPlanLabel(cand);
    const lbl = String(cand.accountLabel || '').trim();
    if (!lbl || (lbl === 'Primary' && !cand.accountEmail && totalProvAccts <= 1)) {
      return provLbl;
    }
    return `${lbl} (${provLbl})`;
  }

  function formatCandidateModelDisplay(cand) {
    if (!cand) return '';
    if (cand.isOrchestrator) return cand.modelLabel || 'Orchestrator';
    return cand.effortLabel ? `${cand.modelLabel} (${cand.effortLabel})` : String(cand.modelLabel || '');
  }

  function buildAccountPoolComparisons(rec, winner, provCounts) {
    const nowMs = Number(rec?.nowMs || Date.now());
    const hostBusy = rec?.hostBusy || inspectHostBusySessions();
    const byAccount = new Map();
    for (const c of rec?.candidates || []) {
      if (c?.accountId && !byAccount.has(c.accountId)) byAccount.set(c.accountId, c);
    }
    for (const provKey of ['antigravity', 'claude']) {
      const accts = getSignedInProviderAccounts(provKey);
      if (!accts.length) continue;
      const cfg = getEffectiveSessionModelConfig(rec?.activeRow || null, provKey, Boolean(rec?.isNewDraft));
      const entry = cfg?.modelEntry || getEffectiveModelCatalog(provKey)[0] || { id: cfg?.modelId || '', label: cfg?.displayLabel || '' };
      const subPoolKey = resolveModelSubPoolKey(provKey, entry);
      for (const acct of accts) {
        if (byAccount.has(acct.id)) continue;
        const pools = extractAccountPoolSnapshot(acct, nowMs);
        const failover = inspectAccountFailoverLimits(acct, nowMs);
        const pool = pools[subPoolKey] || { remainingPct: null, resetInMs: null, expiringSoonHours: null };
        const isStandby = !acct.active;
        const startsInOwnFolder = canStartOnChosenAccount(provKey, acct, Boolean(rec?.isNewDraft || provKey !== rec?.activeRow?.provider));
        const switchBlockedByBusy = Boolean(
          isStandby && !startsInOwnFolder && /*parity:account_switch_busy_guard*/ provKey === 'claude' && hostBusy.claudeSwitchBlocked
        );
        const switchDeferredByBusy = Boolean(
          isStandby && !startsInOwnFolder && /*parity:account_switch_busy_guard*/ provKey === 'antigravity' && hostBusy.antigravitySwitchDeferred
        );
        byAccount.set(acct.id, {
          provider: provKey,
          accountId: acct.id,
          accountLabel: acct.displayName,
          accountEmail: acct.email,
          accountPlan: acct.plan,
          isStandbyAccount: isStandby,
          ...(startsInOwnFolder ? { startsInOwnFolder: true } : {}),
          unprobedStandby: Boolean(isStandby && (pool.remainingPct === null || !failover.known)),
          atFailoverLimit: failover.overFailoverThreshold,
          modelId: entry.id,
          modelLabel: entry.label,
          isOrchestrator: Boolean(entry.isOrchestrator),
          effort: cfg?.effort || '',
          effortLabel: entry.isOrchestrator ? 'Auto' : (cfg?.effortLabel || formatEffortWord(cfg?.effort || '')),
          subPoolKey,
          remainingPct: pool.remainingPct,
          resetInMs: pool.resetInMs,
          expiringSoonHours: pool.expiringSoonHours,
          switchBlockedByBusy,
          switchDeferredByBusy,
          switchMode: isStandby ? (startsInOwnFolder ? 'own_folder' : 'stage_on_send') : 'none',
          ...(rec?.offerContext
            ? {
                poolOfferContext: Object.freeze({
                  context: rec.offerContext,
                  hadSharedProvenance: Boolean(rec.provenance),
                  sharedProvenance: rec.provenance || null
                })
              }
            : {})
        });
      }
    }
    return Array.from(byAccount.values()).map((c) => ({
      accountId: c.accountId,
      provider: c.provider,
      accountLabel: c.accountLabel,
      providerLabel: formatProviderPlanLabel(c),
      targetLabel: formatAccountTargetPhrase(c, provCounts[c.provider] || 1),
      modelId: c.modelId,
      modelLabel: c.modelLabel,
      effort: c.effort,
      modelDisplay: formatCandidateModelDisplay(c),
      poolShort: formatPoolShortLabel(c.subPoolKey),
      remainingPct: c.remainingPct,
      expiringSoonHours: c.expiringSoonHours,
      resetInLabel: c.resetInMs ? formatResetShort(c.resetInMs) : '',
      isWinner: Boolean(winner && c.accountId === winner.accountId && c.modelId === winner.modelId),
      isActiveAccount: !c.isStandbyAccount,
      isBusyBlocked: Boolean(c.switchBlockedByBusy || c.switchDeferredByBusy),
      unprobedStandby: Boolean(c.unprobedStandby),
      atFailoverLimit: Boolean(c.atFailoverLimit),
      candidate: c
    }));
  }

  function formatModelRecommendationText(recOrOpts, opts = {}) {
    const rec =
      recOrOpts &&
      typeof recOrOpts === 'object' &&
      Array.isArray(recOrOpts.candidates) &&
      recOrOpts.intent
        ? recOrOpts
        : recommendAccountAndModel(
            typeof recOrOpts === 'string' ? { ...opts, promptText: recOrOpts } : recOrOpts || {}
          );
    const provCounts = {
      antigravity: getSignedInProviderAccounts('antigravity').length,
      claude: getSignedInProviderAccounts('claude').length
    };
    const winner =
      opts.forceInPlace && rec.inPlaceRecommendation
        ? rec.inPlaceRecommendation
        : (opts.preferNewSession || rec.suggestNewSession) && rec.crossAccountRecommendation
          ? rec.crossAccountRecommendation
          : rec.recommended;
    const accountComparisons = buildAccountPoolComparisons(rec, winner, provCounts);

    if (!winner) {
      const hasAccounts = accountComparisons.length > 0;
      const headline = rec.requiresWorkloadScope
        ? 'Select a workload scope in Model Guide or the picker to check eligible models.'
        : rec.decisionStatus === 'blocked'
          ? 'No policy-eligible route is available on this host for the selected scope.'
          : hasAccounts
            ? 'Compare signed-in account pools below. Open Model Guide for verified task decisions.'
            : 'Sign in to Antigravity or Claude Code to compare account pools.';
      const reason = rec.requiresWorkloadScope
        ? 'Draft mentions restricted or ambiguous training or kernel work. Generic task recommendations are not authorized for a draft.'
        : hasAccounts
          ? 'Task recommendations consume verified live host decisions only. Hub checks prompt and plan policy at launch.'
          : 'Connect a host or sign in to an account so THEO can read live pool headroom.';
      return {
        available: false,
        winner: null,
        runnerUp: null,
        intentBadge: rec.requiresWorkloadScope ? 'Workload Required' : 'Account Pools',
        targetSummary: rec.requiresWorkloadScope ? 'Workload scope required' : 'Account pools',
        headline,
        reason,
        runnerUpText: '',
        compactHintText: headline,
        text: `${headline} ${reason}`.trim(),
        actionLabel: '',
        isAlreadySelected: false,
        suggestNewSession: false,
        needsNewSession: false,
        accountComparisons
      };
    }

    const winnerAcctTarget = formatAccountTargetPhrase(winner, provCounts[winner.provider] || 1);
    const winnerModelDisp = formatCandidateModelDisplay(winner);
    const winnerPoolShort = formatPoolShortLabel(winner.subPoolKey);
    const targetSummary = `${winnerAcctTarget} · ${winnerModelDisp}`;
    const taskTitle = guideTasks[rec.taskKey]?.[0] || 'Task';
    const wlTitle = rec.workload && rec.workload !== 'none' ? ` · ${workloadLabelOf(rec.workload)}` : '';
    const intentBadge = `${taskTitle}${wlTitle}`;
    const fitPhrase = `verified host task guide (${formatGuideEffort(rec.sharedEffort || winner.effort)} effort)`;

    const reasonParts = [];
    if (winner.remainingPct !== null) {
      if (winner.expiringSoonHours !== null) {
        const expLabel =
          winner.expiringSoonHours < 1
            ? `${Math.max(5, Math.round(winner.expiringSoonHours * 60))}m`
            : `${Math.round(winner.expiringSoonHours * 10) / 10} hr`;
        const saveTarget =
          (rec.candidates || []).find(
            (c) =>
              c &&
              c.accountId !== winner.accountId &&
              !c.atFailoverLimit &&
              !c.exhausted &&
              !c.contextTooSmall &&
              c.remainingPct !== null &&
              c.resetInMs !== null &&
              c.resetInMs > 24 * 3600000
          ) || rec.runnerUp;
        let saveClause = '';
        if (saveTarget && saveTarget.remainingPct !== null && saveTarget.resetInMs !== null && saveTarget.resetInMs > 24 * 3600000) {
          const ruDays = formatResetShort(saveTarget.resetInMs);
          const ruScope = formatAccountTargetPhrase(saveTarget, provCounts[saveTarget.provider] || 1);
          saveClause = `, saving ${ruScope} (${saveTarget.remainingPct}%, ${ruDays} left)`;
        }
        reasonParts.push(`${winner.remainingPct}% ${winnerPoolShort} resets in ${expLabel}${saveClause}`);
      } else {
        const curComp = winner.resetInMs !== null && winner.resetInMs > 0 ? ` (resets in ${formatResetShort(winner.resetInMs)})` : '';
        reasonParts.push(`${winner.remainingPct}% ${winnerPoolShort} free${curComp}`);
      }
    } else if (winner.unprobedStandby) {
      reasonParts.push('standby pool unprobed');
    }
    reasonParts.push('Hub checks prompt and plan policy at launch');

    const headline = `Task guide (${intentBadge}): ${targetSummary}.`;
    const reason = `${fitPhrase}; ${reasonParts.join('; ')}.`;
    const ru =
      (rec.candidates || []).find(
        (c) => c && c.accountId !== winner.accountId && !c.atFailoverLimit && !c.exhausted && !c.contextTooSmall
      ) || rec.runnerUp;
    const runnerUpText = ru
      ? `Alternate account: ${formatAccountTargetPhrase(ru, provCounts[ru.provider] || 1)} · ${formatCandidateModelDisplay(ru)}${
          ru.remainingPct !== null ? ` (${ru.remainingPct}% ${formatPoolShortLabel(ru.subPoolKey)} left)` : ''
        }.`
      : '';

    const curSel = rec.currentSelection;
    const isAlreadySelected = Boolean(
      curSel &&
        !rec.suggestNewSession &&
        winner.provider === curSel.provider &&
        winner.accountId === curSel.accountId &&
        winner.modelId === curSel.modelId &&
        (winner.effort || '') === (curSel.effort || '')
    );
    const needsNewSession = Boolean(
      rec.suggestNewSession || (!rec.isNewDraft && winner.provider !== rec.currentProvider)
    );
    const actionLabel = isAlreadySelected ? 'Selected' : needsNewSession ? 'New Chat' : 'Use';

    return {
      available: true,
      winner,
      runnerUp: ru || null,
      intentBadge,
      fitPhrase,
      targetSummary,
      headline,
      reason,
      runnerUpText,
      compactHintText: `Task guide: ${targetSummary}`,
      text: `${headline} ${reason}`.trim(),
      actionLabel,
      isAlreadySelected,
      suggestNewSession: Boolean(rec.suggestNewSession),
      needsNewSession,
      accountComparisons
    };
  }

  let lastPickerRenderMeta = null;
  let syncingOpenPickerOnDraftEdit = false;

  function renderModelPickerRecommendation() {
    syncDraftEvalAssignmentUi();
    if (!String(S.$('composer-input')?.value || '').trim() && (pickerWorkloadChoice.workload || pickerWorkloadChoice.draftText)) {
      pickerWorkloadChoice = { draftText: '', workload: '' };
    }
    const recEl = S.$('model-picker-rec');
    if (recEl) {
      recEl.hidden = true;
      setPickerHtml(recEl, '');
    }
    if (lastPickerRenderMeta) {
      if (
        !syncingOpenPickerOnDraftEdit &&
        S.$('model-picker-popover')?.hidden === false &&
        pickerWorkload &&
        pickerWorkload.value !== effectivePickerWorkload()
      ) {
        syncingOpenPickerOnDraftEdit = true;
        try {
          renderModelPickerPopover(lastPickerRenderMeta.provKey, lastPickerRenderMeta.modelCfg);
          return null;
        } finally {
          syncingOpenPickerOnDraftEdit = false;
        }
      }
      renderModelPickerAccounts(lastPickerRenderMeta.provKey, lastPickerRenderMeta.modelCfg);
    }
    return null;
  }

  const probingAccountIds = new Set();

  function isAccountQuotaProbing(accountId = '') {
    const cleanId = String(accountId || '').trim();
    return Boolean(cleanId && probingAccountIds.has(cleanId));
  }

  function refreshOpenPickerAndRecommendUi() {
    const modPop = S.$('model-picker-popover');
    if (modPop && !modPop.hidden) {
      const isNewDraft = isDraftOrHomeComposer();
      const activeRow = !isNewDraft
        ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null
        : null;
      const inNewView = typeof S.isNewSessionMode === 'function' && S.isNewSessionMode();
      const provKey = isNewDraft
        ? inNewView
          ? S.newSessionProviderOfMode(S.prefs?.composerMode) || 'antigravity'
          : S.sessionProviderOf(lastPickerRenderMeta?.provKey || 'antigravity')
        : activeRow?.provider || lastPickerRenderMeta?.provKey || 'antigravity';
      const modelCfg = getEffectiveSessionModelConfig(activeRow, provKey, isNewDraft);
      renderModelPickerPopover(provKey, modelCfg);
      positionModelPickerPopover(S.$('composer-model-btn'));
    }
    S.syncComposerRecommendationUi?.();
  }

  async function probeStandbyAccountQuota(accountId, provider = '') {
    if (typeof S.isPinLocked === 'function' && S.isPinLocked()) return null;
    const acctId = String(accountId || '').trim();
    const cleanProv = S.liveProviderOf(provider);
    if (!acctId || probingAccountIds.has(acctId)) return null;
    const acctBefore = getSignedInProviderAccounts(cleanProv).find((a) => a.id === acctId) || null;
    const acctLabel = acctBefore?.displayName || acctId;
    probingAccountIds.add(acctId);
    refreshOpenPickerAndRecommendUi();
    try {
      const targetDeviceId =
        resolveAccountHostDeviceId() || S.resolveLiveAccountHostForAdd?.()?.id || '';
      const res = await S.dispatchRemoteCommand?.({
        type: 'sessionAction',
        action: 'accountRefresh',
        subAction: 'accountRefresh',
        accountId: acctId,
        provider: cleanProv,
        liveOnly: true,
        ...(targetDeviceId ? { targetDeviceId } : {})
      });
      if (res?.ok && res?.out?.providers && typeof res.out.providers === 'object') {
        S.applyProbedProvidersSnapshot?.(res.out.providers, targetDeviceId);
      } else if (res?.ok) {
        await Promise.resolve(S.syncData?.({ toast: false })).catch(() => {});
      }
      const acctAfter = getSignedInProviderAccounts(cleanProv).find((a) => a.id === acctId) || null;
      const failoverAfter = acctAfter ? inspectAccountFailoverLimits(acctAfter) : null;
      const poolsAfter = acctAfter ? extractAccountPoolSnapshot(acctAfter) : null;
      const remPct = poolsAfter
        ? /*parity:model_recommendation*/ cleanProv === 'claude'
          ? poolsAfter.claudeOpus?.remainingPct ?? poolsAfter.claudeSonnet?.remainingPct ?? null
          : poolsAfter.carbonHydrogen?.remainingPct ??
            poolsAfter.argon?.remainingPct ??
            poolsAfter.thirdParty?.remainingPct ??
            null
        : null;
      if (!res?.ok) {
        S.showToast?.(
          res?.mode === 'no_live_link'
            ? 'Connect a live host to probe standby account quota'
            : res?.error || `Could not probe ${acctLabel} quota`
        );
      } else if (acctAfter && !acctAfter.unprobed && !acctAfter.usageStale && (failoverAfter?.known || remPct !== null)) {
        S.showToast?.(
          `Probed ${acctAfter.displayName}: ${remPct !== null ? `${remPct}% remaining` : 'quota updated'}`
        );
      } else {
        S.showToast?.(`Could not probe ${acctLabel} quota (check sign-in on host)`);
      }
      return res || null;
    } catch {
      S.showToast?.(`Could not probe ${acctLabel} quota`);
      return null;
    } finally {
      probingAccountIds.delete(acctId);
      S.renderPulseView?.();
      S.renderIdeSidebar?.();
      refreshOpenPickerAndRecommendUi();
    }
  }

  function handleModelRecGlobalClick(e, modPop) {
    const move = e?.target?.closest?.('[data-switch-codex]');
    if (move) {
      e.preventDefault();
      e.stopPropagation();
      const id = S.prefs.selectedThreadId;
      const row = S.appState?.rows?.find(r => r.id === id);
      if (S.isPinLocked?.() || isDraftOrHomeComposer() || /*parity:session_account_pill*/ row?.provider !== 'codex') return true;
      const to = move.dataset.switchCodex;
      if (!to || to === row.accountMark?.accountId) stageMove(id, null);
      else {
        const reason = switchRestriction(row);
        const acct = getSignedInCodexPreviewAccounts({ deviceId: row.deviceId }).find(a => a.id === to);
        if (reason || !acct || acct.eligible === false || acct.remainingPct === 0) {
          S.showToast?.(reason || 'This account is unavailable.');
          return true;
        }
        stageMove(id, { from: row.accountMark.accountId, to });
      }
      modPop.hidden = true;
      S.$('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      S.renderChatView(false);
      return true;
    }
    if (e?.target?.closest?.('[data-account-continue]')) {
      e.preventDefault();
      e.stopPropagation();
      const id = S.prefs.selectedThreadId;
      const row = S.appState?.rows?.find(r => r.id === id);
      if (!row || row.archived || S.isPinLocked?.()) return true;
      if (S.getSavedNewDraftLinkMeta?.()?.hasContent &&
          !window.confirm('Keep your unsent draft and add a link to this session?')) return true;
      const cfg = getEffectiveSessionModelConfig(row, row.provider, false);
      if (!S.continueInProvider?.(id, row.provider)) return true;
      setSessionModelConfig({ provider: row.provider, modelId: cfg.modelId, effort: cfg.effort,
        persistProviderDefault: false, clearAccountPin: true });
      if (modPop) {
        modPop.hidden = false;
        positionModelPickerPopover(S.$('composer-account-btn'));
      }
      S.showToast?.('Pick an account for the linked chat. The original keeps its account.');
      return true;
    }
    const provTabBtn = e?.target?.closest?.('[data-picker-provider]');
    if (provTabBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      const targetProv = String(provTabBtn.dataset.pickerProvider || '').trim();
      const cleanTarget = S.sessionProviderOf(targetProv);
      if (cleanTarget === S.REFUSED_PROVIDER) return true;
      const fromChat = !isDraftOrHomeComposer();
      if (fromChat) {
        if (provTabBtn.getAttribute('aria-selected') === 'true') return true;
        if (!S.canStartProviderSession?.(cleanTarget)) {
          const name = PICKER_PROVIDER_TABS.find((tab) => tab.id === cleanTarget)?.label;
          S.showToast?.(S.LIVE_PROVIDERS.includes(cleanTarget)
            ? `Sign in to ${name} in Accounts & Usage to start a session.`
            : S.codexStartBlockedNote?.());
          return true;
        }
        if (S.getSavedNewDraftLinkMeta?.()?.hasContent &&
            !window.confirm('You have an unsent new session draft. Keep its contents and link it to this chat with the new provider?')) return true;
        if (!S.continueInProvider?.(S.prefs.selectedThreadId, cleanTarget)) return true;
      }
      // ChatGPT (Codex plan Phase 5): the draft becomes a Codex one below, like the other two tabs, where a Codex
      // session can start now. Where it cannot, the draft stays as it is and the tab shows the accounts and why.
      if (/*parity:provider_ui_label*/ targetProv === 'codex' && !S.canStartProviderSession?.('codex')) {
        pickerPreviewProvider = 'codex';
        const curProv = S.sessionProviderOf(S.newSessionProviderOfMode(S.prefs?.composerMode) || 'antigravity');
        const curCfg = getEffectiveSessionModelConfig(null, curProv, true);
        renderModelPickerPopover(curProv, curCfg);
        if (modPop) {
          modPop.hidden = false;
          S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
          positionModelPickerPopover(S.$('composer-model-btn'));
        }
        return true;
      }
      pickerPreviewProvider = '';
      const isInNewView = typeof S.isNewSessionMode === 'function' && S.isNewSessionMode();
      // Choosing a provider for a linked continuation must not change New Session.
      if (S.prefs && !S.prefs.newSessionParentId) S.prefs.lastNewSessionProvider = cleanTarget;
      if (fromChat) {
        S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      } else if (!isInNewView) {
        S.enterNewSessionMode?.(cleanTarget, { parentId: '', groupId: '', clearParent: true, clearGroup: true });
      } else {
        const wasOpusRoute = Boolean(S.activeOpusRouteWorkload);
        S.activeOpusRouteWorkload = '';
        if (wasOpusRoute) {
          S.newDraftModelOverride = null;
          S.syncSavedNewDraftModelOverride?.();
        }
        if (S.prefs) {
          S.prefs.composerMode = S.newSessionModeOf(cleanTarget) || 'new-antigravity';
          S.prefs.newDraftTabProv = cleanTarget;
          S.clearLinkedChatRejection?.();
          S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
          S.updateComposerModePills?.();
        }
        setSessionModelConfig({ provider: cleanTarget, persistProviderDefault: false });
        S.renderIdeSidebar?.();
        S.renderSessionsView?.();
      }
      if (modPop) {
        modPop.hidden = false;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
        positionModelPickerPopover(S.$('composer-model-btn'));
      }
      S.syncComposerRecommendationUi?.();
      return true;
    }
    const probeBtn = e?.target?.closest?.('[data-probe-standby-account]');
    if (probeBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      const wasInPicker = Boolean(modPop && !modPop.hidden);
      void probeStandbyAccountQuota(
        probeBtn.dataset.probeStandbyAccount || '',
        probeBtn.dataset.probeAcctProv || ''
      );
      if (wasInPicker && modPop) {
        modPop.hidden = false;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
        positionModelPickerPopover(S.$('composer-model-btn'));
      }
      return true;
    }
    // The composer's Codex pill (how much the session asks): it opens its menu, and a level picked there is set
    // (js/sidebar.js openCodexAccessMenu, js/chat.js setComposerCodexAccess).
    const codexAccessOpenBtn = e?.target?.closest?.('[data-codex-access-open]');
    if (codexAccessOpenBtn) {
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      if (modPop && !modPop.hidden) {
        modPop.hidden = true;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        S.$('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      }
      S.haptic?.(8);
      S.openCodexAccessMenu?.(codexAccessOpenBtn);
      return true;
    }
    const codexAccessSetBtn = e?.target?.closest?.('[data-codex-access-set]');
    if (codexAccessSetBtn) {
      e.preventDefault();
      e.stopPropagation();
      const level = String(codexAccessSetBtn.dataset.codexAccessSet || '');
      S.closeIdeContextMenu?.();
      S.haptic?.(8);
      void S.setComposerCodexAccess?.(level);
      return true;
    }
    const clearAcctBtn = e?.target?.closest?.('[data-picker-clear-account]');
    if (clearAcctBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      if (!isDraftOrHomeComposer()) return true;
      const targetProv = S.sessionProviderOf(clearAcctBtn.dataset.pickerClearAccount || S.newSessionProviderOfMode(S.prefs?.composerMode) || 'antigravity');
      if (targetProv === S.REFUSED_PROVIDER) return true;
      setSessionModelConfig({ provider: targetProv, persistProviderDefault: false, clearAccountPin: true });
      if (modPop) {
        modPop.hidden = false;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
        positionModelPickerPopover(S.$('composer-model-btn'));
      }
      S.syncComposerRecommendationUi?.();
      S.showToast?.('Automatic account selection enabled');
      return true;
    }
    // A Codex account pill on a Codex draft: pins this session to that exact account with no login switch.
    const codexAcctBtn = e?.target?.closest?.('[data-picker-select-codex-account]');
    if (codexAcctBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      const acct = getSignedInCodexPreviewAccounts().find((a) => a.id === String(codexAcctBtn.dataset.pickerSelectCodexAccount || '').trim());
      // Only on a Codex draft: a session that has started keeps its account.
      if (!acct || !isCodexDraftView()) return true;
      if (acct.eligible === false) {
        S.showToast?.(`Cannot start on ${acct.displayName}: ${acct.ineligibleReason || 'account is ineligible'}`);
        return true;
      }
      if (!acct.usageStale && acct.remainingPct === 0) {
        S.showToast?.(`Cannot start on ${acct.displayName}: applicable quota is exhausted`);
        return true;
      }
      const alreadyPinned = resolveDraftPinnedAccountId('codex') === acct.id;
      if (alreadyPinned) {
        setSessionModelConfig({ provider: 'codex', persistProviderDefault: false, clearAccountPin: true });
      } else {
        setSessionModelConfig({ provider: 'codex', persistProviderDefault: false, accountId: acct.id });
      }
      if (modPop) {
        modPop.hidden = false;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
        positionModelPickerPopover(S.$('composer-model-btn'));
      }
      S.showToast?.(
        alreadyPinned
          ? 'Unpinned Codex account; automatic quota selection enabled'
          : `This session starts on ${acct.displayName} (Codex); the active account stays as it is.`
      );
      return true;
    }
    const pickerAcctBtn = e?.target?.closest?.('[data-picker-select-account]');
    if (pickerAcctBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      const acctId = String(pickerAcctBtn.dataset.pickerSelectAccount || '').trim();
      const prov = S.liveProviderOf(pickerAcctBtn.dataset.pickerAcctProv);
      const acct = getSignedInProviderAccounts(prov).find((a) => a.id === acctId);
      if (!acct) return true;
      const isNewDraft = isDraftOrHomeComposer();
      const activeRow = !isNewDraft
        ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null
        : null;
      if (!isNewDraft) {
        if (activeRow && activeRow.provider !== prov) return true;
        const boundId = resolveBoundRowAccountId(activeRow, prov);
        if (boundId ? boundId !== acct.id : !acct.active) {
          S.showToast?.('Existing chats stay pinned to their account; open + New Session for another account');
        }
        return true;
      }
      const alreadyPinned = resolveDraftPinnedAccountId(prov) === acct.id;
      if (alreadyPinned) {
        setSessionModelConfig({ provider: prov, persistProviderDefault: false, clearAccountPin: true });
        if (modPop) {
          modPop.hidden = false;
          S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
          positionModelPickerPopover(S.$('composer-model-btn'));
        }
        S.syncComposerRecommendationUi?.();
        S.showToast?.('Unpinned account; automatic quota selection enabled');
        return true;
      }
      if (acct.eligible === false) {
        S.showToast?.(`Cannot start on ${acct.displayName}: ${acct.ineligibleReason || 'account is ineligible'}`);
        return true;
      }
      const failover = inspectAccountFailoverLimits(acct);
      if (!acct.usageStale && !acct.unprobed && failover.known && failover.overFailoverThreshold) {
        S.showToast?.(`Cannot start on ${acct.displayName}: it is at its usage limit`);
        return true;
      }
      const ownFolder = canStartOnChosenAccount(prov, acct, true);
      if (!ownFolder) {
        S.showToast?.(`Cannot start on ${acct.displayName} in an isolated folder on this PC`);
        return true;
      }
      pickerPreviewProvider = '';
      S.activeOpusRouteWorkload = '';
      if (S.prefs && !S.prefs.newSessionParentId) S.prefs.lastNewSessionProvider = prov;
      if (!(typeof S.isNewSessionMode === 'function' && S.isNewSessionMode())) {
        S.enterNewSessionMode?.(prov, { parentId: '', groupId: '', clearParent: true, clearGroup: true });
      } else if (S.prefs) {
        S.prefs.composerMode = S.newSessionModeOf(prov) || 'new-antigravity';
        S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
        S.updateComposerModePills?.();
      }
      setSessionModelConfig({ provider: prov, persistProviderDefault: false, accountId: acct.id });
      markDraftOwnFolder(true, acct.id);
      if (modPop) {
        modPop.hidden = false;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'true');
        positionModelPickerPopover(S.$('composer-model-btn'));
      }
      S.syncComposerRecommendationUi?.();
      S.showToast?.(
        `Pinned this chat to ${acct.displayName} (${providerLabel(prov)}); default login unchanged`
      );
      return true;
    }
    const famBtn = e?.target?.closest?.('.vs-model-family-btn[data-select-ai-model]');
    if (famBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      const mId = famBtn.dataset.selectAiModel || '';
      const prov = famBtn.dataset.modelProv || '';
      if (mId) {
        const cfg = setSessionModelConfig({ modelId: mId, provider: prov });
        modelPickerAdjustEffortOpen = false;
        pickerPreviewProvider = '';
        if (modPop) modPop.hidden = true;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        S.$('composer-account-btn')?.setAttribute('aria-expanded', 'false');
        S.syncComposerRecommendationUi?.();
        S.showToast?.(`Model set to ${cfg.displayLabel}`);
      }
      return true;
    }
    const openRecCardBtn = e?.target?.closest?.('[data-open-recommend-card]');
    if (openRecCardBtn) {
      if (S.isPinLocked?.()) return true;
      e.preventDefault();
      e.stopPropagation();
      S.closeComposerPlusMenu?.();
      S.haptic?.(8);
      const src = String(openRecCardBtn.dataset.openRecommendCard || 'button');
      if (src === 'picker-head' && modPop) {
        modPop.hidden = true;
        modelPickerAdjustEffortOpen = false;
        S.$('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        S.$('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      }
      S.openComposerRecommendCard?.({ source: src, fromMetaPrompt: false });
      return true;
    }
    return false;
  }

  const OPUS_WORKLOAD_ROUTES = [
    {
      id: 'cross-check',
      label: 'Cross-Check',
      tip: 'Adversarial Opus diff or spec check from the healthiest free Opus pool',
      hint: 'Paste diff, commit, or spec for adversarial Opus verification…'
    },
    {
      id: 'propagate',
      label: 'Propagate 5×',
      tip: 'Apply a verified vertical #1 spec across the other 5 ISABI verticals or verify_* gates',
      hint: 'Describe vertical #1 mechanism or verify_* gate to propagate across verticals…'
    },
    {
      id: 'prose',
      label: 'Trilingual / Docs',
      tip: 'Draft EN | عربي | FR copy or human-prepared .docx / .pptx / .pdf deliverables on Opus',
      hint: 'Draft EN | عربي | FR copy or human-prepared .docx / .pptx / .pdf deliverable…'
    }
  ];

  const USAGE_FRESHNESS_MAX_AGE_MS = 5 * 60_000;
  const USAGE_CLOCK_SKEW_TOLERANCE_MS = 60_000;

  function pickPositiveTimestamp(...vals) {
    for (const v of vals) {
      if (v === null || v === undefined || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return 0;
  }

  function isTimestampStale(at, nowMs = Date.now()) {
    const n = Number(at);
    if (!Number.isFinite(n) || n <= 0) return true;
    if (n > nowMs + USAGE_CLOCK_SKEW_TOLERANCE_MS) return true;
    return nowMs - n > USAGE_FRESHNESS_MAX_AGE_MS;
  }

  function resolveQuotaBarReset(bar, nowMs = Date.now()) {
    if (!bar || typeof bar !== 'object') return { resetMs: 0, expired: false };
    let resetMs = 0;
    const parseResetField = (val, isSecondsHint = false) => {
      if (val === null || val === undefined || val === '') return 0;
      if (typeof val === 'number') {
        if (!Number.isFinite(val) || val <= 0) return 0;
        return isSecondsHint || val < 1e11 ? val * 1000 : val;
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (!trimmed) return 0;
        if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
          const num = Number(trimmed);
          if (!Number.isFinite(num) || num <= 0) return 0;
          return isSecondsHint || num < 1e11 ? num * 1000 : num;
        }
        const parsed = Date.parse(trimmed);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      }
      return 0;
    };
    resetMs =
      parseResetField(bar.reset, false) ||
      parseResetField(bar.resetAtMs, false) ||
      parseResetField(bar.resetAt, true) ||
      parseResetField(bar.resetTime, false) ||
      0;
    const expired = Boolean(bar.expired || bar.windowExpired || (resetMs > 0 && resetMs <= nowMs));
    return { resetMs, expired };
  }

  function pickSpecificDeviceId(val) {
    const s = String(val || '').trim();
    return s && s !== 'all' && s !== 'auto' ? s : '';
  }

  function isDeviceKnownOffline(devId) {
    if (!devId) return false;
    const mapEntry = S.fleetDevicesMap?.get?.(devId);
    if (mapEntry && mapEntry.online === false) return true;
    const stateDevs = Array.isArray(S.appState?.devices) ? S.appState.devices : [];
    const found = stateDevs.find((d) => d && d.id === devId);
    return Boolean(found && found.online === false);
  }

  function filterProvidersForDevice(rawProviders, targetDeviceId, { requireRowDeviceMatch = false } = {}) {
    if (!rawProviders || typeof rawProviders !== 'object') return {};
    if (!targetDeviceId) return rawProviders;
    const out = {};
    for (const pk of ACCOUNT_PROVIDERS) {
      const provObj = rawProviders[pk];
      if (!provObj || typeof provObj !== 'object') continue;
      if (provObj.deviceId && provObj.deviceId !== targetDeviceId) continue;
      if (Array.isArray(provObj.accounts)) {
        const filtered = provObj.accounts.filter((a) => {
          if (!a || typeof a !== 'object') return false;
          if (a.deviceId) return a.deviceId === targetDeviceId;
          return !requireRowDeviceMatch;
        });
        if (!filtered.length && requireRowDeviceMatch) continue;
        out[pk] = { ...provObj, accounts: filtered };
      } else if (!requireRowDeviceMatch || provObj.deviceId === targetDeviceId) {
        out[pk] = provObj;
      }
    }
    return out;
  }

  function countExplicitProviderAccounts(provs) {
    if (!provs || typeof provs !== 'object') return 0;
    let total = 0;
    for (const pk of ACCOUNT_PROVIDERS) {
      const p = provs[pk];
      if (Array.isArray(p?.accounts)) total += p.accounts.length;
    }
    return total;
  }

  function buildUnifiedHostSnapshotMap() {
    const unified = new Map();
    const stateObj = S.appState?.hostSnapshotsByDevice;
    if (stateObj && typeof stateObj === 'object') {
      if (typeof stateObj.entries === 'function') {
        for (const [k, v] of stateObj.entries()) {
          if (k && v && typeof v === 'object') unified.set(String(k), v);
        }
      } else {
        for (const [k, v] of Object.entries(stateObj)) {
          if (k && v && typeof v === 'object') unified.set(String(k), v);
        }
      }
    }
    const liveMap = S.hostSnapshotsByDevice;
    if (liveMap && typeof liveMap.entries === 'function') {
      for (const [k, v] of liveMap.entries()) {
        if (k && v && typeof v === 'object') unified.set(String(k), v);
      }
    }
    return unified;
  }

  function hasFreshExplicitAccountTimestampInProviders(provs, nowMs) {
    if (!provs || typeof provs !== 'object') return false;
    for (const pk of ACCOUNT_PROVIDERS) {
      const p = provs[pk];
      if (!p || typeof p !== 'object') continue;
      const list = Array.isArray(p.accounts) && p.accounts.length ? p.accounts : [p];
      for (const a of list) {
        if (!isAccountEntrySignedIn(a) || a?.usageStale === true) continue;
        const at = pickPositiveTimestamp(a?.usage?.at, a?.quotaUpdatedAt);
        if (at > 0 && !isTimestampStale(at, nowMs)) return true;
      }
    }
    return false;
  }

  function evaluateHostSnapshotStale(snap, devId, rawProvs, nowMs) {
    if (snap?.snapshotStale === true || snap?.online === false || (devId && isDeviceKnownOffline(devId))) {
      return true;
    }
    const snapAt = pickPositiveTimestamp(snap?.generatedAt, snap?.updatedAt);
    if (snapAt > 0 && isTimestampStale(snapAt, nowMs)) {
      return !hasFreshExplicitAccountTimestampInProviders(rawProvs, nowMs);
    }
    return false;
  }

  // Older probes can report failed IDs without a cause. Scope them to the same host snapshot.
  function withQuotaFailures(providers, snapshot) {
    const claude = providers?.claude;
    if (!Array.isArray(claude?.accounts)) return providers;
    const failed = new Set([snapshot?.failedIds, claude.failedIds].filter(Array.isArray).flat());
    if (!failed.size) return providers;
    const accounts = claude.accounts.map((row) =>
      row?.id && failed.has(row.id) && !row.quotaStatus
        ? { ...row, quotaStatus: { state: 'refresh_failed' } }
        : row
    );
    return { ...providers, claude: { ...claude, accounts } };
  }

  function getContextualProviders(opts = {}) {
    const surface = opts.surface === 'composer' ? 'composer' : 'accounts';
    const nowMs = Number(opts.nowMs) > 0 ? Number(opts.nowMs) : Date.now();
    const snaps = buildUnifiedHostSnapshotMap();
    const hasSnapMap = snaps.size > 0;
    const filterDev = pickSpecificDeviceId(S.prefs?.selectedDeviceFilter);
    const compDev = pickSpecificDeviceId(S.prefs?.composerTargetDevice);
    const explicitDev = pickSpecificDeviceId(opts.deviceId);
    const targetDev =
      explicitDev ||
      (surface === 'composer'
        ? compDev || filterDev
        : filterDev || (hasSnapMap && compDev && snaps.get(compDev)?.providers ? compDev : ''));

    if (targetDev) {
      if (hasSnapMap && snaps.has(targetDev)) {
        const snap = snaps.get(targetDev);
        const rawProvs =
          snap?.providers ||
          (S.appState?.device?.id === targetDev ? S.appState.providers : null);
        const snapAt = pickPositiveTimestamp(snap?.generatedAt, snap?.updatedAt);
        const snapshotStale = evaluateHostSnapshotStale(snap, targetDev, rawProvs, nowMs);
        return {
          deviceId: targetDev,
          providers: withQuotaFailures(filterProvidersForDevice(rawProvs, targetDev), snap),
          accountOrder: Array.isArray(snap?.accountOrder) ? snap.accountOrder : [],
          snapshotAt: snapAt,
          snapshotStale
        };
      }
      if (S.appState?.providersByDevice && typeof S.appState.providersByDevice === 'object') {
        const byDev = S.appState.providersByDevice[targetDev];
        if (byDev && typeof byDev === 'object') {
          const snapAt = pickPositiveTimestamp(S.appState?.generatedAt, S.appState?.updatedAt);
          return {
            deviceId: targetDev,
            providers: withQuotaFailures(filterProvidersForDevice(byDev, targetDev), byDev),
            accountOrder: Array.isArray(S.appState?.accountOrder) ? S.appState.accountOrder : [],
            snapshotAt: snapAt,
            snapshotStale: evaluateHostSnapshotStale(S.appState, targetDev, byDev, nowMs)
          };
        }
      }
      const stateDevId = String(S.appState?.device?.id || S.appState?.hostId || '').trim();
      if (stateDevId && stateDevId !== targetDev) {
        return {
          deviceId: targetDev,
          providers: filterProvidersForDevice(S.appState?.providers, targetDev, { requireRowDeviceMatch: true }),
          accountOrder: [],
          snapshotAt: 0,
          snapshotStale: isDeviceKnownOffline(targetDev)
        };
      }
      const snapAt = pickPositiveTimestamp(S.appState?.generatedAt, S.appState?.updatedAt);
      return {
        deviceId: targetDev,
        providers: withQuotaFailures(filterProvidersForDevice(S.appState?.providers, targetDev), S.appState),
        accountOrder: Array.isArray(S.appState?.accountOrder) ? S.appState.accountOrder : [],
        snapshotAt: snapAt,
        snapshotStale: evaluateHostSnapshotStale(S.appState, targetDev, S.appState?.providers, nowMs)
      };
    }

    if (hasSnapMap) {
      const stateOwnId = String(S.appState?.device?.id || S.appState?.hostId || '').trim();
      const entries = Array.from(snaps.entries()).sort((a, b) => {
        const aOnline = a[1]?.online === false || isDeviceKnownOffline(a[0]) ? 0 : 1;
        const bOnline = b[1]?.online === false || isDeviceKnownOffline(b[0]) ? 0 : 1;
        if (aOnline !== bOnline) return bOnline - aOnline;
        const aHasProvs = a[1]?.providers ? 1 : 0;
        const bHasProvs = b[1]?.providers ? 1 : 0;
        if (aHasProvs !== bHasProvs) return bHasProvs - aHasProvs;
        const aLocal = S.localWsDevice?.id && a[0] === S.localWsDevice.id ? 1 : 0;
        const bLocal = S.localWsDevice?.id && b[0] === S.localWsDevice.id ? 1 : 0;
        if (aLocal !== bLocal) return bLocal - aLocal;
        const aOwn = stateOwnId && a[0] === stateOwnId ? 1 : 0;
        const bOwn = stateOwnId && b[0] === stateOwnId ? 1 : 0;
        if (aOwn !== bOwn) return bOwn - aOwn;
        const aRich = countExplicitProviderAccounts(a[1]?.providers) > 0 ? 1 : 0;
        const bRich = countExplicitProviderAccounts(b[1]?.providers) > 0 ? 1 : 0;
        if (aRich !== bRich) return bRich - aRich;
        return Number(b[1]?.generatedAt || b[1]?.updatedAt || 0) - Number(a[1]?.generatedAt || a[1]?.updatedAt || 0);
      });
      const [bestDevId, bestSnap] = entries[0];
      const bestProvs = bestSnap?.providers || S.appState?.providers || {};
      const snapAt = pickPositiveTimestamp(bestSnap?.generatedAt, bestSnap?.updatedAt);
      return {
        deviceId: bestDevId,
        providers: withQuotaFailures(bestProvs, bestSnap),
        accountOrder:
          Array.isArray(bestSnap?.accountOrder) && bestSnap.accountOrder.length
            ? bestSnap.accountOrder
            : Array.isArray(S.appState?.accountOrder)
              ? S.appState.accountOrder
              : [],
        snapshotAt: snapAt,
        snapshotStale: evaluateHostSnapshotStale(bestSnap, bestDevId, bestProvs, nowMs)
      };
    }

    const fallbackDevId = String(S.appState?.device?.id || S.appState?.hostId || '').trim();
    const fallbackAt = pickPositiveTimestamp(S.appState?.generatedAt, S.appState?.updatedAt);
    return {
      deviceId: fallbackDevId,
      providers: withQuotaFailures(S.appState?.providers || null, S.appState),
      accountOrder: Array.isArray(S.appState?.accountOrder) ? S.appState.accountOrder : [],
      snapshotAt: fallbackAt,
      snapshotStale: evaluateHostSnapshotStale(S.appState, fallbackDevId, S.appState?.providers, nowMs)
    };
  }

  function getOrderedAccountSortMap(explicitOrder = null) {
    const ctxOrder = Array.isArray(explicitOrder) && explicitOrder.length ? explicitOrder : null;
    const orderSource =
      ctxOrder ||
      (Array.isArray(S.appState?.accountOrder) && S.appState.accountOrder.length
        ? S.appState.accountOrder
        : Array.isArray(S.prefs?.accountOrder)
          ? S.prefs.accountOrder
          : []);
    const map = new Map();
    orderSource.forEach((id, idx) => {
      if (id && !map.has(id)) map.set(id, idx);
    });
    return map;
  }

  function inferAccountPlanMultiplier(plan = '', tierId = '') {
    const p = String(plan || '');
    const t = String(tierId || '').trim().toLowerCase();
    if (/\(20x\)/i.test(p) || t === 'g1-ultra-tier') return 20;
    if (/\(10x\)/i.test(p)) return 10;
    if (/\(5x\)|\bmax\b/i.test(p) || t === 'g1-ultra-lite-tier') return 5;
    return 1;
  }

  function isAccountEntrySignedIn(entry) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      entry.signedOut === true ||
      entry.signedIn === false ||
      entry.signInNeeded === true ||
      entry.quotaStatus?.state === 'sign_in_required' ||
      entry.available === false
    ) {
      return false;
    }
    if (entry.account && typeof entry.account === 'object') {
      if (entry.account.signedOut === true || entry.account.available === false) return false;
      return Boolean(entry.account.available || entry.account.email);
    }
    return Boolean(entry.available || entry.email || entry.signedIn);
  }

  function hasConfiguredAccountIdentity(entry, provKey = '') {
    if (!entry || typeof entry !== 'object') return false;
    const rawId = typeof entry.id === 'string' ? entry.id.trim() : '';
    const cleanProv = accountProviderOf(provKey || entry.provider || rawId);
    const isPlaceholder =
      !rawId ||
      rawId === cleanProv ||
      rawId === `${cleanProv}:default` ||
      /:default$/i.test(rawId);
    const email = String(entry.account?.email || entry.email || '').trim();
    const nick = String(entry.nickname || entry.account?.nickname || '').trim();
    return Boolean(!isPlaceholder || email || nick);
  }

  function parsePositiveSafeCount(val) {
    if (Number.isSafeInteger(val) && val > 0) return val;
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  function isAccountUsageStale(acct, nowMs = Date.now(), { snapshotStale = false, snapshotAt = 0 } = {}) {
    if (!acct || typeof acct !== 'object') return true;
    if (snapshotStale || acct.usageStale === true || (acct.quotaStatus && acct.quotaStatus.state !== 'current')) return true;
    const hasExplicitAt = acct.usage?.at !== undefined || acct.quotaUpdatedAt !== undefined;
    const at = pickPositiveTimestamp(acct.usage?.at, acct.quotaUpdatedAt);
    if (hasExplicitAt) {
      return isTimestampStale(at, nowMs);
    }
    if (snapshotAt > 0) {
      return isTimestampStale(snapshotAt, nowMs);
    }
    return false;
  }

  function isPoolSupportedByModels(provKey, poolKey, supportedModels) {
    if (!Array.isArray(supportedModels)) return true;
    if (supportedModels.length === 0) return false;
    const ids = supportedModels
      .map((m) => (m && typeof m === 'object' ? (m.enabled === false || m.eligible === false ? '' : String(m.id || '')) : String(m || '')))
      .filter(Boolean);
    if (!ids.length) return false;
    if (/*parity:provider_quota_bars*/ /*codex:own*/ provKey === 'antigravity') {
      if (poolKey === '3p') return ids.some((id) => /claude|gpt|openai|opus|sonnet|haiku|fable/i.test(id));
      return ids.some((id) => /gemini|argon|carbon|hydrogen|flash|orchestrator|m427|m525|m667/i.test(id));
    }
    if (/*parity:provider_quota_bars*/ /*codex:own*/ provKey === 'claude') {
      if (['opus', 'sonnet', 'haiku', 'fable'].includes(poolKey)) {
        return ids.some((id) => id.toLowerCase().includes(poolKey));
      }
    }
    return true;
  }

  function resolvePoolEligibility(acct, provKey, poolKey, signedIn) {
    if (!signedIn) {
      return { eligible: false, reason: acct?.signInNeeded ? 'Sign in needed' : 'Signed out' };
    }
    if (acct?.eligible === false || acct?.account?.eligible === false) {
      return { eligible: false, reason: String(acct?.ineligibleReason || acct?.blockedReason || 'Ineligible').trim() };
    }
    if (acct?.pool != null && String(acct.pool).trim() && acct.pool !== poolKey) {
      return { eligible: false, reason: 'Pool ineligible' };
    }
    if (Array.isArray(acct?.eligiblePools) && !acct.eligiblePools.includes(poolKey)) {
      return { eligible: false, reason: 'Pool ineligible' };
    }
    const peEntry = acct?.poolEligibility && typeof acct.poolEligibility === 'object' ? acct.poolEligibility[poolKey] : undefined;
    if (peEntry === false || (peEntry && typeof peEntry === 'object' && peEntry.eligible === false)) {
      const r = peEntry && typeof peEntry === 'object' && peEntry.reason ? String(peEntry.reason).trim() : '';
      return { eligible: false, reason: r || 'Pool ineligible' };
    }
    const pmEntry = acct?.pools && typeof acct.pools === 'object' ? acct.pools[poolKey] : undefined;
    if (pmEntry && typeof pmEntry === 'object' && pmEntry.eligible === false) {
      return { eligible: false, reason: String(pmEntry.reason || pmEntry.ineligibleReason || 'Pool ineligible').trim() };
    }
    const models = acct?.supportedModels ?? acct?.models;
    if (Array.isArray(models) && !isPoolSupportedByModels(provKey, poolKey, models)) {
      return { eligible: false, reason: 'Unsupported pool' };
    }
    return { eligible: true, reason: '' };
  }

  function evaluatePoolDescriptor({ key, label, shortLabel, isThirdParty = false, bars = [], acct, provKey, signedIn, accountUsageStale, usageAt, nowMs }) {
    const elig = resolvePoolEligibility(acct, provKey, key, signedIn);
    const poolMeta = acct?.pools && typeof acct.pools === 'object' ? acct.pools[key] : null;
    const poolHasAt = poolMeta?.at !== undefined || poolMeta?.updatedAt !== undefined;
    const poolAt = poolHasAt ? pickPositiveTimestamp(poolMeta?.at, poolMeta?.updatedAt) : usageAt;
    const poolClockStale = poolHasAt ? isTimestampStale(poolAt, nowMs) : accountUsageStale;
    const poolLevelStale = Boolean(poolMeta?.stale === true || poolMeta?.usageStale === true || poolClockStale);
    const usageUnavailable = acct?.usage?.available === false || acct?.usage?.known === false || poolMeta?.known === false;

    const evaluatedBars = bars.map((b) => {
      const { resetMs, expired: resetPassed } = resolveQuotaBarReset(b, nowMs);
      const barHasAt = b?.at !== undefined || b?.updatedAt !== undefined;
      const barAt = barHasAt ? pickPositiveTimestamp(b?.at, b?.updatedAt) : poolAt;
      const barStale = Boolean(
        (acct?.quotaStatus && acct.quotaStatus.state !== 'current') ||
          b?.stale === true ||
          b?.usageStale === true ||
          (barHasAt ? isTimestampStale(barAt, nowMs) : poolLevelStale)
      );
      const rawPct = b?.pct !== undefined ? b.pct : b?.usedPercent;
      const hasValidPct =
        !usageUnavailable &&
        (!barStale || /*parity:provider_quota_bars*/ /*codex:own*/ provKey !== 'claude') &&
        b?.known !== false &&
        typeof rawPct === 'number' &&
        Number.isFinite(rawPct) &&
        rawPct >= 0;
      const pct = resetPassed ? null : hasValidPct ? Math.max(0, Math.min(100, Math.round(rawPct))) : null;
      const exhaustedByUnits = b?.remainingUnits === 0 && typeof b?.unit === 'string' && b.unit.trim() !== '';
      const effPct = !resetPassed && exhaustedByUnits ? 100 : pct;
      const resetText =
        typeof S.formatQuotaResetLine === 'function'
          ? S.formatQuotaResetLine(b, nowMs)
          : resetPassed
            ? 'Window idle'
            : resetMs > nowMs
              ? `Resets in ${Math.max(1, Math.round((resetMs - nowMs) / 60000))}m`
              : '';
      const kind = b?.windowKind;
      const showWindow = (kind === 'weekly' || kind === 'short') && elig.eligible && b.eligible !== false && b.available !== false &&
        !accountUsageStale && !poolLevelStale && !barStale && barAt > 0 && !resetPassed && hasValidPct;
      return {
        raw: b,
        windowLabel: showWindow ? (kind === 'weekly' ? 'Weekly' : 'Short') : '',
        label: String(b?.label || b?.key || label).trim(),
        known: !resetPassed && hasValidPct,
        hasValidPct,
        pct: effPct,
        resetMs,
        resetPassed,
        resetText,
        stale: barStale,
        exhausted: Boolean(!resetPassed && effPct !== null && effPct >= 100)
      };
    });

    const anyBars = evaluatedBars.length > 0;
    const anyStale = anyBars ? evaluatedBars.some((b) => b.stale && !b.resetPassed) : Boolean(poolLevelStale);
    const allReset = anyBars && evaluatedBars.every((b) => b.resetPassed);
    const anyExhausted = evaluatedBars.some((b) => b.exhausted && !b.stale);
    const knownFreshBars = evaluatedBars.filter((b) => !b.stale && b.hasValidPct && !b.resetPassed);
    const anyUnknownBar = !anyBars || usageUnavailable || (!allReset && evaluatedBars.some((b) => !b.hasValidPct || b.resetPassed));
    const staleBarsWithPct = evaluatedBars.filter((b) => b.hasValidPct);

    const ageMin =
      poolAt > 0 && poolAt <= nowMs + USAGE_CLOCK_SKEW_TOLERANCE_MS
        ? Math.max(0, Math.floor(Math.max(0, nowMs - poolAt) / 60000))
        : null;
    const staleAgeText = ageMin !== null && ageMin > 0 ? `Stale (${ageMin}m)` : 'Stale';

    let state = 'unknown';
    let usedPct = null;
    let remainingPct = null;
    let resetMs = 0;
    let resetText = '';

    if (!elig.eligible) {
      state = 'ineligible';
    } else if (anyExhausted) {
      state = 'exhausted';
      usedPct = 100;
      remainingPct = 0;
      const exBar = evaluatedBars.find((b) => b.exhausted && !b.stale);
      resetMs = exBar?.resetMs || 0;
      resetText = exBar?.resetText || '';
    } else if (anyStale && anyBars) {
      state = 'stale';
      if (staleBarsWithPct.length) {
        usedPct = Math.max(...staleBarsWithPct.map((b) => b.pct ?? 0));
      }
      const nextRst = evaluatedBars.filter((b) => b.resetMs > nowMs).sort((a, b) => a.resetMs - b.resetMs)[0] || null;
      resetMs = nextRst?.resetMs || 0;
      resetText = nextRst?.resetText || '';
    } else if (anyUnknownBar) {
      state = anyStale ? 'stale' : 'unknown';
    } else if (allReset) {
      state = 'reset';
      // A reset invalidates the reading until a new observation arrives.
      resetText = 'Window idle';
    } else if (knownFreshBars.length) {
      state = 'fresh';
      let worst = knownFreshBars[0];
      for (const b of knownFreshBars) {
        if ((b.pct ?? 0) > (worst.pct ?? 0)) worst = b;
      }
      usedPct = worst.pct ?? 0;
      remainingPct = Math.max(0, Math.min(100, 100 - usedPct));
      resetMs = worst.resetMs || 0;
      resetText = worst.resetText || '';
    }

    let summaryText = '';
    if (state === 'ineligible') summaryText = elig.reason || 'Ineligible';
    else if (state === 'stale') summaryText = staleAgeText;
    else if (state === 'unknown') summaryText = 'Unknown';
    else if (state === 'reset') summaryText = 'Window idle';
    else if (state === 'exhausted') summaryText = `100%${resetText ? ` · ${resetText}` : ''}`;
    else summaryText = `${usedPct}%${resetText ? ` · ${resetText}` : ''}`;

    for (const bar of evaluatedBars) {
      if (!bar.windowLabel) continue;
      const timing = bar.resetMs > nowMs ? bar.resetText : 'Reset time unknown';
      const timed = bar.resetMs > nowMs && Number.isSafeInteger(bar.raw.durationMs) && bar.raw.durationMs > 0;
      const priority = !timed || state !== 'fresh' ? ''
        : bar.raw.windowKind === 'weekly' ? ' · Auto favors the earliest weekly reset'
        : ' · Auto also needs room here';
      bar.renewalText = `${bar.windowLabel} · ${100 - bar.pct}% left · ${timing}${priority}`;
    }
    return {
      key,
      label,
      shortLabel,
      isThirdParty,
      eligible: elig.eligible,
      ineligibleReason: elig.reason,
      state,
      stale: state === 'stale',
      staleLabel: staleAgeText,
      unknown: state === 'unknown',
      resetPassed: state === 'reset',
      exhausted: state === 'exhausted',
      usedPct,
      remainingPct,
      resetMs,
      resetText,
      summaryText,
      bars: evaluatedBars
    };
  }

  function extractRawIdentityParts(acct, provKey) {
    const rawId = typeof acct?.id === 'string' && acct.id.trim() ? acct.id.trim() : `${provKey}:default`;
    const isPlaceholderId = rawId === provKey || rawId === `${provKey}:default` || /:default$/i.test(rawId);
    const idPayload = !isPlaceholderId && rawId.startsWith(`${provKey}:`) ? rawId.slice(provKey.length + 1) : !isPlaceholderId ? rawId : '';
    const hashIdx = idPayload.indexOf('#');
    const opaqueSuffix = hashIdx >= 0 ? idPayload.slice(hashIdx + 1).trim() : '';
    const idBase = hashIdx >= 0 ? idPayload.slice(0, hashIdx).trim() : idPayload;
    const rawEmail = String(acct?.account?.email || acct?.email || '').trim();
    const email = rawEmail || (idBase.includes('@') ? idBase : '');
    const shortEmail = email.includes('@') ? email.split('@')[0] : email;
    const nickname = String(acct?.nickname || acct?.account?.nickname || '').trim();
    const workspaceName = String(acct?.workspaceName || acct?.account?.workspaceName || '').trim();
    return {
      id: rawId,
      isPlaceholderId,
      idBase,
      opaqueSuffix,
      email,
      shortEmail,
      nickname,
      workspaceName
    };
  }

  function inspectAccountUsageCard(acct, provKey, opts = {}) {
    const cleanProv = accountProviderOf(provKey || acct?.provider);
    const nowMs = Number(opts.nowMs) > 0 ? Number(opts.nowMs) : Date.now();
    const hide3p = Boolean(opts.hide3p);
    const isArraySource = opts.isArraySource !== false;
    const sameProvCards = Array.isArray(opts.sameProvCards) ? opts.sameProvCards : [];
    const parts = extractRawIdentityParts(acct, cleanProv);
    const signedIn = isAccountEntrySignedIn(acct);
    const quotaState = acct?.quotaStatus?.state;
    const signInNeeded = Boolean(acct?.signInNeeded === true || quotaState === 'sign_in_required');
    const signedOut = !signedIn;
    const hasIdentity = hasConfiguredAccountIdentity(acct, cleanProv);
    const isDefault = Boolean(signedIn && (isArraySource ? acct?.active === true : acct?.active !== false));
    const runningCount = parsePositiveSafeCount(acct?.runningCount);
    const pendingCount = parsePositiveSafeCount(acct?.pendingCount);

    const peerParts = sameProvCards
      .filter((p) => p && p !== acct)
      .map((p) => extractRawIdentityParts(p, cleanProv));
    const sameShortDiffDomain = Boolean(
      parts.shortEmail &&
        peerParts.some(
          (p) =>
            p.shortEmail &&
            p.shortEmail.toLowerCase() === parts.shortEmail.toLowerCase() &&
            p.email.toLowerCase() !== parts.email.toLowerCase()
        )
    );
    const sameEmailCollision = Boolean(
      parts.email &&
        peerParts.some((p) => p.email && p.email.toLowerCase() === parts.email.toLowerCase())
    );
    const sameNickCollision = Boolean(
      parts.nickname &&
        peerParts.some((p) => p.nickname && p.nickname.toLowerCase() === parts.nickname.toLowerCase())
    );
    const distinctEmail = sameShortDiffDomain ? parts.email : parts.shortEmail || parts.idBase;
    // Only use the opaque workspace id when two logins would otherwise look identical.
    const showSuffix = parts.opaqueSuffix && !parts.workspaceName && (!distinctEmail || peerParts.some(p =>
      !p.workspaceName && p.email.toLowerCase() === parts.email.toLowerCase() && p.nickname === parts.nickname
    ));
    const scopeTag = parts.workspaceName || (showSuffix ? `#${parts.opaqueSuffix.slice(0, 8)}` : '');
    let identityShort = '';
    if (parts.nickname) {
      if (sameNickCollision && (scopeTag || distinctEmail)) {
        identityShort = `${parts.nickname} · ${scopeTag || distinctEmail}`;
      } else if (scopeTag && sameEmailCollision) {
        identityShort = `${parts.nickname} · ${scopeTag}`;
      } else {
        identityShort = parts.nickname;
      }
    } else if (distinctEmail) {
      identityShort = scopeTag ? `${distinctEmail} · ${scopeTag}` : distinctEmail;
    } else if (scopeTag) {
      identityShort = scopeTag;
    } else if (!parts.isPlaceholderId) {
      identityShort = parts.id;
    }

    const detailBits = [];
    if (parts.email) detailBits.push(parts.email);
    else if (parts.idBase) detailBits.push(parts.idBase);
    if (parts.workspaceName) detailBits.push(parts.workspaceName);
    if (showSuffix) detailBits.push(`#${parts.opaqueSuffix}`);
    const identityFull = detailBits.join(' · ') || identityShort || providerLabel(cleanProv);

    const plan = String(
      acct?.account?.plan || acct?.account?.planName || acct?.plan || acct?.planName || providerPlanFallback(cleanProv)
    ).trim();
    const shortPlan = plan
      .replace(/^Google AI\s+/i, '')
      .replace(/^Claude\s+/i, '')
      .trim();

    const hasExplicitAt = acct?.usage?.at !== undefined || acct?.quotaUpdatedAt !== undefined;
    const usageAt = pickPositiveTimestamp(acct?.usage?.at, acct?.quotaUpdatedAt);
    const accountUsageStale = signedIn
      ? isAccountUsageStale(acct, nowMs, {
          snapshotStale: Boolean(opts.snapshotStale),
          snapshotAt: Number(opts.snapshotAt || 0)
        })
      : false;
    const ageMinutes =
      usageAt > 0 && usageAt <= nowMs + USAGE_CLOCK_SKEW_TOLERANCE_MS
        ? Math.max(0, Math.floor(Math.max(0, nowMs - usageAt) / 60000))
        : null;

    const limits =
      signedIn && Array.isArray(acct?.usage?.limits) && acct.usage.limits.length
        ? acct.usage.limits
        : signedIn && Array.isArray(acct?.usage?.allLimits)
          ? acct.usage.allLimits
          : signedIn && Array.isArray(acct?.limits)
            ? acct.limits
            : [];
    const is3p = (l) =>
      typeof S.isThirdPartyQuotaBar === 'function'
        ? S.isThirdPartyQuotaBar(l)
        : Boolean(l?.pool === '3p' || /^3p-/i.test(String(l?.key || l?.bucketId || '')));

    const pools = [];
    if (/*parity:third_party_quota_toggle*/ cleanProv === 'antigravity') {
      const gemBars = limits.filter((l) => l && !is3p(l));
      const tpBars = limits.filter((l) => l && is3p(l));
      const has3pMeta = Boolean(
        tpBars.length ||
          acct?.pools?.['3p'] ||
          acct?.pool === '3p' ||
          (Array.isArray(acct?.eligiblePools) && acct.eligiblePools.includes('3p')) ||
          (acct?.poolEligibility && Object.prototype.hasOwnProperty.call(acct.poolEligibility, '3p'))
      );
      pools.push(
        evaluatePoolDescriptor({
          key: 'gemini',
          label: 'Gemini models',
          shortLabel: 'Gemini',
          isThirdParty: false,
          bars: gemBars,
          acct,
          provKey: cleanProv,
          signedIn,
          accountUsageStale,
          usageAt,
          nowMs
        })
      );
      if (!hide3p && has3pMeta) {
        pools.push(
          evaluatePoolDescriptor({
            key: '3p',
            label: 'Claude & GPT pool',
            shortLabel: 'Claude & GPT',
            isThirdParty: true,
            bars: tpBars,
            acct,
            provKey: cleanProv,
            signedIn,
            accountUsageStale,
            usageAt,
            nowMs
          })
        );
      }
    } else if (/*parity:provider_quota_bars*/ /*codex:own*/ cleanProv === 'claude') {
      const coreBars = [];
      const subPoolBars = { opus: [], sonnet: [], fable: [] };
      for (const l of limits) {
        if (!l || typeof l !== 'object') continue;
        const kl = `${l.key || ''} ${l.bucketId || ''} ${l.pool || ''} ${l.label || ''}`.toLowerCase();
        if (/extra[-_ ]*usage/.test(kl)) continue;
        if (isFableQuotaBar(l) || l.pool === 'fable') subPoolBars.fable.push(l);
        else if (l.pool === 'opus' || /(?:^|[-_ ])opus(?:$|[-_ ])/.test(String(l.key || '').toLowerCase())) subPoolBars.opus.push(l);
        else if (l.pool === 'sonnet' || /(?:^|[-_ ])sonnet(?:$|[-_ ])/.test(String(l.key || '').toLowerCase())) subPoolBars.sonnet.push(l);
        else coreBars.push(l);
      }
      pools.push(
        evaluatePoolDescriptor({
          key: 'core',
          label: 'Core quota',
          shortLabel: 'Core',
          bars: coreBars,
          acct,
          provKey: cleanProv,
          signedIn,
          accountUsageStale,
          usageAt,
          nowMs
        })
      );
      for (const [subKey, subLabel, subShort] of [
        ['opus', 'Opus pool', 'Opus'],
        ['sonnet', 'Sonnet pool', 'Sonnet'],
        ['fable', 'Fable pool', 'Fable']
      ]) {
        if (subPoolBars[subKey].length || acct?.pools?.[subKey]) {
          pools.push(
            evaluatePoolDescriptor({
              key: subKey,
              label: subLabel,
              shortLabel: subShort,
              bars: subPoolBars[subKey],
              acct,
              provKey: cleanProv,
              signedIn,
              accountUsageStale,
              usageAt,
              nowMs
            })
          );
        }
      }
    } else {
      pools.push(
        evaluatePoolDescriptor({
          key: 'core',
          label: 'Codex quota',
          shortLabel: 'Codex',
          bars: limits.filter(Boolean),
          acct,
          provKey: cleanProv,
          signedIn,
          accountUsageStale,
          usageAt,
          nowMs
        })
      );
    }

    const acctEligBase =
      signedIn &&
      acct?.eligible !== false &&
      acct?.account?.eligible !== false &&
      !(Array.isArray(acct?.supportedModels) && acct.supportedModels.length === 0);
    const anyPoolEligible = pools.some((p) => p.eligible);
    const allPoolsEligible = pools.length > 0 && pools.every((p) => p.eligible);
    const eligible = Boolean(acctEligBase && anyPoolEligible);
    const ineligibleReason = quotaState === 'sign_in_required' && hasIdentity
      ? 'Sign in again'
      : !signedIn
      ? signInNeeded
        ? 'Sign in needed'
        : 'Signed out'
      : !eligible
        ? String(acct?.ineligibleReason || acct?.blockedReason || pools.find((p) => !p.eligible)?.ineligibleReason || 'Ineligible').trim()
        : '';
    const eligibilityLabel = !signedIn
      ? ineligibleReason
      : !eligible
        ? ineligibleReason || 'Ineligible'
        : !allPoolsEligible
          ? `${pools.filter((p) => p.eligible).map((p) => p.shortLabel).join('/')} only`
          : 'Eligible';

    const quotaNotice = quotaState === 'refresh_failed' ? 'Refresh failed'
      : quotaState === 'unknown' || quotaState === 'stale' || pools[0]?.resetPassed ? 'Waiting for current usage' : '';
    let freshnessLabel = '';
    if (signedIn && quotaNotice) {
      freshnessLabel = quotaNotice;
    } else if (!signedIn) {
      freshnessLabel = ineligibleReason;
    } else if (accountUsageStale) {
      freshnessLabel = limits.length
        ? ageMinutes !== null && ageMinutes > 0
          ? `Stale · ${ageMinutes}m ago`
          : 'Stale'
        : 'Usage unknown';
    } else if (!limits.length || pools.every((p) => p.unknown)) {
      freshnessLabel = 'Usage unknown';
    } else if (hasExplicitAt && ageMinutes !== null) {
      freshnessLabel = ageMinutes <= 0 ? 'Updated just now' : `Updated ${ageMinutes}m ago`;
    }

    return {
      id: parts.id,
      isPlaceholderId: parts.isPlaceholderId,
      provKey: cleanProv,
      providerLabel: providerLabel(cleanProv),
      email: parts.email,
      shortEmail: parts.shortEmail,
      nickname: parts.nickname,
      workspaceName: parts.workspaceName,
      opaqueSuffix: parts.opaqueSuffix,
      identityShort,
      identityFull,
      plan,
      shortPlan,
      signedIn,
      signedOut,
      signInNeeded,
      recoverLogin: quotaState === 'sign_in_required' && hasIdentity,
      quotaNotice,
      hasIdentity,
      isDefault,
      runningCount,
      pendingCount,
      eligible,
      allPoolsEligible,
      ineligibleReason,
      eligibilityLabel,
      hasExplicitAt,
      usageAt,
      ageMinutes,
      accountUsageStale,
      freshnessLabel,
      limits,
      pools
    };
  }

  function getSignedInProviderAccounts(provKey = 'antigravity', opts = {}) {
    const cleanProv = S.liveProviderOf(provKey);
    if (cleanProv === S.REFUSED_PROVIDER) return [];
    const ctx = getContextualProviders({ surface: opts.surface || 'composer', deviceId: opts.deviceId || '' });
    const rawProv = ctx.providers?.[cleanProv];
    if (!rawProv) return [];
    const hasExplicitAccounts = Array.isArray(rawProv.accounts);
    const rawList = hasExplicitAccounts ? rawProv.accounts : [rawProv];
    const signedIn = rawList.filter(isAccountEntrySignedIn);
    if (!signedIn.length) return [];

    const orderMap = getOrderedAccountSortMap(ctx.accountOrder);
    const nowMs = Number(opts.nowMs) > 0 ? Number(opts.nowMs) : Date.now();

    return signedIn
      .map((a, idx) => {
        const inspected = inspectAccountUsageCard(a, cleanProv, {
          nowMs,
          sameProvCards: signedIn,
          isArraySource: hasExplicitAccounts,
          snapshotStale: ctx.snapshotStale,
          snapshotAt: ctx.snapshotAt || 0
        });
        const tierId = String(a.tierId || a.account?.tierId || '').trim();
        const limits =
          Array.isArray(a?.usage?.allLimits) && a.usage.allLimits.length
            ? a.usage.allLimits
            : Array.isArray(a?.usage?.limits)
              ? a.usage.limits
              : [];
        const relevantLimits = limits.filter((b) => {
          if (!b || typeof b !== 'object') return false;
          const kl = `${b.key || ''} ${b.bucketId || ''} ${b.label || ''}`.toLowerCase();
          return !kl.includes('fable') && !/extra\s+usage/i.test(kl);
        });
        const unprobed =
          relevantLimits.length === 0 || relevantLimits.every((b) => b.known === false);
        return {
          id: inspected.id,
          provider: cleanProv,
          email: inspected.email,
          shortEmail: inspected.shortEmail,
          nickname: inspected.nickname,
          workspaceName: inspected.workspaceName,
          opaqueSuffix: inspected.opaqueSuffix,
          displayName: inspected.identityShort || 'Account',
          plan: inspected.plan,
          tierId,
          planMultiplier: inferAccountPlanMultiplier(inspected.plan, tierId),
          active: inspected.isDefault,
          eligible: inspected.eligible,
          ineligibleReason: inspected.ineligibleReason,
          runningCount: inspected.runningCount,
          usageStale: inspected.accountUsageStale,
          hasRenewalWindow: inspected.pools.some(p => p.bars.some(b => b.windowLabel)),
          startsInOwnFolder:
            a.startsInOwnFolder === false ? false : Boolean(a.startsInOwnFolder === true || inspected.eligible),
          limits,
          unprobed,
          sortOrder: Number.isFinite(Number(a.sortOrder)) ? Number(a.sortOrder) : idx,
          raw: a,
          _origIdx: idx
        };
      })
      .sort((a, b) => {
        const ia = orderMap.has(a.id) ? orderMap.get(a.id) : 1000 + a.sortOrder;
        const ib = orderMap.has(b.id) ? orderMap.get(b.id) : 1000 + b.sortOrder;
        return ia !== ib ? ia - ib : a._origIdx - b._origIdx;
      })
      .map(({ _origIdx, ...rest }) => rest);
  }

  // Both Gemini (antigravity) and Claude Code (claude) start pinned new sessions in their own isolated folder without
  // switching the shared default login. Fails closed when an account is signed out, ineligible, or explicitly marked
  // startsInOwnFolder === false by an older host.
  function canStartOnChosenAccount(provider, acct, isNewChat) {
    if (!isNewChat || !acct || (acct.provider && acct.provider !== provider)) return false;
    if (
      /*parity:start_on_chosen_account*/ /*codex:own*/ provider !== 'claude' &&
      /*parity:start_on_chosen_account*/ /*codex:own*/ provider !== 'antigravity'
    ) {
      return false;
    }
    const raw = acct.raw && typeof acct.raw === 'object' ? acct.raw : acct;
    if (!isAccountEntrySignedIn(raw) && !isAccountEntrySignedIn(acct)) return false;
    if (acct.eligible === false || raw.eligible === false) return false;
    if (acct.startsInOwnFolder === false || raw.startsInOwnFolder === false) return false;
    return true;
  }

  // Records on the new-chat draft that its staged account runs in its own folder (no login switch).
  function markDraftOwnFolder(ownFolder, accountId) {
    const ov = S.newDraftModelOverride;
    if (
      !ownFolder ||
      !ov ||
      (/*parity:start_on_chosen_account*/ /*codex:none*/ ov.provider !== 'claude' &&
        /*parity:start_on_chosen_account*/ /*codex:none*/ ov.provider !== 'antigravity') ||
      ov.accountId !== accountId
    ) {
      return;
    }
    ov.ownFolder = true;
    // Saved with the draft too, so a reload keeps the promise (js/chat.js sanitizeSavedDraftModelOverride).
    S.syncSavedNewDraftModelOverride?.();
  }

  function formatQuotaResetLine(l, nowMs = Date.now()) {
    if (!l || typeof l !== 'object') return '';
    const { resetMs, expired } = resolveQuotaBarReset(l, nowMs);
    if (expired) {
      return 'Window idle';
    }
    if (resetMs > nowMs) {
      const diffSec = Math.max(0, Math.round((resetMs - nowMs) / 1000));
      if (diffSec >= 86400) {
        const d = Math.floor(diffSec / 86400);
        const h = Math.floor((diffSec % 86400) / 3600);
        return h > 0 ? `Resets in ${d}d ${h}h` : `Resets in ${d}d`;
      }
      if (diffSec >= 3600) {
        const h = Math.floor(diffSec / 3600);
        const m = Math.floor((diffSec % 3600) / 60);
        return m > 0 ? `Resets in ${h}h ${m}m` : `Resets in ${h}h`;
      }
      const m = Math.max(1, Math.round(diffSec / 60));
      return `Resets in ${m}m`;
    }
    const rawTxt = String(l.resetText || '').trim();
    if (!rawTxt) return '';
    if (/^(window\s+idle|allowance\s+unavailable)$/i.test(rawTxt)) return rawTxt;
    if (/^resets\s+in\s+/i.test(rawTxt)) return rawTxt.replace(/^resets/i, 'Resets');
    if (/^in\s+\d/i.test(rawTxt)) return `Resets ${rawTxt}`;
    return rawTxt;
  }

  function openPinnedDraft(provider, accountId) {
    const deviceId = getContextualProviders({ surface: 'accounts' }).deviceId || '';
    const opts = { deviceId, surface: 'accounts' };
    const preview = pinAccountForNewSession(provider, accountId, { ...opts, checkOnly: true });
    if (!preview?.ok) return S.showToast(preview?.error || 'Unable to pin account');
    S.enterNewSessionMode(provider, { groupId: S.resolveCurrentActiveSessionGroupId() });
    const pinned = pinAccountForNewSession(provider, accountId, opts);
    S.showToast(pinned?.ok
      ? `+ New ${S.providerLabel(provider)} session pinned to ${pinned.displayName || accountId}`
      : pinned?.error || 'Unable to pin account');
  }

  function pinAccountForNewSession(provider, accountId, opts = {}) {
    const cleanProv = S.sessionProviderOf(provider);
    const cleanId = String(accountId || '').trim();
    if (cleanProv === S.REFUSED_PROVIDER || !cleanId) return { ok: false, error: 'Invalid provider or account' };
    const reqDeviceId = pickSpecificDeviceId(opts?.deviceId);
    const lookupOpts = {
      surface: opts?.surface === 'accounts' ? 'accounts' : 'composer',
      ...(reqDeviceId ? { deviceId: reqDeviceId } : {})
    };
    const nowMs = Date.now();
    const syncComposerTargetIfMismatched = () => {
      if (!reqDeviceId || !S.prefs) return;
      const curCompDev = pickSpecificDeviceId(S.prefs.composerTargetDevice);
      if (curCompDev && curCompDev !== reqDeviceId) {
        S.prefs.composerTargetDevice = reqDeviceId;
        S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      }
    };
    if (/*parity:start_on_chosen_account*/ cleanProv === 'codex') {
      const acct = getSignedInCodexPreviewAccounts(lookupOpts).find((a) => a.id === cleanId);
      if (!acct) return { ok: false, error: 'Account is not signed in' };
      if (acct.eligible === false) {
        return { ok: false, error: `Cannot start on ${acct.displayName}: ${acct.ineligibleReason || 'account is ineligible'}` };
      }
      if (!acct.usageStale && acct.remainingPct === 0) {
        return { ok: false, error: `Cannot start on ${acct.displayName}: applicable quota is exhausted` };
      }
      if (opts?.checkOnly) return { ok: true, accountId: acct.id, displayName: acct.displayName, ownFolder: true };
      syncComposerTargetIfMismatched();
      setSessionModelConfig({ provider: 'codex', persistProviderDefault: false, accountId: acct.id });
      return { ok: true, accountId: acct.id, displayName: acct.displayName, ownFolder: true };
    }
    const acct = getSignedInProviderAccounts(cleanProv, lookupOpts).find((a) => a.id === cleanId);
    if (!acct) return { ok: false, error: 'Account is not signed in' };
    if (acct.eligible === false) {
      return { ok: false, error: `Cannot start on ${acct.displayName}: ${acct.ineligibleReason || 'account is ineligible'}` };
    }
    const failover = inspectAccountFailoverLimits(acct, nowMs);
    if (!acct.usageStale && (failover.sessionPct >= 100 || failover.weeklyPct >= 100)) {
      return { ok: false, error: `Cannot start on ${acct.displayName}: it is at its usage limit` };
    }
    const ownFolder = canStartOnChosenAccount(cleanProv, acct, true);
    if (!ownFolder) return { ok: false, error: `Cannot start on ${acct.displayName}: isolated folder not ready on this PC` };
    if (opts?.checkOnly) return { ok: true, accountId: acct.id, displayName: acct.displayName, ownFolder: true };
    syncComposerTargetIfMismatched();
    setSessionModelConfig({ provider: cleanProv, persistProviderDefault: false, accountId: acct.id });
    markDraftOwnFolder(true, acct.id);
    return { ok: true, accountId: acct.id, displayName: acct.displayName, ownFolder: true };
  }

  function resolveAccountHostDeviceId(targetDeviceId = '') {
    const rawArg = String(targetDeviceId || '').trim();
    const prefFilterDev = String(S.prefs?.selectedDeviceFilter || '').trim();
    if (rawArg && rawArg !== 'all' && rawArg !== 'auto') {
      return rawArg;
    }
    if (prefFilterDev && prefFilterDev !== 'all' && prefFilterDev !== 'auto') {
      return prefFilterDev;
    }
    return String(S.appState?.device?.id || S.localWsDevice?.id || '').trim();
  }

  function inspectHostBusySessions(targetDeviceId = '') {
    const rows = Array.isArray(S.appState?.rows)
      ? S.appState.rows
      : Array.isArray(S.appState?.sessions)
        ? S.appState.sessions
        : [];
    const directRuns = Array.isArray(S.appState?.activeDirectRuns)
      ? S.appState.activeDirectRuns
      : [];
    const devices = Array.isArray(S.appState?.devices) ? S.appState.devices : [];
    const offlineIds = new Set(
      devices.filter((d) => d && d.online === false && d.id).map((d) => String(d.id))
    );

    const effectiveDeviceId = resolveAccountHostDeviceId(targetDeviceId);

    const claudeSet = new Set();
    const agySet = new Set();
    const matchesTargetDevice = (row) => {
      if (!row || row.archived) return false;
      const devId = String(row.deviceId || '').trim();
      if (devId && offlineIds.has(devId)) return false;
      if (effectiveDeviceId) return !devId || devId === effectiveDeviceId;
      return !row.remotePeer;
    };

    for (const r of rows) {
      if (!matchesTargetDevice(r)) continue;
      if (Boolean(r.limitWait) || Boolean(r.quotaLimitStopped) || r.dot === 'limit') continue;
      const sid = String(r.id || r.sessionId || '').trim();
      if (!sid) continue;
      const activeRun =
        typeof S.isSessionActivelyRunning === 'function' && S.isSessionActivelyRunning(sid);
      if (r.status !== 'working' && !activeRun) continue;
      if (r.elsewhere && r.status !== 'working' && !activeRun) continue;
      if (/*parity:account_switch_busy_guard*/ r.provider === 'claude') claudeSet.add(sid);
      else if (/*parity:account_switch_busy_guard*/ /*codex:none*/ r.provider !== 'codex') agySet.add(sid);
    }
    for (const run of directRuns) {
      if (!run || run.done || run.finished || run.quotaLimitStopped) continue;
      const devId = String(run.deviceId || '').trim();
      if (devId && offlineIds.has(devId)) continue;
      if (effectiveDeviceId && devId && devId !== effectiveDeviceId) continue;
      const sid = String(run.id || run.sessionId || run.threadId || '').trim();
      if (!sid) continue;
      if (/*parity:account_switch_busy_guard*/ run.provider === 'claude') claudeSet.add(sid);
      else if (/*parity:account_switch_busy_guard*/ /*codex:none*/ run.provider !== 'codex') agySet.add(sid);
    }
    const pendingBind = S.pendingNewSessionBind;
    if (
      pendingBind &&
      (!pendingBind.createdAt || Date.now() - Number(pendingBind.createdAt) < 90000)
    ) {
      const bindDev = String(pendingBind.targetDeviceId || '').trim();
      if (!bindDev || !effectiveDeviceId || bindDev === effectiveDeviceId) {
        const bindId = String(pendingBind.draftThreadId || pendingBind.draftId || '__pending_new__');
        if (/*parity:account_switch_busy_guard*/ pendingBind.provider === 'claude') claudeSet.add(bindId);
        else if (/*parity:account_switch_busy_guard*/ /*codex:none*/ pendingBind.provider !== 'codex') agySet.add(bindId);
      }
    }

    const claudeBusyIds = Array.from(claudeSet);
    const antigravityBusyIds = Array.from(agySet);
    return {
      deviceId: effectiveDeviceId,
      claudeBusyIds,
      antigravityBusyIds,
      claudeBusy: claudeBusyIds.length > 0,
      claudeSwitchBlocked: claudeBusyIds.length > 0,
      antigravityBusy: antigravityBusyIds.length > 0,
      antigravitySwitchDeferred: antigravityBusyIds.length > 0
    };
  }

  function isExcludedQuotaBar(bar) {
    if (!bar || typeof bar !== 'object') return true;
    const key = String(bar.key || bar.bucketId || '').toLowerCase();
    const label = String(bar.label || '').toLowerCase();
    return (
      key === 'fable' ||
      key === 'claude-fable' ||
      key === 'claude-extra-usage' ||
      /\bfable\b/.test(label) ||
      /extra\s+usage/.test(label)
    );
  }

  function evaluateQuotaBar(bar, nowMs = Date.now()) {
    if (!bar || typeof bar !== 'object' || isExcludedQuotaBar(bar)) return null;
    return evaluateQuotaBarPct(bar, nowMs);
  }

  // A "Fable limit" bar, which every shared pool leaves out (isExcludedQuotaBar): only Fable's own pool reads it.
  function isFableQuotaBar(bar) {
    const key = String(bar?.key || bar?.bucketId || '').toLowerCase();
    return key === 'fable' || key === 'claude-fable' || /\bfable\b/.test(String(bar?.label || '').toLowerCase());
  }

  function evaluateQuotaBarPct(bar, nowMs = Date.now()) {
    if (!bar || typeof bar !== 'object') return null;
    const { resetMs: resetRaw, expired: passed } = resolveQuotaBarReset(bar, nowMs);
    if (passed || bar.known === false) return { unknown: true };
    const rawPct = bar.pct !== undefined ? bar.pct : bar.usedPercent;
    if (typeof rawPct !== 'number' || !Number.isFinite(rawPct) || rawPct < 0) return { unknown: true };
    const depleted = bar.remainingUnits === 0 && typeof bar.unit === 'string' && bar.unit.trim();
    const remainingPct = depleted ? 0 : Math.max(0, Math.round(100 - rawPct));
    const resetAtMs = resetRaw > nowMs ? resetRaw : null;
    const resetInMs = resetAtMs ? resetAtMs - nowMs : null;
    return {
      remainingPct,
      expired: false,
      resetAtMs,
      resetInMs,
      label: String(bar.label || bar.key || '').trim()
    };
  }

  function buildSubPoolMetric(evals, liveFractionPct = null, liveLabel = '') {
    const valid = evals.filter((ev) => ev && !ev.unknown);
    if (typeof liveFractionPct === 'number' && Number.isFinite(liveFractionPct)) {
      valid.push({
        remainingPct: Math.max(0, Math.min(100, Math.round(liveFractionPct))),
        expired: false,
        resetAtMs: null,
        resetInMs: null,
        label: liveLabel || 'Model quota'
      });
    }
    if (!valid.length || (evals.some((ev) => ev?.unknown) && !valid.some((ev) => ev.remainingPct === 0))) {
      return {
        remainingPct: null,
        bottleneckLabel: '',
        resetAtMs: null,
        resetInMs: null,
        expiringSoonHours: null
      };
    }
    let minRem = valid[0].remainingPct;
    let bottleneck = valid[0];
    let longestResetIn = null;
    for (const ev of valid) {
      if (
        ev.remainingPct < minRem ||
        (ev.remainingPct === minRem && ev.resetInMs !== null && (bottleneck.resetInMs === null || ev.resetInMs < bottleneck.resetInMs))
      ) {
        minRem = ev.remainingPct;
        bottleneck = ev;
      }
      if (ev.resetInMs !== null && ev.resetInMs > 0 && (longestResetIn === null || ev.resetInMs > longestResetIn)) {
        longestResetIn = ev.resetInMs;
      }
    }
    let datedBottleneck = null;
    for (const v of valid) {
      if (v.resetAtMs === null || v.resetInMs === null) continue;
      if (
        !datedBottleneck ||
        v.remainingPct < datedBottleneck.remainingPct ||
        (v.remainingPct === datedBottleneck.remainingPct && v.resetInMs < datedBottleneck.resetInMs)
      ) {
        datedBottleneck = v;
      }
    }
    const effResetAt = bottleneck.resetAtMs ?? datedBottleneck?.resetAtMs ?? null;
    const effResetIn = bottleneck.resetInMs ?? datedBottleneck?.resetInMs ?? longestResetIn ?? null;
    const hasLongerWindow = longestResetIn !== null && longestResetIn > 12 * 3600 * 1000;
    const expiringSoonHours =
      minRem >= 15 && effResetIn !== null && effResetIn > 0 && effResetIn <= 12 * 3600 * 1000 && !hasLongerWindow
        ? +(effResetIn / 3600000).toFixed(1)
        : null;
    return {
      remainingPct: minRem,
      bottleneckLabel: bottleneck.label,
      resetAtMs: effResetAt,
      resetInMs: effResetIn,
      expiringSoonHours
    };
  }

  function readLiveAntigravitySubPoolFractions() {
    const out = { carbonHydrogen: null, argon: null, flash: null, thirdParty: null };
    const models = Array.isArray(liveAntigravityCatalog?.models) ? liveAntigravityCatalog.models : [];
    const pushMin = (key, pct) => {
      if (out[key] === null || pct < out[key]) out[key] = pct;
    };
    for (const m of models) {
      if (!m || typeof m.quotaRemainingFraction !== 'number' || !Number.isFinite(m.quotaRemainingFraction)) {
        continue;
      }
      const idLbl = `${m.modelId || ''} ${m.label || ''} ${m.baseLabel || ''}`.toLowerCase();
      if (m.isNeon || /\bneon\b/.test(idLbl)) continue;
      const pct = Math.max(0, Math.min(100, Math.round(m.quotaRemainingFraction * 100)));
      if (/\bargon\b/.test(idLbl)) {
        pushMin('argon', pct);
      } else if (/\bflash\b|fast[- ]lite/.test(idLbl)) {
        pushMin('flash', pct);
      } else if (m.isClaudeLike || /\b(claude|opus|sonnet|gpt[-_\s]*oss)\b/.test(idLbl)) {
        pushMin('thirdParty', pct);
      } else if (m.isFirstPartyGemini || /\b(carbon|hydrogen|orchestrator)\b/.test(idLbl)) {
        pushMin('carbonHydrogen', pct);
      }
    }
    return out;
  }

  const AUTO_SWITCH_WEEKLY_PCT = 99;
  const AUTO_SWITCH_SESSION_PCT = 95;
  const STANDBY_PRESTAGE_ACTIVE_PCT = 90;
  const standbyPrestageUndoFallback = new Map();

  function getStandbyPrestageUndoStore() {
    if (S.prefs && typeof S.prefs === 'object') {
      if (
        !S.prefs.standbyPrestageUndoByProv ||
        typeof S.prefs.standbyPrestageUndoByProv !== 'object' ||
        Array.isArray(S.prefs.standbyPrestageUndoByProv)
      ) {
        S.prefs.standbyPrestageUndoByProv = {};
      }
      return S.prefs.standbyPrestageUndoByProv;
    }
    return null;
  }

  function sanitizeStandbyPrestageUndoEntry(raw, nowMs = Date.now()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const activeAccountId = String(raw.activeAccountId || '').trim().slice(0, 120);
    if (!activeAccountId) return null;
    const transientUntil = Number(raw.transientUntil || 0);
    if (transientUntil > 0 && nowMs > transientUntil) return null;
    return {
      activeAccountId,
      targetAccountId: String(raw.targetAccountId || '').trim().slice(0, 120),
      at: Math.max(0, Number(raw.at || 0) || 0),
      ...(transientUntil > 0 ? { transientUntil } : {})
    };
  }

  function sanitizeStandbyPrestageUndoMap(rawMap, nowMs = Date.now()) {
    const cleanUndoMap = {};
    if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return cleanUndoMap;
    for (const prov of LIVE_PROVIDERS) {
      const cleanEntry = sanitizeStandbyPrestageUndoEntry(rawMap[prov], nowMs);
      if (cleanEntry) cleanUndoMap[prov] = cleanEntry;
    }
    return cleanUndoMap;
  }

  function getStandbyPrestageUndoEntry(provKey, nowMs = Date.now()) {
    const cleanProv = S.liveProviderOf(provKey);
    if (!cleanProv || cleanProv === S.REFUSED_PROVIDER) return null;
    const store = getStandbyPrestageUndoStore();
    const raw = store ? store[cleanProv] : standbyPrestageUndoFallback.get(cleanProv);
    const cleanEntry = sanitizeStandbyPrestageUndoEntry(raw, nowMs);
    if (!cleanEntry && raw) clearStandbyPrestageUndo(cleanProv);
    return cleanEntry;
  }

  function setStandbyPrestageUndoEntry(provKey, entry) {
    const cleanProv = S.liveProviderOf(provKey);
    if (!cleanProv || cleanProv === S.REFUSED_PROVIDER || !entry || !entry.activeAccountId) return;
    const transientUntil = Number(entry.transientUntil || 0);
    const cleanEntry = {
      activeAccountId: String(entry.activeAccountId || '').trim().slice(0, 120),
      targetAccountId: String(entry.targetAccountId || '').trim().slice(0, 120),
      at: Math.max(0, Number(entry.at || Date.now()) || Date.now()),
      ...(transientUntil > 0 ? { transientUntil } : {})
    };
    const store = getStandbyPrestageUndoStore();
    if (store) {
      store[cleanProv] = cleanEntry;
      S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
    } else {
      standbyPrestageUndoFallback.set(cleanProv, cleanEntry);
    }
  }

  function clearStandbyPrestageUndo(provKey = '') {
    const store = getStandbyPrestageUndoStore();
    if (provKey) {
      const cleanProv = S.liveProviderOf(provKey);
      if (!cleanProv || cleanProv === S.REFUSED_PROVIDER) return;
      if (store) {
        if (Object.prototype.hasOwnProperty.call(store, cleanProv)) {
          delete store[cleanProv];
          S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
        }
      } else {
        standbyPrestageUndoFallback.delete(cleanProv);
      }
    } else if (store) {
      if (Object.keys(store).length > 0) {
        S.prefs.standbyPrestageUndoByProv = {};
        S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      }
    } else {
      standbyPrestageUndoFallback.clear();
    }
  }

  function stripAutoPrestageFromOverride(ov) {
    if (!ov || typeof ov !== 'object') return ov || null;
    if (!ov.autoPrestaged) return ov;
    if (ov.autoPrestageOnly) return null;
    const next = { ...ov };
    delete next.accountId;
    delete next.ownFolder;
    delete next.autoPrestaged;
    delete next.autoPrestageOnly;
    delete next.autoPrestagedFromId;
    delete next.autoPrestagedTriggerWindow;
    delete next.autoPrestagedTriggerPct;
    delete next.autoPrestagedHeadroomPct;
    return next;
  }

  function evaluateStandbyPrestageCandidate(provKey, opts = {}) {
    const cleanProv = S.liveProviderOf(provKey);
    const empty = {
      eligible: false,
      reason: 'provider_not_live',
      provider: cleanProv,
      activeAccount: null,
      targetAccount: null,
      triggerWindow: '',
      triggerUsedPct: null,
      activeHeadroomPct: null,
      targetHeadroomPct: null,
      ownFolder: false,
      busyBlocked: false
    };
    if (cleanProv === S.REFUSED_PROVIDER) return empty;
    const nowMs = Number(opts.nowMs) > 0 ? Number(opts.nowMs) : Date.now();
    const accts = getSignedInProviderAccounts(cleanProv);
    const activeAcct = accts.find((a) => a.active) || null;
    const standbys = accts.filter((a) => !a.active);
    if (!activeAcct) return { ...empty, reason: 'no_active_account' };
    if (!standbys.length) return { ...empty, reason: 'no_standby_account', activeAccount: activeAcct };

    const activeFail = inspectAccountFailoverLimits(activeAcct, nowMs);
    const sessUsed = activeFail.sessionPct;
    const weekUsed = activeFail.weeklyPct;
    const activeMaxUsed = Math.max(sessUsed ?? -1, weekUsed ?? -1);
    if (activeMaxUsed < STANDBY_PRESTAGE_ACTIVE_PCT) {
      return {
        ...empty,
        reason: activeMaxUsed < 0 ? 'active_quota_unknown' : 'active_below_threshold',
        activeAccount: activeAcct,
        triggerUsedPct: activeMaxUsed >= 0 ? activeMaxUsed : null,
        activeHeadroomPct: activeMaxUsed >= 0 ? Math.max(0, 100 - activeMaxUsed) : null
      };
    }

    const triggerWindow =
      sessUsed !== null && sessUsed >= STANDBY_PRESTAGE_ACTIVE_PCT && (weekUsed === null || sessUsed >= weekUsed)
        ? '5hr'
        : '7d';
    const triggerUsedPct = triggerWindow === '5hr' ? sessUsed : weekUsed;
    const activeHeadroomPct = Math.max(0, Math.min(100, 100 - activeMaxUsed));

    const routeDev = String(
      opts.targetDeviceId ||
        (S.prefs?.composerTargetDevice && S.prefs.composerTargetDevice !== 'auto'
          ? S.prefs.composerTargetDevice
          : '') ||
        ''
    ).trim();
    const hostBusy = inspectHostBusySessions(routeDev);
    const providerBusy =
      /*parity:account_switch_busy_guard*/ cleanProv === 'claude'
        ? hostBusy.claudeSwitchBlocked
        : hostBusy.antigravitySwitchDeferred;

    const ranked = [];
    let anyHadHeadroomButBusy = false;
    for (let idx = 0; idx < standbys.length; idx += 1) {
      const acct = standbys[idx];
      const fail = inspectAccountFailoverLimits(acct, nowMs);
      if (acct.unprobed || !fail.known || fail.overFailoverThreshold) continue;
      const maxUsed = Math.max(fail.sessionPct ?? 0, fail.weeklyPct ?? 0);
      if (maxUsed >= STANDBY_PRESTAGE_ACTIVE_PCT) continue;
      const headroomPct = Math.max(0, Math.min(100, 100 - maxUsed));
      const knownUseds = [fail.sessionPct, fail.weeklyPct].filter((v) => typeof v === 'number' && Number.isFinite(v));
      const secondaryHeadroomPct = knownUseds.length
        ? Math.max(0, Math.min(100, 100 - Math.min(...knownUseds)))
        : headroomPct;
      const ownFolder = canStartOnChosenAccount(cleanProv, acct, true);
      if (providerBusy && !ownFolder) {
        anyHadHeadroomButBusy = true;
        continue;
      }
      ranked.push({
        acct,
        headroomPct,
        secondaryHeadroomPct,
        ownFolder,
        planMultiplier: Number(acct.planMultiplier || 1),
        idx
      });
    }

    if (!ranked.length) {
      return {
        ...empty,
        reason: anyHadHeadroomButBusy ? 'host_busy' : 'no_standby_headroom',
        activeAccount: activeAcct,
        triggerWindow,
        triggerUsedPct,
        activeHeadroomPct,
        busyBlocked: anyHadHeadroomButBusy
      };
    }

    ranked.sort((a, b) => {
      if (b.headroomPct !== a.headroomPct) return b.headroomPct - a.headroomPct;
      if (b.secondaryHeadroomPct !== a.secondaryHeadroomPct) return b.secondaryHeadroomPct - a.secondaryHeadroomPct;
      if ((b.ownFolder ? 1 : 0) !== (a.ownFolder ? 1 : 0)) return (b.ownFolder ? 1 : 0) - (a.ownFolder ? 1 : 0);
      if (b.planMultiplier !== a.planMultiplier) return b.planMultiplier - a.planMultiplier;
      return a.idx - b.idx;
    });
    const best = ranked[0];
    return {
      eligible: true,
      reason: 'active_at_ceiling',
      provider: cleanProv,
      activeAccount: activeAcct,
      targetAccount: best.acct,
      triggerWindow,
      triggerUsedPct,
      activeHeadroomPct,
      targetHeadroomPct: best.headroomPct,
      ownFolder: best.ownFolder,
      busyBlocked: false
    };
  }

  function getNewDraftStandbyPrestageState() {
    if (S.isPinLocked?.()) return null;
    if (!S.isNewSessionMode?.() || S.prefs?.selectedThreadId !== '__new__') return null;
    const ov = S.newDraftModelOverride;
    if (!ov || !ov.autoPrestaged || !ov.accountId) return null;
    const cleanProv = S.liveProviderOf(ov.provider);
    if (cleanProv === S.REFUSED_PROVIDER) return null;
    const accts = getSignedInProviderAccounts(cleanProv);
    const activeAcct = accts.find((a) => a.active) || null;
    const targetAcct = accts.find((a) => a.id === ov.accountId) || null;
    if (!targetAcct || targetAcct.active) return null;
    return {
      provider: cleanProv,
      activeAccountId: activeAcct?.id || String(ov.autoPrestagedFromId || '').trim(),
      activeDisplayName: activeAcct?.displayName || 'Active',
      targetAccountId: targetAcct.id,
      targetDisplayName: targetAcct.displayName,
      triggerWindow: ov.autoPrestagedTriggerWindow === '7d' ? '7d' : '5hr',
      triggerUsedPct:
        ov.autoPrestagedTriggerPct !== undefined &&
        ov.autoPrestagedTriggerPct !== null &&
        Number.isFinite(Number(ov.autoPrestagedTriggerPct))
          ? Number(ov.autoPrestagedTriggerPct)
          : null,
      targetHeadroomPct:
        ov.autoPrestagedHeadroomPct !== undefined &&
        ov.autoPrestagedHeadroomPct !== null &&
        Number.isFinite(Number(ov.autoPrestagedHeadroomPct))
          ? Number(ov.autoPrestagedHeadroomPct)
          : null,
      ownFolder: Boolean(ov.ownFolder)
    };
  }

  function syncNewDraftStandbyPrestage() {
    // Manual stays the default in THEO and unpinned new sessions omit accountId so the host routes across eligible
    // accounts with fresh quota and live reservations; strip any legacy auto-prestaged accountId.
    if (S.newDraftModelOverride?.autoPrestaged === true) {
      S.newDraftModelOverride = stripAutoPrestageFromOverride(S.newDraftModelOverride);
      S.syncSavedNewDraftModelOverride?.();
      return { changed: true, active: false, state: null };
    }
    return { changed: false, active: false, state: null };
  }

  function undoNewDraftStandbyPrestage(opts = {}) {
    if (S.isPinLocked?.() || !S.isNewSessionMode?.() || S.prefs?.selectedThreadId !== '__new__') {
      return { undone: false };
    }
    const ov = S.newDraftModelOverride;
    if (!ov || !ov.autoPrestaged || !ov.accountId) {
      return { undone: false };
    }
    const cleanProv = S.liveProviderOf(ov.provider);
    const activeAcct = getSignedInProviderAccounts(cleanProv).find((a) => a.active) || null;
    const activeId = String(activeAcct?.id || ov.autoPrestagedFromId || '').trim();
    if (activeId) {
      const nowMs = Date.now();
      const transientMs = Number(opts.transientMs || 0);
      setStandbyPrestageUndoEntry(cleanProv, {
        activeAccountId: activeId,
        targetAccountId: ov.accountId,
        at: nowMs,
        ...(transientMs > 0 ? { transientUntil: nowMs + transientMs } : {})
      });
    }
    S.newDraftModelOverride = stripAutoPrestageFromOverride(ov);
    S.syncSavedNewDraftModelOverride?.();
    S.renderChatView?.(false);
    S.syncComposerRecommendationUi?.();
    if (!opts.silent) {
      S.showToast?.(`Kept active account${activeAcct?.displayName ? ` (${activeAcct.displayName})` : ''} for this draft`);
    }
    return { undone: true, provider: cleanProv, activeAccountId: activeId };
  }

  function inspectAccountFailoverLimits(acctEntry, nowMs = Date.now()) {
    const cleanProv = S.liveProviderOf(acctEntry?.provider);
    const staleEntry = isAccountUsageStale(acctEntry?.raw || acctEntry, nowMs) || acctEntry?.usageStale === true;
    const rawLimits = Array.isArray(acctEntry?.limits)
      ? acctEntry.limits
      : Array.isArray(acctEntry?.usage?.allLimits) && acctEntry.usage.allLimits.length
        ? acctEntry.usage.allLimits
        : Array.isArray(acctEntry?.usage?.limits)
          ? acctEntry.usage.limits
          : [];
    const evalUsed = (bar) => {
      if (!bar || typeof bar !== 'object') return null;
      const { expired } = resolveQuotaBarReset(bar, nowMs);
      if (staleEntry || bar.stale === true || bar.usageStale === true) return { known: false, pct: null };
      if (expired || bar.known === false) return { known: false, pct: null };
      const rawPct = bar.pct !== undefined ? bar.pct : bar.usedPercent;
      if (typeof rawPct !== 'number' || !Number.isFinite(rawPct) || rawPct < 0) {
        return { known: false, pct: null };
      }
      const pct = Math.min(100, rawPct);
      return { known: true, pct };
    };
    let sessionBar = null;
    let weeklyBar = null;
    if (/*parity:model_recommendation*/ cleanProv === 'antigravity') {
      const isCoreGem = (b) => {
        if (!b || typeof b !== 'object') return false;
        if (b.pool === '3p' || /^3p-/i.test(String(b.bucketId || b.key || ''))) return false;
        const meta = `${b.key || ''} ${b.bucketId || ''} ${b.groupName || ''} ${b.label || ''}`.toLowerCase();
        if (/\bargon\b|claude|gpt|third[- ]party/i.test(meta)) return false;
        return true;
      };
      sessionBar =
        rawLimits.find((b) => isCoreGem(b) && (b.key === 'session' || b.key === 'gemini-5h' || b.bucketId === 'gemini-5h')) ||
        rawLimits.find((b) => isCoreGem(b) && (b.window === '5h' || /^session\s*\(5\s*hr\)/i.test(String(b.label || '')))) ||
        null;
      weeklyBar =
        rawLimits.find((b) => isCoreGem(b) && (b.key === 'weekly' || b.key === 'gemini-weekly' || b.bucketId === 'gemini-weekly')) ||
        rawLimits.find((b) => isCoreGem(b) && (b.window === 'weekly' || /^weekly\s*\(7\s*day\)/i.test(String(b.label || '')))) ||
        null;
    } else {
      const isCoreCl = (b) => {
        if (!b || typeof b !== 'object') return false;
        const meta = `${b.key || ''} ${b.bucketId || ''} ${b.label || ''}`.toLowerCase();
        return !/\bfable\b|extra\s*usage/i.test(meta);
      };
      sessionBar =
        rawLimits.find((b) => isCoreCl(b) && (b.key === 'session' || b.bucketId === 'claude-5h' || b.window === 'five_hour')) ||
        rawLimits.find((b) => isCoreCl(b) && /^session\s*\(5\s*hr\)/i.test(String(b.label || ''))) ||
        null;
      weeklyBar =
        rawLimits.find((b) => isCoreCl(b) && (b.key === 'weekly' || b.bucketId === 'claude-weekly' || b.window === 'seven_day')) ||
        rawLimits.find((b) => isCoreCl(b) && /^weekly\s*\(7\s*day\)/i.test(String(b.label || ''))) ||
        null;
    }
    const sessEval = evalUsed(sessionBar);
    const wkEval = evalUsed(weeklyBar);
    const sessionPct = sessEval?.known ? sessEval.pct : null;
    const weeklyPct = wkEval?.known ? wkEval.pct : null;
    const known =
      /*parity:model_recommendation*/ cleanProv === 'claude'
        ? Boolean(wkEval?.known && (!sessionBar || sessEval?.known))
        : Boolean(sessEval?.known && wkEval?.known);
    const atWeeklyLimit = weeklyPct !== null && weeklyPct >= AUTO_SWITCH_WEEKLY_PCT;
    const atSessionLimit = sessionPct !== null && sessionPct >= AUTO_SWITCH_SESSION_PCT;
    const overFailoverThreshold = atWeeklyLimit || atSessionLimit;
    return {
      known,
      sessionPct,
      weeklyPct,
      atWeeklyLimit,
      atSessionLimit,
      overFailoverThreshold,
      eligibleSwitchTarget: known && !overFailoverThreshold
    };
  }

  function extractAccountPoolSnapshot(acctEntry, nowMs = Date.now()) {
    const cleanProv = S.liveProviderOf(acctEntry?.provider);
    const acctStale = isAccountUsageStale(acctEntry?.raw || acctEntry, nowMs) || acctEntry?.usageStale === true;
    const rawLimits = Array.isArray(acctEntry?.limits)
      ? acctEntry.limits
      : Array.isArray(acctEntry?.usage?.allLimits) && acctEntry.usage.allLimits.length
        ? acctEntry.usage.allLimits
        : Array.isArray(acctEntry?.usage?.limits)
          ? acctEntry.usage.limits
          : [];
    const barIsStale = (b) => {
      if (!b || typeof b !== 'object') return true;
      if (b.stale === true || b.usageStale === true) return true;
      if (b.at !== undefined || b.updatedAt !== undefined) {
        return isTimestampStale(pickPositiveTimestamp(b.at, b.updatedAt), nowMs);
      }
      return acctStale;
    };
    const thirdPartyChecker = (b) =>
      typeof S.isThirdPartyQuotaBar === 'function'
        ? S.isThirdPartyQuotaBar(b)
        : b?.pool === '3p' || /^3p-/i.test(String(b?.key || b?.bucketId || ''));

    if (/*parity:model_recommendation*/ cleanProv === 'antigravity') {
      const geminiEvals = [];
      const argonEvals = [];
      const tpEvals = [];
      for (const b of rawLimits) {
        if (isExcludedQuotaBar(b)) continue;
        const ev = barIsStale(b) ? { unknown: true } : evaluateQuotaBar(b, nowMs);
        if (!ev) continue;
        const kl = `${b.key || ''} ${b.bucketId || ''} ${b.label || ''}`.toLowerCase();
        if (thirdPartyChecker(b)) tpEvals.push(ev);
        else if (/argon/.test(kl)) argonEvals.push(ev);
        else geminiEvals.push(ev);
      }
      // Only the active account's fresh liveAntigravityCatalog reflects its own per-model fractions.
      const liveFrac = !acctStale && doesLiveAgyCatalogMatchAccount(acctEntry) ? readLiveAntigravitySubPoolFractions() : {};
      return {
        carbonHydrogen: buildSubPoolMetric(geminiEvals, liveFrac.carbonHydrogen ?? null, 'Gemini live quota'),
        argon: buildSubPoolMetric([...geminiEvals, ...argonEvals], liveFrac.argon ?? null, 'Argon live quota'),
        flash: buildSubPoolMetric(geminiEvals, liveFrac.flash ?? null, 'Flash live quota'),
        thirdParty: buildSubPoolMetric(tpEvals, liveFrac.thirdParty ?? null, 'Claude & GPT 3P')
      };
    }

    const coreEvals = [];
    const opusEvals = [];
    const sonnetEvals = [];
    const fableEvals = [];
    for (const b of rawLimits) {
      if (isFableQuotaBar(b)) {
        const fev = barIsStale(b) ? { unknown: true } : evaluateQuotaBarPct(b, nowMs);
        if (fev) fableEvals.push(fev);
        continue;
      }
      if (isExcludedQuotaBar(b)) continue;
      const ev = barIsStale(b) ? { unknown: true } : evaluateQuotaBar(b, nowMs);
      if (!ev) continue;
      const kl = `${b.key || ''} ${b.bucketId || ''} ${b.label || ''}`.toLowerCase();
      if (/opus/.test(kl)) opusEvals.push(ev);
      else if (/sonnet/.test(kl)) sonnetEvals.push(ev);
      else coreEvals.push(ev);
    }
    return {
      claudeOpus: buildSubPoolMetric([...coreEvals, ...opusEvals]),
      claudeSonnet: buildSubPoolMetric([...coreEvals, ...sonnetEvals]),
      claudeFable: buildSubPoolMetric(fableEvals.length ? [...coreEvals, ...fableEvals] : [])
    };
  }

  function classifyPromptIntent(promptText = '', context = {}) {
    const raw = String(promptText || '');
    const trimmed = raw.trim();
    const sample =
      trimmed.length > 4000 ? `${trimmed.slice(0, 3000)}\n${trimmed.slice(-1000)}` : trimmed;
    const low = sample.toLowerCase();
    const activeRow = context.activeRow || null;
    const isNewDraft =
      context.isNewDraft !== undefined
        ? Boolean(context.isNewDraft)
        : typeof S.isNewSessionMode === 'function'
          ? S.isNewSessionMode()
          : !activeRow;
    const attachments = Array.isArray(context.attachments) ? context.attachments : [];
    const activeUsedTokens =
      Number(
        context.usedTokens ??
          S.threadsCache?.[activeRow?.id]?.contextWindow?.usedTokens ??
          activeRow?.usedTokens ??
          0
      ) || 0;

    const isMetaRecommendationQuery =
      /^\s*\/recommend(?:\s|$)/i.test(raw) ||
      (trimmed.length > 0 &&
        trimmed.length <= 200 &&
        !/^\s*(?:fix|debug|test|update|edit|refactor|remove|rename|check|grep|inspect|add|wire|implement|build)\b/i.test(
          sample
        ) &&
        (/(?:^\s*(?:please\s+|can\s+you\s+|could\s+you\s+|hey\s+theo[,:\s]+)?(?:(?:which|what)\s+(?:ai\s+|registered\s+)?(?:model|account|pool|provider)s?\s+(?:should|do|would|can|to)\s+(?:i\s+|we\s+)?(?:use|pick|choose|run)|recommend\s+(?:me\s+)?(?:a\s+|the\s+|which\s+|best\s+)?(?:model|account|pool)\b))/i.test(
          sample
        ) ||
          /\b(?:which|what)\s+(?:ai\s+|registered\s+)?(?:model|account|pool)\s+(?:should|do|would)\s+(?:i|we)\s+(?:use|pick|choose)\b[^.!]*\?\s*$/i.test(
            sample
          )));

    const workspaceNames = new Set([
      'isabi-app',
      'isabi',
      'isabi-site',
      'theo-hub',
      'theo',
      'command',
      'pos',
      'attendance',
      'fitness',
      'auth',
      'memory'
    ]);
    for (const w of S.appState?.workspaces || []) {
      const nm = String(w?.name || w?.id || '').trim().toLowerCase();
      if (nm) workspaceNames.add(nm);
    }
    let mentionedRepos = 0;
    for (const nm of workspaceNames) {
      if (nm.length < 3) continue;
      const escaped = nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^a-z0-9_-])${escaped}([^a-z0-9_-]|$)`, 'i').test(low)) {
        mentionedRepos += 1;
      }
    }

    const hasLargeCtxSignal =
      (!isNewDraft && activeUsedTokens >= 450000) ||
      trimmed.length >= 120000 ||
      /(?:(?<!\w)>\s*[4-9]\d\d\s*k\b|\b(?:1\s*m\s*(?:context|tokens?)|whole[- ]monorepo|entire\s+codebase\s+audit|full\s+transcript\s+audit)\b)/i.test(
        sample
      );
    const hasDeliverableSignal =
      /^\s*\/opus-prose\b/i.test(raw) ||
      /(?:(?<!\.)\.(?:docx|pptx|pdf|xlsx)\b|\b(?:en\s*\|\s*عربي\s*\|\s*fr|trilingual|arabic\s+rtl|executive\s+pack|board\s+deck)\b)/i.test(
        sample
      ) ||
      (/[\u0600-\u06FF]/.test(sample) && /\b(translate|arabic|french|trilingual|copy|i18n)\b/i.test(sample));
    const hasDeepSignal =
      /^\s*\/(plan|boost|opus-audit|opus-propagate)\b/i.test(raw) ||
      /\b(red[- ]team|cross[- ]check|adversarial|schema|migration|vat|ttc|fifo|3[- ]leg|ledger|reconcil\w*|accounting|double[- ]entry|coa|auth|totp|passkey|rls|crypto|security|race\s+condition|deadlock|root[- ]cause|architect\w*)\b/i.test(
        sample
      );
    const hasOrchestratorSignal =
      !/^\s*\/opus-propagate\b/i.test(raw) &&
      (/^\s*\/goal\b/i.test(raw) ||
        /\b(parallel\s+subagents?|subagent\s+sweep|(?:5|6)[- ]vertical|cross[- ]industry\s+propagat\w*|release\s+batch)\b/i.test(
          sample
        ) ||
        mentionedRepos >= 2);
    const hasVisualSignal =
      /\b(localhost:\d+|devtools|cdp|browser\s+subagent|viewport|overflow|responsive\s+css|screenshot|visual\s+review|ui\s+layout|mobile\s+layout|css\s+debug)\b/i.test(
        sample
      ) ||
      attachments.some((a) => /image/i.test(String(a?.kind || a?.type || a?.mimeType || '')));

    let kind = 'general_coding';
    let targetEffort = 'xhigh';
    let minContextTokens = activeUsedTokens > 0 ? Math.ceil(activeUsedTokens * 1.05) : 0;
    let prefersOrchestrator = false;
    let browserHint = hasVisualSignal;
    let opusWorkload = '';

    if (hasLargeCtxSignal) {
      kind = 'large_context';
      targetEffort = 'xhigh';
      minContextTokens = Math.max(520000, Math.ceil(activeUsedTokens * 1.08));
    } else if (hasDeliverableSignal) {
      kind = 'deliverable_trilingual';
      targetEffort = 'xhigh';
      opusWorkload = 'prose';
    } else if (hasDeepSignal) {
      kind = 'deep_reasoning';
      targetEffort = 'xhigh';
      opusWorkload = /^\s*\/opus-propagate\b/i.test(raw) ? 'propagate' : 'cross-check';
    } else if (hasOrchestratorSignal) {
      kind = 'orchestrator';
      targetEffort = '';
      prefersOrchestrator = true;
    } else if (hasVisualSignal) {
      kind = 'visual_browser_ui';
      targetEffort = 'xhigh';
      browserHint = true;
    } else if (
      trimmed.length > 0 &&
      trimmed.length <= 140 &&
      !/\b(refactor|implement|build|migrate|redesign|audit|debug|multi[- ]file|commence|execute|deploy|ship)\b/i.test(
        sample
      )
    ) {
      kind = 'quick_lookup';
      targetEffort = 'low';
    }

    return {
      kind,
      targetEffort,
      minContextTokens,
      activeUsedTokens,
      prefersOrchestrator,
      browserHint,
      opusWorkload,
      isMetaRecommendationQuery,
      mentionedRepos,
      promptLength: trimmed.length
    };
  }

  function isAutoExcludedDefaultModel(m) {
    if (!m || !m.id) return true;
    const idLbl = `${m.id} ${m.label || ''}`.toLowerCase();
    const tag = String(m.tagTitle || m.badge || '').toLowerCase();
    return (
      Boolean(m.isNeon) ||
      /\bneon\b/.test(idLbl) ||
      /\bargon\b/.test(idLbl) ||
      /\bfable\b/.test(idLbl) ||
      /leaving\s+soon/.test(tag) ||
      /^model_placeholder_/i.test(String(m.label || ''))
    );
  }

  function resolveModelSubPoolKey(provKey, modelEntry) {
    if (/*parity:model_recommendation*/ provKey === 'claude') {
      const clIdLbl = `${modelEntry?.id || ''} ${modelEntry?.label || ''}`;
      if (/\bfable\b/i.test(clIdLbl)) return 'claudeFable';
      return /opus/i.test(clIdLbl) ? 'claudeOpus' : 'claudeSonnet';
    }
    const idLbl = `${modelEntry?.id || ''} ${modelEntry?.label || ''}`.toLowerCase();
    if (modelEntry?.isNeon || /\bneon\b/.test(idLbl)) return 'neon';
    if (/argon/.test(idLbl)) return 'argon';
    if (/flash|fast[- ]lite/.test(idLbl)) return 'flash';
    if (/claude|opus|sonnet|gpt[-_\s]*oss/.test(idLbl)) return 'thirdParty';
    return 'carbonHydrogen';
  }

  function scoreQuotaHeadroom(remainingPct, isStandby = false) {
    if (remainingPct === null) return isStandby ? -12 : 12;
    if (remainingPct <= 2) return -60;
    if (remainingPct < 8) return -32;
    if (remainingPct < 15) return -14;
    if (remainingPct < 30) return 8 + Math.round(((remainingPct - 15) / 14) * 9);
    return 18 + Math.round(((remainingPct - 30) / 70) * 14);
  }

  function scoreExpiryUrgency(poolMetric) {
    const rem = poolMetric?.remainingPct;
    if (rem === null) return 0;
    if (poolMetric.expiringSoonHours !== null) {
      if (poolMetric.expiringSoonHours <= 3) return 14;
      if (poolMetric.expiringSoonHours <= 6) return 10;
      return 6;
    }
    if (rem < 20 && poolMetric.resetInMs !== null && poolMetric.resetInMs > 24 * 3600 * 1000) {
      return -10;
    }
    return 0;
  }

  function scorePlanMultiplier(mult) {
    if (mult >= 20) return 8;
    if (mult >= 10) return 6;
    if (mult >= 5) return 4;
    return 0;
  }

  function evaluateSelectionAgainstPools(provKey, acctEntry, modelEntry, effort, intent, activeUsedTokens, nowMs) {
    if (!acctEntry || !modelEntry) return null;
    const pools = extractAccountPoolSnapshot(acctEntry, nowMs);
    const failover = inspectAccountFailoverLimits(acctEntry, nowMs);
    const subPoolKey = resolveModelSubPoolKey(provKey, modelEntry);
    const pool = pools[subPoolKey] || {
      remainingPct: null,
      bottleneckLabel: '',
      resetAtMs: null,
      resetInMs: null,
      expiringSoonHours: null
    };
    const contextLimit = inferDefaultContextLimit(provKey, modelEntry.label || modelEntry.id);
    const minReq = Math.max(intent?.minContextTokens || 0, activeUsedTokens > 0 ? Math.ceil(activeUsedTokens * 1.05) : 0);
    const contextTooSmall = Boolean(minReq > 0 && contextLimit < minReq);
    const atFailoverLimit = failover.overFailoverThreshold;
    const exhausted = atFailoverLimit || (pool.remainingPct !== null && pool.remainingPct <= 2);
    return {
      provider: provKey,
      accountId: acctEntry.id,
      accountLabel: acctEntry.displayName,
      modelId: modelEntry.id,
      modelLabel: modelEntry.label,
      effort,
      effortLabel: modelEntry.isOrchestrator ? 'Auto' : formatEffortWord(effort),
      subPoolKey,
      remainingPct: pool.remainingPct,
      expiringSoonHours: pool.expiringSoonHours,
      contextLimit,
      contextTooSmall,
      atFailoverLimit,
      eligibleSwitchTarget: failover.eligibleSwitchTarget,
      exhausted,
      isNeon: Boolean(modelEntry.isNeon || /\bneon\b/i.test(`${modelEntry.id} ${modelEntry.label}`)),
      isFable: /\bfable\b/i.test(`${modelEntry.id} ${modelEntry.label}`),
      isLeavingSoon: /leaving\s+soon/i.test(String(modelEntry.tagTitle || modelEntry.badge || '')),
      score: 0
    };
  }

  function doesCatalogEntrySupportExactEffort(modelEntry, rawEffort) {
    if (!modelEntry || typeof modelEntry !== 'object') return false;
    const eff = String(rawEffort ?? '').trim().toLowerCase();
    const rawEffs = Array.isArray(modelEntry.efforts)
      ? modelEntry.efforts.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
      : null;
    const nonFixedEffs = rawEffs ? rawEffs.filter((e) => e !== 'fixed' && e !== 'none') : null;
    const isFixedOnlyEntry = Boolean(
      modelEntry.isOrchestrator ||
        modelEntry.supportsEffort === false ||
        modelEntry.liveCatalogEntry?.supportsThinking === false ||
        (rawEffs !== null && nonFixedEffs.length === 0)
    );
    if (!eff || eff === 'fixed') {
      return isFixedOnlyEntry;
    }
    if (isFixedOnlyEntry) return false;
    if (!RANKED_DECISION_EFFORTS.includes(eff)) {
      return false;
    }
    const allowed = nonFixedEffs && nonFixedEffs.length ? nonFixedEffs : ['low', 'medium', 'high'];
    if (!allowed.includes(eff)) return false;
    if (
      eff === 'xhigh' &&
      modelEntry.liveCatalogEntry &&
      Object.hasOwn(modelEntry.liveCatalogEntry, 'supportsXHigh') &&
      modelEntry.liveCatalogEntry.supportsXHigh === false &&
      !(Array.isArray(modelEntry.liveCatalogEntry.efforts) && modelEntry.liveCatalogEntry.efforts.includes('xhigh'))
    ) {
      return false;
    }
    const tierMap = modelEntry.effortModelIds;
    if (tierMap && typeof tierMap === 'object' && Object.keys(tierMap).length > 0 && !tierMap[eff]) {
      return false;
    }
    return true;
  }

  function matchSharedModelInCatalog(provKey, sharedModelId) {
    const cleanProv = canonicalGuideProvider(provKey);
    if (!cleanProv || !sharedModelId) return null;
    const eligible = getEffectiveModelCatalog(cleanProv).filter((m) => m && m.liveCatalogEntry?.inClientPicker !== false);
    const catalog = latestModelVersionsOnly(eligible);
    const norm = (s) => stripEffortSuffixForCatalog(String(s || '')).trim().toLowerCase().replace(/\./g, '-');
    const target = norm(sharedModelId);
    return catalog.find((m) => norm(m.id) === target || norm(m.cliModel) === target) || null;
  }

  function buildAttachmentProvenanceSig(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return list
      .map((a) => {
        if (!a || typeof a !== 'object') return '?';
        return `${String(a.kind || '')}:${String(a.name || '')}:${Number(a.size || 0)}:${String(a.repo || a.id || '')}`;
      })
      .join('|');
  }

  function captureRecommendationContextSig() {
    const domDraft = String(S.$('composer-input')?.value || '');
    const attachmentsSig = buildAttachmentProvenanceSig(S.composerAttachments);
    const curIsNew = typeof S.isNewSessionMode === 'function' ? Boolean(S.isNewSessionMode()) : isDraftOrHomeComposer();
    const tid = String(S.prefs?.selectedThreadId || '').trim();
    const activeRow = !curIsNew && tid ? (S.appState?.rows || []).find((r) => r && r.id === tid) || null : null;
    const composerMode = String(S.prefs?.composerMode || '').trim();
    const curProv = curIsNew
      ? S.sessionProviderOf(S.newSessionProviderOfMode(composerMode) || 'antigravity')
      : S.liveProviderOf(activeRow?.provider);
    const curCfg = curProv && curProv !== REFUSED_PROVIDER
      ? getEffectiveSessionModelConfig(activeRow, curProv, curIsNew)
      : null;
    const draftOv = S.newDraftModelOverride;
    const draftOvSig = draftOv && typeof draftOv === 'object'
      ? `${draftOv.provider || ''}:${draftOv.modelId || ''}:${draftOv.customModel || ''}:${draftOv.effort || ''}:${draftOv.autoPrestaged ? '' : (draftOv.accountId || '')}`
      : '';
    const threadCfg = !curIsNew && tid ? S.prefs?.threadModelConfig?.[tid] : null;
    const threadCfgSig = threadCfg && typeof threadCfg === 'object'
      ? `${threadCfg.provider || ''}:${threadCfg.modelId || ''}:${threadCfg.customModel || ''}:${threadCfg.effort || ''}:${threadCfg.accountId || ''}`
      : '';
    const selModels = S.prefs?.selectedModelByProvider || {};
    const selEffs = S.prefs?.selectedThinkingEffort || {};
    const expModels = S.prefs?.modelSelectionExplicit || {};
    const expEffs = S.prefs?.effortSelectionExplicit || {};
    const defaultsSig = ACCOUNT_PROVIDERS
      .map((p) => `${p}=${selModels[p] || ''}:${selEffs[p] || ''}:${expModels[p] ? 1 : 0}:${expEffs[p] ? 1 : 0}`)
      .join(',');
    const selectionSig = [
      curIsNew ? 'new' : 'existing',
      tid,
      composerMode,
      String(S.activeOpusRouteWorkload || ''),
      curProv || '',
      curCfg?.modelId || '',
      curCfg?.customModel || '',
      curCfg?.effort || '',
      draftOvSig,
      threadCfgSig,
      defaultsSig
    ].join('|');

    const tr = currentRankingTransport();
    const trTarget = resolveGuideTarget(tr);
    const sTarget = tr === S ? trTarget : resolveGuideTarget(S);
    const ctxDev = getContextualProviders({ surface: 'composer' });
    const deviceContextSig = [
      cleanGuideHostId(S.prefs?.selectedDeviceFilter),
      cleanGuideHostId(S.prefs?.composerTargetDevice),
      cleanGuideHostId(S.prefs?.phoneDraftDeviceId),
      cleanGuideHostId(activeRow?.deviceId),
      cleanGuideHostId(trTarget?.id),
      cleanGuideHostId(sTarget?.id),
      cleanGuideHostId(ctxDev?.deviceId)
    ].join('|');

    const workloadChoiceSig = `${pickerWorkloadChoice.workload || ''}|${pickerWorkloadChoice.draftText || ''}`;
    const hostOffline = Boolean(
      trTarget?.knownOffline ||
      sTarget?.knownOffline ||
      (ctxDev?.deviceId && isDeviceKnownOffline(ctxDev.deviceId)) ||
      (trTarget?.id && isDeviceKnownOffline(trTarget.id)) ||
      (sTarget?.id && isDeviceKnownOffline(sTarget.id))
    );

    return Object.freeze({
      domDraft,
      attachmentsSig,
      selectionSig,
      deviceContextSig,
      workloadChoiceSig,
      targetHostId: cleanGuideHostId(trTarget?.id) || cleanGuideHostId(sTarget?.id) || cleanGuideHostId(ctxDev?.deviceId),
      hostOffline
    });
  }

  // Consume ONLY verified live shared bestAvailable + effort from the bound host.
  // Never score or rank models locally, never downgrade effort on low quota, and never authorize an unscoped restricted draft.
  function scoreRegisteredAccountPools(intentOrPrompt = '', options = {}) {
    const nowMs = Number(options.nowMs || Date.now());
    const promptText = typeof intentOrPrompt === 'string' ? intentOrPrompt : String(options.promptText || '');
    const offerContext = captureRecommendationContextSig();
    const usedLiveComposerDraft = promptText === offerContext.domDraft;
    const activeRow =
      options.activeRow !== undefined
        ? options.activeRow
        : !S.isNewSessionMode?.()
          ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null
          : null;
    const isNewDraft =
      options.isNewDraft !== undefined
        ? Boolean(options.isNewDraft)
        : typeof S.isNewSessionMode === 'function'
          ? S.isNewSessionMode()
          : !activeRow;
    const intent =
      intentOrPrompt && typeof intentOrPrompt === 'object' && intentOrPrompt.kind
        ? intentOrPrompt
        : classifyPromptIntent(promptText, {
            activeRow,
            isNewDraft,
            attachments: options.attachments,
            usedTokens: options.usedTokens
          });

    const hostBusy = inspectHostBusySessions(options.targetDeviceId || '');
    const currentProvider =
      options.currentProvider ||
      (isNewDraft
        ? /*parity:open_session_and_draft*/ /*codex:none*/ S.prefs?.composerMode === 'new-claude'
          ? 'claude'
          : 'antigravity'
        : /*parity:model_recommendation*/ S.liveProviderOf(activeRow?.provider));

    const explicitWorkload = options.workload !== undefined
      ? normalizeWorkloadScope(options.workload, '')
      : activeExplicitWorkloadForDraft(promptText);
    const requiresWorkloadScope = Boolean(
      options.workload === undefined
        ? isDraftAwaitingWorkloadScope(promptText)
        : !explicitWorkload && detectRestrictedDraftSignal(promptText)
    );
    const workload = explicitWorkload || 'none';
    const taskKey = options.task && Object.hasOwn(guideTasks, options.task)
      ? options.task
      : inferTaskKeyFromPrompt(promptText, options.attachments);
    const requestedHostId = pickSpecificDeviceId(options.deviceId || options.targetDeviceId);
    const report = !requiresWorkloadScope ? freshRanking(workload, requestedHostId) : null;
    const view = report?.live ? resolveTaskDecisionView(report.data, taskKey, report) : null;
    const shared = view && view.live && view.status === 'ok' ? view.bestAvailable : null;
    const decisionStatus = requiresWorkloadScope ? 'unverified' : (view?.status || 'unverified');

    const candidates = [];
    let sharedEffort = '';
    let provenance = null;
    if (shared && Object.hasOwn(KNOWN_DECISION_EFFORTS, shared.effort)) {
      const sharedProv = canonicalGuideProvider(shared.provider);
      const modelEntry = matchSharedModelInCatalog(sharedProv, shared.model);
      const isFixed = shared.effort === 'fixed';
      const supportsSharedEffort = doesCatalogEntrySupportExactEffort(modelEntry, shared.effort);
      if (modelEntry && supportsSharedEffort) {
        sharedEffort = shared.effort;
        const chosenEffort = isFixed || modelEntry.isOrchestrator ? '' : shared.effort;
        const chosenEffortLabel = modelEntry.isOrchestrator ? 'Auto' : (isFixed ? 'Fixed' : formatEffortWord(shared.effort));
        provenance = Object.freeze({
          version: 1,
          offeredAtMs: nowMs,
          hostId: String(report?.hostId || '').trim(),
          reportScope: String(report?.scope || ''),
          requestedHostId,
          workload,
          explicitWorkload: explicitWorkload || '',
          explicitWorkloadOpt: options.workload !== undefined,
          explicitTaskOpt: Boolean(options.task && Object.hasOwn(guideTasks, options.task)),
          taskKey,
          promptText,
          usedLiveComposerDraft,
          sharedProvider: sharedProv,
          sharedModel: String(shared.model || ''),
          sharedEffort: String(shared.effort || ''),
          sharedHostEffortsSig: Array.isArray(shared.hostEfforts) ? shared.hostEfforts.join(',') : '',
          targetModelId: modelEntry.id,
          targetEffort: chosenEffort,
          context: offerContext
        });
        const acctScope = requestedHostId ? { deviceId: requestedHostId } : {};
        const isCodexProv = /*parity:provider_account_vault*/ S.providerOfFeature(sharedProv, 'provider_account_vault') === 'codex';
        const accts = isCodexProv
          ? getSignedInCodexPreviewAccounts(acctScope)
          : getSignedInProviderAccounts(sharedProv, acctScope);
        for (const acct of accts) {
          if (acct.eligible === false) continue;
          const isStandby = !acct.active;
          const startsInOwnFolder = isCodexProv
            ? true
            : canStartOnChosenAccount(sharedProv, acct, isNewDraft || sharedProv !== activeRow?.provider);
          const switchBlockedByBusy = Boolean(
            !isCodexProv && isStandby && !startsInOwnFolder &&
            /*parity:account_switch_busy_guard*/ sharedProv === 'claude' && hostBusy.claudeSwitchBlocked
          );
          const switchDeferredByBusy = Boolean(
            !isCodexProv && isStandby && !startsInOwnFolder &&
            /*parity:account_switch_busy_guard*/ sharedProv === 'antigravity' && hostBusy.antigravitySwitchDeferred
          );
          const pools = isCodexProv ? null : extractAccountPoolSnapshot(acct, nowMs);
          const failover = isCodexProv
            ? { known: acct.remainingPct != null, overFailoverThreshold: acct.remainingPct === 0, eligibleSwitchTarget: acct.remainingPct !== 0 }
            : inspectAccountFailoverLimits(acct, nowMs);
          const subPoolKey = isCodexProv ? 'codex' : resolveModelSubPoolKey(sharedProv, modelEntry);
          const pool = isCodexProv
            ? { remainingPct: acct.remainingPct ?? null, bottleneckLabel: '', resetAtMs: null, resetInMs: null, expiringSoonHours: null }
            : (pools?.[subPoolKey] || { remainingPct: null, bottleneckLabel: '', resetAtMs: null, resetInMs: null, expiringSoonHours: null });
          const contextLimit = isCodexProv
            ? Number(modelEntry.contextLimit || 200000)
            : inferDefaultContextLimit(sharedProv, modelEntry.label || modelEntry.id);
          const minReq = Math.max(
            intent.minContextTokens || 0,
            !isNewDraft && intent.activeUsedTokens > 0 ? Math.ceil(intent.activeUsedTokens * 1.05) : 0
          );
          const contextTooSmall = Boolean(minReq > 0 && contextLimit < minReq);
          const atFailoverLimit = Boolean(failover.overFailoverThreshold);
          const exhausted = atFailoverLimit || (pool.remainingPct !== null && pool.remainingPct <= 2);

          const quotaScore = atFailoverLimit ? -60 : scoreQuotaHeadroom(pool.remainingPct, isStandby);
          const expiryScore = atFailoverLimit ? 0 : scoreExpiryUrgency(pool);
          const planScore = isStandby && pool.remainingPct === null ? 0 : scorePlanMultiplier(acct.planMultiplier);
          const standbyFailoverPenalty = isStandby && !failover.eligibleSwitchTarget ? -80 : 0;
          const continuityScore =
            !isStandby && sharedProv === currentProvider
              ? 4
              : switchBlockedByBusy || switchDeferredByBusy
                ? -120
                : 0;
          const contextPenalty = contextTooSmall ? -80 : 0;
          const score = quotaScore + expiryScore + planScore + standbyFailoverPenalty + continuityScore + contextPenalty;

          let switchMode = 'none';
          if (isStandby) {
            if (!isNewDraft && sharedProv !== activeRow?.provider) {
              switchMode = switchBlockedByBusy || switchDeferredByBusy ? 'new_session_stage' : 'new_session_immediate';
            } else {
              switchMode = startsInOwnFolder ? 'own_folder' : 'stage_on_send';
            }
          } else if (!isNewDraft && sharedProv !== activeRow?.provider) {
            switchMode = 'new_session_immediate';
          }

          candidates.push({
            provider: sharedProv,
            accountId: acct.id,
            accountLabel: acct.displayName,
            accountEmail: acct.email || '',
            accountPlan: acct.plan || '',
            planMultiplier: acct.planMultiplier || 1,
            isStandbyAccount: isStandby,
            ...(startsInOwnFolder ? { startsInOwnFolder: true } : {}),
            unprobedStandby: Boolean(isStandby && (pool.remainingPct === null || !failover.known)),
            atFailoverLimit,
            eligibleSwitchTarget: Boolean(failover.eligibleSwitchTarget),
            modelId: modelEntry.id,
            modelLabel: modelEntry.label,
            shortLabel: modelEntry.shortLabel || modelEntry.label,
            isOrchestrator: Boolean(modelEntry.isOrchestrator),
            supportsEffort: Boolean(chosenEffort),
            effort: chosenEffort,
            effortLabel: chosenEffortLabel,
            effortSteppedDown: false,
            steppedDownFrom: '',
            subPoolKey,
            remainingPct: pool.remainingPct,
            bottleneckLabel: pool.bottleneckLabel,
            resetAtMs: pool.resetAtMs,
            resetInMs: pool.resetInMs,
            expiringSoonHours: pool.expiringSoonHours,
            contextLimit,
            contextTooSmall,
            exhausted,
            switchBlockedByBusy,
            switchDeferredByBusy,
            switchMode,
            score,
            provenance,
            breakdown: {
              capabilityScore: 0,
              quotaScore,
              expiryScore,
              planScore,
              continuityScore,
              contextPenalty
            }
          });
        }
      }
    }

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.isStandbyAccount !== b.isStandbyAccount) return a.isStandbyAccount ? 1 : -1;
      return (b.remainingPct ?? -1) - (a.remainingPct ?? -1);
    });

    return {
      intent,
      hostBusy,
      candidates,
      currentProvider,
      activeRow,
      isNewDraft,
      nowMs,
      taskKey,
      workload,
      requiresWorkloadScope,
      decisionStatus,
      sharedEffort,
      provenance,
      offerContext
    };
  }

  function recommendAccountAndModel(options = {}) {
    const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    const promptText = String(options.promptText || '');
    const scored = scoreRegisteredAccountPools(promptText, options);
    const {
      intent,
      hostBusy,
      candidates,
      currentProvider,
      activeRow,
      isNewDraft,
      nowMs,
      taskKey,
      workload,
      requiresWorkloadScope,
      decisionStatus,
      sharedEffort,
      provenance,
      offerContext
    } = scored;

    const feasible = candidates.filter((c) => !c.exhausted && !c.atFailoverLimit && !c.contextTooSmall && !c.switchBlockedByBusy);
    const crossAccountRecommendation = feasible[0] || null;
    const inPlaceRecommendation = !isNewDraft
      ? feasible.find((c) => c.provider === currentProvider) || null
      : null;
    const recommended = isNewDraft
      ? crossAccountRecommendation
      : inPlaceRecommendation || crossAccountRecommendation;
    const runnerUp =
      feasible.find(
        (c) =>
          c !== recommended &&
          (c.accountId !== recommended?.accountId || c.modelId !== recommended?.modelId)
      ) || null;
    const suggestNewSession = Boolean(
      !isNewDraft &&
        crossAccountRecommendation &&
        !inPlaceRecommendation &&
        crossAccountRecommendation.provider !== currentProvider &&
        !crossAccountRecommendation.unprobedStandby
    );

    const curCfg =
      options.currentConfig ||
      getEffectiveSessionModelConfig(activeRow, currentProvider, isNewDraft);
    const curAccts = getSignedInProviderAccounts(currentProvider, options.deviceId ? { deviceId: String(options.deviceId) } : {});
    const stagedThreadAcctId =
      !isNewDraft && activeRow?.id ? S.prefs?.threadModelConfig?.[activeRow.id]?.accountId || '' : '';
    const stagedNewAcctId = options.currentConfig
      ? String(options.currentConfig.accountId || '').trim()
      : isNewDraft && S.newDraftModelOverride?.provider === currentProvider
        ? String(S.newDraftModelOverride.accountId || '').trim()
        : '';
    const curAcct =
      (stagedNewAcctId
        ? curAccts.find((a) => a.id === stagedNewAcctId)
        : stagedThreadAcctId
          ? curAccts.find((a) => a.id === stagedThreadAcctId)
          : null) ||
      curAccts.find((a) => a.active) ||
      curAccts[0] ||
      null;
    const fullCurCatalog = getEffectiveModelCatalog(currentProvider);
    const curModelEntry =
      fullCurCatalog.find((m) => m.id === curCfg.modelId) ||
      curCfg.modelEntry ||
      resolveScopedModelEntry(
        currentProvider,
        curCfg.modelId || curCfg.customModel || curCfg.displayLabel,
        fullCurCatalog
      ) ||
      fullCurCatalog[0] ||
      null;
    const currentSelection = evaluateSelectionAgainstPools(
      currentProvider,
      curAcct,
      curModelEntry,
      curCfg.effort || '',
      intent,
      intent.activeUsedTokens,
      nowMs
    );

    const effectiveWinner = suggestNewSession ? crossAccountRecommendation : recommended;
    let switchMode = 'none';
    if (effectiveWinner) {
      if (suggestNewSession || (!isNewDraft && effectiveWinner.provider !== currentProvider)) {
        switchMode =
          effectiveWinner.switchBlockedByBusy || effectiveWinner.switchDeferredByBusy
            ? 'new_session_stage'
            : 'new_session_immediate';
      } else if (effectiveWinner.isStandbyAccount) {
        switchMode = effectiveWinner.startsInOwnFolder ? 'own_folder' : 'stage_on_send';
      }
    }

    const t1 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    return {
      recommended,
      inPlaceRecommendation,
      crossAccountRecommendation,
      suggestNewSession,
      runnerUp,
      currentSelection,
      shouldHintInComposer: false,
      hintReason: '',
      switchMode,
      intent,
      hostBusy,
      candidates,
      isNewDraft,
      currentProvider,
      taskKey,
      workload,
      requiresWorkloadScope,
      decisionStatus,
      sharedEffort,
      provenance,
      offerContext,
      elapsedMs: +(t1 - t0).toFixed(2)
    };
  }

  function markAccountSwitchOptimistic(provider, accountId) {
    if (/*parity:model_picker_catalog*/ /*codex:none*/ provider !== 'antigravity') return;
    const provList = S.appState?.providers?.antigravity?.accounts;
    const prevActive = Array.isArray(provList) ? provList.find((x) => x && x.active) : null;
    if (prevActive && prevActive.id !== accountId) {
      optimisticSwitchedAgyAcctId = String(accountId || '').trim();
      optimisticSwitchedAgyAtCatalogTs = Number(liveAntigravityCatalog.serverUpdatedAt || 0);
    }
  }

  function getEditableProviderObjects(cleanProv, targetDeviceId = '') {
    const out = [];
    const seen = new Set();
    const addObj = (obj) => {
      if (obj && typeof obj === 'object' && !seen.has(obj)) {
        seen.add(obj);
        out.push(obj);
      }
    };
    const ctx = getContextualProviders({ surface: 'accounts', deviceId: targetDeviceId });
    addObj(ctx.providers?.[cleanProv]);
    if (!targetDeviceId || !S.appState?.device?.id || S.appState.device.id === (ctx.deviceId || targetDeviceId)) {
      addObj(S.appState?.providers?.[cleanProv]);
    }
    return out;
  }

  function rollbackAccountSwitchInPlace(cleanProv, cleanAcctId, prevActiveId, targetDeviceId = '') {
    for (const provObj of getEditableProviderObjects(cleanProv, targetDeviceId)) {
      const curList = provObj?.accounts;
      if (Array.isArray(curList) && prevActiveId && curList.some((x) => x && x.id === prevActiveId)) {
        for (const item of curList) {
          if (item) item.active = item.id === prevActiveId;
        }
      }
    }
    if (/*parity:model_picker_catalog*/ /*codex:none*/ cleanProv === 'antigravity' && optimisticSwitchedAgyAcctId === cleanAcctId) {
      optimisticSwitchedAgyAcctId = '';
    }
    S.persistCache?.();
    S.renderPulseView?.();
    S.renderIdeSidebar?.();
    S.renderAccountDetailsModal?.();
    refreshOpenPickerAndRecommendUi();
  }

  function rollbackAccountRemovalInPlace(cleanProv, cleanAcctId, victimSnapshot, victimIdx, targetDeviceId = '') {
    for (const provObj of getEditableProviderObjects(cleanProv, targetDeviceId)) {
      if (provObj && Array.isArray(provObj.accounts) && victimSnapshot) {
        provObj.accounts = provObj.accounts.filter((x) => x && x.id !== `${cleanProv}:default`);
        if (!provObj.accounts.some((x) => x && x.id === cleanAcctId)) {
          const at = Math.max(0, Math.min(Number(victimIdx || 0), provObj.accounts.length));
          provObj.accounts.splice(at, 0, JSON.parse(JSON.stringify(victimSnapshot)));
        }
      }
    }
    S.persistCache?.();
    S.renderPulseView?.();
    S.renderIdeSidebar?.();
    S.renderAccountDetailsModal?.();
    refreshOpenPickerAndRecommendUi();
  }

  async function switchAccountFromUi({ provider, accountId, targetDeviceId = '', force = false } = {}) {
    const cleanProv = accountProviderOf(provider);
    const cleanAcctId = String(accountId || '').trim();
    if (!cleanAcctId) return { ok: false, error: 'Missing account id' };
    const resolvedDev = String(targetDeviceId || resolveAccountHostDeviceId()).trim();
    const provObjs = getEditableProviderObjects(cleanProv, resolvedDev);
    const primaryProvObj = provObjs[0] || null;
    const targetCard = Array.isArray(primaryProvObj?.accounts)
      ? primaryProvObj.accounts.find((x) => x && x.id === cleanAcctId) || null
      : null;
    if (targetCard && !isAccountEntrySignedIn(targetCard)) {
      const msg = 'Cannot set a signed-out account as default login.';
      S.showToast?.(msg);
      return { ok: false, error: msg };
    }
    const prevActiveId = Array.isArray(primaryProvObj?.accounts)
      ? primaryProvObj.accounts.find((x) => x && x.active === true)?.id || ''
      : '';
    if (provObjs.some((p) => Array.isArray(p?.accounts))) {
      markAccountSwitchOptimistic(cleanProv, cleanAcctId);
      for (const provObj of provObjs) {
        if (Array.isArray(provObj?.accounts)) {
          for (const item of provObj.accounts) {
            if (item) item.active = item.id === cleanAcctId;
          }
        }
      }
      S.persistCache?.();
      S.renderPulseView?.();
      S.renderIdeSidebar?.();
      S.renderAccountDetailsModal?.();
    }
    let rawRes = null;
    try {
      rawRes = await S.dispatchRemoteCommand?.({
        type: 'sessionAction',
        action: 'accountSwitch',
        subAction: 'accountSwitch',
        accountId: cleanAcctId,
        provider: cleanProv,
        liveOnly: true,
        ...(resolvedDev ? { targetDeviceId: resolvedDev } : {}),
        ...(force ? { force: true } : {})
      });
    } catch (err) {
      rawRes = { ok: false, error: String(err?.message || err || 'Account switch failed') };
    }
    const innerRes = rawRes?.out && typeof rawRes.out === 'object' ? rawRes.out : rawRes;
    const asyncQueuedOrCloud =
      rawRes?.mode === 'queued' ||
      rawRes?.mode === 'cloud' ||
      innerRes?.mode === 'queued' ||
      innerRes?.mode === 'cloud';
    const failed = !rawRes || rawRes.ok === false || innerRes?.ok === false || asyncQueuedOrCloud;
    if (failed) {
      rollbackAccountSwitchInPlace(cleanProv, cleanAcctId, prevActiveId, resolvedDev);
      const errMsg = asyncQueuedOrCloud
        ? 'Host is offline; connect to change default login.'
        : String(innerRes?.error || rawRes?.error || 'Default login change failed');
      if (innerRes?.busy && !force && typeof window !== 'undefined' && typeof window.confirm === 'function') {
        if (window.confirm(`${errMsg}\n\nChange default login anyway?`)) {
          return await switchAccountFromUi({
            provider: cleanProv,
            accountId: cleanAcctId,
            targetDeviceId: resolvedDev,
            force: true
          });
        }
      }
      S.showToast?.(errMsg);
      return { ...(innerRes || rawRes || {}), ok: false, error: errMsg };
    }
    S.showToast?.(`Updated default ${providerLabel(cleanProv) || 'provider'} login`);
    return innerRes || rawRes || { ok: true };
  }

  async function removeAccountFromUi({ provider, accountId, email = '', signedInCount = 2, targetDeviceId = '' } = {}) {
    const cleanProv = accountProviderOf(provider);
    const cleanAcctId = String(accountId || '').trim();
    if (!cleanAcctId) return { ok: false, error: 'Missing account id' };
    const resolvedDev = String(targetDeviceId || resolveAccountHostDeviceId()).trim();
    const provObjs = getEditableProviderObjects(cleanProv, resolvedDev);
    const primaryProvObj = provObjs[0] || null;
    const provLabel = providerLabel(cleanProv);
    const victimIdx = Array.isArray(primaryProvObj?.accounts)
      ? primaryProvObj.accounts.findIndex((x) => x && x.id === cleanAcctId)
      : -1;
    const victimSnapshot =
      victimIdx >= 0 ? JSON.parse(JSON.stringify(primaryProvObj.accounts[victimIdx])) : null;
    if (provObjs.some((p) => Array.isArray(p?.accounts))) {
      for (const provObj of provObjs) {
        if (!Array.isArray(provObj?.accounts)) continue;
        provObj.accounts = provObj.accounts.filter((x) => x && x.id !== cleanAcctId);
        if (provObj.accounts.length === 0) {
          provObj.accounts = [
            {
              id: `${cleanProv}:default`,
              provider: cleanProv,
              active: false,
              account: { available: false, signedOut: true, email: '', name: provLabel, plan: '' },
              usage: null
            }
          ];
        }
      }
      S.persistCache?.();
      S.renderPulseView?.();
      S.renderIdeSidebar?.();
      S.renderAccountDetailsModal?.();
    }
    let rawRes = null;
    try {
      rawRes = await S.dispatchRemoteCommand?.({
        type: 'sessionAction',
        action: 'accountRemove',
        subAction: 'accountRemove',
        accountId: cleanAcctId,
        provider: cleanProv,
        liveOnly: true,
        confirm: false,
        ...(resolvedDev ? { targetDeviceId: resolvedDev } : {})
      });
    } catch (err) {
      rawRes = { ok: false, error: String(err?.message || err || 'Could not remove account') };
    }
    const innerRes = rawRes?.out && typeof rawRes.out === 'object' ? rawRes.out : rawRes;
    const asyncQueuedOrCloud =
      rawRes?.mode === 'queued' ||
      rawRes?.mode === 'cloud' ||
      innerRes?.mode === 'queued' ||
      innerRes?.mode === 'cloud';
    const failed = !rawRes || rawRes.ok === false || innerRes?.ok === false || asyncQueuedOrCloud;
    if (failed) {
      rollbackAccountRemovalInPlace(cleanProv, cleanAcctId, victimSnapshot, victimIdx, resolvedDev);
      const errMsg = asyncQueuedOrCloud
        ? 'Host is offline; connect to remove an account.'
        : String(innerRes?.error || rawRes?.error || 'Could not remove account');
      S.showToast?.(errMsg);
      return { ...(innerRes || rawRes || {}), ok: false, error: errMsg };
    }
    S.showToast?.(`${signedInCount <= 1 ? 'Signed out' : 'Disconnected'} ${email || cleanAcctId}`);
    return innerRes || rawRes || { ok: true };
  }

  function buildStaleRecommendationResult(target, staleReason) {
    S.syncComposerRecommendationUi?.();
    return {
      applied: false,
      staleRecommendation: true,
      staleReason,
      target: target || null,
      config: null,
      switchedAccountImmediately: false,
      accountSwitchBlockedReason: 'stale',
      stagedAccountId: '',
      openedNewSession: false
    };
  }

  function verifyLiveSharedGuideProvenance(prov) {
    if (!prov || typeof prov !== 'object' || prov.version !== 1) return 'missing_provenance';
    const boundHostId = cleanGuideHostId(prov.hostId);
    if (!boundHostId) return 'missing_host';
    if (prov.requestedHostId && prov.requestedHostId !== boundHostId) return 'host_mismatch';
    if (isDeviceKnownOffline(boundHostId)) return 'host_offline';
    if (
      !prov.explicitWorkload &&
      (prov.explicitWorkloadOpt ? detectRestrictedDraftSignal(prov.promptText) : isDraftAwaitingWorkloadScope(prov.promptText))
    ) {
      return 'unscoped_restricted_draft';
    }

    const ctxNow = captureRecommendationContextSig();
    if (ctxNow.hostOffline) return 'host_offline';
    if (!prov.context || typeof prov.context !== 'object') return 'missing_context';
    if (ctxNow.deviceContextSig !== prov.context.deviceContextSig) return 'host_changed';
    if (ctxNow.domDraft !== prov.context.domDraft || ctxNow.attachmentsSig !== prov.context.attachmentsSig) {
      return 'draft_changed';
    }
    if (ctxNow.workloadChoiceSig !== prov.context.workloadChoiceSig) return 'scope_changed';
    if (ctxNow.selectionSig !== prov.context.selectionSig) return 'selection_changed';

    if (prov.usedLiveComposerDraft) {
      const liveExplicitWl = prov.explicitWorkloadOpt ? prov.explicitWorkload : activeExplicitWorkloadForDraft(ctxNow.domDraft);
      if (
        !liveExplicitWl &&
        (prov.explicitWorkloadOpt ? detectRestrictedDraftSignal(ctxNow.domDraft) : isDraftAwaitingWorkloadScope(ctxNow.domDraft))
      ) {
        return 'unscoped_restricted_draft';
      }
      const liveWl = liveExplicitWl || 'none';
      if (liveWl !== prov.workload) return 'scope_changed';
      const liveTask = prov.explicitTaskOpt ? prov.taskKey : inferTaskKeyFromPrompt(ctxNow.domDraft, S.composerAttachments);
      if (liveTask !== prov.taskKey) return 'scope_changed';
    }

    const freshReport = freshRanking(prov.workload, boundHostId);
    if (
      !freshReport ||
      !freshReport.live ||
      freshReport.limited ||
      freshReport.hostId !== boundHostId ||
      (prov.reportScope && freshReport.scope !== prov.reportScope)
    ) {
      return 'guide_expired';
    }
    const tr = freshReport.transport || S;
    const trTarget = resolveGuideTarget(tr);
    if (!trTarget?.id || trTarget.id !== boundHostId || trTarget.knownOffline || !isGuideHostLive(tr, boundHostId)) {
      return 'host_offline';
    }
    if (tr !== S) {
      const sTarget = resolveGuideTarget(S);
      if ((!boundHostId || sTarget?.id === boundHostId) && sTarget?.knownOffline) {
        return 'host_offline';
      }
    }

    const freshView = resolveTaskDecisionView(freshReport.data, prov.taskKey, freshReport);
    if (
      !freshView ||
      !freshView.live ||
      freshView.limited ||
      freshView.offline ||
      freshView.expired ||
      freshView.status !== 'ok' ||
      !freshView.bestAvailable
    ) {
      return 'guide_not_ok';
    }
    if ((freshView.workload || 'none') !== prov.workload) {
      return 'workload_mismatch';
    }
    const freshShared = freshView.bestAvailable;
    if (
      canonicalGuideProvider(freshShared.provider) !== prov.sharedProvider ||
      String(freshShared.model || '') !== prov.sharedModel ||
      String(freshShared.effort || '') !== prov.sharedEffort ||
      (Array.isArray(freshShared.hostEfforts) ? freshShared.hostEfforts.join(',') : '') !== (prov.sharedHostEffortsSig || '')
    ) {
      return 'shared_choice_changed';
    }
    return '';
  }

  function revalidateAppliedRecommendation(recOrResult, target, isWrapper, opts = {}) {
    const isOfferedCandidate = Boolean(
      isWrapper ||
        target?.provenance ||
        ('breakdown' in target && 'subPoolKey' in target && 'eligibleSwitchTarget' in target)
    );
    if (isOfferedCandidate) {
      const prov = target?.provenance || (isWrapper ? recOrResult?.provenance : null);
      const freshModelEntry =
        prov?.version === 1 && prov.sharedProvider && prov.sharedModel
          ? matchSharedModelInCatalog(prov.sharedProvider, prov.sharedModel)
          : null;
      if (prov?.version === 1 && (!freshModelEntry || !doesCatalogEntrySupportExactEffort(freshModelEntry, prov.sharedEffort))) {
        return 'catalog_effort_unsupported';
      }
      const reason = verifyLiveSharedGuideProvenance(prov);
      if (reason) return reason;
      const isFixed = prov.sharedEffort === 'fixed';
      const expectedEffort = isFixed || freshModelEntry?.isOrchestrator ? '' : prov.sharedEffort;
      if (
        !freshModelEntry ||
        S.liveProviderOf(target.provider) !== prov.sharedProvider ||
        target.modelId !== prov.targetModelId ||
        target.modelId !== freshModelEntry.id ||
        String(target.effort || '') !== prov.targetEffort ||
        String(target.effort || '') !== expectedEffort
      ) {
        return 'target_mismatch';
      }
      if (target.accountId) {
        const acctScope = prov.requestedHostId ? { deviceId: prov.requestedHostId } : {};
        const liveAcct = getSignedInProviderAccounts(prov.sharedProvider, acctScope).find((a) => a.id === target.accountId) || null;
        if (!liveAcct || liveAcct.eligible === false) return 'account_unavailable';
      }
      return '';
    }

    if (target?.poolOfferContext) {
      const pctx = target.poolOfferContext;
      const ctxNow = captureRecommendationContextSig();
      if (ctxNow.hostOffline) return 'host_offline';
      if (!pctx.context || typeof pctx.context !== 'object') return 'missing_context';
      if (ctxNow.deviceContextSig !== pctx.context.deviceContextSig) return 'host_changed';
      if (ctxNow.domDraft !== pctx.context.domDraft || ctxNow.attachmentsSig !== pctx.context.attachmentsSig) {
        return 'draft_changed';
      }
      if (ctxNow.workloadChoiceSig !== pctx.context.workloadChoiceSig) return 'scope_changed';
      if (ctxNow.selectionSig !== pctx.context.selectionSig) return 'selection_changed';
      if (pctx.hadSharedProvenance) {
        const sharedReason = verifyLiveSharedGuideProvenance(pctx.sharedProvenance);
        if (sharedReason) return sharedReason;
      }
      const poolProv = S.liveProviderOf(target.provider);
      const poolCat = poolProv !== REFUSED_PROVIDER
        ? getEffectiveModelCatalog(poolProv).filter((m) => m && m.liveCatalogEntry?.inClientPicker !== false)
        : [];
      const poolEntry = latestModelVersionsOnly(poolCat).find((m) => m.id === target.modelId) || null;
      if (!poolEntry || !doesCatalogEntrySupportExactEffort(poolEntry, target.effort || 'fixed')) {
        return 'catalog_effort_unsupported';
      }
      return '';
    }

    if (opts?.requireAccountSwitch && opts?.carryDraft) {
      return 'missing_provenance';
    }
    return '';
  }

  function applyModelRecommendation(recOrResult, opts = {}) {
    if (typeof S.isPinLocked === 'function' && S.isPinLocked()) return null;
    if (!recOrResult || typeof recOrResult !== 'object') return null;
    const isWrapper = Boolean(
      'recommended' in recOrResult ||
        'crossAccountRecommendation' in recOrResult ||
        Array.isArray(recOrResult.candidates)
    );
    const target = isWrapper
      ? opts.preferNewSession && recOrResult.crossAccountRecommendation
        ? recOrResult.crossAccountRecommendation
        : recOrResult.suggestNewSession && recOrResult.crossAccountRecommendation
          ? recOrResult.crossAccountRecommendation
          : recOrResult.recommended
      : recOrResult;
    if (!target || !target.modelId) return null;

    const staleReason = revalidateAppliedRecommendation(recOrResult, target, isWrapper, opts);
    if (staleReason) {
      return buildStaleRecommendationResult(target, staleReason);
    }

    const cleanProv = S.liveProviderOf(target.provider);
    if (cleanProv === REFUSED_PROVIDER) return null;
    const liveCatalog = getEffectiveModelCatalog(cleanProv);
    const currentModelEntry =
      liveCatalog.find((m) => m && m.id === target.modelId && m.liveCatalogEntry?.inClientPicker !== false) ||
      (!isWrapper && !target.provenance && !target.poolOfferContext && !liveCatalog.some((m) => m && m.id === target.modelId)
        ? resolveScopedModelEntry(cleanProv, target.modelId, liveCatalog)
        : null);
    const hasExplicitTargetEffort = Object.hasOwn(target, 'effort') && target.effort !== undefined && target.effort !== null;
    const requestedEffort = hasExplicitTargetEffort
      ? String(target.effort).trim().toLowerCase() || 'fixed'
      : currentModelEntry?.supportsEffort === false || currentModelEntry?.isOrchestrator
        ? 'fixed'
        : 'high';
    if (!currentModelEntry || !doesCatalogEntrySupportExactEffort(currentModelEntry, requestedEffort)) {
      return buildStaleRecommendationResult(target, 'catalog_effort_unsupported');
    }
    const curIsNew = typeof S.isNewSessionMode === 'function' ? S.isNewSessionMode() : false;
    const activeRow = !curIsNew
      ? (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null
      : null;
    const needNewSession = Boolean(
      opts.forceNewSession ||
        (!curIsNew && activeRow && activeRow.provider !== cleanProv) ||
        target.switchMode === 'new_session_immediate' ||
        target.switchMode === 'new_session_stage'
    );

    const liveBusy = inspectHostBusySessions();
    const providerBusyNow =
      /*parity:account_switch_busy_guard*/ cleanProv === 'claude' ? liveBusy.claudeSwitchBlocked : liveBusy.antigravitySwitchDeferred;
    const matchedAcct = target.accountId
      ? getSignedInProviderAccounts(cleanProv).find((a) => a.id === target.accountId) || null
      : null;
    const liveFailover = matchedAcct ? inspectAccountFailoverLimits(matchedAcct) : null;
    const isAtFailover = Boolean(
      target.atFailoverLimit ||
        (target.isStandbyAccount && liveFailover && liveFailover.overFailoverThreshold)
    );
    const isUnprobed = Boolean(
      target.unprobedStandby || (target.isStandbyAccount && liveFailover && !liveFailover.known)
    );
    const targetBlockedByFailover = isAtFailover || isUnprobed;
    // A new Claude chat on a standby whose folder is ready is staged for the send, never switched to.
    const ownFolder = canStartOnChosenAccount(cleanProv, matchedAcct, curIsNew || needNewSession);
    const explicitBlockedReason =
      target.isStandbyAccount && opts.requireAccountSwitch
        ? isAtFailover
          ? 'limit'
          : isUnprobed
            ? 'unprobed'
            : providerBusyNow && !ownFolder
              ? 'busy'
              : ''
        : '';
    if (explicitBlockedReason) {
      return {
        applied: false,
        target,
        config: null,
        switchedAccountImmediately: false,
        accountSwitchBlockedReason: explicitBlockedReason,
        stagedAccountId: '',
        openedNewSession: false
      };
    }

    if (needNewSession && !curIsNew) {
      if (opts.carryDraft && typeof S.enterNewSessionCarryingDraft === 'function') {
        S.enterNewSessionCarryingDraft(cleanProv, { preserveOpusRoute: true });
      } else {
        S.enterNewSessionMode?.(cleanProv, { preserveOpusRoute: true });
      }
    } else if (curIsNew && S.prefs) {
      const nextMode = /*parity:open_session_and_draft*/ /*codex:none*/ cleanProv === 'claude' ? 'new-claude' : 'new-antigravity';
      if (S.prefs.composerMode !== nextMode) {
        S.prefs.composerMode = nextMode;
        S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
        S.updateComposerModePills?.();
      }
    }

    const isForNewSession = Boolean(curIsNew || needNewSession);
    const willStageAcct = Boolean(
      isForNewSession &&
        !targetBlockedByFailover &&
        target.accountId &&
        ownFolder &&
        (target.isStandbyAccount || Boolean(opts.pinAccount))
    );
    const cfg = setSessionModelConfig({
      provider: cleanProv,
      modelId: target.modelId,
      effort: target.effort,
      persistProviderDefault: false,
      accountId: willStageAcct ? target.accountId : ''
    });
    markDraftOwnFolder(ownFolder && willStageAcct, target.accountId);

    const startsInOwnFolder = Boolean(ownFolder && willStageAcct);
    const deferredReason =
      target.isStandbyAccount && !startsInOwnFolder
        ? isAtFailover
          ? 'limit'
          : isUnprobed
            ? 'unprobed'
            : providerBusyNow
              ? 'busy'
              : 'deferred'
        : '';
    return {
      applied: true,
      target,
      config: cfg,
      switchedAccountImmediately: false,
      accountSwitchBlockedReason: deferredReason,
      stagedAccountId: willStageAcct ? target.accountId : '',
      ...(startsInOwnFolder ? { startsInOwnFolder: true } : {}),
      openedNewSession: Boolean(needNewSession && !curIsNew)
    };
  }

  function formatModelApplyToast(applied, recOrCand = null, opts = {}) {
    if (!applied) return '';
    if (!applied.applied) {
      const r = applied.accountSwitchBlockedReason;
      if (r === 'stale') return 'Recommendation expired or context changed; refreshed current status';
      if (r === 'limit') return 'Cannot switch: standby account is at failover limit';
      if (r === 'unprobed') return 'Cannot switch: standby quota unprobed (tap Probe now first)';
      if (r === 'busy') return 'Cannot switch standby account while another chat is running';
      return '';
    }
    const fmt =
      recOrCand && Array.isArray(recOrCand.candidates)
        ? formatModelRecommendationText(recOrCand, {
            forceInPlace: Boolean(opts.forceInPlace),
            preferNewSession: Boolean(opts.preferNewSession)
          })
        : null;
    const modelLabel = applied.config?.displayLabel || applied.target?.modelLabel || 'model';
    if (applied.accountSwitchBlockedReason) {
      const note =
        applied.accountSwitchBlockedReason === 'busy'
          ? 'standby account waits while a chat is running'
          : applied.accountSwitchBlockedReason === 'unprobed'
            ? 'standby quota unprobed'
            : 'standby account unavailable';
      return `${applied.openedNewSession ? 'Opened new chat' : 'Model set'} (${modelLabel}) on active account; ${note}`;
    }
    const summary =
      fmt?.targetSummary ||
      opts.targetLabel ||
      modelLabel;
    if (applied.startsInOwnFolder) {
      return `${applied.openedNewSession ? 'Opened new chat' : 'This chat starts'} on ${summary}; the active account stays as it is`;
    }
    return applied.openedNewSession
      ? `Opened new chat on ${summary}`
      : `Switched to ${summary}`;
  }

  function resolveBestOpusPoolRoute(workloadId = 'cross-check') {
    const spec = OPUS_WORKLOAD_ROUTES.find((w) => w.id === workloadId) || OPUS_WORKLOAD_ROUTES[0];
    const nowMs = Date.now();
    const hostBusy = inspectHostBusySessions();
    const agyCat = latestModelVersionsOnly(getEffectiveModelCatalog('antigravity')).filter((m) => !isAutoExcludedDefaultModel(m));
    const clCat = latestModelVersionsOnly(getEffectiveModelCatalog('claude')).filter((m) => !isAutoExcludedDefaultModel(m));
    const agyOpusEntry = agyCat.find((m) => m.id.includes('opus')) || null;
    const clOpusEntry =
      clCat.find((m) => m.id === 'claude-opus-5-6') ||
      clCat.find((m) => m.id === 'claude-opus-5-5') ||
      clCat.find((m) => m.id.includes('opus')) ||
      clCat[0] ||
      null;

    const pickBestProviderCandidate = (provKey, modelEntry) => {
      const accts = getSignedInProviderAccounts(provKey);
      if (!accts.length || !modelEntry) return null;
      let best = null;
      for (const acct of accts) {
        const isStandby = !acct.active;
        // The route always opens a new chat: a Claude standby whose folder is ready takes it without a switch.
        const ownFolder = canStartOnChosenAccount(provKey, acct, true);
        // Phase 1 has no send-time consumer for staged accounts yet, so never route Opus
        // onto a standby account that cannot be switched immediately.
        if (
          isStandby &&
          !ownFolder &&
          ((/*parity:account_switch_busy_guard*/ provKey === 'claude' && hostBusy.claudeSwitchBlocked) ||
            (/*parity:account_switch_busy_guard*/ provKey === 'antigravity' && hostBusy.antigravitySwitchDeferred))
        ) {
          continue;
        }
        const failover = inspectAccountFailoverLimits(acct, nowMs);
        if (isStandby && !failover.eligibleSwitchTarget) {
          continue;
        }
        const pools = extractAccountPoolSnapshot(acct, nowMs);
        const pool = /*parity:model_recommendation*/ provKey === 'antigravity' ? pools.thirdParty : pools.claudeOpus;
        const rem = pool?.remainingPct ?? null;
        // Keep unprobed standby below MIN_OPUS_HEADROOM so known active accounts win over unknown standby,
        // and demote an active account at failover limit so healthy pools win.
        const effRem =
          !isStandby && failover.overFailoverThreshold
            ? 0
            : rem !== null
              ? rem
              : isStandby
                ? 5
                : /*parity:model_recommendation*/ provKey === 'antigravity'
                  ? 50
                  : 40;
        const expiryBonus = pool?.expiringSoonHours !== null ? (pool.expiringSoonHours <= 3 ? 14 : 7) : 0;
        const planBonus = acct.planMultiplier >= 20 ? 5 : acct.planMultiplier >= 10 ? 3 : 0;
        const activeBonus = acct.active ? 2 : 0;
        const rank = effRem + expiryBonus + planBonus + activeBonus;
        if (!best || rank > best.rank) {
          best = { acct, pool, rem, effRem, rank, isStandby, ownFolder };
        }
      }
      return best;
    };

    const bestAgy = pickBestProviderCandidate('antigravity', agyOpusEntry);
    const bestCl = pickBestProviderCandidate('claude', clOpusEntry);
    const agy3pRem = bestAgy ? bestAgy.rem : null;
    const claudeWkRem = bestCl ? bestCl.rem : null;

    if (!bestAgy && !bestCl) {
      return {
        workloadId: spec.id,
        label: spec.label,
        tip: spec.tip,
        hint: spec.hint,
        unavailable: true,
        provider: 'claude',
        modelId: 'claude-opus-5-6',
        effort: 'xhigh',
        poolBadge: 'Sign in',
        poolLabel: 'No signed-in Opus pool',
        remainingPct: null,
        agy3pRem,
        claudeWkRem,
        accountId: '',
        accountLabel: '',
        isStandbyAccount: false,
        switchMode: 'none',
        switchBlockedByBusy: false
      };
    }

    const MIN_OPUS_HEADROOM = 8;
    const effAgyRem = bestAgy
      ? bestAgy.effRem - (bestAgy.isStandby && !bestAgy.ownFolder && hostBusy.antigravitySwitchDeferred ? 8 : 0)
      : -1;
    const effClRem = bestCl
      ? bestCl.effRem - (bestCl.isStandby && !bestCl.ownFolder && hostBusy.claudeSwitchBlocked ? 25 : 0)
      : -1;

    let provider = 'antigravity';
    if (!bestAgy && bestCl) {
      provider = 'claude';
    } else if (bestAgy && !bestCl) {
      provider = 'antigravity';
    } else if (effAgyRem <= 0 && effClRem > 0) {
      provider = 'claude';
    } else if (effClRem <= 0 && effAgyRem > 0) {
      provider = 'antigravity';
    } else if (effAgyRem < MIN_OPUS_HEADROOM && effClRem >= MIN_OPUS_HEADROOM) {
      provider = 'claude';
    } else if (effClRem < MIN_OPUS_HEADROOM && effAgyRem >= MIN_OPUS_HEADROOM) {
      provider = 'antigravity';
    } else if (effAgyRem < MIN_OPUS_HEADROOM && effClRem < MIN_OPUS_HEADROOM) {
      provider = /*parity:model_recommendation*/ effClRem > effAgyRem ? 'claude' : 'antigravity';
    } else if (spec.id === 'propagate') {
      provider = /*parity:model_recommendation*/ effClRem >= 15 && effAgyRem - effClRem < 35 ? 'claude' : 'antigravity';
    } else if (spec.id === 'prose') {
      provider = /*parity:model_recommendation*/ effAgyRem >= effClRem ? 'antigravity' : 'claude';
    } else {
      provider = /*parity:model_recommendation*/ effAgyRem >= 15 || effAgyRem >= effClRem - 15 ? 'antigravity' : 'claude';
    }

    const winner = /*parity:model_recommendation*/ provider === 'claude' ? bestCl : bestAgy;
    const modelId =
      /*parity:model_recommendation*/ provider === 'claude'
        ? clOpusEntry?.id || 'claude-opus-5-6'
        : agyOpusEntry?.id || 'claude-opus-5-5';
    const effort = /*parity:model_recommendation*/ provider === 'claude' ? 'xhigh' : 'high';
    const remainingPct = winner ? winner.rem : null;
    const isStandbyAccount = Boolean(winner?.isStandby);
    const accountId = winner?.acct?.id || '';
    const accountLabel = winner?.acct?.displayName || '';
    const ownFolderRoute = Boolean(isStandbyAccount && winner?.ownFolder);
    const switchBlockedByBusy = Boolean(
      isStandbyAccount &&
        !ownFolderRoute &&
        ((/*parity:account_switch_busy_guard*/ provider === 'claude' && hostBusy.claudeSwitchBlocked) ||
          (/*parity:account_switch_busy_guard*/ provider === 'antigravity' && hostBusy.antigravitySwitchDeferred))
    );
    // 'own_folder': the new chat starts on the standby account's own folder; nothing is switched.
    const switchMode = !isStandbyAccount
      ? 'none'
      : ownFolderRoute
        ? 'own_folder'
        : switchBlockedByBusy
          ? 'stage_on_send'
          : 'immediate';

    const poolShort = /*parity:model_recommendation*/ provider === 'claude' ? 'Wk' : '3P';
    const baseBadge = remainingPct !== null ? `${poolShort} ${remainingPct}%` : /*parity:model_recommendation*/ provider === 'claude' ? 'XHigh' : '3P';
    const maxAcctLen = Math.max(4, 18 - baseBadge.length - 3);
    const acctShort = accountLabel.length > maxAcctLen ? accountLabel.slice(0, maxAcctLen) : accountLabel;
    const poolBadge =
      isStandbyAccount && acctShort
        ? `${acctShort} · ${baseBadge}`
        : baseBadge;
    const basePoolLabel =
      /*parity:model_recommendation*/ provider === 'claude'
        ? `Claude Weekly (${remainingPct !== null ? `${remainingPct}% free` : 'XHigh'})`
        : `Antigravity 3P (${remainingPct !== null ? `${remainingPct}% free` : 'Opus 5.5 High'})`;
    const poolLabel =
      isStandbyAccount && accountLabel
        ? `${accountLabel} · ${basePoolLabel}`
        : basePoolLabel;

    return {
      workloadId: spec.id,
      label: spec.label,
      tip: spec.tip,
      hint: spec.hint,
      unavailable: false,
      provider,
      modelId,
      effort,
      poolBadge,
      poolLabel,
      remainingPct,
      agy3pRem,
      claudeWkRem,
      accountId,
      accountLabel,
      isStandbyAccount,
      switchMode,
      switchBlockedByBusy,
      targetDeviceId: hostBusy.deviceId
    };
  }

  function applyOpusWorkloadRoute(workloadId = 'cross-check') {
    if (typeof S.isPinLocked === 'function' && S.isPinLocked()) return null;
    const route = resolveBestOpusPoolRoute(workloadId);
    if (route.unavailable) {
      S.showToast?.('Connect host or sign in to Claude Code to route Opus workloads');
      return null;
    }
    S.activeOpusRouteWorkload = route.workloadId;
    if (typeof S.isNewSessionMode === 'function' && !S.isNewSessionMode()) {
      if (typeof S.enterNewSessionCarryingDraft === 'function') {
        S.enterNewSessionCarryingDraft(route.provider, { preserveOpusRoute: true });
      } else {
        S.enterNewSessionMode?.(route.provider, { preserveOpusRoute: true });
      }
    } else if (S.prefs) {
      S.prefs.composerMode = /*parity:open_session_and_draft*/ /*codex:none*/ route.provider === 'claude' ? 'new-claude' : 'new-antigravity';
      S.saveJson?.(S.STORAGE_KEYS.PREFS, S.prefs);
      S.updateComposerModePills?.();
    }
    const routeAcct = route.accountId
      ? getSignedInProviderAccounts(route.provider).find((a) => a.id === route.accountId) || null
      : null;
    const routeOwnFolder = Boolean(route.isStandbyAccount && canStartOnChosenAccount(route.provider, routeAcct, true));
    const cfg = setSessionModelConfig({
      provider: route.provider,
      modelId: route.modelId,
      effort: route.effort,
      persistProviderDefault: false,
      accountId: routeOwnFolder ? route.accountId : ''
    });
    markDraftOwnFolder(routeOwnFolder, route.accountId);
    const inp = S.$?.('composer-input');
    if (inp) {
      if (route.hint) inp.placeholder = route.hint;
      if (!window.matchMedia?.('(pointer: coarse)')?.matches) {
        inp.focus({ preventScroll: true });
      }
    }
    S.showToast?.(`${route.label}: ${cfg.compactLabel} (${route.poolLabel})`);
    return route;
  }

  // ---- The phone's new draft: what it would start on (mobile typing, Wave 2) ----------------------------------------
  // S.resolvePhoneDraftChoice({ deviceId, provider, promptText, attachments, manual }) answers, at once and without
  // changing anything (no draft, pref, storage, render or command):
  //   { provider, modelCfg, reason, reasonCode, auto, pinned, accountId, provisionalAccountId }
  //     modelCfg is getEffectiveSessionModelConfig's own answer (cliModel, displayLabel, effort, modelEntry ...).
  //     accountId is set only for an account the owner pinned; an automatic choice never names one.
  //     provisionalAccountId is the account the choice was checked against, for the details sheet only.
  //   { problem, stale, code, fallback? }
  //     stale: the PC's data behind the answer is known to be out of date (or the PC is offline): refresh once and
  //     ask again. `fallback` is then the choice that stands if the data cannot be confirmed (the PC checks again at
  //     send). code: provider | attachment | signin | model | pin | limit | stale | offline.
  // deviceId: the PC the draft is for ('' = the composer's own). provider: the draft's provider, held to when given
  // ('' = any). manual: the owner's own choice in the draft override's shape ({ provider, modelId | customModel,
  // effort, accountId }); `true` reads the open draft's override; none = Auto. An auto-prestaged account is no pin.
  //
  // Auto adds no ranking of its own. The provider's default (the saved pick, else the PC's default) stands unless
  // recommendAccountAndModel reports one of its clear mismatches, and a pick the owner made explicitly gives way
  // only when no account on the PC has usage left for it. Models come from the PC's list (getEffectiveModelCatalog);
  // the recommender's exclusions (Neon, Fable, a model leaving soon) hold unless such a model is the owner's own pick.
  //
  // What the PC (Hub) still decides at send, so nothing here settles it:
  //   - the account of an unpinned start: the message names none and the PC routes across its eligible accounts on
  //     fresh quota and live reservations;
  //   - sign-in, eligibility and usage of a pinned account: the PC starts it in the account's own folder or refuses
  //     the start, never another account in its place;
  //   - the engine's acceptance of the model and effort named (cliModel; an empty Codex cliModel is Codex's own
  //     default), and the ask level / permission mode, which this choice never reads or changes;
  //   - whether each attachment reaches the session (only count, size, kind and the transport limit are known here).
  const PHONE_DRAFT_HINT_REASONS = Object.freeze({
    low_quota_failover: 'More usage left than the default',
    context_headroom: 'More room for a long session',
    underpowered_for_task: 'Better suited to this task',
    overpowered_quick_lookup: 'Enough for a short question',
    stronger_match: 'Better suited to this task',
    avoid_fable: 'Fable is used only when picked',
    avoid_leaving_soon: 'The default is leaving soon'
  });

  // '' or why these attachments cannot go to this PC as they are (the limits the composer and the send path hold).
  function phoneDraftAttachmentProblem(attachments, deviceId) {
    const list = Array.isArray(attachments) ? attachments : [];
    if (!list.length) return '';
    if (list.length > 8) return 'A message takes at most 8 attachments. Remove some to send.';
    const maxBytes = Number(S.MAX_LIVE_WS_ATTACHMENT_BYTES) > 0 ? Number(S.MAX_LIVE_WS_ATTACHMENT_BYTES) : 8 * 1024 * 1024;
    const files = [];
    for (const a of list) {
      if (!a || typeof a !== 'object') return 'An attachment cannot be read. Remove it and attach it again.';
      const name = String(a.name || 'An attachment');
      if (a.kind === 'repo') continue;
      if (a.kind !== 'image' && a.kind !== 'file') return `${name} is not a kind of attachment a session takes.`;
      if (Number(a.size || 0) > maxBytes) return `${name} is over the 8 MB limit.`;
      if (!a.dataUrl && !a.textContent && !a.stagedFile) return `${name} has nothing to send. Attach it again.`;
      files.push({ name: a.name, mime: a.mime, size: a.size, dataUrl: a.dataUrl || '', textContent: a.textContent || '' });
    }
    // Without a live channel to the PC the message goes through the cloud store, which holds far less (the send path's
    // own rule, with its own exception for the headless suite).
    const forcedCloud = typeof window !== 'undefined' && window.__THEO_TEST_FORCE_TRANSPORT_MODE === 'cloud';
    if (
      files.length &&
      typeof S.hasLiveAttachmentTransport === 'function' &&
      typeof S.calcAttachmentsPayloadChars === 'function' &&
      Number(S.MAX_CLOUD_FALLBACK_CHARS) > 0 &&
      (!S.isHeadlessBrowser || forcedCloud) &&
      !S.hasLiveAttachmentTransport(deviceId)
    ) {
      const slim = typeof S.compactAttachmentsForCloudFallback === 'function' ? S.compactAttachmentsForCloudFallback(files) : files;
      if (S.calcAttachmentsPayloadChars(slim) > Number(S.MAX_CLOUD_FALLBACK_CHARS)) {
        return 'These attachments are too large to send while this PC is not connected live. Connect to it or remove the large files.';
      }
    }
    return '';
  }

  function isCatalogModelAllowedForWorkload(prov, modelCfg, workload, hostId = '') {
    if (!workload || workload === 'none') return true;
    const rep = freshRanking(workload, hostId);
    if (!rep || !rep.live || rep.limited || rep.data?.decisionVersion !== 2) return false;
    const table = rep.data?.restrictions?.[workload];
    if (!table || typeof table !== 'object' || Array.isArray(table)) return false;
    const guideProv = canonicalGuideProvider(prov);
    const entry = modelCfg?.modelEntry || { id: modelCfg?.modelId || '', cliModel: modelCfg?.cliModel || '' };
    for (const [sharedId, state] of Object.entries(table)) {
      if (state !== 'allowed') continue;
      const sharedProv = canonicalGuideProvider(rep.data?.models?.[sharedId]?.provider);
      if (sharedProv && guideProv && sharedProv !== guideProv) continue;
      const matched = matchSharedModelInCatalog(prov, sharedId);
      if (matched && (matched.id === entry.id || (entry.cliModel && matched.cliModel === entry.cliModel))) {
        return true;
      }
    }
    return false;
  }

  function resolvePhoneDraftChoice(input = {}) {
    const args = input && typeof input === 'object' ? input : {};
    const nowMs = Date.now();
    const promptText = String(args.promptText || '');
    const attachments = Array.isArray(args.attachments) ? args.attachments : [];
    const fail = (problem, stale, code, extra = null) => ({ problem: String(problem), stale: Boolean(stale), code, ...(extra || {}) });
    const nameOf = (prov) => providerLabel(prov) || 'that provider';

    // The provider asked for, and the owner's own choice.
    const hintRaw = String(args.provider || '').trim();
    const hint = hintRaw ? sessionProviderOf(hintRaw) : '';
    if (hint === REFUSED_PROVIDER) return fail('THEO cannot start a session for that provider.', false, 'provider');
    const manualSrc = args.manual === true ? S.newDraftModelOverride : args.manual;
    const manual = manualSrc && typeof manualSrc === 'object' ? manualSrc : null;
    const manualProvRaw = String(manual?.provider || '').trim();
    const manualProv = manualProvRaw ? sessionProviderOf(manualProvRaw) : '';
    if (manualProv === REFUSED_PROVIDER) return fail('THEO cannot start a session for the provider this draft was set to.', false, 'provider');
    if (hint && manualProv && manualProv !== hint) {
      return fail(`This draft's own choice is for ${nameOf(manualProv)}, not ${nameOf(hint)}. Pick again or reset to Auto.`, false, 'provider');
    }
    const pinId = manual && !manual.autoPrestaged ? String(manual.accountId || '').trim() : '';
    const manualModel = manual && !manual.autoPrestageOnly ? String(manual.modelId || manual.customModel || '').trim() : '';
    const manualEffort = manual && !manual.autoPrestageOnly ? String(manual.effort || '').trim().toLowerCase() : '';
    const isManual = Boolean(pinId || manualModel || manualEffort || (args.preserveModel && hint));

    // The PC, and how fresh what it last said is.
    const dev = pickSpecificDeviceId(args.deviceId);
    const ctx = getContextualProviders({ surface: 'composer', deviceId: dev, nowMs });
    const hostId = dev || pickSpecificDeviceId(ctx.deviceId);
    const offline = Boolean(hostId && isDeviceKnownOffline(hostId));
    const hostStale = Boolean(ctx.snapshotStale || offline);

    const attachmentProblem = phoneDraftAttachmentProblem(attachments, hostId);
    if (attachmentProblem) return fail(attachmentProblem, false, 'attachment');

    const scope = { deviceId: hostId, nowMs };
    const acctCache = new Map();
    const hasOwnList = (prov) => /*parity:model_picker_catalog*/ S.providerOfFeature(prov, 'model_picker_catalog') === 'codex';
    const accountsOf = (prov) => {
      if (!acctCache.has(prov)) {
        acctCache.set(prov, /*parity:provider_account_vault*/ prov === 'codex' ? getSignedInCodexPreviewAccounts(scope) : getSignedInProviderAccounts(prov, scope));
      }
      return acctCache.get(prov);
    };
    // A live provider runs wherever it is signed in; another (Codex) only on a connected PC that lists it.
    const hostRuns = (prov) => LIVE_PROVIDERS.includes(prov) || stateStartDeviceFor(S.appState, prov, hostId).ok;
    const liveListCount = (prov) =>
      ({ antigravity: liveAntigravityCatalog.models.length, claude: liveClaudeCatalog.models.length, codex: liveCodexCatalog.models.length })[prov] || 0;
    const cfgFor = (prov, ov) => getEffectiveSessionModelConfig(null, prov, true, { draftOverride: ov ? { provider: prov, ...ov } : null });
    const intent = classifyPromptIntent(promptText, { activeRow: null, isNewDraft: true, attachments, usedTokens: 0 });

    // How the PC's accounts of one provider stand for one model: ok (usage fresh, or a PC that reports none), stale
    // (usage known to be out of date), atLimit (fresh and used up). An account no unpinned start can land on is left out.
    const supportOf = (prov, cfg) => {
      const out = { ok: [], stale: [], atLimit: 0, total: 0 };
      for (const acct of accountsOf(prov)) {
        out.total += 1;
        if (acct.eligible === false) continue;
        if (LIVE_PROVIDERS.includes(prov) && !acct.active && !canStartOnChosenAccount(prov, acct, true)) continue;
        if (acct.usageStale) {
          out.stale.push(acct);
          continue;
        }
        if (hasOwnList(prov)) {
          if (acct.remainingPct === 0) {
            out.atLimit += 1;
            continue;
          }
        } else {
          const sel = cfg?.modelEntry ? evaluateSelectionAgainstPools(prov, acct, cfg.modelEntry, cfg.effort || '', intent, 0, nowMs) : null;
          if (sel && (sel.exhausted || sel.atFailoverLimit)) {
            out.atLimit += 1;
            continue;
          }
        }
        out.ok.push(acct);
      }
      return out;
    };
    const firstOf = (list) => list.find((a) => a.active) || list[0] || null;
    const choiceOf = (prov, cfg, reason, reasonCode, more = {}) => ({
      provider: prov,
      modelCfg: cfg,
      reason,
      reasonCode,
      auto: true,
      pinned: false,
      accountId: '',
      provisionalAccountId: '',
      ...more
    });
    // A choice whose accounts all report out-of-date usage is not confirmed: the caller refreshes once.
    const unconfirmed = (choice) =>
      fail(
        offline ? 'That PC is offline. Its accounts and usage cannot be confirmed.' : 'Usage on this PC is out of date. Refresh to confirm the choice.',
        true,
        offline ? 'offline' : 'stale',
        { fallback: choice }
      );
    const settle = (choice, sup) => {
      const acct = firstOf(sup.ok) || firstOf(sup.stale);
      const full = { ...choice, provisionalAccountId: choice.pinned ? choice.accountId : acct?.id || '' };
      return offline || (!sup.ok.length && sup.stale.length > 0) ? unconfirmed(full) : full;
    };
    const cannotStart = (prov) => {
      if (!hostRuns(prov)) return fail(`This PC does not run ${nameOf(prov)} sessions.`, hostStale, 'provider');
      if (!accountsOf(prov).length) return fail(`No ${nameOf(prov)} account is signed in on this PC.`, hostStale, 'signin');
      return null;
    };

    if (isManual) {
      const pinProv = pinId.includes(':') ? sessionProviderOf(providerOfAccountId(pinId)) : '';
      const prov =
        manualProv ||
        hint ||
        (pinProv && pinProv !== REFUSED_PROVIDER ? pinProv : '') ||
        S.newSessionProviderOfMode(S.prefs?.composerMode) ||
        'antigravity';
      if (pinProv && pinProv !== REFUSED_PROVIDER && pinProv !== prov) {
        return fail(`The pinned account is not a ${nameOf(prov)} account. Pick again or reset to Auto.`, false, 'pin', { accountId: pinId });
      }
      const blocked = cannotStart(prov);
      if (blocked) return blocked;

      let ov = null;
      if (manualModel) {
        const catalog = getEffectiveModelCatalog(prov);
        const entry = hasOwnList(prov) ? findCodexCatalogEntry(manualModel, catalog) : resolveScopedModelEntry(prov, manualModel, catalog);
        // A model the PC's list does not hold is not sent. Before a list has arrived, the names the app starts with stand.
        const listed = Boolean(entry) && (catalog.some((m) => m.id === entry.id) || (!hasOwnList(prov) && liveListCount(prov) === 0));
        if (!listed) {
          return fail(`${manualModel} is not offered for ${nameOf(prov)} on this PC. Pick another model or reset to Auto.`, hostStale || liveListCount(prov) === 0, 'model');
        }
        ov = { modelId: entry.id, ...(manualEffort ? { effort: manualEffort } : {}) };
      } else if (manualEffort) {
        ov = { modelId: cfgFor(prov, null).modelId, effort: manualEffort };
      }
      const cfg = cfgFor(prov, ov);
      if (ov?.modelId && cfg.modelId !== ov.modelId) {
        return fail(`${manualModel || 'That model'} is not offered for ${nameOf(prov)} on this PC. Pick another model or reset to Auto.`, hostStale, 'model');
      }
      const effortNote = manualEffort && cfg.effort !== manualEffort ? ` (${formatEffortWord(manualEffort) || manualEffort} is not offered for it)` : '';

      if (pinId) {
        const pre = pinAccountForNewSession(prov, pinId, { deviceId: hostId, checkOnly: true });
        if (!pre?.ok) return fail(pre?.error || 'The pinned account cannot start a session.', hostStale, 'pin', { accountId: pinId });
        const acct = accountsOf(prov).find((a) => a.id === pinId) || null;
        const choice = choiceOf(prov, cfg, `Pinned to ${pre.displayName || 'the chosen account'}${effortNote}`, 'pinned', {
          auto: false,
          pinned: true,
          accountId: pinId,
          provisionalAccountId: pinId
        });
        return offline || !acct || acct.usageStale ? unconfirmed(choice) : choice;
      }
      const sup = supportOf(prov, cfg);
      if (!sup.ok.length && !sup.stale.length && !sup.atLimit) {
        return fail(`No ${nameOf(prov)} account on this PC can start a session.`, hostStale, 'signin');
      }
      // The owner's model stands at the limit too: the PC decides what a start does there.
      const limitNote = !sup.ok.length && !sup.stale.length ? `. Every ${nameOf(prov)} account on this PC is at its usage limit` : '';
      return settle(choiceOf(prov, cfg, `Your choice${effortNote}${limitNote}`, 'manual', { auto: false }), sup);
    }

    // Auto. The providers it may land on: the one asked for, else every one THEO starts sessions for.
    // A switch to a provider with its own access controls requires a deliberate selection.
    const explicitWorkload = activeExplicitWorkloadForDraft(promptText);
    if (isDraftAwaitingWorkloadScope(promptText)) {
      return fail(
        'Select a workload scope or model in Setup for training, pretraining or kernel work.',
        false,
        'model'
      );
    }
    const isRestrictedScope = Boolean(explicitWorkload && explicitWorkload !== 'none');
    const isBaseAllowed = (candBase) =>
      !isRestrictedScope || isCatalogModelAllowedForWorkload(candBase.prov, candBase.cfg, explicitWorkload, hostId);

    const considered = (hint ? [hint] : LIVE_PROVIDERS).filter((p) => hostRuns(p) && accountsOf(p).length > 0);
    if (!considered.length) {
      if (hint) return cannotStart(hint);
      if (hostRuns('codex') && accountsOf('codex').length)
        return fail('Choose ChatGPT and review its access level to use it on this computer.', false, 'provider');
      return fail('No account is signed in on this PC.', hostStale, 'signin');
    }
    const defaultOf = (prov) => {
      const cfg = cfgFor(prov, null);
      const sup = supportOf(prov, cfg);
      return { prov, cfg, sup, state: sup.ok.length ? 'ok' : sup.stale.length ? 'stale' : 'out' };
    };
    const isOwnPick = (prov) => {
      const saved = S.prefs?.selectedModelByProvider?.[prov];
      if (!saved) return false;
      if (hasOwnList(prov)) return Boolean(findCodexCatalogEntry(saved));
      return S.prefs?.modelSelectionExplicit?.[prov] === true && getEffectiveModelCatalog(prov).some((m) => m.id === saved);
    };
    const defaultChoice = (base) =>
      choiceOf(
        base.prov,
        base.cfg,
        isOwnPick(base.prov) ? `Your default for ${nameOf(base.prov)}` : `${nameOf(base.prov)}'s default on this PC`,
        isOwnPick(base.prov) ? 'explicit_default' : 'default'
      );

    const savedProv = S.newSessionProviderOfMode(S.prefs?.composerMode) || '';
    const baseProv = hint || (considered.includes(savedProv) ? savedProv : '');
    const base = baseProv && considered.includes(baseProv) ? defaultOf(baseProv) : null;
    if (base && base.state === 'stale' && isBaseAllowed(base)) return settle(defaultChoice(base), base.sup);

    // Shared live decision for this PC when present; otherwise use only the PC's own catalog default (no parallel local scorer).
    const liveConsidered = considered.filter((p) => LIVE_PROVIDERS.includes(p));
    const recProv = base && LIVE_PROVIDERS.includes(base.prov) ? base.prov : liveConsidered[0] || '';
    const rec = recProv
      ? recommendAccountAndModel({
          promptText,
          attachments,
          isNewDraft: true,
          activeRow: null,
          usedTokens: 0,
          currentProvider: recProv,
          currentConfig: { ...(base && base.prov === recProv ? base.cfg : cfgFor(recProv, null)), accountId: '' },
          deviceId: hostId,
          targetDeviceId: hostId,
          ...(explicitWorkload ? { workload: explicitWorkload } : {}),
          nowMs
        })
      : null;
    const stateOfCandidate = (c) => {
      if (!considered.includes(c.provider) || c.contextTooSmall) return 'out';
      const acct = accountsOf(c.provider).find((a) => a.id === c.accountId);
      if (!acct || acct.eligible === false) return 'out';
      if (c.isStandbyAccount && !c.startsInOwnFolder) return 'out';
      if (acct.usageStale) return 'stale';
      return c.exhausted || c.atFailoverLimit ? 'out' : 'ok';
    };
    const usable = (rec?.candidates || []).map((c) => ({ c, state: stateOfCandidate(c) })).filter((x) => x.state !== 'out');
    const winner = usable.find((x) => x.state === 'ok') || usable[0] || null;
    const winnerChoice = (reason, reasonCode) => {
      const cfg = cfgFor(winner.c.provider, { modelId: winner.c.modelId, ...(winner.c.effort ? { effort: winner.c.effort } : {}) });
      return settle(choiceOf(winner.c.provider, cfg, reason, reasonCode), supportOf(winner.c.provider, cfg));
    };

    const baseAllowed = base ? isBaseAllowed(base) : false;
    if (base && base.state === 'ok' && baseAllowed) {
      if (!isOwnPick(base.prov) && !rec?.requiresWorkloadScope && winner && winner.state === 'ok') {
        if (
          winner.c.provider !== base.prov ||
          winner.c.modelId !== base.cfg.modelId ||
          (winner.c.effort || '') !== (base.cfg.effort || '')
        ) {
          return winnerChoice('Verified host guide for this task', 'stronger_match');
        }
      }
      return settle(defaultChoice(base), base.sup);
    }
    const baseOutReason = base
      ? !baseAllowed
        ? [`${base.cfg.displayLabel} is excluded for ${workloadLabelOf(explicitWorkload)}`, 'workload_restricted']
        : base.sup.atLimit > 0
          ? [`${base.cfg.displayLabel} is at its usage limit on this PC`, 'default_at_limit']
          : [`${base.cfg.displayLabel} cannot start on this PC`, 'default_unavailable']
      : null;
    if (winner && !rec?.requiresWorkloadScope) {
      return baseOutReason ? winnerChoice(baseOutReason[0], baseOutReason[1]) : winnerChoice('Verified host guide on this PC', 'recommended');
    }
    for (const prov of considered) {
      if (base && prov === base.prov) continue;
      const other = defaultOf(prov);
      if (other.state !== 'out' && isBaseAllowed(other)) {
        const choice = defaultChoice(other);
        return settle(baseOutReason ? { ...choice, reason: baseOutReason[0], reasonCode: baseOutReason[1] } : choice, other.sup);
      }
    }
    if (isRestrictedScope) {
      return fail(
        `No verified ${workloadLabelOf(explicitWorkload)} model is available on this PC. Refresh the Model Guide or pick an allowed model in Setup.`,
        hostStale,
        'model'
      );
    }
    const anyAtLimit = considered.some((p) => supportOf(p, cfgFor(p, null)).atLimit > 0);
    const who = hint ? `${nameOf(hint)} account` : 'signed-in account';
    return anyAtLimit
      ? fail(`Every ${who} on this PC is at its usage limit.`, hostStale, 'limit')
      : fail(`No ${who} on this PC can start a session.`, hostStale, 'signin');
  }
  S.resolvePhoneDraftChoice = resolvePhoneDraftChoice;

  Object.assign(S, {
    CHEVRON_DOWN_SVG,
    CHEVRON_RIGHT_SVG,
    OPUS_WORKLOAD_ROUTES,
    USAGE_FRESHNESS_MAX_AGE_MS,
    applyModelRecommendation,
    applyOpusWorkloadRoute,
    canStartOnChosenAccount,
    classifyPromptIntent,
    clearStandbyPrestageUndo,
    clearEvaluationAssignment,
    evaluateStandbyPrestageCandidate,
    extractAccountPoolSnapshot,
    formatModelApplyToast,
    formatModelRecommendationText,
    getContextualProviders,
    withQuotaFailures,
    getEffectiveModelCatalog,
    getEffectiveSessionModelConfig,
    getNewDraftStandbyPrestageState,
    getSignedInCodexPreviewAccounts,
    getSignedInProviderAccounts,
    handleModelRecGlobalClick,
    hasConfiguredAccountIdentity,
    inferDefaultContextLimit,
    ingestLiveAntigravityCatalog,
    ingestLiveClaudeCatalog,
    ingestLiveCodexCatalog,
    inspectAccountFailoverLimits,
    inspectAccountUsageCard,
    inspectHostBusySessions,
    isAccountEntrySignedIn,
    isAccountQuotaProbing,
    isAccountUsageStale,
    isOrchestratorModelRaw,
    latestModelVersionsOnly,
    markAccountSwitchOptimistic,
    modelPickKey,
    normalizeDisplayModel,
    formatQuotaResetLine,
    openPinnedDraft,
    pinAccountForNewSession,
    positionModelPickerPopover,
    preparePickerRanking,
    probeStandbyAccountQuota,
    readEvaluationAssignment,
    recommendAccountAndModel,
    removeAccountFromUi,
    renderModelPickerPopover,
    renderModelPickerRecommendation,
    resetModelPickerPreview,
    resolveBestOpusPoolRoute,
    resolveDisplayContextMetrics,
    resolveDraftPinnedAccountId,
    resolveQuotaBarReset,
    resolveScopedModelEntry,
    rowPcModel,
    rowRanModel,
    sanitizeStandbyPrestageUndoMap,
    savedSessionModelPick,
    scoreRegisteredAccountPools,
    setSessionModelConfig,
    shouldShowSessionNeonPill,
    switchAccountFromUi,
    syncNewDraftStandbyPrestage,
    undoNewDraftStandbyPrestage
  });
  let _newDraftModelOverride = S.newDraftModelOverride || null;
  function sanitizeAssignedDraftOverride(val) {
    if (!val || typeof val !== 'object') return null;
    if (val.autoPrestaged) {
      const copy = { ...val };
      delete copy.accountId;
      delete copy.ownFolder;
      delete copy.autoPrestaged;
      delete copy.autoPrestageOnly;
      delete copy.autoPrestagedFromId;
      delete copy.autoPrestagedTriggerWindow;
      delete copy.autoPrestagedTriggerPct;
      delete copy.autoPrestagedHeadroomPct;
      return copy.modelId || copy.customModel || copy.effort ? copy : null;
    }
    return val;
  }
  _newDraftModelOverride = sanitizeAssignedDraftOverride(_newDraftModelOverride);

  Object.defineProperties(S, {
    newDraftModelOverride: {
      get: () => _newDraftModelOverride,
      set: (v) => {
        _newDraftModelOverride = sanitizeAssignedDraftOverride(v);
      },
      enumerable: true,
      configurable: true
    },
    lastModelAnchorEl: { get: () => lastModelAnchorEl, set: (v) => { lastModelAnchorEl = v; }, enumerable: true, configurable: true },
    lastPickerRecResult: { get: () => lastPickerRecResult, set: (v) => { lastPickerRecResult = v; }, enumerable: true, configurable: true },
    liveAntigravityCatalog: { get: () => liveAntigravityCatalog, set: (v) => { liveAntigravityCatalog = v; }, enumerable: true, configurable: true },
    liveClaudeCatalog: { get: () => liveClaudeCatalog, set: (v) => { liveClaudeCatalog = v; }, enumerable: true, configurable: true },
    liveCodexCatalog: { get: () => liveCodexCatalog, set: (v) => { liveCodexCatalog = v; }, enumerable: true, configurable: true },
    modelPickerAdjustEffortOpen: { get: () => modelPickerAdjustEffortOpen, set: (v) => { modelPickerAdjustEffortOpen = v; }, enumerable: true, configurable: true }
  });


  window.addEventListener(
    'resize',
    () => {
      const modPop = S.$('model-picker-popover');
      if (modPop && !modPop.hidden) {
        positionModelPickerPopover();
      }
      const palPop = S.$('theme-palette-popover');
      if (palPop && !palPop.hidden) {
        S.positionPalettePopover();
      }
    },
    { passive: true }
  );
  });
})();
