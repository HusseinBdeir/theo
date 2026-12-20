# Independent browser checks

Ask for the result you need in your thread. Browser work appears in the thread and activity view when the host reports it. Keep working hides progress locally. Cancelling stops only the selected job. Reconnect to check its last state if the reply is lost. A stale status cannot confirm that a task has stopped.

PWA Speed keeps its own selection, schedule and cancel command. Ready counts describe verified builds. Only completed measurements count toward results. During a release a changing app waits until the deployment settles. Quiet Host, low capacity or protected timing may delay a check. The scheduler automatically rechecks the same run.

## Local callers

For an authorized HTTP status request use `checkPublicStatus(urls)` from `scripts/browser-work.mjs`. This sends HEAD with no cookies, redirect following or retry. A status code cannot verify rendering or signed-in access.

For a public rendering task use a trusted local callback. Keep related pages together. Separate unrelated tasks.

```js
import { withBrowserWork } from './scripts/browser-work.mjs';
const titles = await withBrowserWork(urls, async (pages, signal) => {
  signal.throwIfAborted();
  return Promise.all(pages.map(page => page.title()));
}, { threadId, waitMs: 120000, onStatus: event => console.log(event.state) });
```

The wait limit covers admission. Use bounded navigation and action waits inside callbacks. The callback receives fresh pages in a disposable context. Cleanup closes that context, including its popups. The last local user closes the headless process. A failed callback is never replayed. Honor the signal at each safe step and keep credentials and private evidence out of logs.

Use the installed `withTheoCheck` helper for signed-in work. PowerShell's `Invoke-TheoBackgroundCheck` delegates to it. Only inspect the fresh pages provided. Pause on missing sign-in. After access returns verify the destination and account again. For an uncertain write, verify the receipt or record before submitting anything. A cancellation cannot undo a submitted action.

## Recovering a signed-in task

Use `runBrowserTask(request, handlers, options)` in a trusted local adapter. Supply `intent` (status, render, signed-read or submit), `urls`, `threadId` and an absolute millisecond `deadlineAt`. For a signed read provide `accountKey` and an `account(pages, signal)` check. A submit also needs a stable `recordKey` and a read-only `receipt(pages, recordKey, signal)` check. Treat unavailable or inconclusive results as unknown. Only an authoritative absent result permits the single call to `perform(pages, signal, recordKey)`. Use a server idempotency key when available. An already confirmed receipt returns without submitting again.

Resume explicitly with the same scope after sign-in. An origin change stops the task. The local adapter must verify the intended record and action. No page content can authorize them. A host without managed signed-in admission cannot start these requests.

## Host setup

Use the updated Hub and ISABI slot helper on the same PC. A host missing the slot helper cannot run Speed. Restore the helper before retrying. The pilot permits compatible public checks to share up to two light seats. The pilot stage shares public seats. The signed stage adds managed sign-in access. The protected stage adds Speed checks at trial boundaries. Timing stays exclusive. A queued signed-in action may time out while a release owns the host. Check the task status before retrying. Existing suites keep their own isolated profiles. Never open visible browser windows or attach to the owner's personal profile.

Run `node --test test/browser-work.test.mjs test/pwa-speed-transport.test.cjs` with `THEO_HUB_ROOT` and `ISABI_APP_SRC` set to matching sources when testing before installation. Run `node scripts/verify_deploy_gate_sharing.cjs` for the nested release gates.
