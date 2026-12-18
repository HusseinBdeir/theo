# Adaptive PWA speed scans and automatic fixes

At the time the owner chooses in THEO, the Hub checks which PWAs are due and runs one scan for those apps. Retire all automatic per-update speed tests. A release records the deployed build identity and never triggers a performance test. A confirmed problem starts an investigation and fix. A clean scan needs no AI session. This is a proposal. No schedule, migration or worker is active under this plan.

## Which apps run today?

Each PWA starts on **Auto**. The Hub evaluates the following rules in order at the daily scan time. It can decide that nothing is due without opening a browser or starting an AI session.

| First matching condition | Action |
| --- | --- |
| Archived or discontinued | Exclude from routine scans and Scan all. Restore the app before testing it. |
| Disabled by the owner | Skip automatic scans. Allow a one-time manual check without changing the setting. |
| Owner chose Daily, Weekly or Monthly | Follow that fixed schedule. Show pending updates in the panel and offer a one-time scan. |
| Auto with no completed scan, a coverage gap, or a confirmed slowdown awaiting recovery | Check at the next daily run. Reuse any open investigation. |
| Auto with a new deployed frontend or a changed shared dependency since its last scan | Include at the next daily run, even after months of inactivity. Replay a real upgrade when the deployed assets changed. |
| Auto with unknown usage or less than 7 days since real use | Daily, even when the build is unchanged. |
| Auto with 7 to 29 days of verified inactivity and no change | Weekly. |
| Auto with at least 30 days of verified inactivity and no change | Monthly. |

Use the last completed scan date in Asia/Beirut to calculate the next due date. Weekly means seven calendar days later. Monthly means the same day next month, limited to the last valid day. Recalculate from that last scan when the tier changes. A missed or inconclusive check never moves the date forward. Keep the last healthy baseline separate from the last completed scan.

**Example.** A dormant Planner instance checked three days ago would normally wait until next month. If a shared sign-in component it uses changes today, include Planner at the next scheduled time. After a successful check it can return to monthly coverage. If someone uses Planner again, Auto restores daily coverage. No deployment starts a scan.

### How THEO decides an app is inactive

- Inventory existing usage signals first. Count a genuine foreground open or interaction from any covered device. Ignore headless tests, automated checks, service worker updates, background sync and release traffic. Store only the latest activity time per app and whether coverage is reliable. No page contents, user names or interaction history are needed.
- Require reliable coverage for the full inactivity period. Missing, stale or partial data means **Usage unknown** and daily coverage on Auto. An old release date alone tells us nothing about use. If reliable activity is unavailable, offer a fixed schedule rather than guessing.
- Compare deployed asset fingerprints and a per-app list of shared dependencies. A shared change makes affected Auto apps due together. If the affected set is uncertain, include every potentially affected Auto app. Ignore metadata-only releases. Save the fingerprints only after completing the relevant checks.

## One button in THEO

Keep **PWA Speed** visible in the Releases header even when no release is active. A tap opens a compact panel. The button shows the next scan time when healthy and the most useful status otherwise. Opening it never starts work by accident.

| What the owner sees | What a tap makes available |
| --- | --- |
| PWA Speed - Choose time | Pick a daily time with the phone or desktop time picker. Show Asia/Beirut and the exact next date and time before saving. No preset time takes effect without a choice. |
| PWA Speed - Daily 9 PM | Tap the time to edit it in place. Save, pause, resume or skip the next scan. 9 PM is an example. |
| 5 due tonight, 3 due later, 1 excluded | Expand any group to see the apps, reasons and next dates. Counts are illustrative. |
| Scanning 4 of 5 due | See which app is running and which remain. Repeated taps reopen progress. |
| 2 apps slow | Show affected actions first, time lost compared with normal, and a link to the investigation or fix. |
| 1 app unchecked | Explain the missing result and offer Retry unchecked. Never claim all clear on a partial run. |

Each app row shows its last result and date, reason for inclusion or deferral, next scan and a selector for **Auto / Daily / Weekly / Monthly / Disabled**. Preview how a change affects the next run before saving. Explain when a fixed setting will defer a new update. A skipped app keeps its dated result and never counts as passed today.

