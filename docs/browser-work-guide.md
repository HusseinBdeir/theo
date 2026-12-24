# Independent browser checks

Browser work shows what THEO is doing in a separate browser for your session. It can check a public page, use a signed-in site or run browser tests. Your own tabs stay untouched. Ask for the result in your thread. Open Pulse or the release panel to see tasks across sessions on the paired PC.

In the thread, select the status row for details and any reason the PC supplied. Completed tasks fold into one line. Use the Ã— to dismiss a single completed task. If several tasks are listed, expand the row to dismiss them individually. Dismissal hides a result locally.

**Hide progress** leaves the task running. **Cancel task** asks the PC to stop only that task. New problems reopen the details. If the reply is lost, reconnect to check the last state. A stale status cannot confirm that a task has stopped.

PWA Speed keeps its own selection, schedule and cancel command. Ready counts describe verified builds. Only completed measurements count toward results. During a release a changing app waits until the deployment settles. Quiet Host, low capacity or protected timing may delay a check. The scheduler automatically rechecks the same run.

Open **Tasks & Outline** in the Inspector for this thread and review its test and page check results. A later pass resolves earlier failures of the same named test on this PC in that thread. Those attempts remain in the one-hour history. Live checks can be cancelled from browser activity. A possible write with no confirmation stays in the conversation. Check the actual record before repeating it.

## Local callers

For an authorized HTTP status request use `checkPublicStatus(urls)` from `scripts/browser-work.mjs`. This sends HEAD with no cookies, redirect following or retry. A status code cannot verify rendering or signed-in access.

For a public rendering task use a trusted local callback. Keep related pages together. Separate unrelated tasks.

```js
import { withBrowserWork } from './scripts/browser-work.mjs';
const titles = await withBrowserWork(urls, async (pages, signal) => {
  signal.throwIfAborted();
  return Promise.all(pages.map(page => page.title()));
}, { threadId, readOnly: true, waitMs: 120000, onStatus: event => console.log(event.state) });
```

For an isolated automated test use `withBrowserWork(urls, inspect, { threadId, testKey: 'theo/composer/mode-switch' })`. Reuse the same case name across retries and include the project and variant. Give unrelated cases different names. Never put private data in the key. A test key implies read-only access to external systems. Use it only for disposable fixtures with no real side effects. Use `readOnly: true` for page inspections. Unmarked callbacks are treated as potential writes. These options describe trusted code and do not enforce network isolation.

When a test deliberately fails a browser job to verify cleanup, use `isolateBrowserReceipts(t)` in `test/browser-work.test.mjs`. It keeps simulated outcomes in a temporary directory while the real browser queue and quiet periods still apply. Assert the expected error and cleanup in the test runner. Keep ordinary checks and any possible external actions on the normal reporting path.

The wait limit covers admission. Use bounded navigation and action waits inside callbacks. The callback receives fresh pages in a disposable context. Cleanup closes that context, including its popups. The last local user closes the headless process. A failed callback is never replayed. Honor the signal at each safe step and keep credentials and private evidence out of logs.

Signed-in jobs keep their place while ordinary suites finish. A public job arriving during an incompatible suite also waits for exclusive access. Eligible public jobs can still pair on a compatible host. Release, quiet and resource restrictions can set a job aside until those conditions clear.

For a signed inspection, pass `{ readOnly: true }` to `withTheoCheck` or `{ signedIn: true, readOnly: true }` to `withBrowserWork`. Leave `waitMs` unset to keep one reservation through a release. The Hub allows ten minutes for ordinary waiting and up to thirty extra minutes total while a heavy suite, heavy waiter or release leader blocks admission. It checks again every 100 ms. Multiple releases share that allowance. The hard limit is forty minutes. Quiet periods, protected timing, low memory and other browser users still consume ordinary wait time.

Public checks default to two minutes. Unmarked signed callbacks and submissions keep the ten-minute limit. A supplied `waitMs` is a strict limit of at most ten minutes, even during releases. A signed read through `runBrowserTask` has the same release allowance unless the request or options set a wait. The shorter explicit limit wins. The absolute task deadline and cancellation still apply. Never extend an approval. Leave writes on the receipt-aware path.

Keep the calling process alive for admission, navigation and cleanup. The original callback starts once when eligible. If its process exits, the originating thread owns the interrupted check. Open **Browser checks** in that thread’s inspector and confirm scope before starting a new check. The Hub cannot restore a callback. A `BROWSER_NOT_ADMITTED` error means that attempt never opened a page. It says nothing about login state or an earlier uncertain action. Report the blocking reason and check receipts before any further submission.

