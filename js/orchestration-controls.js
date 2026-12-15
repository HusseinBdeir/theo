(function (factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./orchestration-panel.js'));
  else globalThis.TheoOrchestrationControls = factory(globalThis.TheoOrchestrationPanel);
})(function (panel) {
  'use strict';
  const mounts = new WeakMap();
  function mount(element, callbacks) {
    if (!element || !callbacks || ['onCommand', 'onInspect', 'onSteer'].some(k => typeof callbacks[k] !== 'function') || !panel) throw new TypeError('Invalid controls dependencies');
    mounts.get(element)?.();
    element.innerHTML = `<section class="orchestration-controls" aria-label="Auto orchestration" hidden>
      <p class="orchestration-controls__message" role="status" aria-live="polite"></p>
      <div class="orchestration-controls__panel"></div>
      <form class="orchestration-controls__form" novalidate>
        <h2>Start an Auto job</h2>
        <label>Prompt<textarea name="prompt" required></textarea></label>
        <label>Absolute git workspace path<input name="cwd" required></label>
        <label>Model role<select name="role"><option value="build">Build</option><option value="design">Design</option></select></label>
        <label><input type="checkbox" name="review" checked> Independent review</label>
        <label><input type="checkbox" name="visual"> Visual review</label>
        <label>Preview URL (optional, loopback HTTP)<input name="previewUrl" type="url" placeholder="http://localhost:3000"></label>
        <button type="submit">Start Auto</button>
      </form>
      <div class="orchestration-controls__actions"><button type="button" data-resume>Resume</button></div>
    </section>`;
    const root = element.firstElementChild, form = root.querySelector('form');
    const message = root.querySelector('.orchestration-controls__message');
    const panelTarget = root.querySelector('.orchestration-controls__panel');
    const resume = root.querySelector('[data-resume]');
    let state = { supported: false, job: null, busy: false }, pending = false, disposed = false, cleanupPanel;
    let renderedJobId;
    function render() {
      root.hidden = state.supported !== true;
      const job = state.job, active = !!job && !job.terminal;
      form.hidden = active;
      form.querySelector('button').disabled = pending || !!state.busy || !!callbacks.blockStart?.();
      resume.hidden = !active || !job.paused || !!job.recovery?.stopRequested || !!job.waiting;
      resume.disabled = pending || !!state.busy;
      message.textContent = state.reason || '';
      const keepOpen = job && job.jobId === renderedJobId && panelTarget.querySelector?.('details')?.open;
      renderedJobId = job?.jobId;
      cleanupPanel?.(); cleanupPanel = null;
      if (state.supported === true && job) {
        cleanupPanel = panel.mountPanel(panelTarget, { supported: true, job }, action => {
          if (pending || state.busy) return;
          if (action.action === 'inspect') callbacks.onInspect({ jobId: action.jobId, taskId: action.taskId });
          else if (action.action === 'steer') callbacks.onSteer({ jobId: action.jobId, taskId: action.taskId });
          else if (!job.terminal && (action.action !== 'pause' || !job.paused)) run(() => callbacks.onCommand(action));
        });
        if (keepOpen) {
          const details = panelTarget.querySelector('details');
          if (details) details.open = true;
        }
        panelTarget.querySelectorAll('button').forEach(button => {
          const action = button.dataset.action;
          if ((action === 'pause' && (job.paused || job.terminal || job.waiting)) ||
              (action === 'stop' && job.terminal) ||
              (job.recovery?.stopRequested && action !== 'inspect')) button.hidden = true;
          button.disabled = pending || !!state.busy;
        });
      } else panelTarget.replaceChildren();
    }
    async function run(fn) {
      if (pending || state.busy || disposed) return;
      pending = true; render();
      try { await fn(); } catch (error) { if (!disposed) message.textContent = error && error.message ? error.message : 'Command failed.'; }
      finally { pending = false; if (!disposed) { const text = message.textContent; render(); if (text && !state.reason) message.textContent = text; } }
    }
    function submit(event) {
      event.preventDefault();
      if (state.supported !== true || state.job && !state.job.terminal || pending || state.busy) return;
      const f = form.elements, cwd = (callbacks.resolveCwd?.() ?? f.cwd.value).trim(), prompt = f.prompt.value.trim();
      const visual = f.visual.checked, previewUrl = visual ? f.previewUrl.value.trim() : '';
      if (!prompt || !(/^(?:[a-zA-Z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+|\/)/.test(cwd))) { message.textContent = 'Enter a prompt and an absolute workspace path.'; return; }
      if (prompt.length > 16000) { message.textContent = 'Enter a task up to 16,000 characters.'; return; }
      if (previewUrl) {
        try { const url = new URL(previewUrl); if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error(); }
        catch (_) { message.textContent = 'Preview URL must be a loopback HTTP URL without credentials, a query or a fragment.'; return; }
      }
      run(() => callbacks.onCommand({ action: 'start', prompt, cwd, role: f.role.value, review: f.review.checked, visual, previewUrl }));
    }
    function resumeJob() { if (state.supported === true && state.job && !state.job.terminal && state.job.paused) run(() => callbacks.onCommand({ action: 'resume', jobId: state.job.jobId })); }
    form.addEventListener('submit', submit); resume.addEventListener('click', resumeJob);
    function dispose() { if (disposed) return; disposed = true; cleanupPanel?.(); form.removeEventListener('submit', submit); resume.removeEventListener('click', resumeJob); if (mounts.get(element) === dispose) { mounts.delete(element); element.replaceChildren(); } }
    mounts.set(element, dispose); render();
    return { update(next) { if (disposed) return; state = next || { supported: false }; render(); }, dispose };
  }
  return { mount };
});
