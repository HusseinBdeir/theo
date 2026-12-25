'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const text = fs.readFileSync(require.resolve('../js/sidebar.js'),'utf8');
const S = {showToast: s=>toasts.push(s)}, toasts=[];
vm.runInNewContext(text.slice(text.indexOf('  const shownRenewals'), text.indexOf('  function applyPendingNewSessionLinkToRow')), {S});
const warning={kind:'weekly',remainingPct:8,resetMs:Date.now()+3600000};
S.showRenewalDecision({result:{sessionId:'a',quotaDecision:{policy:'renewal',warning}}});
S.showRenewalDecision({outcome:{sessionId:'a',renewalReason:'load',lowWindow:'weekly',lowRemainingPct:8}});
assert.equal(toasts.length,1);
assert.match(toasts[0],/8% of weekly.*Resets/);
S.showRenewalDecision({id:'b',renewalReason:'load',lowWindow:'short',lowRemainingPct:0.25});
assert.match(toasts[1],/<1% of short-window/);
S.showRenewalDecision({id:'c',quotaDecision:{policy:'renewal',reason:'load'}});
assert.match(toasts[2],/fewer active starts/);
S.showRenewalDecision({id:'d'});
assert.equal(toasts.length,3);
for (const [reason,text] of [['weekly_priority',/renews sooner/],['weekly_overflow',/keeps its last balance/],['new_code',/available quota$/]]) {
  S.showRenewalDecision({id:reason,renewalReason:reason});
  assert.match(toasts.pop(),text);
}
const evidence=text.slice(text.indexOf('  function renderCapacityEvidence'),text.indexOf('  function renderAccountDetailsModal'));
S.esc=s=>String(s).replaceAll('<','&lt;');
const render=vm.runInNewContext(evidence+';renderCapacityEvidence',{S});
const now=Date.now(), card={usage:{at:now},capacityReport:{at:now,ready:false,
  windows:[{kind:'weekly',samples:3,remainingPct:7.8,resetMs:now+60000}]}};
assert.match(render(card,now,false),/Learning.*7% left.*3 samples/s);
assert.equal(render(card,now+60000,false),'');
Object.assign(card.capacityReport,{ready:true,turns:3,typical:5});
assert.match(render(card,now,true),/ open>.*About 3.*5 similar turns/s);
assert.equal(render({...card,usageStale:true},now,false),'');
