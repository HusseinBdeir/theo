# THEO recovery guide

Open Settings & Usage → Recovery or visit /recovery/ on a clean browser. Try the synthetic example. The optional hourly publisher runs only when explicitly started. The normal relay, archive and deletion behavior are unchanged.

## Check another device with sample data

Run `node scripts/recovery/cloud-check.mjs create` with the same Wrangler access used for publishing. It uploads only a generated archived chat and check.txt. Anyone with the link can read the sample. The link contains the encrypted index checksum. The test uses a public demo key and a separate public grant derived from that checksum. Never substitute personal data.

Open the printed link in a fresh tab on the other laptop. Compare the displayed code and the contents of the downloaded check.txt with the code printed on the publishing computer. The browser checks both volume hashes and decrypts both volumes without contacting the original Hub. This tests browser recovery only. It does not identify the device, prove a personal backup exists or restore a running session.

Run `node scripts/recovery/cloud-check.mjs revoke <check-id>` with the 64 characters after #check= to retire the link. Reload to confirm access fails. Synthetic encrypted volumes remain in R2.

## Before selecting data

The person publishing a backup runs Node 22 and Git in a trusted checkout. Use a separate private directory outside all repositories and sync folders. Keep the recovery key in a password manager available on another device. The encrypted file is an independent recovery copy. The grant lets one recipient fetch that file from R2. Losing the key makes the file unreadable. Revocation blocks future downloads with that grant. It cannot erase copies.

Review every selection including the full Git history reachable from HEAD, plaintext chat messages, approved files, drafts and preferences. They may contain private information. Filename and tool filters cannot remove all secrets. Never select browser profiles, provider credentials, secret files or access tokens. Stop edits before packing. Use only your own trusted snapshots and projects.

## Select, pack and verify

Create selection.json outside the checkout. Include only needed fields. Use absolute paths for source files and forward slashes for Git paths.

```json
{
  "sessions": [
    {"id":"sample-1","title":"Research","provider":"claude","source":"C:/example/session.jsonl","archived":true,"group":"Notes","attachments":["C:/example/report.txt"]}
  ],
  "project":{"root":"C:/example/small-repo","approvedUntracked":["draft.txt"]},
  "drafts":[{"text":"Recheck figures"}],
  "preferences":{"theme":"Graphite"}
}
```

Run from the release checkout, replacing the example directory. Each output must be new. Use a new filename for each version or device.

```powershell
$d = 'C:/example/private'
node scripts/recovery/backup.mjs pack "$d/selection.json" "$d/recovery.theokey" "$d/one.theovault"
node scripts/recovery/backup.mjs verify "$d/one.theovault" "$d/recovery.theokey"
```

Open the local file and check the conversation and attachment contents against the originals. The reader decrypts and searches in memory. Lock when done. Keep an independently verified offline copy. A successful integrity check cannot prove every source was selected.

## Publish a reviewed copy

The publishing computer needs authenticated Wrangler with access to theo-portability-v1. For a different installation set THEO_WRANGLER_JS to the absolute Wrangler JS entry point. Upload and verify ciphertext before issuing a fresh grant. Repeat publish with a different grant filename for a second device. Keep the key and grant separate. Never send them in URLs or chat.

```powershell
node scripts/recovery/backup.mjs publish "$d/one.theovault" "$d/recovery.theokey" "$d/phone.theogrant"
node scripts/recovery/backup.mjs revoke "$d/phone.theogrant"
```

Run revoke only when retiring the grant. It leaves encrypted snapshots in place. There is no automatic retention policy. Retry interrupted uploads with the same encrypted file and a fresh grant filename. Content hashes keep different versions separate. If a grant file already exists after a failed attempt, revoke it before retrying.

## Recover on another computer

For reading, choose Remote and enter the grant and key separately. For Git restoration, use the CLI with the two secret files. Download requires the live site. Local recovery works without the original Hub.

```powershell
node scripts/recovery/backup.mjs download "$d/laptop.theogrant" "$d/recovery.theokey" "$d/download.theovault"
node scripts/recovery/backup.mjs restore-project "$d/download.theovault" "$d/recovery.theokey" "$d/new-repo"
node scripts/recovery/backup.mjs handoff "$d/download.theovault" "$d/recovery.theokey" "$d/context.txt" sample-1
```

