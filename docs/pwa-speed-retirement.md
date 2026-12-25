# Operating PWA Speed after the switch

On a phone, open **Menu → Settings & devices → Diagnostics → PWA Speed**. On desktop, press **Ctrl+K** and choose **PWA Speed**. The designated PC runs the checks. Turning on automatic checks includes a first check and saves the daily time in Beirut. A one-time check leaves the schedule unchanged. Pausing keeps the schedule, history and open problems.

**Open speed issues** lists each affected app. Each action shows a sample timing and any reloads, lost state or failed actions by device profile. “Usually” comes from the control or a previous healthy check. “Over the limit” refers to the check’s time limit. Select an app for all measurements. **View investigation** opens the linked conversation, which can cover earlier checks. **Investigation sent** confirms delivery only.

**Queued** means the Hub has saved the request and is waiting to measure the apps. Release tests or Quiet Host can hold the queue. The wait can last longer than the refresh interval. Leave the PC awake and choose **Continue in background** to close the panel. The queued check can start as soon as the PC is available, without waiting for the next daily check.

While the progress screen is open and connected, it requests status every 15 seconds. **Refresh now** reads the same request. Neither action starts a second scan. **Availability checked at** comes from the scheduler. **Status received at** only confirms a status read. If the availability time stops advancing, check that the designated Hub is online and has finished any update. Completed app counts appear once measurement starts. **Cancel check** stops the current batch.

Opening the panel previews the schedule. Existing schedules survive the upgrade. A manual scan uses the same runner.

## Turn on automatic checks

1. Review the apps due for the first batch, excluded apps and next run. A new schedule suggests 03:00 Beirut time. Change the time if needed. Disabled and archived apps stay out of the batch.
2. Select **Turn on automatic checks**. The Hub saves the schedule and starts the first batch in one request. If the preview changed, review the new selection before confirming. If the reply is lost, reconnect and inspect the saved setting and run before retrying. If the control is missing, check for Hub support (`d451ca8`) and refresh its snapshot.
3. Check the summary and individual app results. A night with nothing due records no passes. Transient failures retry only unresolved work after 15 minutes and then 60 minutes, even across a restart. A blocker needs attention immediately. Follow the existing investigation for further reports on the same incident. Look for a recovery notice when it clears.

Pausing retains settings, historical comparisons and open problems. Pause, skip and cancel remove the affected waiting automatic work. Review any unresolved apps before resuming.

The client change is `f83f9ca`. See `test/pwa-speed.test.cjs` in the client and `test/pwa-audit-automatic.test.cjs` and `test/pwa-speed-service.test.cjs` in the Hub.

## Owner and deployment records

The local owner file is ~/.theo/pwa-audit-owner.json. It identifies one paired device and one parent session. Keep one owner. If the PC changes, pause the schedule first and preserve the private audit directory, deployment history and parent link. Verify access and receipts on the replacement PC before enabling it.

The deployment record supplies build identity only. Keep release availability checks, browser correctness, cache parity and work-count checks enabled. A failed or missing measurement stays visible for retry. Missing usage coverage defaults to daily on Auto. Use an explicit cadence for known inactive apps.

## Retire outstanding legacy checks

1. Confirm the new release scripts, Hub and panel are available. Verify settings persistence with an isolated home first. Allow active legacy runs to finish.
2. Run python memory/Admin/pwa-release.py speed-retire and python isabi/build/release_batch.py speed-retire from the workspace containing those repositories. Inspect the pending and running entries in both dry runs.
3. Append --apply to each reviewed command. The standalone script takes a claim per check. Command Center checks the latest mark on write. Leave held work alone and retry after completion. Repeat both dry runs and expect no new candidates. Historical outcomes remain intact. A superseded check has no verdict.
4. Confirm a subsequent deployment records its build without adding a timing job, stopwatch, waiting badge or speed alert. If a legacy host writes a new pending record, update that host and repeat the migration.

## Recovery

Pause scheduling if scanning fails. Save private copies of ~/.theo/pwa-audit, ~/.theo/pwa-audit-builds.json and the owner file. Keep investigation receipts when recovering to avoid duplicate messages. Check the PC, signed Hub version, available browser slot and locally available deployed commits. Retry a single affected app before resuming.

For a release regression, ship the last verified compatible runtime through the usual version, release and live checks. Keep the retirement guards in place. If rolling back to older code, carry forward the guards on release completion, timing gates, the Hub launchers and notifications. Never requeue superseded records or turn automatic per-update timing back on. Use explicit manual diagnostics for an incident. Restore saved audit data only with the scheduler stopped, then verify the latest run and pending receipts before resuming.
