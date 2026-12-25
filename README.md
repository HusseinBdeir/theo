# THEO Workbench & Remote Command PWA

THEO manages Codex, Claude Code and Google Antigravity sessions across paired computers from a phone or desktop.

- **Live URL:** https://theo.husseinbdeir.workers.dev/
- **Stack:** Vanilla JS PWA, Cloudflare Edge Relay WebSockets & Durable Object Store (`TheoRelayRoom` / `TheoStoreRoom`), loopback host service (`127.0.0.1:4318`), Web Push (`VAPID`)
- **Verify:** `node scripts/verify_theo_pwa.cjs` and `node scripts/verify_design_tokens.cjs`
- **Deploy:** `node scripts/deploy_cf.mjs`
  - The browser gate is the experience gate (`scripts/verify_experience.cjs`). The VS Code sidebar parity gate (`verify_vscode_parity.cjs`) was retired on 2026-12-12, when the owner stopped using VS Code: the PWA is no longer compared with the sidebar.
  - When the experience gate passes, the deploy records what it was shown in `~/.theo/deploy-gate-passes/`. A later `--redeploy` on the same inputs skips the gate and says so. The inputs are the staged PWA files apart from `theo-hub-bundle.zip`, the gate scripts, the browser, the OS build and revision, fonts and text engine, the locale and time zone, and the Node runtime. A gate failure forgets any pass for its inputs. A pass is recorded only if those inputs are unchanged after the gate has run, and it counts for 7 days. Theo-hub bundle releases use `--redeploy`. Pass `--force-browser-gates` (or set `THEO_FORCE_BROWSER_GATES=1`) to run the gate anyway. The token, provider-parity and shell checks always run. Tests: `node scripts/verify_gate_pass_cache.cjs` and `node scripts/verify_deploy_gate_sharing.cjs`.

## Questions in chat

A recommended provider, plan or region can appear in an ordinary reply. THEO keeps comparisons and nested details together in the chat. For plain Markdown, the answer panel looks for a short question followed by a final, flat list of two to eight short options with one marked (Recommended). You can always answer in the message box. Questions and approvals sent directly by the provider keep their own controls.

## Automatic planning checks

A verified Hub follow-up appears as **THEO automatic check** with a reason. Expand the instructions to see the full request or cancel it while queued. A pasted prompt or older message keeps its original appearance. Asking about a plan does not authorize revisions or launch workers. A missing required check still blocks execution. Recheck the plan manually if automatic follow-ups are paused.

## PC setup

Pending setup updates belong in Settings under Fleet & Device Pairing. Keep the sessions sidebar and Pulse free of setup reminders, even if a background repair fails or a cached report lists manual steps. The Hub continues checking and retrying eligible steps. Phone readiness and connection warnings remain separate.

## Session titles and activity

Start a session as usual. The draft shows the cleaned request immediately. A connected Hub can replace it with a short title in the background. Routine follow-ups keep the name. An explicit change of objective such as “New task: diagnose browser startup” can earn a new title. Search also matches prior names.

Rename a session to keep your own title. Use **Resume automatic naming** in the session menu to let THEO name it again. Use **Compact** above the desktop list or the phone filters to hide activity. In History, choose **Review titles** to preview shorter names for up to 20 sessions on one PC. Review the proposals, select the sessions to change and apply them. Undo skips sessions that changed in the meantime.

The second line uses session status and recent activity. Activity descriptions expire after 45 seconds without fresh evidence and clear on disconnect. Desktop rows shrink to one line when activity clears. Compact mode always hides the extra line. Older Hubs still support ordinary renaming. Existing sessions keep their names until you choose to change them.

## Browser previews

Select a PDF or HTML file in a session, then choose **Open in new tab** in **Files & Preview**. The current browser opens the HTML preview in a sandbox or passes the PDF to its viewer at the selected page. Your browser may download PDFs if its viewer is disabled. Allow pop-ups for THEO if prompted. These tabs are temporary. To refresh HTML or recover a PDF after reloading THEO, open the file again from the session.