Compare HEAD, staged and unstaged diffs, untracked files and project tests before using the new directory. Reconfigure remotes and sign in again. Review the handoff text before using it in a new conversation.

## Single snapshot limits

- 64 MiB per encrypted snapshot including base64 expansion. Use libraries below for larger files and repeated publishing. Different devices produce distinct snapshots. There is no automatic conflict merge, account index or account login recovery. Anyone with both secrets can read that snapshot.
- Codex response-item JSONL, Claude message JSONL and exported Antigravity text or normalized JSONL support readable text only. Tool data, some non-text blocks and unsupported records are skipped. Native databases, exact session resume and live processes are outside this pilot.
- One committed Git worktree per snapshot. No other refs, stash, submodules, symlinks, ignored files, LFS object storage, local settings or remote credentials. Untracked files require explicit selection. No automatic browser draft or attachment collection.
- If recovery fails, switch back to the untouched originals or a prior verified file. Do not erase the source device based on this pilot.


## Larger libraries

Use the same reviewed selection format, omitting project. Add a top-level files array of absolute file paths, for example ["C:/example/report.pdf", "C:/example/closed.db"]. Use unique filenames. Close writers first. Copy a consistent database export, including any required sidecars. An opaque database copy preserves bytes only. Verify application-level recovery separately. Never use the live credential or browser directories as inputs.

The library contains a small encrypted index, one encrypted volume for each readable conversation, and 2 MiB pieces for separate files. A library holds up to 16,000 volumes. A readable chat and its inline attachments must still fit one 64 MiB encrypted volume. Put larger files in files. The index includes titles, group membership, parent links, pins, drafts and selected preferences. Search uses titles. The reader retrieves chat text only when selected. Restore separate files with the CLI.

```powershell
$d = 'C:/example/private'
$cli = 'scripts/recovery/library.mjs'
node $cli key "$d/library.theokey"
node $cli pack "$d/selection.json" "$d/library.theokey" "$d/first"
node $cli verify "$d/first" "$d/library.theokey"
node $cli publish "$d/first" "$d/library.theokey" "$d/one.theogrant"
```

On another device open Remote with the two secrets or select index.theovault plus its sibling volumes together in Local. For a full restore use the following commands. Retry an interrupted download to the same folder with the same version. Use a new folder for a changed version. A corrupt existing file stops recovery instead of being overwritten.

```powershell
node $cli download "$d/one.theogrant" "$d/library.theokey" "$d/received"
node $cli restore-files "$d/received" "$d/library.theokey" "$d/restored"
node $cli handoff "$d/received" "$d/library.theokey" "$d/notes.txt" sample-1
node scripts/recovery/backup.mjs revoke "$d/one.theogrant"
```

## Optional hourly backups

Use a separate publisher directory for each source computer and selection. Each paired device can read every future version of that selection while its grant is active. Approve the contents before starting. Keep the key and publisher state safe. Do not clone publisher state to multiple computers.

```powershell
node $cli init "$d/publisher"
node $cli sync "$d/selection.json" "$d/library.theokey" "$d/publisher"
node $cli pair "$d/publisher" "$d/phone.theogrant"
node $cli watch "$d/selection.json" "$d/library.theokey" "$d/publisher"
```

Sync runs once. Watch repeats hourly while running on an awake host. Stop with Ctrl+C between runs. Restart to reread a changed selection. The command installs no service and makes no changes to source files. Pair each additional device separately. Revoke its grant with the same revoke command above. Updates never recreate retired device grants. Reopen the reader to see a new version.

The publisher checks the selected sources, keeps previous local versions, reuses unchanged encrypted entries and verifies remote bytes before advancing the current version. A changed file is repacked in full. Storage grows with changes and failed attempts. No automatic expiry, account-wide discovery or merging between publishers is provided. Keep disk space for prior versions and at least one additional full copy. If interrupted, check that no publisher is running before removing a stale empty running directory. The latest file names the last recorded local version. Open any earlier local folder directly or publish it under a fresh one-time grant. Never discard the only working device before a separate-machine restore test.
