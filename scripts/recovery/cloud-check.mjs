import {createHash, randomBytes} from 'node:crypto';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {packLibrary, publish} from './library.mjs';
import {transferAsync} from './store.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const grantName = id => 'grants/' + hash(hash('theo-public-check-v1:' + id));

// This test is public. Never accept a user's selection, key, grant or file.
export async function createCheck(store) {
  const dir = await mkdtemp(join(tmpdir(), 'theo-public-check-'));
  try {
    const code = randomBytes(4).toString('hex').toUpperCase();
    const source = join(dir, 'sample.jsonl');
    const attachment = join(dir, 'check.txt');
    await writeFile(source, JSON.stringify({message:{role:'user',content:'Recover the sample attachment.'}}));
    await writeFile(attachment, code);
    const backup = join(dir, 'library');
    const key = '0'.repeat(64);
    await packLibrary({sessions:[{
      id:'cloud-check', title:'Cloud recovery check', provider:'claude', archived:true,
      source, attachments:[attachment]
    }]}, key, backup);
    const id = hash(await readFile(join(backup, 'index.theovault')));
    // Publish verified volumes as usual. Only the synthetic allowlist uses a
    // public locator derived from its index checksum. No private grant is sent.
    await publish(backup, key, join(dir, 'unused'), (op, name, file) =>
      store(op, name.startsWith('grants/') ? grantName(id) : name, file));
    return {id, code};
  } finally {
    await rm(dir, {recursive:true, force:true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [action, id] = process.argv.slice(2);
  if (action === 'create' && !id) {
    const check = await createCheck(transferAsync);
    console.log('https://theo.husseinbdeir.workers.dev/recovery/#check=' + check.id);
    console.log('Expected code', check.code);
  } else if (action === 'revoke' && /^[0-9a-f]{64}$/.test(id)) {
    await transferAsync('delete', grantName(id));
    console.log('Public check revoked');
  } else throw Error('Use create or revoke <check-id>');
}