**Full Stage** gives the file more room inside THEO. **Open on PC** uses the PDF app on the connected computer.

## Session release badges

An open session shows **Live** when it has a recorded release and work has settled. The check disappears during follow-up work, background tasks, requests for input, usage limits and interruptions. It returns if the release still applies. Queue positions, **Releasing** and release problems stay visible while work continues.

## Questions about a planned session

Choose **New linked session** on the conversation you want to ask about. Check the source beside **Linked chat**, type a question and press Send. A fresh chat selects Claude Code when available on the source PC. Existing drafts keep their provider choice. Only Claude Code supports answering here, even when the source is a Codex or Antigravity session. Use text without attachments.

The parent and selected conversation must be on the same PC. Linked chat sends the question there even if your session list is filtered to another PC. The reply uses recent messages from the selected conversation. A merge alone cannot confirm a live deployment. If the conversation moves to another family, choose the source again in a new linked chat. Restore archived sessions before asking follow-up questions.

For work that changes the project, open the parent and review the draft before sending. Planned workers still require a verified assignment. If an older plan needs a fresh check, send **Recheck the plan only.** in the original parent.

## Model recommendations

When the PC defaults to Opus 5.6, new Claude Code chats use it even if the browser remembers Opus 5.5 from an earlier version. Existing chats and drafts that name a specific version keep it. The **Auto** account control chooses an account separately.

Typing a draft leaves the chat box free of automatic model suggestions. In Antigravity and Claude Code, open the model picker or use `/recommend` to compare models on demand.

## Finding the active tab

Closing a tab with running work, a queued message or a request for input reopens it in place in the background. A waiting dot marks a tab that needs your answer. If you close the last active tab, you can stay on Home. This also protects open linked tabs and applies to Close Others. Once work finishes or you stop it, close the tab normally. Archived sessions stay closed. Use **Alt+Shift+T** to restore a closed tab manually.

Select a session tab on desktop to reveal its sidebar row, even if you already have that tab selected. THEO temporarily expands its date section or group and any folded parent. Switching tabs restores your saved folds. Search and filters still apply.

For a grouped session, open **⋯** and choose **Organize**. Choose **Remove from group** to ungroup it or **Move to Group** to pick a different group. A move appears after the owning PC confirms it. Queued changes wait for sync. If a change is unconfirmed, check the session after reconnecting before trying again.

Within each date or project, open tabs and running sessions appear together, newest activity first. Closed, idle sessions follow in the same order. Pins stay first. Linked sessions stay under their parent. New parent sessions start collapsed in the sidebar, even when the Hub starts them before you open THEO. An older session also starts collapsed when it gets its first worker. Opening a linked draft temporarily shows the family. Sending it preserves your choice. Use the arrow beside the linked session count to show or hide the subsessions. A linked session can bring the family into Today, while the parent's own time sets its position in the list.

A fresh THEO window respects tabs you closed, even if another window later saves an older tab list. Reloading an existing window keeps its own tabs. Split Editor skips closed sessions when choosing the other pane. Select a session in the sidebar or use Reopen Closed Tab to bring it back.

## Previous 7 days

A linked session without a group appears under its parent's group on desktop and phone, even before the worker's group arrives. A separate group you choose stays separate.

Smart Fold limits the All list to this window's open tabs, including tabs behind the +N menu. A tab in another window, a pin, a draft, unread activity or a running task alone won't keep a session in the list. An open linked session appears on its own when its parent has no tab here. Folding never deletes a draft or stops work. Search, History and explicit status filters still let you find other sessions. Turn off Smart Fold to browse all dates.

Desktop and phone show the rest of the rolling seven days after Today and Yesterday. When the live update fills up, THEO automatically loads the remaining sessions from the connected PC in pages of 50. An offline copy can be incomplete. Use History for older or archived sessions. Run `node --test test/recent-tail.test.cjs` to check paging and live updates.

