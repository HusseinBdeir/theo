// Shared by the browser preview and Hub admission. Keep both copies identical.
// The revision detects edits. Authority comes from rebuilding the complete graph.
(function (root) {
  'use strict';
  function revision(value) {
    let a = 2166136261, b = 5381;
    for (let i=0; i<value.length; ++i) {
      a = Math.imul(a ^ value.charCodeAt(i), 16777619);
      b = Math.imul(b, 33) ^ value.charCodeAt(i);
    }
    return [a,b].map(n => (n>>>0).toString(16).padStart(8,'0')).join('');
  }
  function plan({prompt,projectName='',parallel=false,review=false,visual=false,origin=''}) {
    const steps = [];
    const add = (id,title,dependsOn=[],paths=[]) => steps.push({id,title,dependsOn,paths});
    const app = /\b(pwa|website|app|application|interface|dashboard)\b/i.test(prompt);
    if (parallel) {
      add('interface','Build the interface and its empty and error states',[],['ui/']);
      add('logic','Implement the core logic and sample tests',[],['logic/']);
    }
    add('lead',parallel ? 'Connect both parts and test the complete flow' :
      app ? 'Build and test the requested experience' : 'Make the change and run a focused check',
      parallel ? ['interface','logic'] : []);
    if (review) add('review','Independently review the integrated changes',['lead']);
    if (visual) add('visual','Inspect phone and desktop screenshots',['lead']);
    const spec = {origin:origin || '',projectName,parallel,repairLimit:review||visual?2:0,steps};
    return {...spec,revision:revision(JSON.stringify([prompt.trim(),spec]))};
  }
  if (typeof module==='object' && module.exports) module.exports={plan};
  else root.TheoOutcome=Object.freeze({plan});
})(globalThis);