**Run now** offers **Due now**, **Choose apps** and **Scan all**. Scan all includes inactive and manually disabled apps once, with the scope shown before starting. It preserves the saved settings. **Start investigation** uses the latest evidence even after a passing scan. If one is open, show **Open investigation**. A short **It felt slow** action lets the owner pick the app and what happened (opening, updating, navigating or typing). Capture the time automatically. A note is optional. Attach no private screen content. Use the selected symptom to prioritize a focused replay.

Show the last seven measured results with dates for each app, so weekly and monthly apps have useful history. Leave gaps visibly unmeasured. For example, "Opening a thread took 3.1 s, usually 0.9 s." After a verified fix, show the before and after times on the same row. Keep clean scans quiet. Group problems into one daily summary and show the next step for a blocked fix.

## Daily behavior

- One designated Hub host persists the schedule, time zone, next run, progress and results across restarts. The PWA can be closed. Confirm a saved change only after the host acknowledges it. If the host is unreachable, keep the edit visibly pending and the previous schedule in force.
- Use the Beirut calendar date. Moving the time earlier than now schedules tomorrow and offers Run now. Changing it after today's scan never triggers a second automatic run. Skip a missing clock time forward to the next valid minute and run only once if an hour repeats.
- Catch up once after downtime. Defer for a busy browser suite and recheck when idle. If one app is deploying, continue with the others and retry that app against a stable version. Show the reason and last successful scan. Resume unfinished apps after interruption.
- Use one persistent lock across devices, manual actions and scheduled work. A completed manual check counts for that app and build today. Leave the other apps due. If the build or dependency changes after a manual check, include it at the scheduled time if still upcoming, otherwise at the next daily run. Manual repeats remain available. Pause suppresses automatic runs and catch-up until resumed.
- For each due app with an update, compare it with its last healthy deployed frontend. If several releases landed, replay the jump an actual returning user would see. Only narrow down intermediate builds when a slowdown is confirmed. Show which builds were skipped. A daily scan can miss a temporary regression that was fixed before the scan. The symptom report preserves the approximate time to investigate it.
- Group confirmed problems into one investigation request for P with build IDs, affected actions and measurements. Reuse an existing investigation for the same issue. Queue while busy. If a launch is uncertain, reconcile the session ID before retrying. If policy or account availability blocks delivery, keep the report and show the reason and manual option. Never bypass mandatory job restrictions.

## Proposed assignments

| Wave | Session | Provider | Model | Effort | Access | Why | Owns | Depends | Order | Deliverable | Parent check |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| all | P | codex | gpt-6.3-astra | high | full | Keep context in this thread and review changes across repositories | Coordination, integration and acceptance, audit record and releases | none | sequential | Verified cutover, daily coverage and fix outcomes | Reproduce the finding, review the diff, confirm release checks and live behavior |
| 1 | A | claude | claude-fable-5-2 | high | bypass | Available coding capacity for service and browser tests | Hub scheduling, usage signal adapters, shared dependency map, isolated runner, commands and tests | P confirms boundaries with pipeline owner | sequential | Due list with reasons and dates, persistent settings, manual commands and upgrade replay | Verify inactivity boundaries, reactivation, missed days, restart and blocked launches with fake data |
| 1 | B | codex | gpt-6.3-astra | high | full | Reuse THEO release view conventions and test button states | Separate THEO worktree, Releases view, action bindings, styles and focused UI tests | A and P agree command and result formats | sequential | Speed button, per-app overrides, due groups, results and issue reporting | Headless desktop and phone checks for editing schedules, skipped results, Scan all and session links |
| 1 | C | claude | claude-opus-5-5 | xhigh | bypass | Trace dependencies across release systems and separate timing from correctness | Separate memory, Hub, THEO and ISABI worktrees, only speed triggers, timing gates, legacy status and their tests | P confirms file ownership with the pipeline session and accepts A and B integration | sequential | Cutover patch, pending job migration and rollback procedure | Simulate releases across all paths, prove zero timing jobs and verify functional failures still block |
| 2 | A | claude | claude-fable-5-2 | high | bypass | Strong code diagnosis with available Claude capacity | Read-only app snapshots and isolated `scratch/pwa-audit/<run>/` probes | Wave 1 accepted, confirmed regression or manual request, P verifies build pair | sequential | Paired measurements and ranked causes or a report explaining why the issue could not be reproduced | Replay the flagged transition, verify build identities and readiness, close inconclusive cases without a patch |
| 3 | A | claude | claude-fable-5-2 | high | bypass | Reuse the investigator and the same test conditions | One clean app worktree, affected runtime files and focused tests only | P accepts Wave 2 evidence and names files | sequential | Minimal patch and matched before and after runs | Confirm improvement, state preservation, offline behavior and no pipeline edits |