## Reading session activity

The line above the composer follows the selected session. Green means the assistant is working. Blue marks background work. The timer shows elapsed time when the start is known, and the update age shows when THEO last observed activity. A quiet operation can still be running.

A red triangle means the turn or a tracked task stalled or was interrupted. The orange dot still means unread. For an ISABI release request identified in the last reply, the paired computer checks the preflight process until the release joins the queue. Offline or unverified status means THEO cannot confirm activity. A completed assistant reply confirms the turn ended. Check the Live badge for release delivery.

In the desktop sidebar, wait and activity badges beside an account stay in place when you hover over a session or focus its actions. If the account and buttons need more room, open **Session actions** to link a session or choose **Organize** to pin it.

Run `node scripts/verify_wait_watch.cjs` to check the indicators on both themes.

## Writing on a phone

Tap **+** in Sessions to start writing. The line above **Message** shows the workspace and computer. Tap it to change the destination, choose a model or account, or review access. If several computers could take the message, choose one before sending. Filtering the session list doesn't choose a destination.

For a reply, check the conversation header. Tap the title to switch conversations. Return the same way to pick up your text, selection and attachments. The selection lasts while the page stays open. Tap a live step for details or its file name for a preview.

The access button beside the model shows the current permission level. On a phone, open Setup to see the choices. **Full access** lets the provider run commands without asking. New sessions start with Full access. Each session keeps its own choice on its host. A change applies on the next turn and leaves other sessions and computers alone. Claude Code offers Auto and Ask first. Antigravity offers Auto. Codex offers Ask each time, Work in folder and Read only. Use `/plan` for a single planning request.

Start a message with `/plan` to request a plan. Claude Code and Antigravity use planning mode for that turn. Codex receives the prompt with its session access unchanged. **Orchestrate** opens the separate THEO job panel for all providers.

Tap **+** for a photo or file, a file mention, or commands. Typing `@` or `/` works at the cursor. When dictation is available, **Send** takes the microphone’s place as soon as the draft has text or an attachment. Use **+ → Dictate** to keep dictating. While work is running, **Stop** stays in the phone header.

The desktop sidebar shows drafts, saved prompts and delivery updates in **All** and **Open**. Conversations known only from the browser cache stay accessible in the tab strip. They appear in the sidebar and its counts once the Hub lists them. If a start fails, look for **Saved prompt** beside the prompt title. **Restore draft** puts it back in the composer without sending it. **Dismiss** discards the saved prompt. Both remove the temporary tab.

If the computer refuses a message, the draft stays available. **Retry connection** checks availability. Tap **Send** when you’re ready to try again. A queued message is still awaiting delivery. Use the app menu for **Alerts** and the saved conversation’s menu for **Find** and **Jump within conversation**.

If a send loses its connection before the receipt comes back, look for **Check delivery** in Sessions. Open the conversation and tap **Check status**. This looks up the original prompt. A missing receipt alone cannot tell you whether the computer started it. Gemini can start work before it confirms the session ID. THEO keeps that prompt and its files with the original send while it checks, so they stay out of the next New Session. Check the original session before sending again. If the computer confirms the prompt failed, **Restore draft** puts it back in the composer. You decide when to send it again.

Checks #147 and #149 exercise the phone controls, rapid taps, switching drafts, reading position and preview return with simulated delivery.

### Following a prompt

Send once. **Sending** appears directly under the message. On a live socket, THEO automatically checks the same prompt with the selected PC if the first receipt is late. This check never resends the prompt. If the PC has yet to confirm after three seconds, **Check status** looks up the same prompt. An offline copy remains on this device until it can be sent. **Received by PC** means the PC saved the prompt. **Queued** can include the reason for waiting. **Starting** means the PC is launching the turn.

