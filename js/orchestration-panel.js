(function (createApi) {
  'use strict';

  if (typeof module === 'object' && module.exports) {
    module.exports = createApi();
  } else {
    globalThis.TheoOrchestrationPanel = createApi();
  }
})(function () {
  'use strict';

  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const mounts = new WeakMap();

  function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (character) => entities[character]);
  }

  function nonempty(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function validId(value) {
    return nonempty(value) && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
  }

  function renderPanel({ supported, job, expanded = false }) {
    if (supported === false) return '';
    if (supported !== true || typeof expanded !== 'boolean' ||
        !job || !validId(job.jobId) || !nonempty(job.status) || !Array.isArray(job.tasks)) {
      throw new TypeError('Invalid orchestration panel props');
    }

    const taskIds = new Set();
    const statusCounts = new Map();
    const tasks = [];
    for (const task of job.tasks) {
      if (!task || !validId(task.taskId) || taskIds.has(task.taskId) ||
          !nonempty(task.role) || !nonempty(task.model) || !nonempty(task.status) ||
          typeof task.summary !== 'string') {
        throw new TypeError('Invalid orchestration panel task');
      }
      taskIds.add(task.taskId);
      statusCounts.set(task.status, (statusCounts.get(task.status) || 0) + 1);
      const id = escapeHtml(task.taskId);
      const role = escapeHtml(task.role);
      tasks.push(`<li class="orchestration-panel__task">
        <div><strong>${role}</strong> · ${escapeHtml(task.model)} · ${escapeHtml(task.status)}</div>
        <p>${escapeHtml(task.summary)}</p>
        <div class="orchestration-panel__actions">
          <button type="button" data-action="inspect" data-task-id="${id}" aria-label="Inspect ${role} (${id})">Inspect</button>
          <button type="button" data-action="steer" data-task-id="${id}" aria-label="Steer ${role} (${id})">Steer</button>
        </div>
      </li>`);
    }

    const progress = Array.from(statusCounts, ([status, count]) => `${count} ${escapeHtml(status)}`);
    const taskCount = `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`;
    return `<section class="orchestration-panel" aria-label="Orchestration">
      <div class="orchestration-panel__progress" role="status">
        <strong>${escapeHtml(job.status)}</strong>
        <span>${[taskCount, ...progress].join(' · ')}</span>
      </div>
      <div class="orchestration-panel__actions">
        <button type="button" data-action="pause" aria-label="Pause orchestration">Pause</button>
        <button type="button" data-action="stop" aria-label="Stop orchestration">Stop</button>
      </div>
      <details${expanded ? ' open' : ''}>
        <summary>Task details</summary>
        ${tasks.length ? `<ul class="orchestration-panel__tasks">${tasks.join('')}</ul>` : '<p>No tasks yet.</p>'}
      </details>
    </section>`;
  }

  function mountPanel(element, props, onAction) {
    if (typeof onAction !== 'function') throw new TypeError('Expected an action callback');
    if (!element || typeof element.addEventListener !== 'function' ||
        typeof element.removeEventListener !== 'function') throw new TypeError('Invalid panel target');
    const { supported, expanded } = props;
    const source = supported === true ? props.job : null;
    const job = source && { jobId: source.jobId, status: source.status, tasks: source.tasks };
    const markup = renderPanel({ supported, expanded, job });
    const jobId = job?.jobId;

    mounts.get(element)?.();
    element.innerHTML = markup;
    const panel = element.firstElementChild;

    function handleClick(event) {
      const button = event.target?.closest?.('button[data-action]');
      if (!button || !panel.contains(button)) return;

      const { action, taskId } = button.dataset;
      if (action === 'pause' || action === 'stop') {
        onAction({ action, jobId });
      } else if ((action === 'inspect' || action === 'steer') && taskId !== undefined) {
        onAction({ action, jobId, taskId });
      }
    }

    // Cleanup releases the listener and leaves the rendered snapshot in place.
    function cleanup() {
      if (mounts.get(element) !== cleanup) return;
      if (panel) element.removeEventListener('click', handleClick);
      mounts.delete(element);
    }

    if (panel) element.addEventListener('click', handleClick);
    mounts.set(element, cleanup);
    return cleanup;
  }

  return { renderPanel, mountPanel };
});