**P is the sole parent in this continuation thread.** Before execution, confirm or switch P to Codex `gpt-6.3-astra` at high effort with Full access on an eligible account. If the interrupted thread resumes, P checks for duplicate work before assigning the audit. A, B and C are proposed linked workers. None has launched. P verifies each link and returned result before edits. A handles the runner and any later investigation. B and C are needed only for setup. C starts from the integrated setup so shared files have one writer at a time. P reviews release history in parallel with measurements. Workers run sequentially to limit load. Use a fresh worktree per repository and keep unrelated changes out.

The live catalog showed eligible Codex, Claude and Antigravity accounts. Codex keeps coordination here, Claude had spare capacity for diagnosis, implementation and cross-repository review, and Antigravity offered no required additional capability. Separate Google access was unconfirmed. Recheck the guide, current providers including any additions, available capacity, sign-in, model, effort, access and workspace before launch. For each worker, verify the Hub records P as parent and returns a read-only probe result to P before allowing edits. Respect mandatory job restrictions. Recheck assignments if access or capacity changes.

## Wave 1 - Build the control and retire per-update timing

1. A builds the daily runner and settings in a clean Hub worktree, separate from the release queue. The daily service owns timing. The existing session dispatcher handles launch capacity. A delivers the command format, isolated fixtures, per-app readiness checks, schedule and results storage. P checks the scheduling cases below, offline recovery, restart during a scan, an unavailable account and duplicate requests. Use a stub dispatcher to prove zero AI calls on a clean day and one investigation per confirmed group.
2. B connects the button after A delivers the command format. P checks that changing the time on a phone updates desktop, that an unacknowledged change stays pending and that keyboard and touch controls work. Confirm a manual request can open a session even after a passing scan. Test the integrated runner against a known slow fixture and a healthy one before cutover.
3. C inventories release-time and post-release performance triggers with the pipeline owner. Remove automatic render-200 timing in THEO's scripts/verify_experience.cjs, per-version enqueueing in memory/Admin/pwa-release.py, Hub app-speed-checks.js launches and the separate ISABI stopwatch in unsaved-work.js. Include other automatic speed benchmarks found in the release paths. Keep reusable diagnostics callable within the daily runner or a focused investigation. Preserve functional checks, availability checks, correctness assertions and release verification.
4. C stops new entries and consumers together. Let in-flight work settle safely. Mark outstanding legacy checks superseded without running them or recording false passes. Preserve historical data. Retire obsolete clocks, pending labels and release-based speed notifications across devices. P tests multiple releases on the same day, mixed host versions and restart. Require zero new speed jobs, benchmarks or speed alerts from releases, and prove a broken functional fixture still fails.
5. P owns integration and live acceptance under the existing project release process once execution is authorized. Coordinate the switch with the pipeline owner. Verify the manual scan and schedule persistence before retiring old triggers. Report a missing time as Choose time. Confirm the next scheduled run completes once and that releases produce no timing work. If the daily service breaks, retain results, show the failure and offer manual recovery. Do not silently restore per-update tests.

### Scheduling checks before cutover

P uses a simulated clock and fixtures to verify these cases before C retires the old triggers.

| Test | Required result |
| --- | --- |
| Last use 6, 7, 29 and 30 days ago with reliable data | Auto gives daily, weekly, weekly and monthly respectively. Verify due dates across month-end and a leap year. |
| Old build in daily use, missing device coverage, or synthetic traffic alone | Real use and unknown coverage stay daily. Synthetic activity never resets a known inactivity period. |
| App reopened, three releases in a day, or shared code changed | At most one scheduled run per due app. Verify unrelated inactive apps remain deferred when impact is known. |
| One disabled app, one archived app and a fixed weekly app with an update | Respect the overrides. Scan all reaches the disabled and weekly apps once, leaves the archive alone and preserves settings. |
| Empty due list, failed measurement, or manual scan racing the scheduled job | No empty browser run, no false pass, no duplicate work and no loss of pending apps. |
| App due next month on a phone and desktop | Both show the same reason, next date and last measured result after a change. |

## Wave 2 - Scan due apps and investigate exceptions

