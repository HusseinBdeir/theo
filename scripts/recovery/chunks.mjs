// Streaming encrypted file backup. A file is read in 2 MiB pieces and each piece is
// sealed as its own vault snapshot, so no part ever nears the 64 MiB snapshot limit.
// The caller owns storage (put / get) and keeps the returned entry inside a sealed snapshot.
import {createHash, randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {link, lstat, open, realpath, rename, rm} from 'node:fs/promises';
import path from 'node:path';
import {limit, openVault, sealVault} from '../../recovery/vault.mjs';

export const chunkSize = 2 * 1024 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');
const hex64 = /^[0-9a-f]{64}$/;
const changed = () => Error('Source changed during backup. Close the program using it and try again.');

function checkKey(keyHex) {
  if (typeof keyHex !== 'string' || !/^[0-9a-f]{64}$/i.test(keyHex)) throw Error('Expected a 64-character recovery key.');
}

// Login material stays out of backups, whatever folder or file name carries it.
const secretPart = /^(?:\.env(?:\..*)?|\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker|\.git|\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.?credentials?(?:\..*)?|\.?secrets?(?:\..*)?)$/i;
const secretName = /^(?:auth|tokens?)\.json$|\.(?:pem|key|theokey|theogrant|pfx|p12|jks|keystore|kdbx|ppk)$|^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.|$)|api[._-]?keys?|private[._-]?keys?|service[._-]?account|passwords?|passwd/i;
function refuseCredential(parts) {
  if (parts.some(part => secretPart.test(part)) || secretName.test(parts.at(-1))) throw Error('Credential files are not backed up or restored.');
}

