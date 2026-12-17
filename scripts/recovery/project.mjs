import { spawn } from 'node:child_process';
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';

const devNull = '/dev/null'; // Git for Windows also expects this spelling.

// Keep the caller's repository selection, credentials and Git helpers out of recovery.
function git(cwd, args, input, allowed = [0]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, {
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: devNull, GIT_ATTR_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1',
    GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1',
  });
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-c', 'core.hooksPath=' + devNull, '-c', 'core.fsmonitor=false',
      '-c', 'core.protectNTFS=true', '-c', 'core.protectHFS=true', ...args],
    { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = [];
    let size = 0;
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > 48 * 1024 * 1024) {
        child.kill();
        reject(new Error('Git output exceeds the recovery pilot size limit'));
      } else chunks.push(chunk);
    });
    child.on('error', reject);
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
    child.stdin.end(input);
    child.on('close', code => {
      if (allowed.includes(code)) resolve(Buffer.concat(chunks));
      else reject(new Error(`Git ${args[0]} failed (${code})`));
    });
  });
}

function safePath(file) {
  if (typeof file !== 'string' || /[\\:*?"<>|\x00-\x1f\x7f]/.test(file) ||
      file.split('/').some(part => !part || /[. ]$/.test(part) ||
        /^(?:\.git|git~\d+)$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part))) {
    throw new Error('Unsafe project path');
  }
}

function approvedPath(file) {
  safePath(file);
  const sensitive = /^(?:env|secrets?|credentials?|passwords?|passwd|tokens?|auth|ssh|aws|gnupg|netrc|npmrc|pypirc|gitconfig|docker|kube|pem|key|p12|pfx|jks|keystore|kdbx)$/i;
  if (file.split(/[/. _-]/).some(part => sensitive.test(part)) ||
      /(?:api[._-]?keys?|private[._-]?keys?|id_(?:rsa|dsa|ecdsa|ed25519)|service[._-]?account)/i.test(file)) {
    throw new Error('Sensitive untracked path');
  }
}

function checkedContents(bytes) {
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|secret|token|api[_-]?key)["']?\s*[:=]\s*\S|https?:\/\/[^/\s]+:[^/\s]+@/i.test(bytes.toString())) {
    throw new Error('Sensitive untracked content');
  }
  return bytes;
}

async function directory(value) {
  if (typeof value !== 'string' || !value || value.split(/[\\/]/).includes('..')) {
    throw new Error('Unsafe directory path');
  }
  const absolute = path.resolve(value);
  for (let p = absolute; p !== path.dirname(p); p = path.dirname(p)) {
    const stat = await lstat(p);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe directory or symlink');
  }
  return absolute;
}

function records(bytes) {
  if (!isUtf8(bytes)) throw new Error('Invalid UTF-8 path');
  return bytes.toString().split('\0').filter(Boolean);
}

async function validateIndex(root, head = false, inspectWorktree = false) {
  const args = head ? ['ls-tree', '-rz', 'HEAD'] : ['ls-files', '-sz'];
  const checked = new Set();
  for (const entry of records(await git(root, args))) {
    const tab = entry.indexOf('\t');
    if (!/^100(?:644|755) (?:blob [a-f0-9]+|[a-f0-9]+ 0)$/.test(entry.slice(0, tab))) {
      throw new Error('Unsupported symlink, submodule or unmerged entry');
    }
    const file = entry.slice(tab + 1);
    safePath(file);
    if (!inspectWorktree) continue;
    let current = root;
    for (const part of file.split('/')) {
      current = path.join(current, part);
      if (checked.has(current)) continue;
      try {
        const stat = await lstat(current);
        if (stat.isSymbolicLink()) throw new Error('Unsupported worktree symlink');
        if (!stat.isDirectory()) break;
        checked.add(current);
      } catch (error) {
        if (error.code === 'ENOENT') break; // Unstaged deletion.
        throw error;
      }
    }
  }
}

function base64(bytes) {
  return bytes.toString('base64');
}

function decode(value) {
  if (typeof value !== 'string') throw new Error('Invalid snapshot data');
  const bytes = Buffer.from(value, 'base64');
  if (base64(bytes) !== value) throw new Error('Invalid snapshot encoding');
  return bytes;
}