The runner owns routine measurements. A joins only after a confirmed finding or a manual request. A reproduces the issue in isolated scratch storage. P independently checks the leading finding. The original THEO replay saw 0.52 s on a warm reopen and 2.28 s through the update reload with 80 ms added per request. These were load events. Recheck current builds using the interaction measurements below.

1. Start with THEO. Cover Command Center, Planner, Fitness, POS, Attendance, Authenticator, Memory Vault, ISABI app and ISABI website as applicable. Use the supported app inventory and screen only the due or manually selected apps. Prioritize reported problems. Record unsupported scenarios and coverage gaps explicitly.
2. Compare the latest deployed frontend with the last healthy distinct deployed frontend, using the previous distinct deployed release for the first run. Verify shell and asset hashes, ignoring bundle-only redeploys. If the pair cannot be reconstructed, mark the upgrade unmeasured and still test current usability. If builds are identical, skip only the upgrade. Record a warm baseline separately. For a control, repeat the same open and interaction without changing the served build. This isolates the extra wait caused by the update.
3. Use an isolated headless browser and a single local origin. Install the old version with synthetic data, verify worker control, then switch the served build while preserving storage. Test a warm reopen and a cold start. For changed builds also test a first open after update and an open app receiving an update. Exercise a safe navigation and interaction on desktop and a throttled phone. Record device, network, CPU, build and fixture settings. Use the same settings for each control and upgrade pair, alternating which runs first. Recreate the starting state for each trial. Keep the existing suites isolated. For signed-in live checks use only fresh headless THEO pages via withTheoCheck. Pause that check if access fails. Never use personal Chrome.
4. Time navigation to a successful interaction that survives worker activation. For THEO, open a fixture thread and confirm the composer retains a test draft. For other apps use a safe local action such as opening a report or selecting a fixture item. Record first successful input and when it remains usable after the final reload. Count failed actions and freezes. Separate network bytes from cache hits, and attribute requests to the page, worker install or reload. Never submit a real transaction, attendance entry or authentication challenge.
5. Screen once per profile. Repeat suspicious cases for five paired runs under matching conditions. Flag a median delay of at least 500 ms and 25% over the matched control or last healthy audit. Also flag consistently slow apps even without a recent regression. Proposed starting limits are 3 seconds to a usable screen or 500 ms for visible feedback on a local interaction. Review these by app and device profile after the first week. Treat unwanted reloads, lost state and failed actions as separate findings. Keep the last healthy comparison until recovery is verified. A manual symptom report can trigger investigation below any limit.

P confirms comparable conditions, any claimed build transition and a reproducible cause. Rank by frequency, disruption and time lost. If nothing qualifies, record the results and finish. If the issue belongs to the pipeline, give its owner the evidence through the report.

## Wave 3 — Fix and verify the largest delay

P prioritizes lost work and blocked actions first. Track every confirmed issue through resolution. For each fix, P assigns one confirmed issue and an explicit file list in a fresh worktree based on the latest relevant release branch. Preserve unrelated changes. For THEO, first check whether the running page already matches the newly activated worker. Only suppress a reload if the complete build is consistent. Keep a safe update path for older or mixed assets. Investigate repeated downloads separately if they dominate the delay.

Repeat the same five pairs against the unchanged baseline and candidate. Accept a timing fix when the median improves by at least 20% or 500 ms and at least four pairs improve. For forced reloads or lost state, require zero failures in five attempts. Reject a patch that introduces stale content, material regressions in other scenarios or broken offline recovery. Test interrupted updates, later reconnection and the next upgrade. Preserve drafts, unsynced work, cart contents, sign-in and kiosk state where applicable.

P reviews the isolated diff and runs all applicable project checks. Once an accepted fix is ready, use the existing release process immediately, verify the live version and safe interaction, and report any unverified result. If production regresses, use the project's recovery process and verify recovery. Keep simulated timings distinct from live observations.

## Maintenance record

The runner keeps a dated local record in Hub storage with apps due, apps completed, deferrals, exclusions, missing results, reasons, next dates, build pair, profiles, median times, reloads, change made, live verification and remaining issues. Keep raw traces private. P records investigation outcomes under `docs/pwa-audits/`. At the monthly review compare with the first accepted baseline and the previous month under matching conditions, revisit recurring delays and adjust priorities. The runner prepares the monthly comparison without launching a session. P reviews it at the next investigation.
