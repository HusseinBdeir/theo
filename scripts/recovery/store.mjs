import {join} from 'node:path';
import {homedir} from 'node:os';
import {promisify} from 'node:util';
import {execFile,execFileSync} from 'node:child_process';

const run=promisify(execFile);
export function r2(op,name,path) {
  return transfer(execFileSync,op,name,path);
}
export function transferAsync(op,name,path) {
  return transfer(run,op,name,path);
}
function transfer(execute,op,name,path) {
  const cli = process.env.THEO_WRANGLER_JS || join(homedir(),'.local','node','node_modules','wrangler','bin','wrangler.js');
  return execute(process.execPath,[cli,'r2','object',op,'theo-portability-v1/'+name,'--remote',...(path?['--file',path]:[])],
    {stdio:'pipe',env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
}
