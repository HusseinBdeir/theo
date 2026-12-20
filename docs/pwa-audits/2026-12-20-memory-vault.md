# Memory Vault update investigation for 20 December 2026

## Outcome

Memory Vault v1.0.1 (build 1.5.4) is live. Forced reloads fell from 20 of 20 to zero. In the phone replay, first open after an update fell from 2,228 ms to 659 ms. An already open Vault responded in 32 ms, down from 1,635 ms.

The browser downloads an update while the Vault remains usable. Save any unsaved work and close every open Vault tab or window to let the new worker activate. Leaving one open keeps the previous worker in control. Online navigation continues to request the current page. The change does not automatically save drafts.

## Reproduction

The scheduled scan recorded one reload in every update trial and none in the matched controls. The old worker called `skipWaiting()` immediately after installation. A controller change then reloaded idle pages, including pages that had already loaded the latest release. The existing editing guard protected an open draft in a separate two-window reproduction. No data loss was established.

Parent P matched fingerprints for the deployed builds and used the existing verified link to worker A. A reproduced both scenarios with the generated worker and delivered the isolated fix and regression tests. P reviewed the patch, tightened version and asset checks, tested an extra mixed-build case and ran independent browser, application and release checks.

## Paired results

Each entry is the median time in milliseconds to a usable local interaction. First open starts at navigation. For an already open page that never reloads, the runner times the next input response. These figures measure responsiveness in a simulation. They do not measure the time until all windows close and the waiting worker activates.

| Profile and action | Scheduled | Reproduced | Fixed | Controls before / after |
| --- | ---: | ---: | ---: | ---: |
| desktop first open | 1256 | 1267 | 133 | 129 / 121 |
| desktop already open | 1103 | 1106 | 29 | 28 / 25 |
| phone first open | 2180 | 2228 | 659 | 542 / 510 |
| phone already open | 1616 | 1635 | 32 | 28 / 31 |

All five pairs improved in each scenario, exceeding the 20% or 500 ms acceptance threshold. Every candidate trial had an active controller and a waiting update. No candidate trial lost state, failed an action or triggered another speed finding. Cold open, warm open and input feedback screened at 133, 119 and 47 ms on desktop and 550, 595 and 111 ms on phone. Those screening results have fewer samples than the upgrade comparisons.

The original transition was build 1.5.2 (`ca6b3ea`) to 1.5.3 (`9854a20`). The fix used the same 1.5.2 starting files and build 1.5.4 (`2a695ad`). Each row used five fresh pairs per release with the no-update control alternating first and second. The phone profile used 390 by 844, scale 3, fourfold CPU slowdown and 80 ms added server delay. Desktop used 1366 by 768 with normal CPU and no added delay.

Headless Edge 159.0.4402.72 ran against one isolated loopback origin with ETag revalidation. The signed-out probe moved focus on the visible keypad without entering a code. The runner checked worker control and waited for 1.2 seconds of stability. Raw traces stay on the host.

## Recovery and release checks

- Installation requires the complete six-file shell. Page script and stylesheet stamps must match. An incomplete or mismatched update leaves the old worker available. Activation removes only obsolete Vault version caches. Reset and API requests remain outside the cache.
- In a separate simulated session on each profile, a 503 stylesheet response interrupted an upgrade from 1.5.3. Retrying installed 1.5.4 without reloading either open copy. An unsaved editor draft stayed intact after the idle copy closed. Closing the editor ended the synthetic test session for that draft.
- Each profile reopened offline with the complete 1.5.4 shell and the sign-in gate. Reconnection restored access through the local test server with the saved fixture session. A simulated subsequent upgrade also waited, activated after close and opened offline. The tests made no Vault writes.
- All 11 lifecycle checks and all 14 Cloudflare Memory Vault suites passed. The release gate completed on 20 December at 03:45 Beirut time. Product v1.0.1, build 1.5.4, was deployed from commit `2a695ad`.
- Production GET requests returned HTTP 200 for the page, service worker, JavaScript and CSS. All four matched the released files byte for byte. HEAD returned 404 before and after release because these static routes handle GET only.
- The public sign-in keypad was visible and accepted focus. The app skips automatic registration in the public automation profile. In a fresh isolated context, P explicitly registered the deployed worker, verified all six files in cache, switched the page offline and confirmed build 1.5.4 reopened under worker control with a focusable keypad. Automatic upgrades were exercised in isolated local replays. No live sign-in, physical handset or real user draft was tested.

## Record and follow-up

The scheduled run `2026-12-20-s0b3f4911` on Theo completed all nine due apps. Four were healthy and five flagged issues. None were deferred, excluded or unmeasured. This investigation covers Memory Vault only. THEO, Planner, Fitness and POS remain with P under the [earlier investigation](2026-12-19-pwa-speed.md). Authenticator and Attendance both passed the scheduled scan.

P left the original findings and the 03:00 Beirut schedule unchanged. The next scheduled recovery check is due 21 December. The release itself does not start a speed scan.

Report `pwa-audit-2026-12-20-08bdbb5fcd68` belongs to investigation `d72106bce44ffce4d70df3de5e05d038f31ecbfbbc5daabd3b700adf3162fe70`. See the [approved performance procedure](../pwa-periodic-performance.md).
