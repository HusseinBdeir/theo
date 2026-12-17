import test from 'node:test';
import assert from 'node:assert/strict';
import {lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, symlink, utimes, writeFile} from 'node:fs/promises';
import {join, sep} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash, randomBytes} from 'node:crypto';
import {limit, sealVault} from '../../recovery/vault.mjs';
import {chunkSize, packFile, place, restoreFile} from './chunks.mjs';

const MiB = 1024 * 1024;
const secret = () => randomBytes(32).toString('hex');
const hash = data => createHash('sha256').update(data).digest('hex');

// Synthetic data only, in a private scratch folder that is removed afterwards.
async function scratch(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'theo-chunks-')));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}

async function folder(parent, name) {
  const dir = join(parent, name);
  await mkdir(dir);
  return dir;
}

function store() {
  const objects = new Map();
  return {
    objects,
    put: async bytes => {
      const digest = hash(bytes);
      objects.set(digest, bytes);
      return digest;
    },
    get: async digest => objects.get(digest),
  };
}

async function synthetic(file, size) {
  const whole = createHash('sha256');
  const handle = await open(file, 'wx');
  try {
    for (let left = size; left > 0;) {
      const piece = randomBytes(Math.min(MiB, left));
      whole.update(piece);
      await handle.write(piece);
      left -= piece.length;
    }
  } finally {
    await handle.close();
  }
  return whole.digest('hex');
}

test('a file over 64 MiB round trips; corrupted, reordered and swapped parts are refused', async t => {
  const dir = await scratch(t);
  const key = secret();
  const source = join(dir, 'library.bin');
  const size = 70 * MiB + 123;
  const digest = await synthetic(source, size);
  const {objects, put, get} = store();
  const entry = await packFile(source, key, put);

  assert.deepEqual({...entry, parts: entry.parts.length}, {name: 'library.bin', size, sha256: digest, parts: Math.ceil(size/chunkSize)});
  assert.deepEqual(JSON.parse(JSON.stringify(entry)), entry);
  assert.deepEqual([...objects.keys()], entry.parts);
  for (const [name, bytes] of objects) {
    assert.equal(hash(bytes), name);
    assert(bytes.length < limit / 2);
    assert.equal(Buffer.from(bytes.subarray(0, 13)).toString(), 'THEO-VAULT-1\n');
  }
  const plainStart = (await readFile(source)).subarray(0, 32);
  assert(!Buffer.from(objects.get(entry.parts[0])).includes(plainStart));

  const out = await folder(dir, 'out');
  const written = await restoreFile(JSON.parse(JSON.stringify(entry)), key, get, out);
  assert.equal(written, join(out, 'library.bin'));
  assert.equal(hash(await readFile(written)), digest);
  assert.deepEqual(await readdir(out), ['library.bin']);

  const bad = await folder(dir, 'bad');
  const refused = async (changedEntry, reader, pattern, secretKey = key) => {
    await assert.rejects(restoreFile(changedEntry, secretKey, reader, bad), pattern);
    assert.deepEqual(await readdir(bad), []);
  };
  const [a, b, c, d] = entry.parts;
  const e = entry.parts.at(-1);

  await t.test('two full parts in the wrong order', () =>
    refused({...entry, parts: [b, a, ...entry.parts.slice(2)]}, get, /do not match/));
  await t.test('the short last part moved forward', () =>
    refused({...entry, parts: [e, ...entry.parts.slice(1,-1), a]}, get, /unexpected size/));
  await t.test('a flipped byte in stored ciphertext', async () => {
    const flipped = Uint8Array.from(objects.get(c));
    flipped[flipped.length >> 1] ^= 1;
    await refused(entry, async name => name === c ? flipped : objects.get(name), /integrity check/);
  });
  await t.test('storage answering with another valid part', () =>
    refused(entry, async name => objects.get(name === a ? b : name), /integrity check/));
  await t.test('a truncated part', () =>
    refused(entry, async name => name === d ? objects.get(d).subarray(0, -1) : objects.get(name), /integrity check/));
  await t.test('a part sealed with the right key but other contents', async () => {
    const forged = await sealVault({createdAt: new Date().toISOString(), sessions: [], drafts: [], preferences: {},
      chunk: randomBytes(chunkSize).toString('base64')}, key);
    const other = new Map(objects).set(hash(forged), forged);
    await refused({...entry, parts: [hash(forged), ...entry.parts.slice(1)]}, async name => other.get(name), /do not match/);
  });
  await t.test('missing, repeated or extra parts', async () => {
    await refused({...entry, parts: [a, b, c, d]}, get, /Invalid file entry/);
    await refused({...entry, parts: [...entry.parts.slice(0,-1), d]}, get, /Invalid file entry/);
    await refused({...entry, parts: [...entry.parts, e]}, get, /Invalid file entry/);
    await refused(entry, async name => name === e ? undefined : objects.get(name), /integrity check/);
  });
  await t.test('a changed size, hash or key', async () => {
    await refused({...entry, size: size - 1}, get, /unexpected size/);
    await refused({...entry, sha256: hash('other')}, get, /do not match/);
    await refused(entry, get, /Could not open/, secret());
    await refused(entry, get, /recovery key/, 'short');
  });
});