While a task runs, select **Running** or the current activity to see its steps below the status line. The down arrow opens the full list. The up arrow returns to the latest three steps on desktop or hides the list on a phone.

After a confirmed start, **Working** shows elapsed time until activity appears. Tap the status to see available timing details. Cancel a waiting prompt or use Stop for a running turn. If delivery is uncertain, check the original session before sending again.

A receipt can update the status line without rebuilding the chat history. If an answer arrives before start confirmation, Working stays off that answer. An older idle snapshot cannot end a newer wait. The browser records activity and the first response body separately, including on a full redraw after reconnect. Labelled progress counts as activity. An unlabelled live message can appear as the first text before the saved transcript identifies it as progress. Paint times describe a browser frame opportunity. A matching Hub receipt can also supply elapsed time from engine acceptance to text and from text to forwarding. Missing intervals stay unknown. Compare intervals within each clock.

For an isolated check, run `node scripts/verify_prompt_hints.cjs`, `node scripts/verify_prompt_trace.cjs` and `node scripts/verify_prompt_path.cjs`. Set `THEO_HUB_ROOT` to the matching Hub checkout if it is outside the usual sibling folder. The last check runs three groups of 30 sends for each simulated route using a temporary inbox and stub provider. It measures dispatch through confirmed start. Browser paint and live provider response require separate measurements. The residual round trip includes both directions and processing outside the measured Hub interval.

Run `node --test test/first-response-delay-ui.test.cjs` for simulated sends in an isolated browser at 390 and 1440 px. Set `THEO_RECEIPT_BENCH=1` to measure 90 status updates per width in a 36-turn chat. Each result gives the median, p90 and worst milliseconds for synchronous work and through two animation frames. Set `THEO_PWA_ROOT` to the other checkout to compare the same fixture across builds.

## Interrupted sessions

Open a **Cut off** session. Choose **Resume** to continue the work or **Mark as resolved** if you already handled it. Resolution clears this warning and stops retries for this interruption without sending a message, archiving the session or changing its history. The browser remembers up to 256 confirmed interruption keys across tabs and reloads, so an older snapshot cannot bring those warnings back. A later interruption in the same session still appears. Other reasons for **Needs attention** still apply. The owning PC must be online and running a Hub that supports resolution.

## Desktop sidebar

Within a date or project, open sessions appear ahead of closed sessions. The sidebar counts tabs reported directly by other visible THEO windows in the same browser profile. Switching away from a browser tab, minimizing its window or closing it removes its indicator. Hidden tabs still receive auto-archive protection. If the window stops responding, the visible sidebar drops it within about six seconds. Older windows need a reload to participate. The **Open** filter includes them too. Closing a tab only affects the current window. For idle, read sessions, a grey dot means the tab is open here. Overlapping windows mean it is open only in another THEO browser tab or window. Activity and unread indicators take priority. Linked sessions stay with their parent, and pinned sessions keep their priority. Subsessions open as tabs only when you open them. Startup, replacement tabs and automatic split view choices skip them. Tabs you already opened are restored.

**Unread** and the date and group badges count only standalone sessions and parents with their own unread updates. The Unread filter follows the same rule. Linked workers keep their own unread dots and requests for input.

## Sessions on a phone

Sessions opens in **Grouped**. Tap the Sessions heading to jump to a group, including a collapsed one. Tap the worker count to expand a conversation. A worker waiting for an answer stays visible when you collapse its family. Swipe a row or tap **⋯** for actions.

Switch to **Focus** at the top of the list to see requests first, followed by work you can pick up again. Tap **Grouped** to return to your groups. **Needs you** and **Running** open their own queues. Use **Review** to inspect a request. Closing the sheet leaves it unanswered. Some requests open in the conversation.

Tap **Unread** and use the project picker to compare projects without clearing the filter. The count tracks unread conversations for the selected project, provider and device. The separate count in **Menu → Alerts** tracks notifications. Tap **Unread** again to return to All.

