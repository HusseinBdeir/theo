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
        status: rawJob.status.trim(),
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
      <header class="theo-auto-fleet__header">
        <div class="theo-auto-fleet__heading">
          <span class="theo-auto-fleet__badge">Opt-in Auto</span>
          ${cleanDeviceId ? `<span class="theo-auto-fleet__device">${escapeHtml(cleanDeviceId)}</span>` : ''}
          <p class="theo-auto-fleet__lead">Manual stays the default in THEO. Auto runs one scoped job on the selected host device.</p>
        </div>
      </header>
      <p class="theo-auto-fleet__status" role="status" aria-live="polite">Checking Auto support on host device...</p>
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
        <h3 class="theo-auto-fleet__disclosures-title">Permissions and limits</h3>
        <ul class="theo-auto-fleet__disclosures-list">
          <li><strong>Folder permission:</strong> Auto reads and edits files inside the selected git workspace folder on that device.</li>
          <li><strong>Filtered source excerpts:</strong> Independent review requires verified isolation. Terra receives static screenshots only.</li>
          <li><strong>No automatic correction:</strong> Review and visual findings report back without automatic fix loops; steer manually in THEO to make changes.</li>
          <li><strong>Stale account limits:</strong> Account active markers and quota limits can lag live usage and pause or stop a job when rate-limited.</li>
        </ul>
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

    const controlsHandle = controlsApi.mount(controlsHost, {
      onCommand: handleCommand,
      onInspect: handleInspect,
      onSteer: handleSteer,
    });

    const form = controlsHost.querySelector('form');
    const controlsMessage = controlsHost.querySelector('.orchestration-controls__message');
    const panelTarget = controlsHost.querySelector('.orchestration-controls__panel');

    form.noValidate = true;
    form.innerHTML = `<h2>Start an Auto job</h2>
      <label class="theo-auto-fleet__field">
        <span class="theo-auto-fleet__label">Prompt</span>
        <textarea name="prompt" required></textarea>
      </label>
      <div class="theo-auto-fleet__row">
        <label class="theo-auto-fleet__field">
          <span class="theo-auto-fleet__label">Git workspace</span>
          <select name="cwd" required>
            <option value="" selected>Select workspace</option>
          </select>
        </label>
        <label class="theo-auto-fleet__field">
          <span class="theo-auto-fleet__label">Codex account</span>
          <select name="accountRef" required>
            <option value="" selected>Select account</option>
          </select>
        </label>
      </div>
      <label class="theo-auto-fleet__field">
        <span class="theo-auto-fleet__label">Model role</span>
        <select name="role">
          <option value="build" selected>Build Sol High</option>
          <option value="design">Design Astra High</option>
        </select>
      </label>
      <label class="theo-auto-fleet__check">
        <input type="checkbox" name="review" disabled>
        <span class="theo-auto-fleet__review">Independent Codex review unavailable until this host verifies isolation.</span>
      </label>
      <label class="theo-auto-fleet__check">
        <input type="checkbox" name="visual">
        <span>Optional Terra static screenshots of index.html or local URL pathname (no scripts/server)</span>
      </label>
      <label class="theo-auto-fleet__field">
        <span class="theo-auto-fleet__label">Local preview URL (optional loopback HTTP pathname; blank captures index.html)</span>
        <input name="previewUrl" type="url" placeholder="http://localhost:3000">
      </label>
      <button type="submit">Start Auto</button>`;

    const cwdSelect = form.querySelector('select[name="cwd"]');
    const accountSelect = form.querySelector('select[name="accountRef"]');
    const roleSelect = form.querySelector('select[name="role"]');
    const reviewCheckbox = form.querySelector('input[name="review"]');
    const visualCheckbox = form.querySelector('input[name="visual"]');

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
      const retained = prevValue && workspaceSet.has(prevValue) ? prevValue : '';
      const placeholder = nextWorkspaces.length ? 'Select workspace' : 'No workspaces available';
      const nextKey = `${placeholder}\u0000${nextWorkspaces.join('\u0001')}`;
      if (workspacesRenderKey !== nextKey) {
        workspacesRenderKey = nextKey;
        setOptions(cwdSelect, placeholder, nextWorkspaces.map(ws => [ws, ws]), retained);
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
      reviewAvailable = supported && raw.reviewAvailable === true;
      // Preserve a pending request if the capability disappears. The user can
      // explicitly clear it, but a poll must never silently drop the check.
      reviewCheckbox.disabled = !reviewAvailable && !reviewCheckbox.checked;
      form.querySelector('.theo-auto-fleet__review').textContent = !reviewAvailable
        ? 'Independent Codex review unavailable until this host verifies isolation.'
        : 'Independent Codex review (Astra for Build, Sol for Design)';
      lastStateReason = typeof raw.reason === 'string' ? raw.reason.trim() : '';

      if (!preserveCollections || Array.isArray(raw.workspaces)) {
        syncWorkspaceSelect(normalizeWorkspaces(raw.workspaces));
      }
      if (!preserveCollections || Array.isArray(raw.accounts)) {
        syncAccountSelect(normalizeAccounts(raw.accounts));
      }

      if (!supported) {
        hasLoadedSupported = false;
        currentJob = null;
        clearInspect();
        setBanner(lastStateReason || 'Auto orchestration is not supported on this device.', 'warning');
        controlsHandle.update({ supported: false, job: null, reason: lastStateReason, busy: false });
        restorePanelAndFocus(savedExpanded, savedFocus);
        return;
      }

      hasLoadedSupported = true;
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
      if (hasLoadedSupported) {
        offlineLocked = true;
        supported = true;
        setBanner(text, 'error');
        controlsHandle.update({
          supported: true,
          job: currentJob,
          reason: lastStateReason,
          busy: true,
        });
      } else {
        offlineLocked = true;
        supported = false;
        currentJob = null;
        clearInspect();
        setBanner(text, 'error');
        controlsHandle.update({
          supported: false,
          job: null,
          reason: text,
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
        const cwd = typeof cmd.cwd === 'string' ? cmd.cwd.trim() : '';
        if (!cwd || !workspaceSet.has(cwd)) {
          rejectValidation('Select a workspace from this device before starting Auto.');
        }
        const accountRef = typeof accountSelect.value === 'string' ? accountSelect.value.trim() : '';
        if (!accountRef || !accountMap.has(accountRef)) {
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

    function handleSteer({ jobId }) {
      if (disposed || actionPending || offlineLocked || !currentJob || currentJob.jobId !== jobId) return;
      if (!nonempty(currentJob.threadId)) {
        if (controlsMessage) controlsMessage.textContent = 'Job thread is not ready yet.';
        return;
      }
      const threadId = currentJob.threadId;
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

    function onPanelClickCapture(event) {
      if (disposed) return;
      const summary = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('summary')
        : null;
      if (!summary || !panelTarget.contains(summary)) return;
      const details = panelTarget.querySelector('details');
      if (!details || !details.contains(summary)) return;
      const openBefore = isDetailsOpen(details);
      Promise.resolve().then(() => {
        if (disposed || !panelTarget.contains(details)) return;
        if (event.defaultPrevented) {
          detailsExpanded = isDetailsOpen(details);
          return;
        }
        const openAfter = isDetailsOpen(details);
        if (openAfter === openBefore) {
          setDetailsOpen(details, !openBefore);
          detailsExpanded = !openBefore;
        } else {
          detailsExpanded = openAfter;
        }
      });
    }

    function onPreInteractionCapture() {
      if (disposed || actionPending) return;
      syncExpandedFromDom();
      preInteractionFocus = captureFocus();
    }

    function onUserInputClearError() {
      if (!reviewAvailable && !reviewCheckbox.checked) reviewCheckbox.disabled = true;
      if (!actionPending) {
        lastActionError = '';
      }
    }

    fleetRoot.addEventListener('click', onPreInteractionCapture, true);
    fleetRoot.addEventListener('submit', onPreInteractionCapture, true);
    closeInspectBtn.addEventListener('click', onCloseInspect);
    panelTarget.addEventListener('toggle', onPanelToggle, true);
    panelTarget.addEventListener('click', onPanelClickCapture, true);
    form.addEventListener('input', onUserInputClearError);
    form.addEventListener('change', onUserInputClearError);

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
      panelTarget.removeEventListener('click', onPanelClickCapture, true);
      form.removeEventListener('input', onUserInputClearError);
      form.removeEventListener('change', onUserInputClearError);
      controlsHandle.dispose();
      if (mounts.get(element) === dispose) {
        mounts.delete(element);
        element.replaceChildren();
      }
    }

    mounts.set(element, dispose);
    return { dispose };
  }

  function bind({ devices, request, locked, openThread }) {
    const details = document.getElementById('theo-auto');
    const hosts = document.getElementById('auto-host');
    const controls = document.getElementById('auto-controls');
    if (!details || !hosts || !controls) return;
    let active;
    function refresh() {
      active?.dispose();
      active = null;
      controls.replaceChildren();
      const deviceId = hosts.value;
      if (!details.open || !deviceId || locked()) return;
      active = mount(controls, {
        deviceId,
        request(input) {
          if (!details.open || hosts.value !== deviceId || locked()) throw Error('Reopen Auto to continue.');
          return request(deviceId, input);
        },
        openThread(id) {
          if (!locked() && id && hosts.value === deviceId) openThread(deviceId, id);
        }
      });
    }
    hosts.addEventListener('change', refresh);
    details.addEventListener('toggle', () => {
      if (details.open) {
        const rows = devices().filter(d => d?.id && d.id !== 'auto');
        hosts.replaceChildren(new Option(rows.length ? 'Select a computer' : 'No paired computers', ''));
        for (const d of rows) hosts.add(new Option(d.name || d.deviceName || d.id, d.id));
        if (rows.length === 1) hosts.value = rows[0].id;
      }
      refresh();
    });
  }

  return { mount, bind };
});