export async function captureProject(root, approvedUntracked = []) {
  root = await directory(root);
  if (!Array.isArray(approvedUntracked)) throw new TypeError('Expected approved paths');
  const files = [...new Set(approvedUntracked)];
  files.forEach(approvedPath);
  if ((await lstat(path.join(root, '.git'))).isSymbolicLink()) throw new Error('Unsafe .git symlink');
  if ((await git(root, ['rev-parse', '--show-prefix'])).toString() !== '\n' ||
      (await git(root, ['rev-parse', '--is-shallow-repository'])).toString().trim() !== 'false') {
    throw new Error('Expected a complete Git worktree root');
  }
  const head = (await git(root, ['rev-parse', '--verify', 'HEAD'])).toString().trim();
  const branch = (await git(root, ['branch', '--show-current'])).toString().trim();
  if (branch) safePath(branch);
  await validateIndex(root, true);
  await validateIndex(root, false, true);
  if ((await git(root, ['config', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|process)$'], null, [0, 1])).length) {
    throw new Error('External Git filters are unsupported');
  }
  const untracked = [];
  for (const file of files) {
    await directory(path.join(root, path.dirname(file)));
    const full = path.join(root, file);
    const stat = await lstat(full);
    if (!stat.isFile()) throw new Error('Expected regular untracked file, no symlinks');
    const listed = await git(root, ['--literal-pathspecs', 'ls-files', '-zo', '--exclude-standard', '--', file]);
    if (!records(listed).includes(file)) throw new Error('Path is tracked or ignored');
    untracked.push({ path: file, data: base64(checkedContents(await readFile(full))), executable: !!(stat.mode & 0o111) });
  }
  const diff = ['diff', '--binary', '--full-index', '--no-ext-diff', '--no-textconv', '--no-renames',
    '--src-prefix=a/', '--dst-prefix=b/', '--no-color', '--ignore-submodules=all'];
  const staged = await git(root, [...diff, '--cached', head, '--']);
  const unstaged = await git(root, [...diff, '--']);
  const bundle = await git(root, ['bundle', 'create', '-q', '-', 'HEAD']);
  if ((await git(root, ['rev-parse', 'HEAD'])).toString().trim() !== head) throw new Error('HEAD changed during capture');
  return { version: 1, head, branch, bundle: base64(bundle), staged: base64(staged),
    unstaged: base64(unstaged), untracked };
}

export async function restoreProject(snapshot, newPath) {
  if (snapshot?.version !== 1 || typeof snapshot.head !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(snapshot.head) ||
      typeof snapshot.branch !== 'string' || !Array.isArray(snapshot.untracked)) {
    throw new Error('Invalid project snapshot');
  }
  const { head, branch, untracked } = snapshot;
  if (branch) safePath(branch);
  for (const file of untracked) approvedPath(file.path);
  if (typeof newPath !== 'string' || !newPath || newPath.split(/[\\/]/).includes('..')) {
    throw new Error('Unsafe destination path');
  }
  const root = path.resolve(newPath);
  safePath(root.slice(path.parse(root).root.length).split(path.sep).join('/'));
  await directory(path.dirname(root));
  // Only clean up a directory this invocation exclusively created.
  await mkdir(root, { mode: 0o700 });
  try {
    await git(root, ['init', '-q', '--template=', '--object-format=' + (head.length === 64 ? 'sha256' : 'sha1')]);
    const refs = await git(root, ['bundle', 'unbundle', '-'], decode(snapshot.bundle));
    if (refs.toString().trim() !== head + ' HEAD') throw new Error('Unexpected bundle HEAD');
    if (branch) await git(root, ['symbolic-ref', 'HEAD', 'refs/heads/' + branch]);
    await git(root, ['update-ref', '--no-deref', branch ? 'refs/heads/' + branch : 'HEAD', head]);
    await git(root, ['read-tree', head]);
    await validateIndex(root);
    // Apply both layers in the index so no unchecked tree reaches the filesystem.
    const apply = async value => {
      const patch = decode(value);
      if (patch.length) await git(root, ['apply', '--cached', '--whitespace=nowarn', '-'], patch);
      await validateIndex(root);
    };
    await apply(snapshot.staged);
    const stagedTree = (await git(root, ['write-tree'])).toString().trim();
    await apply(snapshot.unstaged);
    await git(root, ['checkout-index', '--all']);
    await git(root, ['read-tree', stagedTree]);
    for (const file of untracked) {
      const input = Buffer.from(file.path + '\0');
      if ((await git(root, ['check-ignore', '--no-index', '-z', '--stdin'], input, [0, 1])).length ||
          (await git(root, ['--literal-pathspecs', 'ls-files', '-z', '--', file.path])).length) {
        throw new Error('Untracked path is ignored or tracked');
      }
      const full = path.join(root, file.path);
      await mkdir(path.dirname(full), { recursive: true });
      await writeFile(full, checkedContents(decode(file.data)), { flag: 'wx', mode: file.executable ? 0o700 : 0o600 });
    }
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
