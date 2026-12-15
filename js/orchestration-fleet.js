(function (factory) {
  'use strict';

  const hasCommonJs = typeof module === 'object' && module !== null && Boolean(module.exports);
  const defaultControls = hasCommonJs
    ? (globalThis.TheoOrchestrationControls || require('./orchestration-controls.js'))
    : globalThis.TheoOrchestrationControls;
  const defaultPanel = hasCommonJs
    ? (globalThis.TheoOrchestrationPanel || require('./orchestration-panel.js'))
    : globalThis.TheoOrchestrationPanel;
  const api = factory(defaultControls, defaultPanel);

  if (hasCommonJs) {
    module.exports = api;
  }
  globalThis.TheoAutoFleet = api;
})(function (defaultControls, defaultPanel) {
  'use strict';

  const POLL_INTERVAL_MS = 8000;
  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const ABS_LOCAL_PATH_RE = /^(?:[a-zA-Z]:[\\/][^\\/]|\/[^\\/])/;
  const TRAVERSAL_RE = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
  const mounts = new WeakMap();

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ENTITIES[ch]);
  }

  function nonempty(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function validId(value) {
    return nonempty(value) && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
  }

  function errorText(err, fallback) {
    if (err && typeof err.message === 'string' && err.message.trim()) {
      return err.message.trim();
    }
    return fallback;
  }

  function callRequest(requestFn, payload) {
    try {
      return Promise.resolve(requestFn(payload));
    } catch (err) {
      return Promise.reject(err);
    }
  }

  function setDetailsOpen(detailsEl, isOpen) {
    if (!detailsEl) return;
    detailsEl.open = Boolean(isOpen);
    if (isOpen) {
      if (typeof detailsEl.setAttribute === 'function') detailsEl.setAttribute('open', '');
    } else if (typeof detailsEl.removeAttribute === 'function') {
      detailsEl.removeAttribute('open');
    }
  }

  function isDetailsOpen(detailsEl) {
    if (!detailsEl) return false;
    if (typeof detailsEl.open === 'boolean') return detailsEl.open;
    if (typeof detailsEl.hasAttribute === 'function') return detailsEl.hasAttribute('open');
    return false;
  }

  function normalizeAccounts(rawAccounts) {
    if (!Array.isArray(rawAccounts)) return [];
    const seen = new Set();
    const list = [];
    for (const item of rawAccounts) {
      if (!item || typeof item !== 'object' || !validId(item.ref) || seen.has(item.ref)) continue;
      seen.add(item.ref);
      list.push({
        ref: item.ref,
        label: nonempty(item.label) ? item.label.trim() : item.ref,
        active: item.active === true,
        ...(nonempty(item.detail) && {detail:item.detail.trim()}),
      });
    }
    return list;
  }

  function isValidWorkspacePath(entry) {
    if (typeof entry !== 'string') return false;
    if (!entry || entry.trim() !== entry || /[\u0000-\u001f\u007f]/.test(entry)) return false;
    if (entry.startsWith('\\\\') || entry.startsWith('//')) return false;
    if (!ABS_LOCAL_PATH_RE.test(entry)) return false;
    if (TRAVERSAL_RE.test(entry)) return false;
    return true;
  }

  function normalizeWorkspaces(rawWorkspaces) {
    if (!Array.isArray(rawWorkspaces)) return [];
    const seen = new Set();
    const list = [];
    for (const entry of rawWorkspaces) {
      if (!isValidWorkspacePath(entry) || seen.has(entry)) continue;
      seen.add(entry);
      list.push(entry);
    }
    return list;
  }

  function workspaceBasename(wsPath) {
    const trimmed = String(wsPath || '').replace(/[\\/]+$/, '');
    const parts = trimmed.split(/[\\/]/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : String(wsPath || '');
  }

  // Match whole project names. A longer name like isabi-site takes precedence
  // over isabi at the same position, but two separate mentions remain ambiguous.
  function chooseWorkspace(prompt, paths, current, projects = []) {
    const words = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const tokens = words(prompt);
    const aliases = paths.map(path => ({path, name:workspaceBasename(path)}));
    for (const project of projects) {
      if (!project?.path) continue;
      for (const name of [project.id,project.name]) {
        if (nonempty(name)) aliases.push({path:project.path,name});
      }
    }
    const names = aliases.map(({path,name}) => ({path, parts:words(name)}))
      .filter(item => item.parts.length).sort((a,b) => b.parts.length - a.parts.length);
    const matches = new Set();
    for (let i = 0; i < tokens.length; i++) {
      let length = 0;
      for (const {path,parts} of names) {
        if (length && parts.length < length) break;
        if (parts.every((part,j) => part === tokens[i+j])) {
          matches.add(path);
          length = parts.length;
        }
      }
      if (length) i += length - 1;
    }
    if (matches.size > 1) return {cwd:'', reason:'Multiple projects match. Choose one.'};
    if (matches.size) {
      const [cwd] = matches;
      return paths.includes(cwd) ? {cwd, reason:'From prompt'} :
        {cwd:'', reason:'Named project unavailable on this server.'};
    }
    // A new app needs an intentional destination, even on a single-repo host.
    if (/\b(?:create|build|make|start|launch|develop|design|scaffold|new)\b[^.!?\n]{0,90}\b(?:pwa|app|application|website|project|repo|repository|service)\b/i.test(prompt)) {
      return {cwd:'', newProject:true, reason:'New project? Choose a Git folder or create one on the server first.'};
    }
    if (paths.includes(current)) return {cwd:current, reason:'Current session'};
    if (paths.length === 1) return {cwd:paths[0], reason:'Only project'};
    return {cwd:'', reason:'Name a project in the prompt or choose one.'};
  }

  const NEW_PROJECT = '@new';
  const PROJECT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  function projectProposal(prompt) {
    // Offer creation only for a build request, never just an unknown name.
    const match = prompt.trim().match(/^(?:(?:please|i want to|can you|could you)\s+)*(?:build|create|make|develop|scaffold|start|launch)\s+(?:(?:me|a|an|new|private|web|mobile)\s+)*([^.!?\n]{0,90}?)\b(pwa|app|application|website|project|repo|repository|service)\b/i);
    if (!match) return null;
    const name = match[1] || prompt.slice(match[0].length).match(/^\s+(?:called|named|for)\s+([^.!?,\n]+)/i)?.[1] || '';
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,48).replace(/^-|-$/g,'');
    return {slug, parallel:/^(pwa|app|application)$/i.test(match[2]) &&
      !/\b(?:simple|small|tiny|static|mockup|one-page|single page only|ui only|interface only)\b/i.test(prompt)};
  }

  function canReview(state, accountRef) {
    return state?.reviewAvailable === true && (state.reviewEligible === undefined ||
      (Array.isArray(state.reviewEligible) && state.reviewEligible.includes(accountRef)));
  }

  function inspectPreviewUrl(rawValue) {
    const trimmed = typeof rawValue === 'string' ? rawValue.trim() : '';
    if (!trimmed) return { empty: true, valid: true, hostPath: '' };
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol !== 'http:' ||
        parsed.username ||
        parsed.password || parsed.search || parsed.hash ||
        !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
      ) {
        return { empty: false, valid: false, hostPath: '' };
      }
      return {
        empty: false,
        valid: true,
        hostPath: `${parsed.host}${parsed.pathname || '/'}`,
      };
    } catch (_) {
      return { empty: false, valid: false, hostPath: '' };
    }
  }

  function normalizeJob(rawJob) {
    if (rawJob === null || rawJob === undefined) return { valid: true, job: null };
    if (typeof rawJob !== 'object' || !validId(rawJob.jobId) || !nonempty(rawJob.status) || !Array.isArray(rawJob.tasks)) {
      return { valid: false, job: null };
    }
    const seenTaskIds = new Set();
    const tasks = [];
    for (const task of rawJob.tasks) {
      if (
        !task ||
        typeof task !== 'object' ||
        !validId(task.taskId) ||
        seenTaskIds.has(task.taskId) ||
        !nonempty(task.role) ||
        !nonempty(task.model) ||
        !nonempty(task.status) ||
        typeof task.summary !== 'string'
      ) {
        return { valid: false, job: null };
      }
      seenTaskIds.add(task.taskId);
      tasks.push({
        taskId: task.taskId,
        role: task.role.trim(),
        model: task.model.trim(),
        status: task.status.trim(),
        summary: task.summary,
        threadId: validId(task.threadId) ? task.threadId : (nonempty(task.threadId) ? task.threadId.trim() : ''),
      });
    }
    return {
      valid: true,
      job: {
        jobId: rawJob.jobId,
        buildId: typeof rawJob.buildId==='string' ? rawJob.buildId : '',
        cwd: typeof rawJob.cwd==='string' ? rawJob.cwd : '',
        status: rawJob.status.trim(),
        recovery: rawJob.recovery?.version===3 ? rawJob.recovery : undefined,
        waiting: rawJob.waiting===true,
        paused: rawJob.paused === true,
        terminal: rawJob.terminal === true,
        threadId: validId(rawJob.threadId) ? rawJob.threadId : (nonempty(rawJob.threadId) ? rawJob.threadId.trim() : ''),
        tasks,
      },
    };
  }

  function mount(element, options) {
    const controlsApi = globalThis.TheoOrchestrationControls || defaultControls;
    const panelApi = globalThis.TheoOrchestrationPanel || defaultPanel;
    if (!element || typeof element.addEventListener !== 'function' || typeof element.removeEventListener !== 'function') {
      throw new TypeError('Invalid fleet mount element');
    }
    if (!options || typeof options !== 'object' || typeof options.request !== 'function' || typeof options.openThread !== 'function') {
      throw new TypeError('Invalid fleet mount options');
    }
    if (
      options.deviceId !== undefined &&
      options.deviceId !== null &&
      (typeof options.deviceId !== 'string' || /[\u0000-\u001f\u007f]/.test(options.deviceId))
    ) {
      throw new TypeError('Invalid fleet deviceId');
    }
    if (!controlsApi || typeof controlsApi.mount !== 'function' || (controlsApi === defaultControls && !panelApi)) {
      throw new TypeError('Missing preloaded orchestration controls');
    }

    mounts.get(element)?.();

    const { request, openThread } = options;
    const cleanDeviceId = typeof options.deviceId === 'string' ? options.deviceId.trim() : '';

    element.innerHTML = `<div class="theo-auto-fleet"${cleanDeviceId ? ` data-device-id="${escapeHtml(cleanDeviceId)}"` : ''}>
      <p class="theo-auto-fleet__status" role="status" aria-live="polite">Checking servers…</p>
      <div class="theo-auto-fleet__controls-host"></div>
      <section class="theo-auto-fleet__inspect" aria-label="Task inspection" hidden>
        <div class="theo-auto-fleet__inspect-head">
          <strong class="theo-auto-fleet__inspect-title"></strong>
          <button type="button" class="theo-auto-fleet__btn-ghost" data-fleet-close-inspect>Close</button>
        </div>
        <dl class="theo-auto-fleet__inspect-grid">
          <div class="theo-auto-fleet__inspect-row">
            <dt>Thread ID</dt>
            <dd class="theo-auto-fleet__mono" data-fleet-inspect-thread></dd>
          </div>
          <div class="theo-auto-fleet__inspect-row">
            <dt>Summary</dt>
            <dd data-fleet-inspect-summary></dd>
          </div>
        </dl>
      </section>
      <aside class="theo-auto-fleet__disclosures" aria-label="Auto permissions and limits">
        <details class="theo-auto-fleet__disclosures-details">
          <summary class="theo-auto-fleet__disclosures-summary">
            <span class="theo-auto-fleet__disclosures-title">Permissions and limits</span>
            <span class="theo-auto-fleet__disclosures-peek">Folder access and review limits</span>
          </summary>
          <ul class="theo-auto-fleet__disclosures-list">
            <li><strong>Folder permission:</strong> Auto requests read and edit access to the selected Git workspace. Runtime confinement is not verified.</li>
            <li><strong>Filtered source excerpts:</strong> Independent review requires verified isolation. Terra receives static screenshots only.</li>
            <li data-legacy-repair><strong>No automatic correction:</strong> Use Steer to follow up on findings in chat.</li>
            <li><strong>Stale account limits:</strong> Account active markers and quota limits can lag live usage and pause or stop a job when rate-limited.</li>
          </ul>
        </details>
      </aside>
    </div>`;

    const fleetRoot = element.firstElementChild;
    const statusEl = fleetRoot.querySelector('.theo-auto-fleet__status');
    const controlsHost = fleetRoot.querySelector('.theo-auto-fleet__controls-host');
    const inspectSection = fleetRoot.querySelector('.theo-auto-fleet__inspect');
    const inspectTitle = fleetRoot.querySelector('.theo-auto-fleet__inspect-title');
    const inspectThread = fleetRoot.querySelector('[data-fleet-inspect-thread]');
    const inspectSummary = fleetRoot.querySelector('[data-fleet-inspect-summary]');
    const closeInspectBtn = fleetRoot.querySelector('[data-fleet-close-inspect]');

    let disposed = false;
    let hasLoadedSupported = false;
    let supported = false;
    let reviewAvailable = false;
    let capabilities = {};
    let outcomes = false;
    let creating = false;
    let outcome = null;
    let planKey = '';
    let blocked = false;
    let offlineLocked = false;
    let actionPending = false;
    let pollInFlight = false;
    let mutationEpoch = 0;
    let detailsExpanded = false;
    let lastStateReason = '';
    let lastActionError = '';
    let currentJob = null;
    let inspectedRef = null;
    let preInteractionFocus = null;
    let accounts = [];
    let workspaces = [];
    let accountMap = new Map();
    let workspaceSet = new Set();
    let accountsRenderKey = null;
    let workspacesRenderKey = null;

    let sessionCwd = '';
    let projects = [];
    let resolvedCwd = '';
    const controlsHandle = controlsApi.mount(controlsHost, {
      // Controls require a path. Root is excluded from verified workspaces
      // and is consumed here only, never sent to the host.
      resolveCwd: () => creating && outcome ? '/' : resolvedCwd,
      blockStart: () => blocked,
      onCommand: handleCommand,
      onInspect: handleInspect,
      onSteer: handleSteer,
    });

    const form = controlsHost.querySelector('form');
    const controlsMessage = controlsHost.querySelector('.orchestration-controls__message');
    const panelTarget = controlsHost.querySelector('.orchestration-controls__panel');

    form.noValidate = true;
    form.innerHTML = `<span hidden data-fleet-setup-pill></span>
      <div class="auto-purpose">
        <strong>Delegate a background job</strong>
        <span>Keep chatting while a separate worker edits the project. Return here to track progress, pause or stop.</span>
      </div>
      <label class="theo-auto-fleet__field">
        <span class="theo-auto-fleet__label-row">
          <span class="theo-auto-fleet__label" data-scope-label>What should the worker deliver?</span>
          <span class="theo-auto-fleet__pill" data-fleet-prompt-badge data-pill-tone="required">Required</span>
        </span>
        <textarea name="prompt" placeholder="Describe the outcome, project and how to verify it." required></textarea>
      </label>

      <div class="theo-auto-project">
        <div class="theo-auto-fleet__field-card" data-fleet-cwd-card data-field-state="pending">
          <label class="theo-auto-fleet__field">
            <span class="theo-auto-fleet__label-row">
              <span class="theo-auto-fleet__label">Project</span>
              <span class="theo-auto-fleet__pill" data-fleet-cwd-badge data-pill-tone="required">Required</span>
            </span>
            <select name="cwd" required>
              <option value="" selected>Select workspace</option>
            </select>
          </label>
          <label class="theo-auto-fleet__field" data-new-project hidden>
            <span class="theo-auto-fleet__label">New project name</span>
            <input type="text" name="projectName" maxlength="48" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="contract-analysis">
          </label>
          <p class="theo-auto-fleet__meta" data-fleet-cwd-meta>Grants read and edit access to this folder.</p>
        </div>

      </div>
      <div data-server-slot></div>
      <section class="theo-auto-fleet__plan" aria-label="Proposed plan" hidden>
        <strong data-plan-title></strong>
        <ol data-plan-steps></ol>
        <p data-plan-note></p>
      </section>
      <details class="theo-auto-settings">
        <summary><strong data-settings-label>Worker</strong> <span data-settings-summary></span></summary>
        <div class="theo-auto-settings-body">
          <label class="theo-auto-fleet__check" data-parallel-option hidden>
            <input type="checkbox" name="parallel">
            <span>Build interface and logic in parallel when capacity allows</span>
          </label>
        <div class="theo-auto-fleet__field-card" data-fleet-account-card data-field-state="pending">
          <label class="theo-auto-fleet__field">
            <span class="theo-auto-fleet__label-row">
              <span class="theo-auto-fleet__label">Codex account</span>
              <span class="theo-auto-fleet__pill" data-fleet-account-badge data-pill-tone="required">Required</span>
            </span>
            <select name="accountRef" required>
              <option value="" selected>Select account</option>
            </select>
          </label>
          <p class="theo-auto-fleet__meta" data-fleet-account-meta>Select an account for this job.</p>
        </div>
      <fieldset class="theo-auto-fleet__group">
        <legend class="theo-auto-fleet__legend">
          <span class="theo-auto-fleet__legend-title">Model role</span>
          <span class="theo-auto-fleet__group-hint" data-fleet-role-hint>Primary worker · Sol High</span>
        </legend>
        <div class="theo-auto-fleet__role-grid">
          <label class="theo-auto-fleet__role-card" data-role-card="build" data-selected="true">
            <span class="theo-auto-fleet__role-top">
              <span class="theo-auto-fleet__role-title-wrap">
                <input type="radio" name="roleCard" value="build" data-role-radio="build" checked>
                <span class="theo-auto-fleet__role-name">Build Sol High</span>
              </span>
              <span class="theo-auto-fleet__role-tag">Code &amp; Tests</span>
            </span>
            <span class="theo-auto-fleet__role-pair" data-role-pair="build">Review pair: Astra (host locked)</span>
          </label>
          <label class="theo-auto-fleet__role-card" data-role-card="design" data-selected="false">
            <span class="theo-auto-fleet__role-top">
              <span class="theo-auto-fleet__role-title-wrap">
                <input type="radio" name="roleCard" value="design" data-role-radio="design">
                <span class="theo-auto-fleet__role-name">Design Astra High</span>
              </span>
              <span class="theo-auto-fleet__role-tag">UX &amp; Layout</span>
            </span>
            <span class="theo-auto-fleet__role-pair" data-role-pair="design">Review pair: Sol (host locked)</span>
          </label>
        </div>
        <select name="role" hidden aria-label="Model role" tabindex="-1">
          <option value="build" selected>Build Sol High</option>
          <option value="design">Design Astra High</option>
        </select>
      </fieldset>

        </div>
      </details>
      <details class="auto-checks">
        <summary><strong data-check-label>After the work</strong> <span data-check-plan></span></summary>
        <div class="theo-auto-fleet__checks-stack">
          <div class="theo-auto-fleet__option-card" data-fleet-review-card data-lock-state="locked">
            <label class="theo-auto-fleet__check">
              <input type="checkbox" name="review" disabled>
              <span class="theo-auto-fleet__check-body">
                <span class="theo-auto-fleet__check-top">
                  <span class="theo-auto-fleet__check-title">Codex review</span>
                  <span class="theo-auto-fleet__pill" data-fleet-review-badge data-pill-tone="locked">Unavailable</span>
                </span>
                <span class="theo-auto-fleet__review">Independent Codex review unavailable until this host verifies isolation.</span>
                <span class="theo-auto-fleet__check-note" data-fleet-review-note></span>
              </span>
            </label>
          </div>

          <div class="theo-auto-fleet__option-card" data-fleet-visual-card data-lock-state="available">
            <label class="theo-auto-fleet__check">
              <input type="checkbox" name="visual">
              <span class="theo-auto-fleet__check-body">
                <span class="theo-auto-fleet__check-top">
                  <span class="theo-auto-fleet__check-title">Visual review by Terra</span>
                  <span class="theo-auto-fleet__pill" data-fleet-visual-badge data-pill-tone="available">Optional</span>
                </span>
                <span class="theo-auto-fleet__visual-copy">Checks static screenshots of index.html or a local page. Scripts do not run. Findings are reported for follow-up.</span>
              </span>
            </label>
            <div class="theo-auto-fleet__contextual" data-fleet-preview-wrap hidden>
              <label class="theo-auto-fleet__field">
                <span class="theo-auto-fleet__label-row">
                  <span class="theo-auto-fleet__label">Local preview URL</span>
                  <span class="theo-auto-fleet__pill" data-fleet-preview-badge data-pill-tone="neutral">Default · index.html</span>
                </span>
                <input name="previewUrl" type="url" placeholder="http://localhost:3000/index.html">
              </label>
              <p class="theo-auto-fleet__meta" data-fleet-preview-hint data-hint-tone="neutral">Leave blank to capture workspace index.html. Loopback HTTP only (http://localhost, 127.0.0.1, or [::1]).</p>
            </div>
          </div>
        </div>
      </details>
      <div class="theo-auto-fleet__submit-bar">
        <p class="theo-auto-fleet__readiness" data-fleet-readiness data-ready-state="pending">Required before start: workspace, Codex account, prompt.</p>
        <button type="submit">Run in background</button>
      </div>`;

    const promptTextarea = form.querySelector('textarea[name="prompt"]');
    const cwdSelect = form.querySelector('select[name="cwd"]');
    const projectInput = form.querySelector('input[name="projectName"]');
    const parallelInput = form.querySelector('input[name="parallel"]');
    const planSection = form.querySelector('.theo-auto-fleet__plan');
    const submitButton = form.querySelector('button[type="submit"]');
    const edits = options.draft || {};
    let explicitReview = edits.explicitReview ?? (edits.review === true);
    const accountSelect = form.querySelector('select[name="accountRef"]');
    const roleSelect = form.querySelector('select[name="role"]');
    const roleBuildCard = form.querySelector('[data-role-card="build"]');
    const roleDesignCard = form.querySelector('[data-role-card="design"]');
    const roleBuildRadio = form.querySelector('input[data-role-radio="build"]');
    const roleDesignRadio = form.querySelector('input[data-role-radio="design"]');
    const roleBuildPair = form.querySelector('[data-role-pair="build"]');
    const roleDesignPair = form.querySelector('[data-role-pair="design"]');
    const roleHintEl = form.querySelector('[data-fleet-role-hint]');
    const setupPillEl = form.querySelector('[data-fleet-setup-pill]');
    const cwdCardEl = form.querySelector('[data-fleet-cwd-card]');
    const cwdBadgeEl = form.querySelector('[data-fleet-cwd-badge]');
    const cwdMetaEl = form.querySelector('[data-fleet-cwd-meta]');
    const accountCardEl = form.querySelector('[data-fleet-account-card]');
    const accountBadgeEl = form.querySelector('[data-fleet-account-badge]');
    const accountMetaEl = form.querySelector('[data-fleet-account-meta]');
    const promptBadgeEl = form.querySelector('[data-fleet-prompt-badge]');
    const reviewCheckbox = form.querySelector('input[name="review"]');
    const reviewCardEl = form.querySelector('[data-fleet-review-card]');
    const reviewBadgeEl = form.querySelector('[data-fleet-review-badge]');
    const reviewCopyEl = form.querySelector('.theo-auto-fleet__review');
    const reviewNoteEl = form.querySelector('[data-fleet-review-note]');
    const visualCheckbox = form.querySelector('input[name="visual"]');
    const visualCardEl = form.querySelector('[data-fleet-visual-card]');
    const visualBadgeEl = form.querySelector('[data-fleet-visual-badge]');
    const previewWrapEl = form.querySelector('[data-fleet-preview-wrap]');
    const previewInput = form.querySelector('input[name="previewUrl"]');
    const previewBadgeEl = form.querySelector('[data-fleet-preview-badge]');
    const previewHintEl = form.querySelector('[data-fleet-preview-hint]');
    const readinessEl = form.querySelector('[data-fleet-readiness]');

    roleSelect.value = 'build';
    reviewCheckbox.checked = false;
    visualCheckbox.checked = false;

    if (form.elements) {
      if (form.elements.cwd !== cwdSelect) {
        try { form.elements.cwd = cwdSelect; } catch (_) {}
      }
      if (form.elements.accountRef !== accountSelect) {
        try { form.elements.accountRef = accountSelect; } catch (_) {}
      }
      if (form.elements.role !== roleSelect) {
        try { form.elements.role = roleSelect; } catch (_) {}
      }
    }

    function syncExpandedFromDom() {
      const details = panelTarget && panelTarget.querySelector('details');
      if (details) {
        detailsExpanded = isDetailsOpen(details);
      }
    }

    function captureFocus() {
      const doc = element.ownerDocument;
      const active = doc && doc.activeElement;
      if (!active || !element.contains(active)) return null;
      if (panelTarget && panelTarget.contains(active)) {
        if (active.tagName && active.tagName.toLowerCase() === 'summary') {
          return { zone: 'panel-summary' };
        }
        const action = active.dataset && active.dataset.action;
        if (action) {
          return {
            zone: 'panel-button',
            action,
            taskId: active.dataset.taskId || '',
          };
        }
      }
      return {
        zone: 'persistent',
        node: active,
        selectionStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
        selectionEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
      };
    }

    function isVisibleTarget(node) {
      let cur = node;
      while (cur) {
        if (cur.hidden === true) return false;
        if (cur === element) break;
        cur = cur.parentElement;
      }
      return true;
    }

    function restorePanelAndFocus(expandedWanted, focusSnapshot) {
      if (disposed) return;
      const details = panelTarget && panelTarget.querySelector('details');
      if (details) {
        setDetailsOpen(details, expandedWanted);
      }
      if (lastActionError && controlsMessage && supported) {
        controlsMessage.textContent = lastActionError;
      }
      if (!focusSnapshot) return;
      const doc = element.ownerDocument;
      let target = null;
      if (focusSnapshot.zone === 'panel-summary') {
        target = panelTarget && panelTarget.querySelector('summary');
      } else if (focusSnapshot.zone === 'panel-button' && panelTarget) {
        const buttons = panelTarget.querySelectorAll('button');
        buttons.forEach((btn) => {
          if (target) return;
          const data = btn.dataset || {};
          if (data.action === focusSnapshot.action && (data.taskId || '') === focusSnapshot.taskId) {
            target = btn;
          }
        });
      } else if (focusSnapshot.zone === 'persistent' && focusSnapshot.node && element.contains(focusSnapshot.node)) {
        target = focusSnapshot.node;
      }
      if (target && isVisibleTarget(target) && !target.disabled && typeof target.focus === 'function') {
        if (!doc || doc.activeElement !== target) {
          target.focus();
        }
        if (
          focusSnapshot.zone === 'persistent' &&
          typeof focusSnapshot.selectionStart === 'number' &&
          typeof focusSnapshot.selectionEnd === 'number' &&
          typeof target.setSelectionRange === 'function'
        ) {
          try {
            target.setSelectionRange(focusSnapshot.selectionStart, focusSnapshot.selectionEnd);
          } catch (_) {}
        }
      }
    }

    async function schedulePostControlsSync(expandedWanted, focusSnapshot) {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      restorePanelAndFocus(expandedWanted, focusSnapshot);
    }

    function setBanner(text, tone) {
      if (!nonempty(text)) {
        statusEl.hidden = true;
        statusEl.textContent = '';
        if (typeof statusEl.removeAttribute === 'function') statusEl.removeAttribute('data-tone');
        return;
      }
      statusEl.hidden = false;
      statusEl.textContent = text;
      if (tone && typeof statusEl.setAttribute === 'function') {
        statusEl.setAttribute('data-tone', tone);
      } else if (typeof statusEl.removeAttribute === 'function') {
        statusEl.removeAttribute('data-tone');
      }
    }

    function clearInspect() {
      inspectedRef = null;
      inspectSection.hidden = true;
      inspectTitle.textContent = '';
      inspectThread.textContent = '';
      inspectSummary.textContent = '';
    }

    function renderInspect() {
      if (!inspectedRef || !currentJob || currentJob.jobId !== inspectedRef.jobId) {
        clearInspect();
        return;
      }
      const task = currentJob.tasks.find((item) => item.taskId === inspectedRef.taskId);
      if (!task) {
        clearInspect();
        return;
      }
      const threadId = nonempty(task.threadId)
        ? task.threadId
        : (nonempty(currentJob.threadId) ? currentJob.threadId : 'Unavailable');
      inspectSection.hidden = false;
      inspectTitle.textContent = `${task.role} · ${task.model} (${task.status})`;
      inspectThread.textContent = threadId;
      inspectSummary.textContent = nonempty(task.summary) ? task.summary : 'No summary reported yet.';
    }

    function setOptions(select, placeholder, choices, retained) {
      select.innerHTML = [['', placeholder], ...choices].map(([value, label]) =>
        `<option value="${escapeHtml(value)}"${value === retained ? ' selected' : ''}>${escapeHtml(label)}</option>`
      ).join('');
    }

    function syncWorkspaceSelect(nextWorkspaces) {
      const prevValue = typeof cwdSelect.value === 'string' ? cwdSelect.value : '';
      workspaces = nextWorkspaces;
      workspaceSet = new Set(nextWorkspaces);
      const retained = workspaceSet.has(prevValue) || (outcomes && prevValue === NEW_PROJECT) ? prevValue : '';
      const placeholder = options.draft ? 'Automatic' : nextWorkspaces.length ? 'Select workspace' : 'No workspaces available';
      const nextKey = `${placeholder}:${outcomes}\u0000${nextWorkspaces.join('\u0001')}`;
      if (workspacesRenderKey !== nextKey) {
        workspacesRenderKey = nextKey;
        setOptions(
          cwdSelect,
          placeholder,
          [...(outcomes ? [[NEW_PROJECT, 'Create new private project']] : []),
            ...nextWorkspaces.map((ws) => [ws, `${workspaceBasename(ws)} · ${ws}`])],
          retained
        );
      }
      if (cwdSelect.value !== retained) {
        cwdSelect.value = retained;
      }
    }

    function syncAccountSelect(nextAccounts) {
      const prevValue = typeof accountSelect.value === 'string' ? accountSelect.value : '';
      accounts = nextAccounts;
      accountMap = new Map(nextAccounts.map((acct) => [acct.ref, acct]));
      const retained = prevValue && accountMap.has(prevValue) ? prevValue : '';
      const placeholder = nextAccounts.length ? 'Select account' : 'No accounts available';
      const nextKey = `${placeholder}\u0000${nextAccounts.map((a) => `${a.ref}|${a.label}|${a.active ? '1' : '0'}`).join('\u0001')}`;
      if (accountsRenderKey !== nextKey) {
        accountsRenderKey = nextKey;
        setOptions(accountSelect, placeholder, nextAccounts.map(acct =>
          [acct.ref, acct.active ? `${acct.label} (active)` : acct.label]), retained);
      }
      if (accountSelect.value !== retained) {
        accountSelect.value = retained;
      }
    }

    function previewPlan(choice) {
      const proposal = outcomes && projectProposal(promptTextarea.value || '');
      creating = outcomes && (cwdSelect.value === NEW_PROJECT || !!(choice?.newProject && proposal));
      form.querySelector('[data-new-project]').hidden = !creating;
      form.querySelector('[data-parallel-option]').hidden = !creating;
      fleetRoot.querySelector('[data-legacy-repair]').hidden = outcomes;
      form.querySelector('.auto-purpose').hidden = outcomes;
      form.querySelector('[data-scope-label]').textContent = outcomes ? 'What should THEO deliver?' : 'What should the worker deliver?';
      form.querySelector('[data-settings-label]').textContent = outcomes ? 'Settings' : 'Worker';
      form.querySelector('[data-check-label]').textContent = outcomes ? 'Checks' : 'After the work';
      submitButton.textContent = creating ? 'Start project' : outcomes ? 'Start' : 'Run in background';
      if (creating) {
        const name = edits.projectName ?? proposal?.slug ?? '';
        if (projectInput.value !== name) projectInput.value = name;
        parallelInput.checked = edits.parallel ?? !!proposal?.parallel;
      }
      if (outcomes && !explicitReview) {
        reviewCheckbox.checked = creating && parallelInput.checked;
      }
      const projectName = creating ? projectInput.value : '';
      const invalidName = creating && (projectName.length > 48 || !PROJECT_SLUG.test(projectName));
      const prompt = (promptTextarea.value || '').trim();
      const args = {prompt, projectName, parallel:creating && parallelInput.checked,
        review:reviewCheckbox.checked, visual:visualCheckbox.checked, origin:options.origin || 'new'};
      const key = outcomes && (creating || resolvedCwd) && !invalidName && prompt && prompt.length <= 16000
        ? JSON.stringify(args) : '';
      if (key !== planKey || (key && !outcome)) {
        planKey = key;
        outcome = null;
        if (key) {
          try {
            const next = globalThis.TheoOutcome.plan(args);
            if (next.projectName === projectName && next.origin === args.origin &&
                Array.isArray(next.steps) && next.steps.length) outcome = next;
          } catch {
            // Keep the draft editable. A missing preview cannot become a legacy Start.
          }
        }
      }
      planSection.hidden = !outcome;
      if (invalidName) return 'Use 1 to 48 lowercase letters or numbers, separated by single hyphens.';
      if (key && !outcome) return 'Plan unavailable. Edit the request or refresh before starting.';
      if (!outcome) return '';
      const blockedReview = args.review && !reviewAvailable;
      planSection.querySelector('[data-plan-title]').textContent = (blockedReview ? 'Blocked plan' : 'Proposed plan') +
        ' · ' + (creating ? 'New private project ' + projectName : workspaceBasename(resolvedCwd));
      const steps = planSection.querySelector('[data-plan-steps]');
      const numbers = new Map(outcome.steps.map((step,i) => [step.id,i+1]));
      const list = outcome.steps.map(step => {
        const after = (step.dependsOn || []).map(id => numbers.get(id)).join(', ');
        const paths = (step.paths || []).join(', ');
        const worker = {interface:'Interface worker',logic:'Logic worker',lead:'Lead worker',
          review:'Independent reviewer',visual:'Visual reviewer'}[step.id] || 'Worker';
        const detail = after ? 'After ' + after : paths;
        return '<li><strong>' + worker + '</strong> · ' + escapeHtml(step.title) +
          (detail ? ' <small>' + escapeHtml(detail) + '</small>' : '') + '</li>';
      }).join('');
      if (steps.innerHTML !== list) steps.innerHTML = list;
      const notes = [outcome.parallel && 'The first two workers run side by side when capacity allows.',
        args.review && outcome.repairLimit && 'The lead can fix findings and request another review up to twice.',
        'Edit the request above to change scope.'];
      planSection.querySelector('[data-plan-note]').textContent = notes.filter(Boolean).join(' ');
      return '';
    }

    function syncFormUi() {
      reviewAvailable = !offlineLocked && supported && canReview(capabilities, accountSelect.value);
      const reviewReason = nonempty(capabilities.reviewReason) ? capabilities.reviewReason :
        capabilities.reviewEligible !== undefined ? 'Choose an eligible account or another server.' : '';
      const activeRole = roleSelect.value === 'design' ? 'design' : 'build';
      if (roleSelect.value !== activeRole) {
        roleSelect.value = activeRole;
      }
      roleBuildRadio.checked = activeRole === 'build';
      roleDesignRadio.checked = activeRole === 'design';
      roleBuildCard.dataset.selected = activeRole === 'build' ? 'true' : 'false';
      roleDesignCard.dataset.selected = activeRole === 'design' ? 'true' : 'false';

      const roleLabel = activeRole === 'design' ? 'Design Astra High' : 'Build Sol High';
      const reviewerModel = activeRole === 'design' ? 'Sol' : 'Astra';
      roleBuildPair.hidden = roleDesignPair.hidden = !reviewAvailable;
      const pairStateSuffix = reviewAvailable ? 'available' : 'host locked';
      roleHintEl.textContent = activeRole === 'design' ? 'Primary worker · Astra High' : 'Primary worker · Sol High';
      roleBuildPair.textContent = `Review pair: Astra (${pairStateSuffix})`;
      roleDesignPair.textContent = `Review pair: Sol (${pairStateSuffix})`;

      const rawCwd = typeof cwdSelect.value === 'string' ? cwdSelect.value : '';
      const automatic = options.draft && !options.draft.cwd;
      const choice = automatic ? chooseWorkspace(promptTextarea.value, workspaces, sessionCwd, projects) : null;
      const selectedCwd = choice ? choice.cwd : workspaceSet.has(rawCwd) ? rawCwd : '';
      resolvedCwd = selectedCwd;
      const planError = previewPlan(choice);
      if (options.draft && cwdSelect.options?.length) {
        const text = creating && choice ? 'New project' : choice?.cwd ? 'Automatic - ' + workspaceBasename(choice.cwd) : 'Automatic';
        if (cwdSelect.options[0].text !== text) cwdSelect.options[0].text = text;
      }
      if (creating) {
        cwdBadgeEl.textContent = 'New';
        cwdBadgeEl.dataset.pillTone = planError ? 'warn' : 'ready';
        cwdCardEl.dataset.fieldState = planError ? 'pending' : 'ready';
        cwdMetaEl.textContent = 'Creates a private project on this server only when you start.';
        cwdMetaEl.dataset.mono = 'false';
      } else if (hasLoadedSupported && workspaces.length === 0 && !outcomes) {
        cwdBadgeEl.textContent = 'Locked · 0 folders';
        cwdBadgeEl.dataset.pillTone = 'locked';
        cwdCardEl.dataset.fieldState = 'locked';
        cwdMetaEl.textContent = 'Locked: host reported no verified local git workspaces (root, UNC, and .. paths are excluded).';
        cwdMetaEl.dataset.mono = 'false';
      } else if (selectedCwd) {
        cwdBadgeEl.textContent = choice?.reason || 'Selected';
        cwdBadgeEl.dataset.pillTone = 'ready';
        cwdCardEl.dataset.fieldState = 'ready';
        cwdMetaEl.textContent = selectedCwd;
        cwdMetaEl.dataset.mono = 'true';
      } else {
        cwdBadgeEl.textContent = workspaces.length ? `Required · ${workspaces.length} ready` : 'Required';
        cwdBadgeEl.dataset.pillTone = 'required';
        cwdCardEl.dataset.fieldState = 'pending';
        cwdMetaEl.textContent = !outcomes && options.draft?.cwd === NEW_PROJECT
          ? 'This server cannot create a project. Switch servers or select an existing project.'
          : outcomes && choice?.newProject
          ? 'Choose Create new private project or select an existing folder.'
          : choice?.reason || (options.draft?.cwd
          ? 'Selected project unavailable. Choose a project or switch to Automatic.'
          : 'Grants read and edit access to this folder.');
        cwdMetaEl.dataset.mono = 'false';
      }

      const rawAcct = typeof accountSelect.value === 'string' ? accountSelect.value : '';
      const selectedAcct = rawAcct && accountMap.has(rawAcct) ? accountMap.get(rawAcct) : null;
      const summary = form.querySelector('[data-settings-summary]');
      if (summary) summary.textContent = roleLabel + ' / ' + (selectedAcct?.label || 'Choose account');
      const plan = form.querySelector('[data-check-plan]');
      if (plan) {
        const checks = [reviewCheckbox.checked && (reviewAvailable ? reviewerModel + ' code review' : 'Code review blocked'),
          visualCheckbox.checked && 'Terra visual review'].filter(Boolean);
        plan.textContent = checks.length ? checks.join(' + ') : reviewAvailable
          ? 'Add code or visual review' : outcomes ? 'Code review unavailable / Add visual review' : 'Add visual review';
      }
      const hostActiveAcct = accounts.find((acct) => acct.active) || null;
      if (hasLoadedSupported && accounts.length === 0) {
        accountBadgeEl.textContent = 'Locked · 0 accounts';
        accountBadgeEl.dataset.pillTone = 'locked';
        accountCardEl.dataset.fieldState = 'locked';
        accountMetaEl.textContent = 'Locked: no signed-in Codex accounts reported by this host device.';
      } else if (selectedAcct) {
        accountBadgeEl.textContent = selectedAcct.active ? 'Selected · Active' : 'Selected';
        accountBadgeEl.dataset.pillTone = 'ready';
        accountCardEl.dataset.fieldState = 'ready';
        accountMetaEl.textContent = selectedAcct.active
          ? `${selectedAcct.label} is marked active on host (live usage limits can lag).`
          : `${selectedAcct.label} selected explicitly for this job (live usage limits can lag).`;
      } else {
        accountBadgeEl.textContent = accounts.length ? `Required · ${accounts.length} ready` : 'Required';
        accountBadgeEl.dataset.pillTone = 'required';
        accountCardEl.dataset.fieldState = 'pending';
        accountMetaEl.textContent = hostActiveAcct
          ? `Active on this server · ${hostActiveAcct.label}`
          : 'Select an account for this job.';
      }

      const renewal = accounts.find(acct => acct.label === 'Codex · Use quota before reset');
      if (renewal) {
        accountMetaEl.textContent = selectedAcct === renewal
          ? 'Use quota before reset favors eligible accounts with more quota renewing soon. Weekly balances come first. Short windows break close ties.' + (renewal.detail ? ' ' + renewal.detail : '')
          : accountMetaEl.textContent + ' Choose “Use quota before reset” to factor in reset times.';
      }

      const hasPrompt = nonempty(promptTextarea.value);
      const tooLong = (promptTextarea.value || '').trim().length > 16000;
      promptBadgeEl.textContent = tooLong ? '16,000 character limit' : hasPrompt ? 'Task entered' : 'Required';
      promptBadgeEl.dataset.pillTone = tooLong ? 'warn' : hasPrompt ? 'ready' : 'required';

      // Preserve a pending request if the capability disappears. The user can
      // explicitly clear it, but a poll must never silently drop the check.
      const reviewChecked = Boolean(reviewCheckbox.checked);
      reviewCheckbox.disabled = !reviewAvailable && !reviewChecked;
      if (offlineLocked) {
        reviewCardEl.dataset.lockState = 'locked';
        reviewBadgeEl.textContent = 'Offline';
        reviewBadgeEl.dataset.pillTone = 'locked';
        reviewCopyEl.textContent = 'Reconnect to verify reviewer isolation.';
        reviewNoteEl.textContent = '';
      } else if (reviewAvailable) {
        reviewCardEl.dataset.lockState = reviewChecked ? 'enabled' : 'available';
        reviewBadgeEl.textContent = reviewChecked ? `Enabled · ${reviewerModel}` : 'Available · Isolated';
        reviewBadgeEl.dataset.pillTone = reviewChecked ? 'ready' : 'available';
        reviewCopyEl.textContent = 'Independent Codex review (Astra for Build, Sol for Design)';
        reviewNoteEl.textContent = reviewChecked
          ? `Host isolation verified. ${reviewerModel} will review filtered ${activeRole === 'design' ? 'Design' : 'Build'} excerpts (report-only, no auto-fix).`
          : `Host isolation verified. Check to add an isolated ${reviewerModel} review pass on filtered ${activeRole === 'design' ? 'Design' : 'Build'} excerpts.`;
      } else if (reviewChecked) {
        reviewCardEl.dataset.lockState = 'conflict';
        reviewBadgeEl.textContent = 'Blocked · Clear check';
        reviewBadgeEl.dataset.pillTone = 'warn';
        reviewCopyEl.textContent = 'Independent Codex review unavailable until this host verifies isolation.';
        reviewNoteEl.textContent = 'Clear the checkbox to continue without review.';
      } else {
        reviewCardEl.dataset.lockState = 'locked';
        reviewBadgeEl.textContent = 'Unavailable';
        reviewBadgeEl.dataset.pillTone = 'locked';
        reviewCopyEl.textContent = 'Independent Codex review unavailable until this host verifies isolation.';
        reviewNoteEl.textContent = '';
      }

      if (!offlineLocked && !reviewAvailable && reviewReason) reviewCopyEl.textContent = reviewReason;
      if (outcomes && reviewAvailable && reviewChecked) {
        reviewNoteEl.textContent = reviewerModel + ' will independently review the changes.';
      }
      reviewNoteEl.hidden = !reviewNoteEl.textContent;
      const visualChecked = Boolean(visualCheckbox.checked);
      const previewInfo = inspectPreviewUrl(previewInput.value);
      previewWrapEl.hidden = !visualChecked;
      if (offlineLocked) {
        visualCardEl.dataset.lockState = 'locked';
        visualBadgeEl.textContent = 'Locked · Host offline';
        visualBadgeEl.dataset.pillTone = 'locked';
      } else {
        visualCardEl.dataset.lockState = visualChecked ? 'enabled' : 'available';
        visualBadgeEl.textContent = visualChecked ? 'Enabled · Static' : 'Optional';
        visualBadgeEl.dataset.pillTone = visualChecked ? 'ready' : 'available';
      }

      if (previewInfo.empty) {
        previewBadgeEl.textContent = 'Default · index.html';
        previewBadgeEl.dataset.pillTone = 'neutral';
        previewHintEl.textContent = 'Leave blank to capture workspace index.html. Loopback HTTP only (http://localhost, 127.0.0.1, or [::1]).';
        previewHintEl.dataset.hintTone = 'neutral';
      } else if (previewInfo.valid) {
        previewBadgeEl.textContent = 'Local preview';
        previewBadgeEl.dataset.pillTone = 'ready';
        previewHintEl.textContent = previewInfo.hostPath;
        previewHintEl.dataset.hintTone = 'ready';
      } else {
        previewBadgeEl.textContent = 'Invalid URL';
        previewBadgeEl.dataset.pillTone = 'warn';
        previewHintEl.textContent = 'Preview URL must be a loopback HTTP URL (http://localhost, 127.0.0.1, or [::1]) without credentials, a query or a fragment.';
        previewHintEl.dataset.hintTone = 'warn';
      }

      const missingItems = [];
      if (!selectedCwd && !creating) missingItems.push(outcomes ? 'project' : 'workspace');
      if (!selectedAcct) missingItems.push('Codex account');
      if (!hasPrompt) missingItems.push('prompt');

      if (offlineLocked) {
        setupPillEl.textContent = 'Locked · Offline';
        setupPillEl.dataset.pillTone = 'locked';
        readinessEl.textContent = options.inlineStatus ? 'You can keep editing.' : 'Waiting for the server. Your draft is preserved.';
        readinessEl.dataset.readyState = 'blocked';
      } else if (hasLoadedSupported && ((!outcomes && workspaces.length === 0) || accounts.length === 0)) {
        setupPillEl.textContent = 'Host setup needed';
        setupPillEl.dataset.pillTone = 'locked';
        const hostMissing = [];
        if (!outcomes && workspaces.length === 0) hostMissing.push('a local git workspace');
        if (accounts.length === 0) hostMissing.push('a signed-in Codex account');
        readinessEl.textContent = `Host needs ${hostMissing.join(' and ')} before Auto can start.`;
        readinessEl.dataset.readyState = 'blocked';
      } else if (reviewChecked && !reviewAvailable) {
        setupPillEl.textContent = 'Action needed';
        setupPillEl.dataset.pillTone = 'warn';
        readinessEl.textContent = reviewReason ? 'Review blocked. ' + reviewReason : 'Blocked: clear the unavailable Codex review checkbox before starting.';
        readinessEl.dataset.readyState = 'blocked';
      } else if (planError) {
        readinessEl.textContent = planError;
        readinessEl.dataset.readyState = 'blocked';
      } else if (tooLong) {
        setupPillEl.textContent = 'Shorten prompt';
        setupPillEl.dataset.pillTone = 'warn';
        readinessEl.textContent = 'Enter a task up to 16,000 characters.';
        readinessEl.dataset.readyState = 'blocked';
      } else if (visualChecked && !previewInfo.empty && !previewInfo.valid) {
        setupPillEl.textContent = 'Check URL';
        setupPillEl.dataset.pillTone = 'warn';
        readinessEl.textContent = 'Blocked: enter a valid loopback HTTP preview URL or clear the field.';
        readinessEl.dataset.readyState = 'blocked';
      } else if (missingItems.length > 0) {
        setupPillEl.textContent = `${3 - missingItems.length}/3 complete`;
        setupPillEl.dataset.pillTone = 'required';
        readinessEl.textContent = 'Add ' + missingItems.join(', ') + ' to start.';
        readinessEl.dataset.readyState = 'pending';
      } else {
        setupPillEl.textContent = 'Ready to start';
        setupPillEl.dataset.pillTone = 'ready';
        const extraChecks = [];
        if (reviewChecked) extraChecks.push(`${reviewerModel} review`);
        if (visualChecked) extraChecks.push('Terra capture');
        const extrasSuffix = extraChecks.length ? ` · + ${extraChecks.join(', ')}` : ' · no extra checks';
        readinessEl.textContent = outcome
          ? (outcome.steps.length === 1 ? '1 step' : outcome.steps.length + ' steps') +
            (extraChecks.length ? ' · ' + extraChecks.join(', ') : ' · No independent checks')
          : options.draft
          ? (1 + extraChecks.length) + (extraChecks.length ? ' workers' : ' worker') + ' in ' +
            workspaceBasename(selectedCwd) + (extraChecks.length ? ' / Findings reported here' : ' / No independent checks')
          : `Ready: ${roleLabel} in ${workspaceBasename(selectedCwd)} (${selectedAcct.label})${extrasSuffix}.`;
        readinessEl.dataset.readyState = 'ready';
      }
      blocked = outcomes ? !outcome || readinessEl.dataset.readyState !== 'ready' :
        !!options.inlineStatus && !resolvedCwd;
      if ((options.inlineStatus || outcomes) && !actionPending) {
        submitButton.disabled = offlineLocked || !supported || blocked;
      }
    }

    function applyResponse(raw, opts) {
      if (disposed) return;
      const preserveCollections = Boolean(opts && opts.preserveCollectionsOnOmit);
      const fromAction = Boolean(opts && opts.fromAction);
      const savedFocus = fromAction ? (captureFocus() || preInteractionFocus) : captureFocus();
      if (!fromAction) {
        syncExpandedFromDom();
      }
      const savedExpanded = detailsExpanded;

      if (!raw || typeof raw !== 'object') {
        handleOfflineOrInvalid('Received an invalid state response from host device.');
        restorePanelAndFocus(savedExpanded, savedFocus);
        return;
      }

      const normalizedJob = normalizeJob(raw.job);
      if (!normalizedJob.valid) {
        handleOfflineOrInvalid('Received malformed job state from host device.');
        restorePanelAndFocus(savedExpanded, savedFocus);
        return;
      }

      offlineLocked = false;
      supported = raw.supported === true;
      capabilities = raw;
      outcomes = supported && raw.outcomeVersion === 1;
      lastStateReason = typeof raw.reason === 'string' ? raw.reason.trim() : '';

      if (!preserveCollections || Array.isArray(raw.workspaces)) {
        syncWorkspaceSelect(normalizeWorkspaces(raw.workspaces));
      }
      if (!preserveCollections || Array.isArray(raw.accounts)) {
        syncAccountSelect(normalizeAccounts(raw.accounts));
      }

      if (raw.defaults && options.draft) {
        const defaults = raw.defaults;
        sessionCwd = defaults.cwd;
        projects = defaults.projects || [];
        const manual = options.draft.cwd;
        if (manual && !(outcomes && manual === NEW_PROJECT) && !workspaceSet.has(manual)) {
          // Keep the explicit selection visible and blocked until changed.
          if (!cwdSelect.querySelector('option:disabled')) {
            const option = new Option(manual === NEW_PROJECT ? 'New project unavailable' : 'Unavailable - ' + manual, manual);
            option.disabled = true;
            cwdSelect.add(option);
          }
        }
        cwdSelect.value = manual || '';
        if (!accountSelect.value && accountMap.has(defaults.accountRef)) accountSelect.value = defaults.accountRef;
        if (!hasLoadedSupported && !accountSelect.value) form.querySelector('.theo-auto-settings').open = true;
      }
      if (!supported) {
        hasLoadedSupported = false;
        currentJob = null;
        clearInspect();
        syncFormUi();
        setBanner(lastStateReason || 'Auto orchestration is not supported on this device.', 'warning');
        controlsHandle.update({ supported: false, job: null, reason: lastStateReason, busy: false });
        restorePanelAndFocus(savedExpanded, savedFocus);
        return;
      }

      hasLoadedSupported = true;
      syncFormUi();
      if (!normalizedJob.job || (currentJob && currentJob.jobId !== normalizedJob.job.jobId)) {
        detailsExpanded = false;
      }
      currentJob = normalizedJob.job;
      setBanner('', '');
      controlsHandle.update({
        supported: true,
        job: currentJob,
        reason: lastStateReason,
        busy: offlineLocked,
      });
      renderInspect();
      restorePanelAndFocus(detailsExpanded, savedFocus);
    }

    function handleOfflineOrInvalid(message) {
      if (disposed) return;
      const text = nonempty(message) ? message : 'Host device is offline or unreachable.';
      reviewAvailable = false;
      const showError = () => setBanner(options.inlineStatus ? '' : text, 'error');
      if (hasLoadedSupported) {
        offlineLocked = true;
        supported = true;
        syncFormUi();
        showError();
        controlsHandle.update({
          supported: true,
          job: currentJob,
          reason: options.inlineStatus ? '' : lastStateReason,
          busy: true,
        });
      } else {
        offlineLocked = true;
        supported = false;
        currentJob = null;
        clearInspect();
        syncFormUi();
        showError();
        controlsHandle.update({
          supported: !!options.draft,
          job: null,
          reason: options.draft ? '' : text,
          busy: true,
        });
      }
    }

    async function pollState() {
      if (disposed || pollInFlight || actionPending) return;
      pollInFlight = true;
      const epoch = mutationEpoch;
      try {
        const raw = await callRequest(request, { action: 'state' });
        if (disposed || actionPending || epoch !== mutationEpoch) return;
        lastActionError = '';
        applyResponse(raw, { preserveCollectionsOnOmit: false });
      } catch (err) {
        if (disposed || actionPending || epoch !== mutationEpoch) return;
        const savedFocus = captureFocus();
        syncExpandedFromDom();
        const savedExpanded = detailsExpanded;
        handleOfflineOrInvalid(errorText(err, 'Host device is offline or unreachable.'));
        restorePanelAndFocus(savedExpanded, savedFocus);
      } finally {
        pollInFlight = false;
      }
    }

    function rejectValidation(message) {
      lastActionError = message;
      schedulePostControlsSync(detailsExpanded, captureFocus() || preInteractionFocus);
      throw new Error(message);
    }

    async function handleCommand(cmd) {
      if (disposed || actionPending) return;
      if (offlineLocked || !supported) {
        rejectValidation('Device is offline or unavailable.');
      }
      if (!cmd || typeof cmd !== 'object') {
        rejectValidation('Invalid command.');
      }

      let outbound;
      if (cmd.action === 'start') {
        if (cmd.review && !reviewAvailable) rejectValidation('Independent review unavailable. Clear the checkbox to continue without review.');
        if (outcomes && (!outcome || blocked)) rejectValidation(readinessEl.textContent);
        const cwd = creating ? '' : typeof cmd.cwd === 'string' ? cmd.cwd.trim() : '';
        if (!creating && (!cwd || !workspaceSet.has(cwd))) {
          rejectValidation('Select a workspace from this device before starting Auto.');
        }
        const accountRef = typeof accountSelect.value === 'string' ? accountSelect.value.trim() : '';
        if (!accountRef || !accountMap.has(accountRef)) {
          const settings = form.querySelector('.theo-auto-settings');
          if (settings) settings.open = true;
          rejectValidation('Select an explicit Codex account before starting Auto.');
        }
        if (cmd.role !== 'build' && cmd.role !== 'design') {
          rejectValidation('Select a valid model role.');
        }
        const prompt = typeof cmd.prompt === 'string' ? cmd.prompt.trim() : '';
        if (!prompt) {
          rejectValidation('Enter a prompt before starting Auto.');
        }
        outbound = {
          action: 'start',
          ...(outcomes && {outcome}),
          accountRef,
          role: cmd.role,
          prompt,
          cwd,
          review: Boolean(cmd.review),
          visual: Boolean(cmd.visual),
          previewUrl: typeof cmd.previewUrl === 'string' ? cmd.previewUrl.trim() : '',
        };
      } else if (cmd.action === 'pause' || cmd.action === 'resume' || cmd.action === 'stop') {
        if (!validId(cmd.jobId)) {
          rejectValidation('Missing valid job ID.');
        }
        outbound = {
          action: cmd.action,
          jobId: cmd.jobId,
        };
      } else {
        rejectValidation('Unsupported command action.');
      }

      const savedFocus = captureFocus() || preInteractionFocus;
      mutationEpoch += 1;
      actionPending = true;
      lastActionError = '';
      if (fleetRoot.dataset) fleetRoot.dataset.busy = 'true';
      if (typeof fleetRoot.setAttribute === 'function') fleetRoot.setAttribute('aria-busy', 'true');
      if (controlsMessage) controlsMessage.textContent = '';

      try {
        const raw = await callRequest(request, outbound);
        actionPending = false;
        if (disposed) return;
        applyResponse(raw, { preserveCollectionsOnOmit: true, fromAction: true });
      } catch (err) {
        actionPending = false;
        if (disposed) return;
        lastActionError = errorText(err, 'Command failed.');
        throw new Error(lastActionError);
      } finally {
        actionPending = false;
        preInteractionFocus = null;
        if (!disposed) {
          if (fleetRoot.dataset) fleetRoot.dataset.busy = 'false';
          if (typeof fleetRoot.removeAttribute === 'function') fleetRoot.removeAttribute('aria-busy');
          schedulePostControlsSync(detailsExpanded, savedFocus);
        }
      }
    }

    function handleInspect({ jobId, taskId }) {
      if (disposed || actionPending || offlineLocked || !currentJob || currentJob.jobId !== jobId) return;
      const task = currentJob.tasks.find((item) => item.taskId === taskId);
      if (!task) return;
      inspectedRef = { jobId, taskId };
      renderInspect();
    }

    function handleSteer({ jobId, taskId }) {
      if (disposed || actionPending || offlineLocked || !currentJob || currentJob.jobId !== jobId) return;
      const threadId = currentJob.tasks?.find(t=>t.taskId===taskId && t.status==='waiting')?.threadId || currentJob.threadId;
      if (!nonempty(threadId)) {
        if (controlsMessage) controlsMessage.textContent = 'Job thread is not ready yet.';
        return;
      }
      try {
        const maybePromise = openThread(threadId);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.catch((err) => {
            if (!disposed && controlsMessage) {
              controlsMessage.textContent = errorText(err, 'Could not open thread in THEO.');
            }
          });
        }
      } catch (err) {
        if (!disposed && controlsMessage) {
          controlsMessage.textContent = errorText(err, 'Could not open thread in THEO.');
        }
      }
    }

    function onCloseInspect() {
      if (disposed) return;
      clearInspect();
    }

    function onPanelToggle() {
      if (disposed) return;
      syncExpandedFromDom();
    }

    function handleFormClick(event) {
      if (disposed || event.defaultPrevented) return;
      const card = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-role-card]')
        : null;
      if (!card || !form.contains(card)) return;
      const nextRole = card.dataset && card.dataset.roleCard;
      if (nextRole === 'build' || nextRole === 'design') {
        roleSelect.value = nextRole;
        if (!actionPending) {
          lastActionError = '';
        }
        syncFormUi();
      }
    }

    function onPreInteractionCapture(event) {
      if (disposed || actionPending) return;
      syncExpandedFromDom();
      preInteractionFocus = captureFocus();
      const tgt = event && event.target;
      const isRoleTarget = Boolean(tgt && typeof tgt.closest === 'function' && tgt.closest('[data-role-card]'));
      const isCheckTarget = tgt === reviewCheckbox || tgt === visualCheckbox ||
        Boolean(tgt && typeof tgt.closest === 'function' && tgt.closest('.theo-auto-fleet__check'));
      if (!isRoleTarget && !isCheckTarget) {
        syncFormUi();
      }
    }

    function onUserInputClearError(event) {
      const tgt = event && event.target;
      if (tgt === projectInput) {
        // A renamed proposal is an explicit destination even if the scope changes.
        edits.projectName = projectInput.value;
        edits.cwd = cwdSelect.value = NEW_PROJECT;
      }
      if (tgt === reviewCheckbox) edits.explicitReview = explicitReview = true;
      if (tgt === parallelInput) edits.parallel = parallelInput.checked;
      if (options.draft && tgt === cwdSelect) {
        options.draft.cwd = cwdSelect.value;
        cwdSelect.querySelector('option:disabled')?.remove();
      }
      if (options.draft && tgt === accountSelect) options.draft.account = accountSelect.value;
      if (tgt === roleBuildRadio || tgt === roleDesignRadio) {
        if (tgt.checked && (tgt.value === 'build' || tgt.value === 'design')) {
          roleSelect.value = tgt.value;
        }
      }
      if (!reviewAvailable && !reviewCheckbox.checked) reviewCheckbox.disabled = true;
      if (!actionPending) {
        lastActionError = '';
      }
      syncFormUi();
    }

    syncFormUi();

    fleetRoot.addEventListener('click', onPreInteractionCapture, true);
    fleetRoot.addEventListener('submit', onPreInteractionCapture, true);
    closeInspectBtn.addEventListener('click', onCloseInspect);
    panelTarget.addEventListener('toggle', onPanelToggle, true);
    form.addEventListener('click', handleFormClick);
    form.addEventListener('input', onUserInputClearError);
    form.addEventListener('change', onUserInputClearError);

    if (options.draft) {
      const draft = options.draft;
      promptTextarea.value = draft.prompt || '';
      roleSelect.value = draft.role || 'build';
      visualCheckbox.checked = !!draft.visual;
      reviewCheckbox.checked = !!draft.review;
      previewInput.value = draft.previewUrl || '';
      controlsHandle.update({supported:true,job:null,busy:true});
    }
    const pollTimer = setInterval(pollState, POLL_INTERVAL_MS);
    pollState();

    function dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(pollTimer);
      fleetRoot.removeEventListener('click', onPreInteractionCapture, true);
      fleetRoot.removeEventListener('submit', onPreInteractionCapture, true);
      closeInspectBtn.removeEventListener('click', onCloseInspect);
      panelTarget.removeEventListener('toggle', onPanelToggle, true);
      form.removeEventListener('click', handleFormClick);
      form.removeEventListener('input', onUserInputClearError);
      form.removeEventListener('change', onUserInputClearError);
      controlsHandle.dispose();
      if (mounts.get(element) === dispose) {
        mounts.delete(element);
        element.replaceChildren();
      }
    }

    mounts.set(element, dispose);
    return { dispose, refresh:pollState };
  }

  function rankServers(rows, preferred) {
    const cost = row => {
      const load = row.state?.load;
      return [row.state?.supported ? 0 : 1, row.busy ? 1 : 0, load?.version === 1 ? 0 : 1,
        load?.running ?? row.running ?? 0, (load?.cpu ?? 50) + (100 - (load?.free ?? 50)),
        row.id === preferred ? 0 : 1];
    };
    return rows.slice().sort((a,b) => {
      const x = cost(a), y = cost(b);
      for (let i=0; i<x.length; i++) if (x[i] !== y[i]) return x[i]-y[i];
      return a.id.localeCompare(b.id);
    });
  }

  function eligible(row, input) {
    const s = row.state;
    const creating = !!input.outcome?.projectName;
    return s?.supported && !row.busy && (!input.outcome || s.outcomeVersion === 1) &&
      (creating ? input.cwd === '' : s.workspaces?.includes(input.cwd)) &&
      s.accounts?.some(a => a.ref === input.accountRef) &&
      (!s.load || s.load.eligible?.includes(input.accountRef)) &&
      (!input.review || canReview(s, input.accountRef));
  }

  function matchServers(rows,original,project,input) {
    const anchor = rows.find(d => d.id === original);
    const baseline = anchor?.state?.load?.baseline;
    return rankServers(rows,original).filter(row => {
      if (row.id === original) return eligible(row,input);
      const local = row.state?.load?.projects?.filter(w => w.id === project?.id);
      return !!baseline && local?.length === 1 && row.state.load.baseline === baseline &&
        eligible(row,{...input,cwd:local[0].path});
    });
  }

  function bind({ devices, request, queue, connected, locked, openThread, context = () => ({}) }) {
    const details = document.getElementById('theo-auto');
    const hosts = document.getElementById('auto-host');
    const controls = document.getElementById('auto-controls');
    const note = document.getElementById('auto-route');
    if (!details || !hosts || !controls) return;
    const label = hosts.parentElement;
    const retry = document.getElementById('auto-retry');
    if (note && retry) retry.before(note);
    else if (note) details.insertBefore(note,controls);
    retry?.addEventListener('click', () => active?.refresh());
    let active, serial = 0, pending = false;
    const drafts = new Map();
    const owners = new Map();
    const entry = document.getElementById('btn-composer-orchestrate')?.querySelector('span');
    const ownerKey = key => 'theo.orchestration.owner.v1.' + key;
    function updateEntry() {
      if (!entry) return;
      const key = context().threadId || 'new';
      let hasJob = owners.has(key);
      try { hasJob ||= !!localStorage.getItem(ownerKey(key)); } catch {}
      entry.textContent = hasJob ? 'View job' : 'Orchestrate';
    }
    const hint = text => { if (note && note.textContent !== text) note.textContent = text; };
    const name = d => d?.name || d?.deviceName || d?.id || 'server';
    const list = () => devices().filter(d => d?.id && d.id !== 'auto');
    const current = n => n === serial && details.open && !locked();
    function display(rows, pin) {
      const options = [new Option('Automatic','auto')];
      for (const d of rows) {
        const status = false === d.online ? 'Offline' : d.error ? 'Unreachable' :
          !d.state ? 'Checking' : !d.state.supported ? 'Update required' :
          d.busy ? 'Busy' : 'Ready';
        const count = d.state?.load?.running ?? d.running;
        options.push(new Option(name(d)+' · '+status+(count ? ' · '+count+' running' : ''),d.id));
      }
      if (pin !== 'auto' && !rows.some(d => d.id === pin)) options.push(new Option(pin+' · Offline',pin));
      const key = JSON.stringify(options.map(o => [o.value,o.text]));
      if (hosts.dataset.list !== key) {
        hosts.replaceChildren(...options);
        hosts.dataset.list = key;
      }
      hosts.value = pin;
    }

    function open() {
      const n = ++serial;
      active?.dispose();
      active = null;
      if (!current(n)) return;
      const ctx = context();
      const key = ctx.threadId || 'new';
      const storageKey = ownerKey(key);
      let owner = owners.get(key);
      try { owner = JSON.parse(localStorage.getItem(storageKey)) || owner; } catch {}
      function remember(next) {
        owner = next;
        if (next) owners.set(key,next); else owners.delete(key);
        try {
          if (next) localStorage.setItem(storageKey,JSON.stringify(next));
          else localStorage.removeItem(storageKey);
        } catch {}
        updateEntry();
      }
      let home, target, jobServer, resultId, revision = 0;
      const draftKey = 'theo.orchestration.draft.v1.' + key;
      let draft = drafts.get(key);
      try { draft ||= JSON.parse(localStorage.getItem(draftKey)); } catch {}
      if (!draft || typeof draft !== 'object') draft = {};
      const saveStatus = document.getElementById('auto-save-status');
      if (saveStatus) saveStatus.textContent = draft.prompt !== undefined ? 'Draft restored' : '';
      const pin = () => hosts.value || 'auto';
      display(list(),draft.pin || 'auto');
      hosts.disabled = !!owner || pending;
      if (retry) retry.hidden = true;
      hint('Checking paired servers…');
      const form = () => controls.querySelector('form');
      const selected = () => form()?.elements;
      async function probe(d, query) {
        if (false === d.online) return {...d,error:true};
        try {
          const state = await request(d.id,{action:'state',...query});
          return {...d,state,busy:!!(state.job && !state.job.terminal) || state.load?.slots === 0};
        } catch (err) {
          const cause = errorText(err,'Status check failed.');
          const error = /timeout|timed out/i.test(cause) ? 'Status check timed out.' :
            /ws_closed|ws_not_open|fetch|network/i.test(cause) ? 'Connection interrupted.' :
            cause === 'Waiting for fresh THEO state' ? 'Refreshing server status.' : cause.slice(0,180);
          return {...d,error};
        }
      }
      let confirmedHistory;
      async function originalHost(input) {
        const {queueId,id,jobId}=owner;
        if(!id||!jobId)throw Error('Waiting for the original queue receipt.');
        const live=await request(id,{action:'state',intentId:queueId});
        if(!current(n)||queueId!==owner?.queueId||live.load?.receipt!==jobId)
          throw Error('Checking the original job.');
        if(live.job?.jobId!==jobId){
          if(live.load.completedReceipt!==jobId)throw Error('Waiting for the original server to confirm completion.');
          remember(null);hosts.disabled=false;
          return {supported:true,job:null,reason:'The original run ended.'};
        }
        jobServer=target=id;
        if(live.job.terminal&&!live.load.unresolved){
          remember(null);hosts.disabled=false;
          return live;
        }
        const recovery=confirmedHistory?.queueId===queueId?confirmedHistory.recovery:live.job.recovery;
        if(input){
          if(input.action!=='stop'||input.jobId!==jobId)throw Error('Stale job control.');
          const result=await request(id,{action:'stop',jobId});
          if(!current(n)||owner?.queueId!==queueId||result.job?.jobId!==jobId)
            throw Error('Checking Stop on the original server.');
          return result;
        }
        hint('Checking the original server directly.');
        return {...live,job:{...live.job,terminal:false,waiting:true,recovery}};
      }
      async function queueView(status) {
        if (!current(n) || !owner?.queueId || (!status.missing && status.id !== owner.queueId))
          throw Error('Checking the current run.');
        if(status.missing){
          if(owner.jobId)return originalHost();
          const id=owner.queueId;
          status=await queue({action:'resolve',id});
          if(!current(n)||owner?.queueId!==id||status.id!==id||status.missing)
            throw Error('Waiting for the original queue receipt.');
        }
        const recovery=status.recovery?.version===3 ? status.recovery : undefined;
        if (recovery && status.jobId && status.deviceId) {
          const queueId=owner.queueId;
          const server=list().find(d=>d.id===status.deviceId);
          const label=server ? name(server) : owner.name || 'the original server';
          if (owner.jobId && owner.jobId!==status.jobId) throw Error('The original job could not be confirmed.');
          jobServer=target=status.deviceId;
          remember({queueId,id:target,jobId:status.jobId,name:label});
          const row=await probe(server || {id:target,online:false},{intentId:queueId});
          if (!current(n)||owner?.queueId!==queueId) throw Error('Updating the current run.');
          confirmedHistory={queueId,jobId:status.jobId,recovery};
          const live=row.state;
          const matched=live?.load?.receipt===status.jobId && live.job?.jobId===status.jobId;
          if (status.terminal || (matched && live.job.terminal && !live.load.unresolved)) {
            remember(null);
            hosts.disabled=false;
            hint('Last run on '+label);
            if (matched && live.job.terminal) return {...live,job:{...live.job,recovery}};
            return {supported:true,reason:'The original run ended. Reconnect to inspect its result.',
              job:{jobId:status.jobId,status:({cancelled:'Stopped',blocked:'Blocked'})[status.phase]||'Run ended',terminal:true,tasks:[],recovery}};
          }
          const stopping=recovery.stopRequested || live?.job?.status==='Stop requested' && matched;
          if (matched && !live.job.terminal) {
            hint('Running on '+label);
            return {...live,job:{...live.job,recovery:{...recovery,stopRequested:stopping},
              status:stopping?'Stop requested':live.job.status}};
          }
          const title=stopping?'Stop requested':'Waiting for '+(recovery.pinned?'pinned server · ':'')+label;
          hint(title);
          return {supported:true,reason:'Checking the original job on '+label+'. No replacement will start.',
            job:{jobId:status.jobId,status:title,terminal:false,tasks:[],waiting:true,recovery}};
        }
        const phase = status.phase;
        if (status.missing || status.terminal) {
          remember(null);
          hosts.disabled = false;
          const reason = {cancelled:'Queue cancelled.',expired:'Queue expired after 30 minutes.',
            blocked:'Could not confirm a start. Inspect the original server before retrying.',
            finished:'The queued job ended.'}[phase] || 'No queued job found.';
          hint(reason);
          return {supported:true,job:null};
        }
        if (status.jobId && status.deviceId) {
          jobServer = target = status.deviceId;
          remember({id:target,jobId:status.jobId,name:name(list().find(d=>d.id===target))});
          return read();
        }
        const waiting = phase === 'waiting' || phase === 'paused';
        const title = recovery?.stopRequested ? 'Stop requested' : waiting ? 'Waiting for a server' : 'Confirming start on '+name(list().find(d=>d.id===status.deviceId));
        const reason = waiting ? 'Will start automatically when a matching server is free. Expires at '+
          new Date(status.expires).toLocaleTimeString()+'.' : 'Checking the original server before enabling job controls.';
        hint(title);
        return {supported:true,reason,job:{jobId:status.id,status:title,recovery,waiting:!waiting,paused:phase==='paused',terminal:false,tasks:[]}};
      }
      async function read() {
        if (!current(n)) throw Error('Reopen Orchestrate to continue.');
        if (owner?.queueId) {
          const id=owner.queueId;
          let status;
          try {status=await queue({action:'status',id});}
          catch(err){
            if(current(n)&&owner?.queueId===id&&owner.jobId)return originalHost();
            throw err;
          }
          if(owner?.queueId!==id)throw Error('Updating the current run.');
          return queueView(status);
        }
        const stamp = revision;
        const rows = await Promise.all(list().map(d => probe(d,{
          ...(ctx.deviceId === d.id ? {threadId:ctx.threadId} : {}),
          ...(owner?.id === d.id ? {intentId:owner.intentId,sentAt:owner.at} : {}),
          role:selected()?.role.value, visual:selected()?.visual.checked
        })));
        if (!current(n) || stamp !== revision) throw Error('Updating server selection…');
        display(rows,pin());
        const ranked = rankServers(rows,ctx.deviceId);
        const fixed = pin() !== 'auto';
        const source = rows.find(d => d.id === ctx.deviceId);

        // Only Settings monitors an unclaimed server job. Opening this
        // composer must never attach someone else's run to the current chat.
        const monitor = details.parentElement?.id === 'auto-settings-slot' && !home &&
          ranked.find(d => (!fixed || d.id === pin()) && d.state?.job && !d.state.job.terminal);
        const chosen = owner ? rows.find(d => d.id === owner.id) : monitor ||
          (fixed ? rows.find(d => d.id === pin()) :
            rows.find(d => d.id === (home || draft.deviceId) && d.state?.workspaces?.includes(draft.cwd)) ||
            (ctx.cwd && source?.state?.workspaces?.includes(ctx.cwd) ? source : ranked[0]));
        if (!chosen?.state) {
          const failed = chosen || (!fixed && !owner && (rows.find(d => d.error && d.online !== false) || rows[0]));
          const server = failed ? name(failed) : owner?.name || owner?.id || (fixed ? pin() : '');
          const reason = false === failed?.online ? 'Offline.' : failed?.error || 'No connection to this server.';
          throw Error(server ? server + ' - ' + reason : 'Connect a paired server to run this task.');
        }
        const s = chosen.state;
        if (owner && !owner.jobId && !s.load?.receipt) {
          if (!s.load || s.load.rejectedIntent!==owner.intentId) throw Error('Checking whether the original server accepted Start.');
          remember(null);
        }
        if (owner && (owner.jobId || s.load?.receipt) && s.job?.jobId !== (owner.jobId || s.load.receipt)) {
          remember(null);
          throw Error('The earlier run ended. Updating server status…');
        }
        target = chosen.id;
        jobServer = chosen.id;
        if (s.job && !s.job.terminal && (owner || monitor)) {
          if (owner) remember({id:chosen.id,name:name(chosen),jobId:s.job.jobId});
          hosts.disabled = true;
          hint('Running on '+name(chosen));
          return s;
        }
        if (owner) resultId = owner.jobId || s.load?.receipt;
        else if (s.job?.origin && ctx.threadId === s.job.origin) resultId = s.job.jobId;
        if (owner) remember(null);
        hosts.disabled = pending;
        home = chosen.id;
        const sessionAccount = chosen.id === ctx.deviceId ? s.load?.accountRef : source?.state?.load?.accountRef;
        const automatic = s.accounts?.find(a => a.label?.includes('Most available quota'));
        const soleAccount = s.outcomeVersion === 1 && s.accounts?.length === 1 ? s.accounts[0]?.ref : '';
        const accountRef = draft.account || (s.accounts?.some(a => a.ref === sessionAccount) && sessionAccount) ||
          automatic?.ref || soleAccount;
        const cwd = chosen.id === ctx.deviceId ? ctx.cwd : '';
        hint(name(chosen) + (s.load?.unresolved ? ' / Waiting for the previous worker to stop' :
          chosen.busy ? ' / Busy' : ' / Connected'));
        const projects = (Array.isArray(ctx.projects) ? ctx.projects : [])
          .filter(p => !p?.deviceId || p.deviceId === chosen.id);
        const showResult = (resultId && s.job?.jobId === resultId) || details.parentElement?.id === 'auto-settings-slot';
        return {...s,job:showResult && s.job?.terminal ? s.job : null,
          reason:showResult ? s.reason : '',defaults:{cwd,accountRef,projects}};
      }
      async function send(input) {
        if (input.action === 'state') {
          if (retry) {
            retry.disabled = true;
            if (!retry.hidden) hint('Rechecking the server...');
          }
          const slow = setTimeout(() => {
            if (current(n)) hint('Waiting for a server response...');
          }, 4000);
          try {
            const response = await read();
            if (current(n) && retry) retry.hidden = true;
            return response;
          } catch (err) {
            if (current(n) && retry) {
              retry.hidden = false;
              hint(errorText(err,'Server check failed.') + ' Retrying automatically.');
            }
            throw err;
          } finally {
            clearTimeout(slow);
            if (current(n) && retry) retry.disabled = false;
          }
        }
        if (!current(n) || pending) throw Error('Wait for the server check.');
        if (owner?.queueId && (input.jobId === owner.queueId ||
            (input.jobId===owner.jobId && input.action==='stop'))) {
          const id=owner.queueId;
          let status;
          try {status=await queue({action:input.action==='stop'?'cancel':input.action,id});}
          catch(err){
            if(current(n)&&owner?.queueId===id&&owner.jobId&&input.action==='stop')return originalHost(input);
            throw err;
          }
          if(owner?.queueId!==id)throw Error('Updating the current run.');
          if(status.missing&&owner.jobId&&input.action==='stop')return originalHost(input);
          const result = await queueView(status);
          if (!status.recovery && (status.phase==='sent' || status.jobId)) {
            result.reason='Dispatch already began. Wait for confirmation and use the job controls.';
          }
          return result;
        }
        if (!target) throw Error('Wait for the server check.');
        if (input.action !== 'start') {
          if(owner?.jobId && input.jobId!==owner.jobId) throw Error('Stale control. Refresh the run.');
          const result = await request(jobServer,input);
          if (!current(n) || result.job?.jobId!==input.jobId) throw Error('Checking the original job.');
          if (owner?.queueId && confirmedHistory?.queueId===owner.queueId &&
              confirmedHistory.jobId===input.jobId) {
            // Pause and Resume return a local job, without relay history.
            return {...result,job:{...result.job,recovery:confirmedHistory.recovery}};
          }
          if (result.job?.terminal) { resultId = result.job.jobId; remember(null); hosts.disabled = false; }
          return result;
        }
        if (owner) throw Error('Waiting for the original job.');
        pending = hosts.disabled = true;
        const original = target;
        hint('Checking project and worker availability...');
        try {
          const first = await probe(list().find(d=>d.id===original) || {id:original,online:false},{role:input.role,visual:input.visual});
          const project = input.cwd && first.state?.load?.projects?.find(w => w.path === input.cwd);
          // Preserve the accepted graph through the relay. Keep an existing
          // single-worker edit queueable, never flatten a plan or a creation.
          const simple = !input.outcome || (!input.outcome.projectName && !input.outcome.parallel &&
            !input.review && !input.visual && input.outcome.steps.length === 1);
          const candidates = simple && project && pin() === 'auto' && connected?.() && !input.previewUrl ? list() : [{id:original}];
          const rows = project ? await Promise.all(candidates.map(d => probe(d,{
            projectId:project.id, role:input.role, visual:input.visual
          }))) : [first];
          const anchor = rows.find(d => d.id === original);
          const baseline = project && anchor?.state?.load?.baseline;
          if (input.outcome && anchor?.state && anchor.state.outcomeVersion !== 1) {
            throw Error('This server no longer supports the proposed plan. Choose another server.');
          }
          const choices = matchServers(rows,original,project,input);
          if (!current(n)) throw Error('Start cancelled before dispatch.');
          const winner = choices[0];
          if (simple && baseline && connected?.() && queue) {
            const available = matchServers(rows.map(d=>({...d,busy:false})),original,project,input)
              .filter(d=>!d.state.load.unresolved && d.state.load.version===1);
            if (available.length) {
              const id = crypto.randomUUID();
              const candidates = available.map(d=>({id:d.id,cwd:d.id===original ? input.cwd :
                d.state.load.projects.find(w=>w.id===project.id).path}));
              remember({queueId:id});
              const task = {...input,baseline};

              const status = await queue({action:'enqueue',id,pinned:pin()!=='auto',project:project.id,preferred:winner?.id,
                candidates,task});
              if (!status.missing && !status.terminal) clearStartedDraft(input.prompt);
              return queueView(status);
            }
          }
          // An outcome belongs to the host where it was previewed. Cross-host
          // placement is only available to the simple relay task above.
          const direct = input.outcome ? choices.find(row => row.id === original) : winner;
          if (!direct) {
            const reason = anchor?.error || first.error || (input.review && !canReview(anchor?.state,input.accountRef) &&
              (anchor?.state?.reviewReason || 'Review unavailable. Choose another account or server.'));
            throw Error(reason || (anchor?.busy ? 'Server busy. Wait for capacity or choose another server.' :
              'No server can run this project with the selected worker and checks.'));
          }
          const cwd = direct.id === original ? input.cwd : direct.state.load.projects.find(w => w.id === project.id).path;
          const requestId = crypto.randomUUID();
          jobServer = target = direct.id;
          const server = name(list().find(d => d.id === target) || direct);
          remember({id:target,name:server,intentId:requestId,at:Date.now()});
          hint('Starting on '+server);
          const response = await request(target,{...input,cwd,requestId,...(baseline ? {baseline} : {})});
          if (response.job) {
            remember({id:target,name:server,jobId:response.job.jobId});
            clearStartedDraft(input.prompt);
          }
          return response;
        } catch (err) {
          if (current(n)) hint(owner ? 'Checking whether the job started...' : 'Job not started');
          throw err;
        } finally {
          pending = false;
          hosts.disabled = !!owner;
        }
      }
      const handle = mount(controls,{request:send,openThread:id=>{
        if (current(n) && jobServer) openThread(jobServer,id);
      },draft,origin:ctx.threadId,inlineStatus:!!retry});
      const fields = selected();
      form().querySelector('[data-server-slot]').append(label);
      const changed = () => {
        revision++;
        home = null;
        target = null;
        draft.pin = pin();
        draft.account = fields.accountRef.value;

        handle.refresh();
      };
      if (draft.prompt === undefined) fields.prompt.value = draft.prompt = ctx.prompt || '';
      function clearStartedDraft(prompt) {
        if (draft.prompt?.trim() !== prompt) return;
        drafts.delete(key);
        try { localStorage.removeItem(draftKey); } catch {}
        if (current(n) && fields.prompt.value.trim() === prompt) {
          fields.prompt.value = '';
          if (draft.cwd === NEW_PROJECT) fields.cwd.value = draft.cwd = '';
          delete draft.projectName;
          delete draft.parallel;
          if (saveStatus) saveStatus.textContent = '';
        }
      }
      function saveDraft() {
        Object.assign(draft, {deviceId:home || draft.deviceId, pin:pin(), prompt:fields.prompt.value,
          visual:fields.visual.checked, review:fields.review.checked, role:fields.role.value, previewUrl:fields.previewUrl.value});
        drafts.set(key,draft);
        try {
          localStorage.setItem(draftKey,JSON.stringify(draft));
          if (saveStatus) saveStatus.textContent = 'Draft saved';
        } catch {
          if (saveStatus) saveStatus.textContent = 'Saved in this tab only';
        }
      }
      hosts.addEventListener('change',changed);
      form().addEventListener('input',saveDraft);
      form().addEventListener('change',saveDraft);
      active = {refresh:handle.refresh,dispose(){
        hosts.removeEventListener('change',changed);
        form().removeEventListener('input',saveDraft);
        form().removeEventListener('change',saveDraft);
        details.insertBefore(label,controls);
        handle.dispose();
      }};
    }
    details.addEventListener('toggle',open);
    return updateEntry;
  }

  return { mount, bind, chooseWorkspace, rankServers, eligible, matchServers };
});
