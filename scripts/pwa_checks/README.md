# THEO PWA suite checks, one file each

Every check after `#102` (the last one written inside the suite) is a file here, never a block inside
`scripts/verify_theo_pwa.cjs`. Two sessions adding checks then never edit the same lines, so a rebase onto a peer's
release no longer conflicts at the end of the suite.

## Writing one

1. Take a number: `python memory/Admin/pwa-version.py check-number theo --title "<what it is about>"`.
2. Add `scripts/pwa_checks/<N>-<slug>.cjs`, with `<N>` that number and `<slug>` lower-case words joined by `-`
   (for example `117-answer-panel-rtl.cjs`):

```js
'use strict';

// Adversarial #<N>: <what it proves> (owner <date>: "<the words that asked for it>").
module.exports = {
  async run({ assert, evalJs, cdp, sessionId, srv, baseUrl, sleep }) {
    const prevState = srv.mockStatePayload;
    try {
      // ... drive the page with evalJs / cdp.send(..., sessionId) and assert
      console.log('[PASS] Adversarial #<N>: <what it proves>');
    } finally {
      srv.mockStatePayload = prevState; // put back what the check changed
    }
  }
};
```

3. `node scripts/verify_theo_pwa.cjs --check-numbers` checks the numbers and lists the order the files run in; then
   run the whole suite.

## Rules

- **One `[PASS] Adversarial #N:` line per file, with the number in its name, printed once while `run` runs.** The suite
  refuses to start on a file without it, and fails a check that ends without printing it exactly once.
  `pwa-version.py bump theo` reserves and checks the numbers here as it does inside the suite.
- **Nothing runs when the file is loaded.** The suite loads every file before the browser starts (a syntax error fails
  in seconds); only `run(ctx)` does the work.
- **`ctx`:** `assert`, `cdp`, `sessionId`, `evalJs`, `srv` (the mock host: `mockStatePayload`, `mockThreadHandler`, ...),
  `baseUrl`, `repoRoot`, `sleep(ms)`, `withHostReleaseMarks`, `hubReleaseMarksPageJs`, `makeSolidPng`,
  `buildSeedCachePayload`. `ctx` itself is frozen, but `cdp` and `srv` are the suite's own objects: put back what you
  change in them. Never replace `cdp.onEvent`: it collects what `#4` sweeps, and the runner fails a check that does.
- **Order is landing order, not number order.** The files run after every check inside the suite and just before `#4`
  (0 console errors, 0 exceptions, 0 outbound requests over the whole run), in the order the history added them; files
  not committed yet run last. That is where each check would have run had it been appended to the end of the suite,
  so a check always starts from the page the checks that landed before it left. Numbers are reserved when writing
  starts, so they can land out of order (`#99` landed before `#98`). Why, in full: `scripts/_pwa_checks.cjs`.
- **A renumbered file (same slug) keeps its place;** a file with a new slug lands where its commit lands.
- **Rebase, never merge `main` into a branch:** across a merge the order is git's, and a branch's own check can then
  run before one that landed on `main` first.
- The page is shared: set up the state the check needs and put it back, as the checks inside the suite do.
- **No throwaway files here,** even uncommitted: the suite runs them, and `pwa-version.py` counts their numbers, so
  a stray `9001-probe.cjs` would make `check-number` hand out `#9002` and up from then on.