Generated titles omit the workstation attachment list and shorten routine workspace check prompts. Renamed titles, original messages and the verification rules for successful checks stay intact.

## Sessions search

On desktop and phone, search results show the most recently active session first. Linked sessions use their own activity time. Conversation matches appear alongside title matches, with a snippet or an **in chat** shortcut. Cancel the search to restore pins, groups and linked sessions under their parents. If you explicitly choose **Clear filters** first, those filters stay cleared. Successful workspace link checks can be expanded with **Show all**. A direct search lists individual matches.

## Search THEO

Open **Menu → Search THEO** or press **Ctrl+K** or **⌘K** on desktop. Choose a recent conversation, type a title, or enter at least three characters to also search message text. For tools, choose **All commands** or type the action name. Use **Find** in a conversation to search just that thread.

Reading an alert leaves the decision in **Needs you**. If the computer refuses an approval or denial, reopen the request there. A queued decision is still waiting for confirmation.

Use **Menu → Settings & devices** for appearance and open **Diagnostics** there for manual sync and PWA Speed.

## Files, Git and tasks

In **Files & Preview**, conversation updates keep your place while you read a document, spreadsheet, slide deck, image, source file or diff. Opening a different file starts at the top unless the link points to a specific line.

On a phone, open **••• → Files & Preview** in the conversation. Tap a line of a file for its **@L12** button, which quotes that line in your message. Choose **Git** to see the working tree. Deleted files can still have a diff. Use **Back** or close the preview to return to the same line in the conversation. The actions after the changed files prepare a message for review or a commit. You can edit the message before sending it.

While work is running, **••• → Tasks** shows the running count. You can also open **Tasks** in Files & Preview. Check the task and conversation named in the confirmation before tapping **Stop**. When you stop work across multiple conversations, check the number of tasks and conversations first. If the task list changes or the computer goes offline, refresh before trying again.

A task shows as stopped only after its computer answers that it stopped it. If the computer refuses, does not answer in time (30 seconds on a phone, 60 elsewhere) or cannot be reached, the message says which and the task stays in the list with its **Stop**. On a phone a stop is never kept to send later. While one stop for a conversation is on its way, another stop for it waits for that answer, and **Stop all** reserves every conversation it covers before it starts. A task that starts during **Stop all** keeps its own **Stop**.

To withdraw a message still on your phone, use **Cancel queued send**. After cancelling, **Restore draft** brings it back without sending it.

## The same on a PC and a phone

Both layouts show the same facts and offer the same actions. Only the place differs. Check #157 compares them. When you add an action or a fact to one layout, give the other a route in the same change.

| On a PC | On a phone |
| --- | --- |
| Linked-session menu beside the title | **Linked** at the top of the session switcher (tap the title) |
| Outline rail | **••• → Jump within conversation**, with headings (also on an upright tablet) |
| Hover card of a row | The row's **•••** menu, first line |
| Tip on a release row | The reason as text in **Accounts & usage → Release Line** |
| **Hide Desktop** in the sidebar | **Filters → Hide Desktop** |

Two things are not the same yet. Stopping a background task: a phone asks first and sends the stop only over a live link, a PC does neither. Answering a waiting request: a phone answers only while the session's computer is within reach, a PC also while it is away.

These differ on purpose. A phone asks before **Stop** ends a whole session, including `/stop`, because a tap lands by accident more easily. A PC stops it at once. Side-by-side panes, resizing, dragging and keyboard shortcuts stay on the PC. A phone lists a session's computer, account and model in its **•••** menu instead of the row.

## Session alerts

Closing a session tab keeps it closed when an alert arrives, a send confirmation is replayed or you return to THEO. You can still tap the alert or select the session to reopen it.

On a phone, choose **Menu → Alerts**. On larger screens, open the bell. Tap **Push settings** (the sliders) or open **All push settings**. Standalone and parent sessions are on by default. Turn on **Sub-sessions** to include linked workers. The three choices apply to this browser's bell, badge, pop-ups, chimes and Web Push. Existing push categories still apply. Other alerts, including account usage and daily briefings, have separate controls.