test('empty, tiny and exact-boundary files; a native .db is opaque bytes', async t => {
  const dir = await scratch(t);
  const out = await folder(dir, 'out');
  const key = secret();
  const db = Buffer.concat([Buffer.from('SQLite format 3\0'), randomBytes(5000), Buffer.alloc(4096)]);
  const cases = {
    'empty.bin': [Buffer.alloc(0), 0],
    'one.bin': [Buffer.from('x'), 1],
    'library.db': [db, 1],
    'exact.bin': [randomBytes(chunkSize), 1],
    'over.bin': [randomBytes(chunkSize + 1), 2],
  };
  for (const [name, [bytes, count]] of Object.entries(cases)) {
    const {objects, put, get} = store();
    await writeFile(join(dir, name), bytes);
    const entry = await packFile(join(dir, name), key, put);
    assert.deepEqual(entry, {name, size: bytes.length, sha256: hash(bytes), parts: [...objects.keys()]});
    assert.equal(entry.parts.length, count);
    assert.deepEqual(await readFile(await restoreFile(entry, key, get, out)), bytes);
  }
  assert.deepEqual((await readdir(out)).sort(), Object.keys(cases).sort());
});

test('pack refuses symlinks, credential paths, traversal and anything but a regular file', async t => {
  const dir = await scratch(t);
  const key = secret();
  const {objects, put} = store();
  const file = join(dir, 'note.txt');
  await writeFile(file, 'synthetic');
  const real = await folder(dir, 'real');
  await writeFile(join(real, 'inside.txt'), 'synthetic');

  await assert.rejects(packFile('note.txt', key, put), /absolute path/);
  await assert.rejects(packFile(real + sep + '..' + sep + 'note.txt', key, put), /traversal/);
  await assert.rejects(packFile(dir + '/real/../note.txt', key, put), /traversal/);
  await assert.rejects(packFile(real, key, put), /regular file/);
  await assert.rejects(packFile(join(dir, 'absent.txt'), key, put), {code: 'ENOENT'});
  await assert.rejects(packFile(file, 'short', put), /recovery key/);
  await assert.rejects(packFile(file, key, async () => hash('something else')), /did not confirm/);
  await assert.rejects(packFile(file, key, async () => undefined), /did not confirm/);

  for (const name of ['.env', '.env.local', 'server.pem', 'id_rsa', 'credentials.json', '.credentials.json',
    'auth.json', 'token.json', 'store.kdbx', 'my-api-key.txt', 'passwords.txt']) {
    await writeFile(join(dir, name), 'synthetic');
    await assert.rejects(packFile(join(dir, name), key, put), /Credential/, name);
  }
  for (const name of ['.ssh', '.aws', 'secrets', '.git']) {
    const hidden = await folder(dir, name);
    await writeFile(join(hidden, 'data.bin'), 'synthetic');
    await assert.rejects(packFile(join(hidden, 'data.bin'), key, put), /Credential/, name);
  }

  // A junction needs no special rights on Windows and is a plain symlink elsewhere.
  await symlink(real, join(dir, 'linked'), 'junction');
  await assert.rejects(packFile(join(dir, 'linked', 'inside.txt'), key, put), /symlink/);
  try {
    await symlink(file, join(dir, 'alias.txt'), 'file');
    await assert.rejects(packFile(join(dir, 'alias.txt'), key, put), /regular file/);
  } catch (error) {
    if (error.code !== 'EPERM') throw error;
    t.diagnostic('File symlinks need developer mode here; the junction case covers links.');
  }
  // Only the confirmation checks reached storage; every other refusal came first.
  assert.equal(objects.size, 0);
});

