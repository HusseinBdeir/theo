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

  // Display order of status groups. Finishing a task alone is not a review verdict.
  const TONES = [
    ['done', 'finished'],
    ['active', 'running'],
    ['waiting', 'waiting'],
    ['paused', 'paused'],
    ['blocked', 'requiring attention'],
    ['failed', 'failed'],
    ['stopped', 'stopped'],
    ['unknown', 'unrecognized'],
  ];
  // Host code -> count group, display label, optional review tone.
  const TASK_STATES = new Map([
    ['correct', ['blocked', 'Changes needed']],
    ['passed', ['done', 'Passed']],
    ['completed', ['done', 'Task finished', 'finished']],
    ['ready', ['waiting', 'Waiting']],
    ['launching', ['active', 'Starting']],
    ['retryable', ['blocked', 'Needs attention']],
  ]);
  // Only unambiguous words are grouped. Anything else stays "unrecognized" rather
  // than being guessed into a group.
  const VOCABULARY = {
    done: ['done', 'complete', 'completed', 'succeeded', 'success', 'successful', 'finished', 'passed', 'checks passed'],
    active: ['running', 'working', 'active', 'started', 'in progress', 'building', 'reviewing', 'executing', 'processing', 'lead working', 'checking'],
    waiting: ['queued', 'pending', 'waiting', 'scheduled', 'not started'],
    paused: ['paused', 'on hold', 'suspended'],
    blocked: ['blocked', 'needs input', 'needs attention', 'awaiting input', 'awaiting approval', 'rate limited', 'stalled', 'stuck', 'correction required'],
    failed: ['failed', 'failure', 'error', 'errored', 'crashed', 'timed out', 'timeout'],
    stopped: ['stopped', 'cancelled', 'canceled', 'aborted', 'skipped', 'killed', 'interrupted'],
  };
  const TONE_BY_WORD = new Map();
  for (const [tone, words] of Object.entries(VOCABULARY)) {
    for (const word of words) TONE_BY_WORD.set(word, tone);
  }

  function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (character) => entities[character]);
  }

  function nonempty(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function validId(value) {
    return nonempty(value) && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
  }

  function plural(count, one, many) {
    return `${count} ${count === 1 ? one : many}`;
  }

  function toneOf(status) {
    const normalized = status.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    if (TASK_STATES.has(normalized)) return TASK_STATES.get(normalized)[0];
    if (TONE_BY_WORD.has(normalized)) return TONE_BY_WORD.get(normalized);
    // "failed: tests" or "blocked (needs review)" lead with a known word.
    const lead = normalized.split(/[\s:;,.()[\]]/, 1)[0];
    return TONE_BY_WORD.get(lead) || 'unknown';
  }

  function jobToneOf(job) {
    if (job.terminal !== true && job.paused === true) return 'paused';
    const tone = toneOf(job.status);
    // An ended job that still reads as running or waiting is contradictory, so
    // claim neither.
    if (job.terminal === true && (tone === 'active' || tone === 'waiting')) return 'unknown';
    return tone;
  }

  function taskLabel(task) {
    return escapeHtml(TASK_STATES.get(task.status.trim().toLowerCase())?.[1] ?? task.status);
  }

  function reviewLabel(task) {
    const role = task.role.trim().toLowerCase();
    if (role === 'visual') return 'Visual · Static screenshots only';
    return role === 'review' ? 'Review' : '';
  }

  function renderSummary(task) {
    return nonempty(task.summary)
      ? `<p class="orchestration-panel__summary">${escapeHtml(task.summary)}</p>`
      : '<p class="orchestration-panel__summary" data-empty>No summary reported yet.</p>';
  }

  function renderResult(task, label, tone) {
    return `<li class="orchestration-panel__result" data-tone="${tone}">
        <div class="orchestration-panel__task-head">
          <strong>${label}</strong>
          <span class="orchestration-panel__state">${taskLabel(task)}</span>
          <span class="orchestration-panel__model">${escapeHtml(task.model)}</span>
        </div>
        ${nonempty(task.summary) ? renderSummary(task) : ''}
      </li>`;
  }

  function renderTask(task, tone, summary) {
    const id = escapeHtml(task.taskId);
    const role = escapeHtml(task.role);
    return `<li class="orchestration-panel__task" data-tone="${tone}">
        <div class="orchestration-panel__task-main">
          <div class="orchestration-panel__task-head">
            <span class="orchestration-panel__dot" aria-hidden="true"></span>
            <strong class="orchestration-panel__role">${role}</strong>
            <span class="orchestration-panel__state">${taskLabel(task)}</span>
          </div>
          <p class="orchestration-panel__model"><span class="orchestration-panel__label">Model</span> ${escapeHtml(task.model)}</p>
          ${summary}
        </div>
        <div class="orchestration-panel__actions orchestration-panel__task-actions">
          <button type="button" data-action="inspect" data-task-id="${id}" aria-label="Inspect ${role} (${id})">Inspect</button>
          <button type="button" data-action="steer" data-task-id="${id}" aria-label="Steer ${role} (${id}) in the job thread">Steer</button>
        </div>
      </li>`;
  }

  function renderPanel({ supported, job, expanded = false }) {
    if (supported === false) return '';
    if (supported !== true || typeof expanded !== 'boolean' ||
        !job || !validId(job.jobId) || !nonempty(job.status) || !Array.isArray(job.tasks)) {
      throw new TypeError('Invalid orchestration panel props');
    }

    const taskIds = new Set();
    const groups = new Map(TONES.map(([tone]) => [tone, []]));
    const items = [];
    const results = [];
    for (const task of job.tasks) {
      if (!task || !validId(task.taskId) || taskIds.has(task.taskId) ||
          !nonempty(task.role) || !nonempty(task.model) || !nonempty(task.status) ||
          typeof task.summary !== 'string') {
        throw new TypeError('Invalid orchestration panel task');
      }
      taskIds.add(task.taskId);
      const tone = toneOf(task.status);
      groups.get(tone).push(task);
      const review = reviewLabel(task);
      const rowTone = review ? TASK_STATES.get(task.status.trim().toLowerCase())?.[2] ?? tone : tone;
      if (review) results.push(renderResult(task, review, rowTone));
      items.push(renderTask(task, rowTone, review ? '' : renderSummary(task)));
    }

    const total = items.length;
    const present = TONES.filter(([tone]) => groups.get(tone).length > 0);
    const jobTone = jobToneOf(job);
    const flags = [];
    if (job.terminal !== true && job.paused === true && toneOf(job.status) !== 'paused') {
      flags.push('<span class="orchestration-panel__flag" data-tone="paused">Paused</span>');
    }
    if (job.terminal === true) {
      flags.push('<span class="orchestration-panel__flag" data-tone="stopped">Ended</span>');
    }

    const headline = total
      ? `${groups.get('done').length} of ${plural(total, 'task', 'tasks')} finished`
      : 'No tasks reported yet';

    let overview = '';
    if (total) {
      const cells = present.flatMap(([tone]) =>
        groups.get(tone).map(() => `<span class="orchestration-panel__cell" data-tone="${tone}"></span>`));
      const spoken = present.map(([tone, label]) => `${groups.get(tone).length} ${label}`).join(', ');
      const legend = present.map(([tone, label]) => {
        const count = groups.get(tone).length;
        const raw = tone === 'unknown'
          ? ` (${Array.from(new Set(groups.get(tone).map((task) => escapeHtml(task.status)))).join(', ')})`
          : '';
        return `<li data-tone="${tone}"><span class="orchestration-panel__swatch" aria-hidden="true"></span>${count} ${label}${raw}</li>`;
      });
      overview = `<div class="orchestration-panel__meter" role="img" aria-label="Task states: ${spoken}">${cells.join('')}</div>
      <ul class="orchestration-panel__legend" aria-label="Task counts by state">${legend.join('')}</ul>`;
    }

    const stuck = [...groups.get('failed'), ...groups.get('blocked')].filter(task => !reviewLabel(task));
    const attention = stuck.length
      ? `<p class="orchestration-panel__attention" data-tone="${toneOf(stuck[0].status)}"><strong>Needs attention:</strong> ${
        stuck.map((task) => {
          const label = taskLabel(task);
          return escapeHtml(task.role) + (label === 'Needs attention' ? '' : ` (${label})`);
        }).join(', ')}</p>`
      : '';
    const reviews = results.length
      ? `<section class="orchestration-panel__reviews" aria-label="Review results">
          <h3>Review results</h3>
          <ul>${results.join('')}</ul>
        </section>`
      : '';

    const rec=job.recovery;
    const phases={waiting:'Waiting for a server',sent:'Start sent',running:'Running',paused:'Paused',
      cancelled:'Cancelled',expired:'Expired',finished:'Run ended',blocked:'Needs attention'};
    const steps={build:'Build',design:'Design',review:'Review',visual:'Visual check'};
    const history=rec?.version===3 && Array.isArray(rec.events) ? rec.events.slice(-32)
      .filter(e=>e && Object.hasOwn(phases,e.phase)).map(e=>{
        const label=e.stopRequested && ['running','sent','waiting','paused'].includes(e.phase)?'Stop requested':phases[e.phase];
        const time=Number.isSafeInteger(e.at) && e.at>0?new Date(e.at).toLocaleTimeString():'';
        return '<li>'+escapeHtml([time,label,Object.hasOwn(steps,e.step)?steps[e.step]:''].filter(Boolean).join(' · '))+'</li>';
      }).join('') : '';
    const lastStep=history && Object.hasOwn(steps,rec.step) ? steps[rec.step] : '';
    return `<section class="orchestration-panel" aria-label="Auto job" data-tone="${jobTone}">
      <div class="orchestration-panel__head">
        <div class="orchestration-panel__progress" role="status">
          <strong class="orchestration-panel__job-status" data-tone="${jobTone}">${escapeHtml(job.status)}</strong>
          ${flags.join('')}
          <span class="orchestration-panel__headline">${headline}</span>
        </div>
        <div class="orchestration-panel__actions orchestration-panel__job-actions">
          <button type="button" data-action="pause" aria-label="Pause orchestration">Pause</button>
          <button type="button" data-action="stop" data-tone="failed" aria-label="Stop orchestration">Stop</button>
        </div>
      </div>
      ${lastStep ? '<p class="orchestration-panel__headline">Last confirmed step · '+lastStep+'</p>' : ''}
      ${nonempty(job.cwd) ? '<p class="orchestration-panel__summary">'+escapeHtml(job.cwd)+'</p>' : ''}
      ${nonempty(job.buildId) ? '<p class="orchestration-panel__summary">Build '+escapeHtml(job.buildId.slice(0,12))+'</p>' : ''}
      ${overview}
      ${attention}
      ${reviews}
      <details${expanded ? ' open' : ''}>
        <summary>Task details <span class="orchestration-panel__summary-count">${plural(total, 'task', 'tasks')}</span></summary>
        ${history ? '<h3>Run history</h3><ol>'+history+'</ol>' : ''}
        ${total ? `<ol class="orchestration-panel__tasks">${items.join('')}</ol>` : '<p class="orchestration-panel__empty">No tasks reported yet.</p>'}
      </details>
    </section>`;
  }

  function mountPanel(element, props, onAction) {
    if (typeof onAction !== 'function') throw new TypeError('Expected an action callback');
    if (!element || typeof element.addEventListener !== 'function' ||
        typeof element.removeEventListener !== 'function') throw new TypeError('Invalid panel target');
    const { supported, expanded } = props;
    const source = supported === true ? props.job : null;
    const job = source && {
      jobId: source.jobId,
      buildId: source.buildId, cwd: source.cwd,
      status: source.status,
      recovery: source.recovery,
      paused: source.paused === true,
      terminal: source.terminal === true,
      tasks: source.tasks,
    };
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

  function bindReceipts({S,$,isPinLocked,openChatSession}) {
    // The host retains results. Local storage holds only the server pointer,
    // never a copy of a task transcript or its evidence.
    const receipts = $('outcome-receipts');
    const pointer = id => 'theo.orchestration.results.v1.' + id;
    let receiptEpoch = 0, receiptTimer;
    function renderReceipts(deviceId, data, origin) {
      if (!receipts || !origin || origin !== S.prefs.selectedThreadId || isPinLocked()) return;
      const active = data.job?.origin === origin && !data.job.terminal ? data.job : null;
      const results = (Array.isArray(data.results) ? data.results : []).filter(r => r?.origin === origin);
      const jobs = active ? [active,...results.filter(r=>r.jobId!==active.jobId)] : results;
      if (!jobs.length) return;
      try { localStorage.setItem(pointer(origin),deviceId); } catch {}
      const label = job => [job.cwd?.split(/[\\/]/).pop(),job.status].filter(Boolean).join(' · ');
      const summary = receipts.querySelector('summary');
      summary.textContent = label(jobs[0]) + (jobs.length>1 ? ' · '+jobs.length+' jobs' : '');
      const list = receipts.querySelector('div');
      list.replaceChildren();
      for (const job of jobs) {
        const item = document.createElement('article');
        const heading = document.createElement('strong');
        heading.textContent = label(job);
        item.append(heading);
        for (const text of [job.reason,job.summary,job.cwd,job.buildId && 'Build '+job.buildId,
          job.tasks?.map(t=>t.taskId+' · '+t.status).join(' / ')]) {
          if (!text) continue;
          const line = document.createElement('p');
          line.textContent = text;
          item.append(line);
        }
        if (job.threadId) {
          const open = document.createElement('button');
          open.type='button';
          open.className='composer-orchestrate-btn';
          open.textContent='Open worker session';
          open.onclick=()=>{
            const row=S.appState?.rows?.find(r=>r.id===job.threadId && (r.deviceId||S.appState.device?.id)===deviceId);
            if(row) openChatSession(row.id,row.provider);
            else open.textContent='Session unavailable';
          };
          item.append(open);
        }
        list.append(item);
      }
      receipts.hidden=false;
      clearTimeout(receiptTimer);
      if (active) receiptTimer=setTimeout(refreshReceipts,15000);
    }
    async function refreshReceipts() {
      const epoch=++receiptEpoch, origin=S.prefs.selectedThreadId;
      clearTimeout(receiptTimer);
      if (!receipts || !origin || isPinLocked()) return;
      try {
        const deviceId=localStorage.getItem(pointer(origin)) ||
          JSON.parse(localStorage.getItem('theo.orchestration.owner.v1.'+origin))?.id;
        if (!deviceId) return;
        const data=await S.requestAutoJob(deviceId,{action:'state',threadId:origin});
        if (epoch===receiptEpoch) renderReceipts(deviceId,data,origin);
      } catch {
        if (epoch===receiptEpoch) receiptTimer=setTimeout(refreshReceipts,30000);
      }
    }
    function refresh() {
      if (receipts) {
        receipts.hidden=true;
        receipts.open=false;
        receipts.querySelector('div').replaceChildren();
        refreshReceipts();
      }
    };
    return {renderReceipts,refresh};
  }
  return { renderPanel, mountPanel, toneOf, bindReceipts };
});
