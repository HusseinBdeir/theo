'use strict';
// Distinct client and Hub clocks. The synthetic tap timestamp is deliberately
// hours away from the PC clock. All joined numbers must be relative durations.
const {createTimings} = require('./_prompt_fixture.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const hub = process.env.THEO_HUB_ROOT || path.join(__dirname,'../../theo-hub');
const {DELIVERY_STAGES} = require(path.resolve(hub,'session-timing'));
const frames = [];
let clock = 36000000;
const timings = createTimings(()=>clock,cb=>frames.push(cb));
const paint = () => { while(frames.length) frames.shift()(); };
const id = 'cmd-private-1';
timings.begin(id,'draft-new-private',clock);
clock+=2000;
paint();
timings.mark(id,'saved');
clock+=2000;
timings.noteWrite(id,'relay');
clock+=4000;
timings.mark(id,'receipt');
const trace = {token:'a'.repeat(32),route:'relay',ms:{committed:1500,receiptReady:2000,secret:10}};
timings.noteHubTiming(id,trace);
clock+=2000;
timings.bind('draft-new-private','thread-private');
timings.noteStarted(id,'relay');
timings.noteHubTiming(id,{...trace,ms:{admitted:3200,queued:2500,providerAccepted:4200}});
timings.noteHubTiming(id,{...trace,token:'b'.repeat(32),ms:{threadStart:7000}});
clock+=2000;
const tool={thread:'thread-private',hasActivity:true};
timings.noteStream(tool);
timings.noteStreamPaint(tool);
clock+=2000;
paint();
const text={...tool,hasText:true};
timings.noteStream(text);
timings.noteStreamPaint(text);
clock+=2000;
paint();
const first=timings.traces()[0];
assert.equal(first.hub.threadStart,undefined);
assert.equal(first.token,trace.token);
assert.doesNotMatch(JSON.stringify(first),/private|secret/);
for (const [name,expected] of Object.entries({
  tapToPaint:2000,tapToSaved:2000,saveToWrite:2000,writeToReceipt:4000,residualReceiptRtt:2000,
  receiptToStarted:2000,startedToActivity:2000,activityToPaint:2000,activityToText:2000,
  textToPaint:2000,hubQueueWait:700,hubToProviderAccepted:2700
})) assert.equal(first.intervals[name],expected,name);
timings.begin('cmd-private-2','thread-private',clock);
const ms=Object.fromEntries(DELIVERY_STAGES.map((stage,i)=>[stage,i]));
timings.noteHubTiming('cmd-private-2',{...trace,token:'c'.repeat(32),ms});
const second=timings.traces()[1];
assert.deepEqual({...second.hub},ms);
assert.equal(second.intervals.residualReceiptRtt,null);
assert.equal(second.intervals.startedToActivity,null);
console.log('PASS paired clocks, stage coverage, unknown values, privacy and attempt isolation');
