'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const chat = {STORAGE_KEYS:{},loadJson:(_,fallback)=>fallback};
vm.runInNewContext(fs.readFileSync(require.resolve('../js/chat.js'),'utf8'), {
  document:{addEventListener(){}},
  window:{addEventListener(){},__theoRegisterModule:(_,init)=>init(chat)}
});

test('completion report remains visible after question extraction',()=>{
  const report = '**Memory (.md)** — Project [Plan](docs/plan.md)  \n**Scripts** — Unchanged. Plan only.  \n'+
    '**Memory guard** — Not applicable. No Vault edits.  \n**Cloud sync** — Not applicable. No Vault edits.';
  for (const prefix of ['Completed.', 'Which option?\n- One (Recommended)\n- Two',
    '**Q1: Continue?**\n- Yes\n- No']) {
    const result = chat.resolveQuestionsForTurn({text:prefix+'\n\n'+report});
    assert.equal(result.questions.length,prefix==='Completed.'?0:1);
    assert.ok(result.cleanedText.endsWith(report),result.cleanedText);
    assert.ok(!JSON.stringify(result.questions).includes('Memory guard'));
  }
});
