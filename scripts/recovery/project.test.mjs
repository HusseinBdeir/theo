import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { captureProject, restoreProject } from './project.mjs';

function git(cwd, ...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: '' });
  return execFileSync('git', args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
}

async function fixture(t) {
  const dir = await mkdtemp(path.join(import.meta.dirname, 'synthetic-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(dir, 'repo');
  git(dir, 'init', '--template=', '-b', 'main', root);
  git(root, 'config', 'user.name', 'Synthetic');
  git(root, 'config', 'user.email', 'test@example.invalid');
  await writeFile(path.join(root, '.gitignore'), '*.ignored\n');
  await writeFile(path.join(root, 'text'), 'base\n');
  await writeFile(path.join(root, 'binary'), Buffer.from([0, 255, 1]));
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'base');
  return { root, dir, dest: path.join(dir, 'restored') };
}

test('JSON round trip of linked worktree, local history and both layers', async t => {
  const { root, dir, dest } = await fixture(t);
  git(root, 'remote', 'add', 'origin', 'https://dummy:synthetic-token@example.invalid/repo');
  const work = path.join(dir, 'linked');
  git(root, 'worktree', 'add', '-b', 'topic/local', work);
  await writeFile(path.join(work, 'delete'), 'local\n');
  git(work, 'add', 'delete');
  git(work, 'commit', '-m', 'local only');
  await writeFile(path.join(work, 'text'), 'staged\n');
  await writeFile(path.join(work, 'binary'), Buffer.from([0, 128, 42]));
  await writeFile(path.join(work, 'new file'), 'new');
  git(work, 'add', '.');
  await rm(path.join(work, 'delete'));
  await writeFile(path.join(work, 'text'), 'working\n');
  await writeFile(path.join(work, 'binary'), Buffer.from([0, 255, 13, 10, 0]));
  await mkdir(path.join(work, 'notes'));
  await writeFile(path.join(work, 'notes/ok.bin'), Buffer.from([0, 42, 255]));
  await writeFile(path.join(work, 'skip'), 'unapproved');
  await writeFile(path.join(work, 'skip.ignored'), 'ignored');
  const snapshot = JSON.parse(JSON.stringify(await captureProject(work, ['notes/ok.bin'])));
  assert.deepEqual(snapshot.untracked.map(f => f.path), ['notes/ok.bin']);
  assert.ok(!Buffer.from(snapshot.bundle, 'base64').includes('synthetic-token'));
  await restoreProject(snapshot, dest);
  for (const args of [['log', '--format=%H'], ['branch', '--show-current'], ['diff', '--cached', '--binary'],
    ['diff', '--binary'], ['show', ':binary']]) {
    assert.deepEqual(git(dest, ...args), git(work, ...args), args.join(' '));
  }
  assert.equal(git(dest, 'remote').length, 0);
  assert.equal(git(dest, 'ls-files', '-o').toString(), 'notes/ok.bin\n');
  assert.deepEqual(await readFile(path.join(dest, 'notes/ok.bin')), Buffer.from([0, 42, 255]));
});

test('rejects unsafe, sensitive, ignored, tracked and symlink paths', async t => {
  const { root, dir } = await fixture(t);
  for (const name of ['../escape', '/abs', 'C:/file', 'a\\..\\b', '.GIT/config', '.env.local',
    'keys/id_rsa', 'credentials.json', 'server.pem']) {
    await assert.rejects(captureProject(root, [name]), /Unsafe|Sensitive/);
  }
  await writeFile(path.join(root, 'skip.ignored'), 'ignored');
  await writeFile(path.join(root, 'notes'), 'API_KEY=synthetic');
  await assert.rejects(captureProject(root, ['notes']), /Sensitive untracked content/);
  for (const name of ['text', 'skip.ignored']) {
    await assert.rejects(captureProject(root, [name]), /tracked or ignored/);
  }
  await symlink(dir, path.join(root, 'link'), 'junction');
  await assert.rejects(captureProject(root, ['link/repo/text']), /symlink/);
  await assert.rejects(restoreProject(await captureProject(root), path.join(root, 'link/out')), /symlink/);
  await rm(path.join(root, 'text'));
  await symlink(dir, path.join(root, 'text'), 'junction');
  await assert.rejects(captureProject(root), /symlink/);
  await rm(path.join(root, 'text'));
  git(root, 'update-index', '--add', '--cacheinfo', '120000', git(root, 'rev-parse', 'HEAD:text').toString().trim(), 'bad');
  await assert.rejects(captureProject(root), /symlink/);
});

test('detached HEAD, exclusive destination and rejection of tampered snapshots', async t => {
  const { root, dest, dir } = await fixture(t);
  git(root, 'checkout', '--detach');
  const snap = await captureProject(root);
  assert.deepEqual(snap.untracked, []);
  await assert.rejects(restoreProject(snap, root), { code: 'EEXIST' });
  await assert.rejects(restoreProject(snap, path.join(root, '.git/out')), /Unsafe/);
  assert.equal(await readFile(path.join(root, 'text'), 'utf8'), 'base\n');
  for (const change of [{ bundle: 'AAAA' }, { head: '0'.repeat(40) }, { staged: 'AAAA' },
    { untracked: [{ path: '../escape', data: '' }] }, { untracked: [{ path: 'x.ignored', data: '' }] },
    { untracked: [{ path: '.env', data: '' }] }]) {
    await assert.rejects(restoreProject({ ...snap, ...change }, dest));
    await assert.rejects(readFile(path.join(dir, 'escape')), { code: 'ENOENT' });
  }
  await restoreProject(snap, dest);
  assert.equal(git(dest, 'branch', '--show-current').length, 0);
  assert.equal(git(dest, 'status', '--porcelain').length, 0);
});