Changes save locally and sync with the push subscription when connected. Muting a session type leaves sessions and pending requests in the session list and Inbox. Check #146 exercises the controls on a phone screen.

## Accounts & Usage

On a phone, open **Menu → Accounts & usage** to compare limits and see which computers are online. **Details** opens the same accounts and computers window as on a PC. A sign-in that is waiting shows there with **Open Sign-In**, so you can return to it after closing THEO. The sheet that opens has **Cancel sign-in**. Notices about held updates or the bridge appear at the top. If a conversation says **Offline**, open its **•••** menu to check which computer hosts it. If the phone has lost its connection, use **Menu → Reconnect**. Check that the computer is back online before resuming work.

Open **•••** for **Details** and **Sort by quota**. Sorting is available when a provider has multiple accounts. Turn it off to restore manual order. Compact rows show usage and running sessions. Check **Auto preview** in the composer to see which account THEO expects to use. THEO checks eligibility and quota again when you send.

**Auto** spends the weekly quota that expires first. Among accounts that can run the model and have at least 10% left, it starts with the earliest weekly reset. New work moves to the next account when the first one drops below that. Accounts with a Short limit need room there as well. If every account has a Short limit, Auto weighs balance and time to reset together. New accounts, plan changes and new limits count from the next message. A pinned account is never replaced.

A session normally keeps its account. A Codex session that Auto started can move between turns to an account whose weekly quota renews at least a day sooner. The change appears above the message box. Claude Code and Antigravity sessions stay where they started.

In **Details**, compare accounts by provider. Bars show the percentage used and when it resets. Where short and weekly windows are listed separately, each has its own bar. A combined pool shows its most used window. **Refresh usage** requests new readings. **Computers** shows connection status and setup for each computer. Choose **Quiet** there to reduce browser concurrency for two hours. Open an Antigravity account in the sidebar to hide or show its Claude and GPT quota bars.

## Windows setup and checks

Use the Windows installer from THEO to set up the standalone Node Hub. A registered installation can pair again without reinstalling. If setup stops, check the failed step and request a fresh pairing code when necessary. The signed updater maintains the installed Hub. The PWA works independently of VS Code.

Keep automated browser checks headless and preserve isolated test profiles. For signed-in checks on a configured THEO PC, import `withTheoCheck` from the installed `~/.theo/browser-mcp/theo-browser-mcp.mjs` using an absolute file URL in Node ESM. Use only the fresh pages passed to `await withTheoCheck(urls, async pages => { /* inspect */ })`. Cleanup is automatic. If the background browser or a sign-in is unavailable, pause and report the missing access. Leave personal browsers, profiles, cookies, input and clipboard untouched.

## Operations

- [Automatic PWA Speed checks and recovery](docs/pwa-speed-retirement.md)
- [Independent browser checks and safe cancellation](docs/browser-work-guide.md)
- [Model comparisons and evidence](docs/model-evidence.md)
- [Encrypted backups and the second-device sample](docs/recovery.md)

## Keeping THEO sessions small

Run these commands from this checkout with Python 3.11+ and Node. They need no extra packages.