test('pack fails when the source changes while it is being read', async t => {
  const dir = await scratch(t);
  const key = secret();
  const stamp = new Date(Date.now() - 3600_000);
  stamp.setMilliseconds(0);
  const fresh = async name => {
    const file = join(dir, name);
    await writeFile(file, randomBytes(4096));
    await utimes(file, stamp, stamp);
    return file;
  };
  const during = (file, change) => packFile(file, key, async bytes => {
    await change(file);
    return hash(bytes);
  });

  const steady = await fresh('steady.bin');
  assert.equal((await during(steady, async () => {})).size, 4096);

  await assert.rejects(during(await fresh('grown.bin'), file => writeFile(file, 'more', {flag: 'a'})), /changed during backup/);

  // Same size and the same timestamp: only the second read can tell.
  const quiet = await fresh('quiet.bin');
  const before = await stat(quiet, {bigint: true});
  await assert.rejects(during(quiet, async file => {
    const handle = await open(file, 'r+');
    await handle.write(Buffer.from('changed'), 0, 7, 100);
    await handle.close();
    await utimes(file, stamp, stamp);
  }), /changed during backup/);
  const after = await stat(quiet, {bigint: true});
  assert.equal(after.mtimeNs, before.mtimeNs);
  assert.equal(after.size, before.size);

  // Same bytes under the same name, but a different file.
  const swapped = await fresh('swapped.bin');
  await assert.rejects(during(swapped, async file => {
    const bytes = await readFile(file);
    await rename(file, file + '.old');
    await writeFile(file, bytes);
    await utimes(file, stamp, stamp);
  }), /changed during backup/);
});

test('restore writes only safe new names and leaves no partial file behind', async t => {
  const dir = await scratch(t);
  const key = secret();
  const {put, get} = store();
  const source = join(dir, 'note.txt');
  await writeFile(source, 'synthetic contents');
  const entry = await packFile(source, key, put);
  const out = await folder(dir, 'out');

  for (const name of ['../note.txt', '..', '.', 'a/b.txt', 'a\\b.txt', 'C:note.txt', 'note.txt:stream', 'con', 'NUL.txt',
    'note.txt.', 'note.txt ', 'bad\nname', '', 'x'.repeat(256), '.env', 'id_ed25519', 'server.key', 'credentials', 7, null]) {
    await assert.rejects(restoreFile({...entry, name}, key, get, out), /Unsafe file name|Credential/, String(name));
  }
  for (const broken of [null, {...entry, size: -1}, {...entry, size: 1.5}, {...entry, sha256: 'abc'},
    {...entry, sha256: entry.sha256.toUpperCase()}, {...entry, parts: 'x'}, {...entry, parts: ['../' + entry.parts[0]]}]) {
    await assert.rejects(restoreFile(broken, key, get, out), /Invalid file entry|Unsafe file name/);
  }
  for (const reply of ['text', undefined, [1, 2, 3]]) {
    await assert.rejects(restoreFile(entry, key, async () => reply, out), /integrity check/);
  }
  assert.deepEqual(await readdir(out), []);

  await assert.rejects(restoreFile(entry, key, get, join(dir, 'absent')), {code: 'ENOENT'});
  await assert.rejects(restoreFile(entry, key, get, source), /Unsafe directory/);
  await assert.rejects(restoreFile(entry, key, get, out + sep + '..' + sep + 'out'), /traversal/);
  await symlink(out, join(dir, 'linked'), 'junction');
  await assert.rejects(restoreFile(entry, key, get, join(dir, 'linked')), /symlink/);
  assert.deepEqual(await readdir(out), []);

  // An existing file is never replaced, whether it was there first or appears mid-restore.
  await writeFile(join(out, 'note.txt'), 'keep me');
  await assert.rejects(restoreFile(entry, key, get, out), /already exists/);
  const raced = await folder(dir, 'raced');
  await assert.rejects(restoreFile(entry, key, async name => {
    await writeFile(join(raced, 'note.txt'), 'keep me');
    return get(name);
  }, raced), /already exists/);
  for (const kept of [out, raced]) {
    assert.deepEqual(await readdir(kept), ['note.txt']);
    assert.equal(await readFile(join(kept, 'note.txt'), 'utf8'), 'keep me');
  }

  const clean = await folder(dir, 'clean');
  assert.equal(await readFile(await restoreFile(entry, key, get, clean), 'utf8'), 'synthetic contents');
  assert.deepEqual(await readdir(clean), ['note.txt']);
});

test('without hard links the final name is still claimed exclusively', async t => {
  const dir = await scratch(t);
  const noLinks = async () => {
    throw Object.assign(Error('no hard links here'), {code: 'EPERM'});
  };
  const temp = join(dir, 'temp.partial');
  await writeFile(temp, 'complete');
  await place(temp, join(dir, 'final.txt'), noLinks);
  assert.deepEqual(await readdir(dir), ['final.txt']);
  assert.equal(await readFile(join(dir, 'final.txt'), 'utf8'), 'complete');

  await writeFile(temp, 'second');
  await assert.rejects(place(temp, join(dir, 'final.txt'), noLinks), /already exists/);
  await assert.rejects(place(temp, join(dir, 'final.txt')), /already exists/);
  assert.equal(await readFile(join(dir, 'final.txt'), 'utf8'), 'complete');
  assert.equal((await lstat(temp)).size, 6);

  await place(temp, join(dir, 'linked.txt'));
  assert.deepEqual((await readdir(dir)).sort(), ['final.txt', 'linked.txt']);
});