// One plain file name that is valid on Windows, macOS and Linux alike.
function safeName(name) {
  if (typeof name !== 'string' || !name || !name.isWellFormed() || Buffer.byteLength(name) > 255 ||
      /[\\/:*?"<>|\x00-\x1f\x7f]/.test(name) || /[. ]$/.test(name) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name)) throw Error('Unsafe file name.');
  refuseCredential([name]);
  return name;
}

function plainPath(value, mustBeAbsolute) {
  if (typeof value !== 'string' || !value || value.includes('\0') || /^[\\/]{2}[.?][\\/]/.test(value) ||
      value.split(/[\\/]/).includes('..') || (mustBeAbsolute && !path.isAbsolute(value)))
    throw Error('Expected an absolute path without traversal.');
  return path.resolve(value);
}

// Every component must be a real directory: no symlinks or junctions on the way.
async function realDirectory(dir) {
  for (let p = dir; p !== path.dirname(p); p = path.dirname(p)) {
    const stat = await lstat(p);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('Unsafe directory or symlink.');
  }
}

async function readAt(handle, buffer, position) {
  let filled = 0;
  while (filled < buffer.length) {
    const {bytesRead} = await handle.read(buffer, filled, buffer.length - filled, position + filled);
    if (!bytesRead) break;
    filled += bytesRead;
  }
  return filled;
}

// Windows reports no volume number for a path lookup, only for an open handle.
const sameFile = (a, b) => (a.dev === b.dev || !a.dev || !b.dev) && a.ino === b.ino &&
  a.size === b.size && a.mtimeNs === b.mtimeNs;

// put(bytes) stores one encrypted part and returns the SHA-256 hex of what it stored.
// Any file type is taken as opaque bytes, native .db files included.
export async function packFile(absoluteSource, keyHex, put) {
  checkKey(keyHex);
  if (typeof put !== 'function') throw TypeError('Expected a put function.');
  const source = plainPath(absoluteSource, true);
  await realDirectory(path.dirname(source));
  const listed = await lstat(source, {bigint: true});
  if (!listed.isFile()) throw Error('Expected a regular file, not a symlink or folder.');
  // The resolved path also exposes Windows short names and trailing-dot aliases.
  const resolved = await realpath(source);
  for (const p of [source, resolved]) {
    const parts = p.split(/[\\/]/).filter(Boolean);
    refuseCredential(parts);
    safeName(parts.at(-1));
  }
  const handle = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat({bigint: true});
    const size = Number(before.size);
    if (!before.isFile() || !sameFile(listed, before) || !Number.isSafeInteger(size)) throw changed();
    const buffer = Buffer.allocUnsafe(chunkSize);
    const whole = createHash('sha256');
    const parts = [];
    let offset = 0;
    for (let n; (n = await readAt(handle, buffer, offset)) > 0;) {
      offset += n;
      if (offset > size) throw changed();
      const piece = buffer.subarray(0, n);
      whole.update(piece);
      const sealed = await sealVault({createdAt: new Date().toISOString(), sessions: [], drafts: [],
        preferences: {}, chunk: piece.toString('base64')}, keyHex);
      const digest = sha(sealed);
      const stored = await put(sealed);
      if (typeof stored !== 'string' || stored.toLowerCase() !== digest) throw Error('Storage did not confirm the encrypted part.');
      parts.push(digest);
      if (n < chunkSize) break;
    }
    const sha256 = whole.digest('hex');
    // Read everything once more. Timestamps alone miss writes through a memory map or a
    // still-open handle, so the two passes must agree byte for byte.
    const again = createHash('sha256');
    let seen = 0;
    for (let n; (n = await readAt(handle, buffer, seen)) > 0;) {
      again.update(buffer.subarray(0, n));
      seen += n;
    }
    const after = await handle.stat({bigint: true});
    const now = await lstat(source, {bigint: true});
    if (offset !== size || seen !== size || again.digest('hex') !== sha256 ||
        !sameFile(before, after) || !sameFile(before, now)) throw changed();
    return {name: path.basename(resolved), size, sha256, parts};
  } finally {
    await handle.close();
  }
}

// Give a finished file its final name without ever replacing anything. Where hard links
// are unavailable (exFAT, some shares) the name is claimed empty first, then moved over.
export async function place(temp, final, hardlink = link) {
  try {
    try {
      await hardlink(temp, final);
    } catch (error) {
      if (!['EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EMLINK'].includes(error.code)) throw error;
      await (await open(final, 'wx', 0o600)).close();
      try {
        await rename(temp, final);
      } catch (failed) {
        await rm(final, {force: true});
        throw failed;
      }
      return;
    }
  } catch (error) {
    throw error.code === 'EEXIST' ? Error('A file with this name already exists.') : error;
  }
  // The file is complete under its final name. A leftover second link is only clutter.
  await rm(temp, {force: true}).catch(() => {});
}

// get(digestHex) returns the stored encrypted part. Returns the path of the new file.
export async function restoreFile(entry, keyHex, get, destinationDir) {
  checkKey(keyHex);
  if (typeof get !== 'function') throw TypeError('Expected a get function.');
  const {name, size, sha256, parts} = entry ?? {};
  safeName(name);
  if (!Number.isSafeInteger(size) || size < 0 || typeof sha256 !== 'string' || !hex64.test(sha256) ||
      !Array.isArray(parts) || parts.length !== Math.ceil(size / chunkSize) ||
      !parts.every(part => typeof part === 'string' && hex64.test(part)) || new Set(parts).size !== parts.length)
    throw Error('Invalid file entry.');
  const dir = plainPath(destinationDir, false);
  await realDirectory(dir);
  const final = path.join(dir, name);
  if (path.dirname(final) !== dir || path.basename(final) !== name) throw Error('Unsafe file name.');
  const exists = await lstat(final).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  if (exists) throw Error('A file with this name already exists.');
  const temp = path.join(dir, '.theo-restore-' + randomBytes(8).toString('hex') + '.partial');
  const handle = await open(temp, 'wx', 0o600);
  try {
    try {
      const whole = createHash('sha256');
      for (const [i, digest] of parts.entries()) {
        const sealed = await get(digest);
        if (!(sealed instanceof Uint8Array) || sealed.length > limit || sha(sealed) !== digest)
          throw Error('Encrypted part failed its integrity check.');
        const doc = await openVault(sealed, keyHex);
        const piece = typeof doc.chunk === 'string' ? Buffer.from(doc.chunk, 'base64') : null;
        if (!piece || piece.length !== (i < parts.length - 1 ? chunkSize : size - chunkSize * i))
          throw Error('Encrypted part has an unexpected size.');
        whole.update(piece);
        for (let done = 0; done < piece.length;) done += (await handle.write(piece, done, piece.length - done)).bytesWritten;
      }
      if (whole.digest('hex') !== sha256) throw Error('Restored contents do not match the recorded file.');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await place(temp, final);
  } catch (error) {
    await rm(temp, {force: true});
    throw error;
  }
  return final;
}
