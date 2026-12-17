// Versioned, authenticated snapshots. No key material in the file or the server.
const encoder = new TextEncoder();
const magic = encoder.encode('THEO-VAULT-1\n');
export const limit = 64 * 1024 * 1024;

async function keyFor(hex) {
  if (typeof hex !== 'string' || !/^[0-9a-f]{64}$/i.test(hex)) throw Error('Expected a 64-character recovery key.');
  const bytes = Uint8Array.from(hex.match(/../g), x => parseInt(x, 16));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function validate(doc) {
  if (!Number.isFinite(Date.parse(doc?.createdAt)) || !Array.isArray(doc.sessions) ||
      !Array.isArray(doc.drafts) || !doc.preferences || typeof doc.preferences !== 'object')
    throw Error('Invalid snapshot format.');
  const ids = new Set();
  for (const s of doc.sessions) {
    if (!s.id || ids.has(s.id) || ![s.id,s.title,s.provider].every(x=>typeof x === 'string') ||
        !Array.isArray(s.messages) || !s.messages.every(m=>typeof m.role==='string' && typeof m.text==='string') ||
        !Array.isArray(s.files) || !s.files.every(f=>typeof f.name==='string' && !/[\\/:\x00-\x1f]/.test(f.name) &&
          typeof f.data==='string' && f.data.length%4===0 && !/[^a-zA-Z0-9+/=]/.test(f.data))) throw Error('Invalid or duplicate conversation.');
    ids.add(s.id);
  }
  return doc;
}

export async function sealVault(doc, hex) {
  const plain = encoder.encode(JSON.stringify(validate(doc)));
  if (plain.length + magic.length + 28 > limit) throw Error('Snapshot exceeds 64 MiB. Split into smaller selections.');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:magic},await keyFor(hex),plain);
  const out = new Uint8Array(magic.length + iv.length + sealed.byteLength);
  out.set(magic);
  out.set(iv,magic.length);
  out.set(new Uint8Array(sealed),magic.length+12);
  return out;
}

export async function openVault(bytes, hex) {
  if (!(bytes instanceof Uint8Array) || bytes.length > limit || !magic.every((v,i)=>bytes[i]===v))
    throw Error('Unsupported recovery file or file too large.');
  const key = await keyFor(hex);
  const iv = bytes.subarray(magic.length,magic.length+12);
  try {
    const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:magic},key,bytes.subarray(magic.length+12));
    return validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)));
  } catch {
    throw Error('Could not open this snapshot. Check the key and file integrity.');
  }
}
