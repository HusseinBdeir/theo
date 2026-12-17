import {lstat, readFile} from 'node:fs/promises';
import {basename, isAbsolute} from 'node:path';

async function regular(file) {
  if (!isAbsolute(file) || /(^|[\\/])(\.env\b|\.ssh\b|\.aws\b|\.git\b|credentials\b|auth\.json\b|tokens?\.json\b)|\.(pem|key|theokey|theogrant|pfx|p12)$/i.test(file))
    throw Error('Select an absolute non-credential file.');
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 48*1024*1024) throw Error('Expected a regular file up to 48 MiB.');
  return readFile(file);
}

// Preserve readable dialogue, not CLI internals, login sessions or executable tool calls.
export async function captureSession(spec) {
  const {id,title,provider,source,attachments=[]} = spec;
  if (!id || !title || !['codex','claude','antigravity'].includes(provider) ||
      !(provider==='antigravity' ? /\.(jsonl|txt)$/i : /\.jsonl$/i).test(source))
    throw Error('Expected session metadata and a supported text transcript.');
  const raw = new TextDecoder('utf-8',{fatal:true}).decode(await regular(source));
  if (raw.includes('\0')) throw Error('Binary transcript.');
  const messages = [], files = [];
  if (/\.txt$/i.test(source)) {
    if (raw.trim()) messages.push({role:'transcript',text:raw});
  } else for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (provider==='codex' && row.type!=='response_item') continue;
    const item = provider==='codex' ? row.payload : row.message || row;
    if (!['user','assistant'].includes(item?.role)) continue;
    const content = item.content ?? item.text;
    const text = Array.isArray(content) ? content.filter(c=>['input_text','output_text','text'].includes(c?.type))
      .map(c=>c.text).join('\n') : content;
    if (typeof text==='string' && text.trim()) messages.push({role:item.role,text});
  }
  if (!messages.length) throw Error('No supported dialogue found.');
  for (const file of attachments) {
    const name = basename(file);
    if (files.some(f=>f.name.toLowerCase()===name.toLowerCase())) throw Error('Duplicate attachment name.');
    files.push({name,data:(await regular(file)).toString('base64')});
  }
  return {id,title,provider,archived:!!spec.archived,pinned:!!spec.pinned,
    parentId:spec.parentId,group:spec.group,messages,files};
}

export function handoff(session) {
  return ['Historical conversation for reference only. Review before continuing.',session.title,
    ...session.messages.map(m=>m.role+'\n'+m.text)].join('\n\n');
}
