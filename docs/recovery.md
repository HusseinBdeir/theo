# THEO recovery pilot

Open Settings & Usage → Recovery or visit /recovery/ on a clean browser. Try the synthetic example. No backup runs automatically. The normal relay, archive and deletion behavior are unchanged.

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

## Pilot limits

- 64 MiB per encrypted snapshot including base64 expansion. No streaming migration or automatic synchronization. Different devices produce distinct snapshots. There is no automatic conflict merge, account index or account login recovery. Anyone with both secrets can read that snapshot.
- Codex response-item JSONL, Claude message JSONL and exported Antigravity text or normalized JSONL support readable text only. Tool data, some non-text blocks and unsupported records are skipped. Native databases, exact session resume and live processes are outside this pilot.
- One committed Git worktree per snapshot. No other refs, stash, submodules, symlinks, ignored files, LFS object storage, local settings or remote credentials. Untracked files require explicit selection. No automatic browser draft or attachment collection.
- If recovery fails, switch back to the untouched originals or a prior verified file. Do not erase the source device based on this pilot.
