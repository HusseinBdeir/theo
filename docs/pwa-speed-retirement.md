# Operating PWA Speed after the switch

On a phone, open **Menu ? PWA Speed**. On desktop, press **Ctrl+K** and choose **PWA Speed**. The designated PC runs the checks. Turning on automatic checks includes a first check and saves the daily time in Beirut. A one-time check leaves the schedule unchanged. Pausing keeps the schedule, history and open problems.

**Queued** means the Hub has saved the request and is waiting to measure the apps. Release tests or Quiet Host can hold the queue. The wait can last longer than the refresh interval. Leave the PC awake and choose **Continue in background** to close the panel. The queued check can start as soon as the PC is available, without waiting for the next daily check.

While the progress screen is open and connected, it requests status every 15 seconds. **Refresh now** reads the same request. Neither action starts a second scan. **Availability checked at** comes from the scheduler. **Status received at** only confirms a status read. If the availability time stops advancing, check that the designated Hub is online and has finished any update. Completed app counts appear once measurement starts. **Cancel check** stops the current batch.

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