Use the installed `withTheoCheck` helper for signed-in work. PowerShell's `Invoke-TheoBackgroundCheck` delegates to it. Only inspect the fresh pages provided. Pause on missing sign-in. After access returns verify the destination and account again. For an uncertain write, verify the receipt or record before submitting anything. A cancellation cannot undo a submitted action.

## Recovering a signed-in task

Use `runBrowserTask(request, handlers, options)` in a trusted local adapter. Supply `intent` (status, render, signed-read or submit), `urls`, `threadId` and an absolute millisecond `deadlineAt`. For a signed read provide `accountKey` and an `account(pages, signal)` check. For a submission, set the optional request field `actionType` to `payment`, `form` or `save` for specific verification instructions. Other values use the generic submission message. A submit also needs a stable `recordKey` and a read-only `receipt(pages, recordKey, signal)` check. Treat unavailable or inconclusive results as unknown. Only an authoritative absent result permits the single call to `perform(pages, signal, recordKey)`. Use a server idempotency key when available. An already confirmed receipt returns without submitting again.

Resume explicitly with the same scope after sign-in. An origin change stops the task. The local adapter must verify the intended record and action. No page content can authorize them. A host without managed signed-in admission cannot start these requests.

## Host setup

Use the updated Hub and ISABI slot helper on the same PC. A host missing the slot helper cannot run Speed. Restore the helper before retrying. The pilot permits compatible public checks to share up to two light seats. The pilot stage shares public seats. The signed stage adds managed sign-in access. The protected stage adds Speed checks at trial boundaries. Timing stays exclusive. A queued signed-in action may time out while a release owns the host. Check the task status before retrying. Existing suites keep their own isolated profiles. Never open visible browser windows or attach to the owner's personal profile.

Run `node --test test/browser-work.test.mjs test/pwa-speed-transport.test.cjs` with `THEO_HUB_ROOT` and `ISABI_APP_SRC` set to matching sources when testing before installation. Run `node scripts/verify_deploy_gate_sharing.cjs` for the nested release gates.

## Evidence for the single-PC pilot

On 20 December 2026, P tested the same local 300 ms response and isolated headless input in alternating serial and paired runs on AC power. Start time runs from submission of the two jobs to admission of the second job. It includes the time that job spent waiting for the first in serial runs. Navigation measures the DOMContentLoaded event separately. The historical nine-app wait of 306 seconds was a scheduler delay.

Only two compatible public jobs may overlap. The results below cover 30 complete matched pairs on each implementation, with 60 navigations in each arm. The upstream baseline has no public helper. Each comparison therefore uses serial execution of the same helper, browser and fixture on the same host.

- Earlier local candidate b59ed7e. Median start fell from 1,310 to 75 ms and p95 from 2,603 to 99 ms. Median navigation went from 319.7 to 321.2 ms and p95 from 326.5 to 329.1 ms.
- Integrated client 79013ef, Hub 8e55dfa and slot 70851f9. Median start fell from 1,436 to 192 ms and p95 from 2,184 to 239 ms. Median navigation went from 317.5 to 318.8 ms and p95 from 326.3 to 326.9 ms. Both timing changes were under 1%. No eligible job timed out in the accepted pairs.
- Two integrated collection attempts hit the harness's 10-second admission limit during competing suites. The comparison excludes interrupted pairs. The resumed collection kept four complete pairs from the second attempt, allowed the normal 120-second admission wait and discarded seven more interruptions. A busy host can delay a job beyond these measurements.
- Five simulated protected windows allowed five direct HTTP reads. Four thread identities completed 30 public and 15 signed callbacks without duplicate actions or leftover seats. Signed access remained serial. Account checks and uncertain receipts used fixtures. These checks do not establish that any particular live account is signed in.
- The redacted nine-app replay retained eight ready builds and measured none while blocked. It started a stable app at the next poll at 315 seconds and the changing app at 555 seconds. The restart preserved the run and the 03:00 schedule. These times are replay results. The original report was left alone.

Use exclusive timing for release and Speed samples. No overlap with other suites or sensitive profiles was qualified. During rollback remove the host opt-in, let active work drain, and check any uncertain outcomes before another action. Keep the existing schedule and run.