- After reading the shared THEO index once, use `python scripts/efficiency/context.py --repo theo --topics "fix sidebar badge on phone"`. Add `--page 1` and read all pages with the same snapshot ID when output is limited. Follow omission notes when the task changes. Retrieve a section with `python scripts/efficiency/context.py --get "PWA.md#3"`. Repeat `--known DIGEST` only for complete topic selections still present in the current conversation. Use `--report` for byte comparisons. The experimental tight filter can omit standing rules and is unsuitable for implementation.
- Locate a PWA check with `node scripts/_pwa_checks.cjs 108` or `node scripts/_pwa_checks.cjs "bell panel"`. Look up a literal with `python scripts/efficiency/focus.py search "function passLines" scripts/_pwa_checks.cjs`. For nearby lines use `excerpt scripts/_pwa_checks.cjs --start 37 --limit 12`.
- Run existing checks with bounded output via `python scripts/efficiency/focus.py run -- node scripts/verify_pwa_checks.cjs`. The wrapper runs a trusted command, preserves the exit code and can save the full merged output with `--log scratch/check.log` before the separator. Use a new local filename. Keep logs private. All release checks still apply.
- Measure local top-level session usage with `python scripts/efficiency/usage.py --start 2026-12-13T00:00Z --end 2026-12-14T00:00Z`. Supply an exclusive end time. Add `--json` for model details. Compare equivalent work. Claude cache writes count as fresh input. A possible reset means cached tokens dropped by at least half after a warm request with similar or larger input. This signal cannot determine cause or cost.
- A new, self-contained linked task sent through the updated hub can include `sessionContext: "explicit"` alongside `parentId`. This skips automatic context from the parent and latest sibling. Explicit conversation links still expand. Omit the option for the normal family brief.
- Run regression tests with `python -B -m unittest discover -s scripts/efficiency`. The local memory contract test also checks rule retention and size against the installed memory files when available.

## Conversation rendering

All session providers use the [shared turn renderer](docs/turn-rendering.md). Run `node --test test/turn-rendering.test.cjs` when changing messages, adapters or presentation. Deployments run this test and exercise the same examples in the browser.

## Release status after a conversation ends

For a supervised ISABI release, check the sidebar and the original conversation for the host's current state. A registered request can wait for resources or show a scheduled retry. Checking means a host process has been observed. Queued means the release driver owns it. Verification follows deployment. The terminal notice stays with the thread without asking a model to wake up.

If the status is stale, wait for fresh host evidence before acting. A blocker calls for review of the existing receipt and queue. Avoid submitting a second release. To stop before join, use the runner cancellation command in the Hub release instructions. Closing the conversation alone leaves the host request in place.

## Response time

Open **Settings → Diagnostics → Response time**. Choose the sending PC, period and matching provider, model, effort, account, delivery route and turn type. Refresh reads aggregate timings directly from the connected Hub. The account number follows that PC's current account order. The list shows up to 96 groups, with active warnings first.

Send to visible text measures from the Send action to a paint opportunity for readable text in the foreground conversation. Activity and readable text arrival are recorded separately, never counted as paint. Browser and Hub timings have separate clocks. Coverage shows how many ordinary delivery v1 sends had a confirmed visible answer. If a reply mounts or scrolls into view within two seconds of readable text arriving, THEO measures that visible frame. Missing paint separates confirmed `offscreen` renders from `unobserved` turns without a visibility check and `offscreen (unverified)` records from older clients or Hubs, alongside hidden tabs, stale renders and runs without text. Hub outcomes are listed separately by nonzero category (`refused`, `uncertain start`, `failed before text`, `failed after text`, `unknown failure`), falling back to the aggregate failed count on older Hubs. A wait that includes time in a hidden tab is excluded from visible timings, even if queued text arrives on resume. The browser discards unmatched observations after 15 minutes. They can appear as unavailable. Completion and startup measurements depend on engine signals. No test prompt or model request is generated.

For each group, the Hub compares the latest 30 measured sends with the preceding 30 every five new measurements. A median or nearest-rank p90 increase of at least 25% and 500 ms must persist across two checks to warn. Two healthy checks clear it. The alert uses retained history even if the display period is shorter. A warning belongs to THEO only.

Pause collection and clear history are separate controls for the selected PC. History never exceeds 14 days or 10,000 observations. Reports contain no conversation content. A missing measurement never triggers a retry. Run `node scripts/verify_send_timings.cjs` and `node scripts/verify_response_diagnostics.mjs` for deterministic and isolated headless checks.
